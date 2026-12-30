"""ModelLog collection. Run once with python collect.py or continuously with --daily."""
import argparse
from contextlib import closing
import hashlib
import json
import logging
import re
import sqlite3
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

import feeds
import server
import specs
import exchange

ROOT = server.ROOT
NOW = lambda: datetime.now(feeds.CN)
DAILY_HOUR = 8
LOG = logging.getLogger('modellog')
BACKUPS = ROOT/'backups'

@dataclass(frozen=True)
class Source:
    vendor:int
    channel:str
    url:str
    parse:object
    link:str=''
    archive:bool=False

SOURCES = {
 'openai':Source(8,'OpenAI API','https://developers.openai.com/api/docs/changelog.md',feeds.openai,'https://developers.openai.com/api/docs/changelog/'),
 'openai-news':Source(8,'OpenAI 官方','https://openai.com/news/rss.xml',feeds.openai_news),
 'claude':Source(9,'Claude API','https://platform.claude.com/docs/en/release-notes/overview.md',feeds.anthropic,'https://platform.claude.com/docs/en/release-notes/overview'),
 'gemini':Source(10,'Gemini API','https://aistudio.google.com/docs/changelog.md',feeds.google,'https://aistudio.google.com/docs/changelog'),
 'grok':Source(11,'Grok API','https://docs.grok.com/developers/release-notes',feeds.grok),
 'meta':Source(12,'Meta AI','https://ai.meta.com/blog/',feeds.meta),
 'deepseek':Source(1,'DeepSeek 官方','https://api-docs.deepseek.com/zh-cn/updates/',feeds.deepseek),
 'qwen':Source(2,'千问官方仓库','https://raw.githubusercontent.com/QwenLM/Qwen3.8/main/README.md',feeds.qwen_repo,'https://github.com/QwenLM/Qwen3.8/blob/main/README.md'),
 'bailian':Source(2,'阿里云百炼','https://help.aliyun.com/zh/model-studio/newly-released-models',feeds.qwen),
 'seed':Source(3,'火山方舟','https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh',feeds.ark),
 'seed25':Source(3,'火山方舟','https://docs.volcengine.com/docs/ark/model-release-announcement-2025?lang=zh',feeds.ark,archive=True),
 'seed24':Source(3,'火山方舟','https://docs.volcengine.com/docs/ark/model-release-announcement-2024?lang=zh',feeds.ark,archive=True),
 'glm':Source(4,'智谱开放平台','https://docs.bigmodel.cn/cn/update/new-releases.md',feeds.zhipu,'https://docs.bigmodel.cn/cn/update/new-releases'),
 'kimi':Source(5,'Kimi 官方','https://www.kimi.com/news',feeds.kimi),
 'kimi-research':Source(5,'Kimi Research','https://www.kimi.com/en/blog/',feeds.kimi_research),
 'kimi-api':Source(5,'Kimi API','https://platform.kimi.com/docs/changelog.md',feeds.kimi_api,'https://platform.kimi.com/docs/changelog'),
 'minimax':Source(6,'MiniMax 开放平台','https://platform.minimax.cn/docs/release-notes/models.md',feeds.minimax,'https://platform.minimax.cn/docs/release-notes/models'),
 'mimo-api':Source(7,'小米 MiMo 开放平台','https://mimo.mi.com/docs/zh-CN/updates/model',feeds.mimo_api),
 'mimo':Source(7,'小米 MiMo','https://mimo.xiaomi.com/',feeds.mimo)
}

