"""Field-by-field model enrichment. No secrets or inference calls are needed."""
import json
import hashlib
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from urllib.parse import urlsplit
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

import feeds
import server
import price_log
import spec_sources

LOG = logging.getLogger('modellog')
CACHE = server.ROOT / '.spec-cache'
FIELDS = ('context_len','max_input','max_output','input_types','output_types','openness',
          'license','weights_url','api_price','availability','position_limit','features','historical_price')
DDL = """
CREATE TABLE IF NOT EXISTS model_specs (
 model_id TEXT PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
 context_len TEXT, max_input TEXT, max_output TEXT, input_types TEXT, output_types TEXT,
 openness TEXT, license TEXT, weights_url TEXT, api_price TEXT, availability TEXT,
 position_limit TEXT, features TEXT, evidence TEXT NOT NULL, updated_at TEXT NOT NULL,
 historical_price TEXT
);
CREATE TABLE IF NOT EXISTS spec_log (
 id INTEGER PRIMARY KEY, source TEXT NOT NULL, checked_at TEXT NOT NULL, status TEXT NOT NULL,
 matched INTEGER NOT NULL, error TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS spec_by_source ON spec_log(source,checked_at);
"""
def setup():
    with server.connect() as db:
        db.executescript(DDL)
        db.execute('BEGIN IMMEDIATE')
        if 'historical_price' not in {r[1] for r in db.execute('PRAGMA table_info(model_specs)')}:
            db.execute('ALTER TABLE model_specs ADD COLUMN historical_price TEXT')
        price_log.setup(db)

def dump(a):
    return json.dumps(a,ensure_ascii=False,separators=(',',':'),sort_keys=True)

def read_catalog():
    # Preserve any existing hand-curated fields, including historical launch prices.
    cat=server.catalog(False,details=False)
    # Undated IDs participate only in the vendor's tariff lookup. A tuple can
    # never collide with a model ID or produce a timeline/price observation.
    with server.connect() as db:
        if db.execute("SELECT 1 FROM sqlite_schema WHERE name='pending_api_specs'").fetchone():
            cat['pending']=[dict(id=(v,api),vendor_id=v,name=api,api_id=api) for v,api in
                            db.execute("SELECT vendor_id,api_id FROM pending_api_specs")]
    return cat

def valid_tables(tables):
    return isinstance(tables,list) and bool(tables) and all(
        isinstance(t,dict) and isinstance(t.get('head'),list) and t['head'] and
        isinstance(t.get('rows'),list) and t['rows'] and
        all(isinstance(row,list) and len(row)==len(t['head']) for row in t['rows'])
        for t in tables)

def fetch(url):
    """Conditional requests for individual specs. Only use cached bodies on HTTP 304."""
    CACHE.mkdir(exist_ok=True)
    target=CACHE/(hashlib.sha256(url.encode()).hexdigest()+'.json')
    headers={'User-Agent':'ModelLog/1.0 (+https://modellog.xai-router.com)'}
    data={}
    if target.exists():
        try:
            data=json.loads(target.read_text(encoding='utf8'))
            if data.get('etag'):headers['If-None-Match']=data['etag']
            if data.get('date'):headers['If-Modified-Since']=data['date']
        except (ValueError,OSError):pass
    with requests.Session() as session:
        session.mount('https://',HTTPAdapter(max_retries=Retry(total=2, backoff_factor=1,
            status_forcelist=(429,500,502,503,504),respect_retry_after_header=False)))
        return _read(session,url,headers,data,target)

def _read(session,url,headers,data,target):
    with session.get(url,timeout=(12,30),headers=headers,stream=True) as r:
        if r.status_code==304:return data['body']
        r.raise_for_status()
        if urlsplit(r.url).scheme!='https':raise ValueError('需要 HTTPS')
        body=bytearray()
        for chunk in r.iter_content(65536):
            body.extend(chunk)
            if len(body)>16_000_000:raise ValueError('响应体过大')
        page=body.decode('utf-8-sig')
        etag,modified=r.headers.get('ETag'),r.headers.get('Last-Modified')
        if etag or modified:
            temp=target.with_suffix('.'+str(threading.get_ident())+'.tmp')
            temp.write_text(dump(dict(body=page,etag=etag,date=modified)),encoding='utf8')
            temp.replace(target)
        return page