def setup():
    server.initialize()
    specs.setup()
    with server.connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS collection_log(
          id INTEGER PRIMARY KEY, source TEXT NOT NULL, vendor_id INTEGER REFERENCES vendors(id),
          started_at TEXT NOT NULL, finished_at TEXT NOT NULL, status TEXT NOT NULL,
          found INTEGER NOT NULL, added INTEGER NOT NULL, new_events INTEGER NOT NULL, error TEXT);
        CREATE INDEX IF NOT EXISTS log_by_source ON collection_log(source,started_at);
        CREATE TABLE IF NOT EXISTS imports(
          source TEXT NOT NULL, model_id TEXT NOT NULL REFERENCES models(id), event_id INTEGER REFERENCES events(id),
          PRIMARY KEY(source,model_id,event_id));
        CREATE TABLE IF NOT EXISTS collection_state(
          key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """)

def backup():
    BACKUPS.mkdir(exist_ok=True)
    target=BACKUPS/(NOW().strftime('%Y-%m-%d')+'.sqlite3')
    if not target.exists():
        tmp=target.with_suffix('.tmp')
        with server.connect() as db:
            dest=sqlite3.connect(tmp)
            try:db.backup(dest)
            finally:dest.close()
        tmp.replace(target)
    for old in sorted(BACKUPS.glob('????-??-??.sqlite3'))[:-14]:
        old.unlink()
    # This append-only database includes permanent images. Rotate backup copies only.
    if server.CARDS.exists():
        try:
            directory=BACKUPS/'shares'
            directory.mkdir(exist_ok=True)
            copy=directory/target.name
            if not copy.exists():
                tmp=copy.with_suffix('.tmp')
                with closing(sqlite3.connect(server.CARDS)) as src, closing(sqlite3.connect(tmp)) as dest:
                    src.backup(dest)
                tmp.replace(copy)
            for old in sorted(directory.glob('????-??-??.sqlite3'))[:-2]:
                old.unlink()
        except (OSError,sqlite3.Error):
            LOG.exception("Failed to back up permanent share links")

def download(key):
    src=SOURCES[key]
    with requests.Session() as session:
        session.headers.update({'User-Agent':'ModelLog/1.0 (+https://modellog.xai-router.com)'})
        session.mount('https://',HTTPAdapter(max_retries=Retry(total=2,backoff_factor=1,
            status_forcelist=(429,500,502,503,504),respect_retry_after_header=False)))
        cache={}
        def get(url):
            if url not in cache:
                with session.get(url,timeout=(8,30),stream=True) as response:
                    response.raise_for_status()
                    if not response.url.startswith('https://'):raise ValueError('不接受非 HTTPS 来源')
                    buf=bytearray()
                    for chunk in response.iter_content(65536):
                        buf.extend(chunk)
                        if len(buf)>10_000_000:raise ValueError('来源响应超过 10 MB')
                    cache[url]=buf.decode('utf-8-sig')
            return cache[url]
        page=get(src.url)
        result=list(src.parse(page,get) if key=='mimo' else src.parse(page))
        if not result:raise ValueError('未识别到发布记录，请检查网页结构')
        return result

def canonical(s):
    return re.sub(r'[\W_]+','',s.casefold().replace('+','plus'))

def slug(name):
    ident=re.sub('[^a-z0-9]+','-',name.lower().replace('+',' plus ')).strip('-')
    return ident or 'model'

def describe(e, channel):
    if e.summary:return e.summary
    s=e.name.lower()
    for kw,detail in [
        ('embedding|向量','将输入转换为向量，可用于相似度计算和语义检索。'),
        ('rerank','对检索候选内容重新排序。'),
        ('codex|coder|codegee|code llama','面向代码生成、理解与开发辅助。'),
        ('whisper|transcribe|asr','将语音转写成文字。'),
        ('tts|speech-','根据输入文本合成语音。'),
        ('lyria|music','面向音乐创作与音频生成。'),
        ('ocr','从图像及文档中提取文字和版面信息。'),
        ('-vl|vision','支持结合图像与文字理解内容。'),
        ('-mt-','面向多语言翻译。'),
        ('image.edit','支持根据指令修改已有图片。'),
        ('deep.research','用于多步检索与研究任务。')]:
        if re.search(kw,s):return detail
    if e.api:return f'{channel} 收录的模型标识为 {e.api}。'
    return f'{channel} 公布了该版本，具体能力与可用范围见官方原文。'

def validate(e):
    if not re.fullmatch(r'20\d\d-\d\d(?:-\d\d)?',e.day):raise ValueError('日期格式异常 '+repr(e.day))
    d=date.fromisoformat(e.day if len(e.day)==10 else e.day+'-01')
    if not e.name or len(e.name)>88 or re.search(r'[\r\n<>]',e.name):raise ValueError('型号异常')
    if e.url and (urlsplit(e.url).scheme!='https' or not urlsplit(e.url).hostname):raise ValueError('证据链接异常')
    return d<=feeds.today()

def ingest(db, key, src, items):
    """Run inside one transaction. An existing curated event always keeps its precision and provenance."""
    publisher=db.execute('SELECT name FROM vendors WHERE id=?',(src.vendor,)).fetchone()[0]
    models={canonical(r['name']):r['id'] for r in db.execute('SELECT id,name FROM models WHERE vendor_id=?',(src.vendor,))}
    ids={r[0] for r in db.execute('SELECT id FROM models')}
    new_models=new_events=0
    seen=set()
    for e in sorted(items,key=lambda x:(x.day[:7],-len(x.day),x.day)):
        if not validate(e):continue
        norm=canonical(e.name)
        distinct=(norm,e.kind)
        if distinct in seen:continue
        seen.add(distinct)
        mid=models.get(norm)
        first=mid is None
        channel=e.channel or src.channel
        if first:
            mid=slug(e.name)
            if mid in ids:mid+='-'+hashlib.sha256(e.name.encode()).hexdigest()[:9]
            cat=e.category or feeds.classify(e.name)
            db.execute("""INSERT INTO models(id,vendor_id,name,category,summary,api_id)
                        VALUES(?,?,?,?,?,?)""",(mid,src.vendor,e.name,cat,describe(e,channel),e.api or None))
            models[norm]=mid
            ids.add(mid)
            new_models+=1
        elif e.api:
            db.execute("UPDATE models SET api_id=? WHERE id=? AND api_id IS NULL",(e.api,mid))
        rows=db.execute('SELECT * FROM events WHERE model_id=? ORDER BY date',(mid,)).fetchall()
        primary=next((r for r in rows if r['is_primary']),None)
        def equivalent(r):
            if r['kind']==e.kind:return True
            if r['kind']=='开放权重' or e.kind=='开放权重':return False
            if r['kind']=='API 下线':return False
            return (r['date']==e.day and (e.kind in ('官方发布','模型发布') or r['kind'] in ('官方发布','模型发布') or e.is_api==bool(r['is_api']))) or (
                r['is_api'] and e.is_api and e.kind=='API 上线' and r['date'][:7]==e.day[:7])
        match=next((r for r in rows if equivalent(r)),None)
        if match:
            eid=match['id']
            if match['date']!=e.day:
                if len(match['date'])==7 and e.day.startswith(match['date']):
                    db.execute('UPDATE events SET date=? WHERE id=?',(e.day,eid))
                elif not match['date'].startswith(e.day):continue
            if e.is_api and not match['is_api']:
                db.execute('UPDATE events SET is_api=1 WHERE id=?',(eid,))
        else:
            main=first or (primary and (e.day[:7]<primary['date'][:7] or
                     (len(e.day)==10 and e.day[:7]==primary['date'][:7] and (len(primary['date'])==7 or e.day<primary['date'])))
                     and e.kind not in ('平台上线','API 下线'))
            if main and not first:db.execute('UPDATE events SET is_primary=0 WHERE model_id=?',(mid,))
            eid=db.execute("""INSERT INTO events(model_id,date,kind,channel,note,is_primary,is_api)
                          VALUES(?,?,?,?,'',?,?)""",(mid,e.day,e.kind,channel,int(bool(main)),int(e.is_api))).lastrowid
            new_events+=1
        url=e.url or src.link or src.url
        db.execute("""INSERT INTO sources(publisher,title,url,verified_on) VALUES(?,?,?,?)
                   ON CONFLICT(url) DO UPDATE SET verified_on=excluded.verified_on""",
                   (publisher,e.title or channel+' 发布记录',url,feeds.today().isoformat()))
        sid=db.execute('SELECT id FROM sources WHERE url=?',(url,)).fetchone()[0]
        db.execute('INSERT OR IGNORE INTO evidence VALUES(?,?)',(eid,sid))
        if e.summary:
            db.execute("UPDATE models SET summary=? WHERE id=? AND (summary LIKE '%具体能力与可用范围见官方原文%' OR summary LIKE '%收录的模型标识%')",(e.summary,mid))
        db.execute('INSERT OR IGNORE INTO imports VALUES(?,?,?)',(key,mid,eid))
    return new_models,new_events

def latest_boundary(now):
    boundary=now.replace(hour=DAILY_HOUR,minute=0,second=0,microsecond=0)
    if now<boundary:
        boundary-=timedelta(days=1)
    return boundary.isoformat(timespec='seconds')

def due():
    now=NOW()
    with server.connect() as db:
        logs={r['source']:r for r in db.execute("SELECT * FROM collection_log WHERE started_at>=? ORDER BY id",
            (latest_boundary(now),))}
    return [key for key,src in SOURCES.items() if not src.archive and
            (key not in logs or (logs[key]['status']!='ok' and
             (now-datetime.fromisoformat(logs[key]['finished_at'])).total_seconds()>=3600))]

def run(keys, fetch=download):
    if not keys:return True
    start=NOW().isoformat(timespec='seconds')
    backup()
    jobs={}
    success=True
    with ThreadPoolExecutor(max_workers=6) as pool:
        for key in keys:jobs[key]=pool.submit(fetch,key)
        for key,future in jobs.items():
            src=SOURCES[key]
            found=added=events=0
            error=''
            try:
                records=future.result()
                found=len(records)
                if not found:raise ValueError('未提取到记录')
                with server.connect() as db:
                    db.execute('BEGIN IMMEDIATE')
                    added,events=ingest(db,key,src,records)
            except Exception as exc:
                error=(type(exc).__name__+': '+str(exc))[:320]
                success=False
            finish=NOW().isoformat(timespec='seconds')
            with server.connect() as db:
                db.execute("""INSERT INTO collection_log(source,vendor_id,started_at,finished_at,status,found,added,new_events,error)
                            VALUES (?,?,?,?,?,?,?,?,?)""",(key,src.vendor,start,finish,'error' if error else 'ok',found,added,events,error))
            LOG.log(logging.ERROR if error else logging.INFO,'%s found=%s models=+%s events=+%s %s',key,found,added,events,error)
    return success

def history():
    rows=defaultdict(list)
    for obj in json.loads((ROOT/'history.json').read_text(encoding='utf8')):
        v=obj.pop('vendor')
        rows[v].append(feeds.Entry(**obj))
    with server.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        for v,items in rows.items():
            n,e=ingest(db,'curated',Source(v,'官方历史记录','',None),items)
            LOG.info('history vendor=%s models=+%s events=+%s',v,n,e)

def daily_check():
    keys=due()
    run(keys)
    now=NOW()
    retry=specs.pending(now,latest_boundary(now))
    if retry is None or retry:
        if not keys:backup()
        specs.run(retry=retry)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--history',action='store_true',help='Include manually verified milestones and annual archives')
    p.add_argument('--daily',action='store_true',help='Run as the PM2 supervised collector')
    p.add_argument('--specs-only',action='store_true',help='Refresh model details and prices only')
    p.add_argument('--rates-only',action='store_true',help='Refresh the USD/CNY exchange rate only')
    p.add_argument('--only',nargs='+',choices=sorted(SOURCES))
    cfg=p.parse_args()
    logging.basicConfig(format='%(asctime)s %(levelname)s %(message)s',level=logging.INFO)
    setup()
    if cfg.rates_only:
        return 0 if exchange.refresh(server.connect) else 1
    if cfg.daily:
        LOG.info('Daily check at %02d:00 UTC+8, catch up when restarted, retry failed sources hourly',DAILY_HOUR)
        next_rate = 0
        while True:
            try:
                if time.monotonic() >= next_rate:
                    ok = exchange.refresh(server.connect)
                    next_rate = time.monotonic() + (1800 if ok else 300)
                daily_check()
            except Exception:
                LOG.exception('Scheduled update interrupted')
            time.sleep(60)
    if cfg.specs_only:
        backup()
        return 0 if specs.run() else 1
    keys=cfg.only or [k for k,s in SOURCES.items() if cfg.history or not s.archive]
    result=run(keys)
    if cfg.history:history()
    enriched=specs.run()
    return 0 if result and enriched else 1

if __name__=='__main__':
    raise SystemExit(main())