def update(db, results, now):
    """Merge independent, validated observations, keeping provenance when a source fails."""
    db.execute('BEGIN IMMEDIATE')
    old={r['model_id']:dict(r) for r in db.execute('SELECT * FROM model_specs')}
    work={}
    quoted=set()
    for name,observations,err in results:
        db.execute('INSERT INTO spec_log(source,checked_at,status,matched,error) VALUES(?,?,?,?,?)',
                   (name,now,'error' if err else 'ok',len({o[0] for o in observations}),err))
        if err:continue
        for mid,priority,label,url,fields in observations:
            if isinstance(mid,tuple):
                price=fields.get('api_price')
                if priority>=75 and valid_tables(price):
                    db.execute("""UPDATE pending_api_specs SET api_price=?, price_url=?, checked_on=?
                               WHERE vendor_id=? AND api_id=?""",(dump(price),url,now[:10],*mid))
                continue
            if mid not in work:
                row=old.get(mid,{})
                work[mid]=({k:row.get(k) for k in FIELDS},json.loads(row.get('evidence','{}')))
            values,evidence=work[mid]
            for k,value in fields.items():
                if value is None or value=='':continue
                before=evidence.get(k,{})
                if before.get('rank',0)>priority:continue
                if before.get('rank')==priority and before.get('date')==now and before.get('url','')<url:continue
                if k in ('api_price','historical_price'):
                    historical=k=='historical_price'
                    if historical:
                        if not isinstance(value,dict) or value.get('authority') not in ('official','archive','report','directory'):
                            continue
                        try:day=datetime.strptime(value.get('day',''),'%Y-%m-%d').date().isoformat()
                        except (TypeError,ValueError):continue
                        if day!=value['day'] or day>now[:10]:continue
                    tables=value.get('tables') if historical else value
                    if not valid_tables(tables):continue
                    # An archived sheet never starts or extends a daily price series.
                    if not historical:quoted.add(mid)
                    value=dump(value)
                values[k]=str(value)
                evidence[k]={'source':label,'url':url,'rank':priority,'date':now}
    changed=0
    for mid,(values,ev) in work.items():
        prev=old.get(mid,{})
        # A publisher tariff confirms API access at some point. It says
        # nothing about weight distribution or whether an old endpoint is live.
        if not values['openness'] and ev.get('api_price',{}).get('rank',0)>=75:
            values['openness']='提供 API，权重未核实'
            ev['openness']={**ev['api_price'],'rank':5}
        if mid in quoted:
            price_log.observe(db,mid,values['api_price'],ev['api_price'],now)
        diff=any(values[k]!=prev.get(k) for k in FIELDS)
        changed+=int(diff)
        cols=(*FIELDS,'evidence','updated_at')
        db.execute(f"""INSERT INTO model_specs(model_id,{','.join(cols)})
            VALUES({','.join('?' for _ in range(len(cols)+1))})
            ON CONFLICT(model_id) DO UPDATE SET {','.join(k+'=excluded.'+k for k in cols)}""",
            (mid,*values.values(),dump(ev),now if diff else prev['updated_at']))
    if db.execute("SELECT 1 FROM sqlite_schema WHERE name='pending_api_specs'").fetchone():
        db.execute("""DELETE FROM pending_api_specs AS p WHERE EXISTS (
            SELECT 1 FROM models m JOIN model_specs s ON s.model_id=m.id
            WHERE m.vendor_id=p.vendor_id AND m.api_id=p.api_id COLLATE NOCASE
            AND s.api_price IS NOT NULL)""")
    return changed

def run(get=fetch, retry=None):
    setup()
    cat=read_catalog()
    jobs=spec_sources.jobs(cat)
    original_jobs=set(jobs)
    # New weight repositories are discovered from verified publisher listings.
    # Persist the config URL indirectly through the associated weight card for retries.
    def extra_jobs(items):
        known={m['id'] for m in cat['models'] if m['vendor_id'] not in (10,11,12)}
        for mid,link in items:
            key='config:'+mid
            if not link or mid not in known or key in jobs:continue
            if not re.fullmatch(r'https://huggingface\.co/[\w.-]+/[\w.-]+',link):continue
            if mid in manifest:continue
            jobs[key]=lambda loader,m=mid,u=link:spec_sources.config(m,u+'/raw/main/config.json',loader)
    manifest=set(json.loads((server.ROOT/'spec_pages.json').read_text(encoding='utf8')))
    with server.connect() as db:
        extra_jobs(db.execute('SELECT model_id,weights_url FROM model_specs WHERE weights_url IS NOT NULL'))
    results=[]
    clock=lambda:datetime.now(feeds.CN).isoformat(timespec='seconds')
    def execute(task):
        key,func=task
        try:
            if get is fetch:time.sleep(0.25)
            rows=list(func(get))
            if not rows:raise ValueError('未找到对应的型号或字段')
            for mid,priority,label,url,fields in rows:
                if not url.startswith('https://') or not set(fields).issubset(FIELDS):raise ValueError('无效字段或来源')
                if fields.get('weights_url') and not fields['weights_url'].startswith('https://'):raise ValueError('无效权重链接')
            return key,rows,''
        except Exception as exc:
            return key,[],(type(exc).__name__+' '+str(exc))[:220]
    with ThreadPoolExecutor(max_workers=5) as pool:
        for task in pool.map(execute,[(k,v) for k,v in jobs.items() if retry is None or k in retry]):
            results.append(task)
            if task[2]:LOG.warning('spec %s %s',task[0],task[2])
        done={name for name,_,_ in results}
        extra_jobs((m,f.get('weights_url')) for name,rows,error in results if name.startswith('hf:')
                    for m,_,_,_,f in rows)
        for task in pool.map(execute,[(k,v) for k,v in jobs.items() if k not in original_jobs and k not in done
                                        and (retry is None or k in retry)]):
            results.append(task)
            if task[2]:LOG.warning('spec %s %s',task[0],task[2])
    with server.connect() as db:
        changed=update(db,results,clock())
    failed=sum(bool(r[2]) for r in results)
    LOG.info('specs sources=%s failed=%s changed=%s',len(results),failed,changed)
    return not failed

def pending(now,boundary):
    with server.connect() as db:
        last=db.execute('SELECT max(checked_at) FROM spec_log WHERE source="catalog"').fetchone()[0]
        if not last or last<boundary:return None
        # A late successful release import also needs a fresh pass.
        if db.execute('SELECT 1 FROM models m LEFT JOIN model_specs s ON s.model_id=m.id WHERE s.model_id IS NULL LIMIT 1').fetchone():
            return None
        return {r['source'] for r in db.execute("""SELECT source,checked_at,status FROM spec_log
           WHERE id IN (SELECT max(id) FROM spec_log WHERE checked_at>=? GROUP BY source) AND status='error'""",(boundary,))
           if now-datetime.fromisoformat(r['checked_at'])>=timedelta(hours=1)}
