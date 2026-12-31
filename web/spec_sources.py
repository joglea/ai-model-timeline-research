"""Parsers for public model specifications, price sheets and first-party weight listings."""
import html as entities
import json
import re
from collections import defaultdict
from functools import partial
from lxml import html

# Use only exact version IDs or explicit aliases. Do not guess from substrings.
def key(s):
    return re.sub(r'[^a-z0-9\u4e00-\u9fff]','',(s or '').lower().replace('+','plus'))

def clean(s):
    s=re.sub(r'\[([^\]]+)\]\([^)]+\)',r'\1',s)
    s=re.sub(r'<sup>.*?</sup>|~~.*?~~','',s)
    s=re.sub(r'</?(?:br|strong|span|div|code|b|p)\b[^>]*>',' ',s)
    return ' '.join(entities.unescape(s).replace('**','').replace(chr(96),'').replace('\\','').split())

def find(pattern,s):
    m=re.search(pattern,s,re.I|re.M)
    return clean(m[1]) if m else None

def tokens(s):
    m=re.fullmatch(r'([\d.,]+[kKmM]?)\s*(?:tokens?)?',str(s).strip(),re.I)
    return m[1].upper() if m and m[1]!='0' else None

def table(head,rows,caption=''):
    return {'head':head,'rows':rows,'caption':caption}

def md_tables(s):
    buf=[]
    for line in s.splitlines()+['']:
        line=line.lstrip('> ').strip().rstrip('\\').strip()
        if line.startswith('|') and line.endswith('|'):
            if not re.fullmatch(r'[-: |]+',line):
                buf.append([clean(x) for x in line[1:-1].split('|')])
        elif buf:
            if len(buf)>1:yield buf
            buf=[]

def html_tables(s):
    """Expand row/column spans before mapping prices to a model or price tier."""
    for t in html.fromstring(s).xpath('descendant-or-self::table'):
        rows=[]
        spans={}
        for ri,tr in enumerate(t.xpath('./thead/tr|./tbody/tr|./tr')):
            col=0
            for td in tr.xpath('./td|./th'):
                while (ri,col) in spans:col+=1
                v=clean(' '.join(td.itertext()))
                for a in range(min(int((td.get('rowspan') or '1').strip('{}')),500)):
                    for b in range(min(int((td.get('colspan') or '1').strip('{}')),40)):
                        spans[ri+a,col+b]=v
                col+=int(td.get('colspan') or 1)
            row=[]
            while (ri,len(row)) in spans:row.append(spans[ri,len(row)])
            if row:rows.append(row)
        if len(rows)>1:yield rows

def kinds(s):
    if not s:return None
    mapping={'text':'文本','image':'图像','audio':'音频','video':'视频','pdf':'PDF',
        'images':'图像','videos':'视频','embedding':'向量','embeddings':'向量','图片':'图像',
        '文本':'文本','图像':'图像','视频':'视频','音频':'音频','文件':'文件','语音':'音频'}
    bits=[mapping[x] for x in re.findall(r'\b[a-zA-Z]+\b|文本|图像|图片|视频|音频|文件|语音',s.lower()) if x in mapping]
    return '、'.join(dict.fromkeys(bits)) or None

def row(mid,rank,label,url,**fields):
    return mid,rank,label,url,{k:v for k,v in fields.items() if v}

def index(ms,v):
    names={}
    for m in ms:
        if m['vendor_id']!=v:continue
        for x in (m['name'],m['api_id']):
            if x and not (v==1 and x=='deepseek-flash'):
                names[key(x)]=m['id']
    return names

def listed(cat):
    from pathlib import Path
    known={m['id'] for m in cat['models']}
    for record in json.loads(Path(__file__).with_name('spec_archive.json').read_text(encoding='utf8')):
        if record[0] in known:yield record
    for m in cat['models']:
        main=next(e for e in m['events'] if e['is_primary'])
        source=cat['sources'][main['sources'][0]]['url']
        # These are display hints based on the release type, never official exhaustive specs.
        io=modalities(m)
        if io:
            yield row(m['id'],5,'按型号与任务归类 · 参考',source,input_types=io[0],output_types=io[1])
        if m['context_len'] or m['max_output']:
            yield row(m['id'],75,'发布资料',source,context_len=m['context_len'],max_output=m['max_output'])
        public=next((e for e in m['events'] if e['kind']=='开放权重'),None)
        if public:
            link=cat['sources'][public['sources'][0]]['url']
            yield row(m['id'],85,'开放权重公告',link,openness='开放权重')
        elif m['api_id'] or any(e['is_api'] for e in m['events']):
            yield row(m['id'],5,'已收录的 API 记录',source,openness='提供 API，权重未核实')

def modalities(m):
    n=(m['api_id'] or m['name']).lower()
    t,i,a,v='文本','图像','音频','视频'
    ti,ta='文本、图像','文本、音频'
    if re.search('embedding|\\bclip\\b',n):return (ti if re.search('vision|vl|clip',n) else t,'向量')
    if 'rerank' in n:return (ti if 'vl' in n else t,'相关性分数')
    if 'prm' in n:return t,'评分'
    if 'seed3d' in n:return i,'3D 模型'
    if 'segment anything' in n:return i,'分割掩码'
    if 'voice-enrollment' in n:return a,'音色 ID'
    if 'voice-design' in n:return t,'音色 ID'
    if 'tts' in n or 'speech-' in n:return t,a
    if re.search('asr|transcri|whisper|captioner',n):return a,t
    if re.search(r'grok[- ]voice|native[- ]audio',n):return ta,ta
    if re.search('music|lyria',n):return t,a
    if 'janus' in n:return ti,ti
    if 'image generation' in n:return ti,i
    if 'seed-world' in n:return ti,v
    if '3d' in n and m['vendor_id']==3:return i,'3D 模型'
    if 'seed-audio' in n:return ta,ta
    if 'glm-tts-clone' in n:return ta,a
    if re.search('ocr|doc-turbo|vision|(?:^|[- ])vl|glm-.*v\\b|glm-.*v-|qvq|llama 4|4o\\b|gpt-4.5',n) and 'audio' not in n:return ti,t
    if re.search('omni|realtime|gpt-live|gpt-audio|audio-preview|grok voice|livetranslate|gemini-live|gemini-.*live',n):
        if 'omni' in n and 'gemini' in n:return '文本、图像、音频、视频',v
        return ('文本、图像、音频、视频' if 'omni' in n else ta),ta
    if re.search('qwen.*audio|kimi-audio|mimo-audio',n):return ta,t
    if 's2v-detect' in n:return i,'检测结果'
    if re.search('i2v|kf2v',n):return ti,v
    if 'videoedit' in n:return '文本、视频',v
    if m['category']=='视频' or re.search('seedance|seed-world|hailuo|veo[- ]|sora|t2v|video-01',n):
        return (t if 't2v' in n or 'cogvideo' in n else ti),v
    if m['category']=='图像' or re.search('image|seedream|dall|imagen|t2i|i2i',n):
        return (ti if re.search('edit|i2i|gpt-image|gemini|mt-image',n) else t),i
    if 'gemini' in n and 'decision' not in n:return ti,t
    if m['category']=='多模态':return ti,t
    if m['category']=='音频':return a,t
    return t,t

def openai(mid,api,url,get):
    s=get(url)
    if key(find(r'Model ID: (.+)',s))!=key(api):return
    ctx=find(r'- ([\d,]+) context window',s)
    inp=find(r'- Maximum input tokens: ([\d,]+)',s)
    out=find(r'- ([\d,]+) max output tokens',s)
    status=find('^Status: (.+)',s)
    price=[]
    body=s.partition('## Pricing')[2].split('\n## ')[0]
    for part in re.split(r'\n### ',body):
        for grid in md_tables(part):
            if not any('$' in str(r) for r in grid):continue
            heading=clean(part.splitlines()[0]) if part else ''
            if len(heading)>64:heading=''
            if 'short context' in part[:320].lower():heading=heading+' · 短上下文'
            head=grid[0]
            if head==['Metric','Price','Unit']:
                head=['计费项','价格','单位']
                translate={'Input':'输入','Output':'输出','Cached input':'缓存输入','Quality':'质量','1M tokens':'百万 tokens'}
                grid[1:]=[[translate.get(x,x) for x in r] for r in grid[1:]]
            price.append(table(head,grid[1:],{'Text tokens':'文本','Image tokens':'图像','Audio tokens':'音频'}.get(heading,heading)))
    if not price and api=='omni-moderation-latest' and 'Moderation models are free' in s:
        price=[table(['计费说明'],[['免费']],'内容审核')]
    yield row(mid,100,'OpenAI 模型文档',url[:-3],context_len=ctx,max_output=out,max_input=inp,
        input_types=kinds(find('Input modalities: (.+)',s)),output_types=kinds(find('Output modalities: (.+)',s)),
        availability={'Deprecated':'已弃用','Shut down':'已下线'}.get(status,status),
        api_price=price)

def google(mid,api,url,get):
    s=get(url)
    deprecated='**Deprecated:**' in s[:760]
    if key(api) not in key(s[:2400]):return
    # The streaming endpoint can be the second table even on its own page.
    tables=[t for t in re.findall(r'(?is)<table\b.*?</table>',s) if 'Model code' in t]
    if len(tables)>1:
        match=next((t for t in tables if chr(96)+api+chr(96) in t.split('Supported data types')[0]),None)
        if not match:return
        s=match
    it=find(r'\*\*Inputs?\*\*\s*([^\n*]+)',s)
    ot=find(r'\*\*Outputs?\*\*\s*([^\n*]+)',s)
    inp=find(r'\*\*Input token limit\*\*\s*([\d,]+)',s)
    out=find(r'\*\*Output token limit\*\*\s*([\d,]+)',s)
    if it or inp or out:
        yield row(mid,100,'Google AI Studio',url[:-3],max_input=inp,max_output=out,
            input_types=kinds(it),output_types=kinds(ot),availability='已弃用' if deprecated else None)

def google_price(ms,url,get):
    names=index(ms,10)
    for part in get(url).split('\n## ')[1:]:
        code=find(r'\[.([\w.-]+).\]\(/docs/models/',part[:420])
        if code and code.startswith('lyria-') and '<table>' in part:
            codes=re.findall(r'\[\x60(lyria-[\w.-]+)\x60\]',part[:420])
            grid=next(html_tables(part[part.index('<table>'):]),[])
            for model in codes:
                mid=names.get(key(model))
                for cells in grid[1:]:
                    if not mid or not cells[0].startswith('Lyria ') or 'per song' not in cells[-1]:continue
                    if key(cells[0].split(' (')[0])!=key(model):continue
                    yield row(mid,100,'Google Gemini API 价格',url[:-3],
                        api_price=[table(['模型','单价 美元 / 首'],[[cells[0],cells[-1].split()[0]]],'标准付费档')])
            continue
        codes=re.findall(r'\[\x60([\w.-]+)\x60\]\(/docs/models/',part[:420])
        mids=list(dict.fromkeys(names[key(n)] for n in codes if key(n) in names))
        if not mids or '<table>' not in part:continue
        grid=next(html_tables(part[part.index('<table>'):].split('</table>')[0]+'</table>'),None)
        if not grid or 'Paid' not in grid[0][-1]:continue
        rows=[]
        for r in grid[1:]:
            if len(r)<2 or '$' not in r[-1] or len(r[-1])>220:continue
            if not re.search('input|output|generat|price|per (image|second)',r[0],re.I) or re.search('cach|ground|tool',r[0],re.I):continue
            rows.append([r[0].replace('Input price','输入').replace('Output price','输出').replace('(including thinking tokens)','（含思考）'),r[-1]])
        if rows:
            for mid in mids:
                yield row(mid,100,'Google Gemini API 价格',url[:-3],
                    api_price=[table(['计费项',grid[0][-1].replace('Paid Tier, per 1M tokens in USD','美元 / 百万 tokens')],rows,'标准付费档')])

def claude(ms,url,get):
    names=index(ms,9)
    for grid in md_tables(get(url)):
        if 'Capabilities: Context window' not in grid[0]:continue
        for n,ctx,out,pi,po in grid[1:]:
            mid=names.get(key(n.split(' (')[0]))
            if mid:
                yield row(mid,100,'Claude 模型总览',url[:-3],context_len=tokens(ctx),max_output=tokens(out),
                    api_price=[table(['输入','输出'],[[pi,po]],'基础价 · MTok 为百万 tokens')],
                    input_types='文本、图像',output_types='文本')

def claude_cost(ms,url,get):
    names=index(ms,9)
    groups=defaultdict(list)
    for grid in md_tables(get(url)):
        if 'Base input tokens' not in grid[0]:continue
        for r in grid[1:]:
            name=r[0].split(' (')[0]
            mid=names.get(key(name))
            if mid and len(r)==6:
                condition=find(r'\(for prompts (.+?)\)',r[0])
                cols=['输入','输出','缓存命中','写入 5 分钟','写入 1 小时']
                cells=[r[i].replace(' / MTok','') for i in [1,5,4,2,3]]
                if condition:
                    cols.insert(0,'输入长度')
                    cells.insert(0,condition.replace('up to ','≤ ').replace('over ','> '))
                groups[mid,tuple(cols),'美元 / 百万 tokens'].append(cells)
    yield from prices(groups,'Claude 标准定价',url[:-3],102)

def glm(mid,api,url,get):
    s=get(url)
    def card(field):
        return find(r'\[card\] '+field+r'(?: Tokens)?\s*\n[> ]*\n[> ]+([^\n]+)',s)
    if key(api) not in key(s[:2400]):return
    tabs=re.split(r'\[tab\]\s+',s)
    if any(t.lower().startswith('glm-') for t in tabs[1:]):
        s=next((t for t in tabs[1:] if t and key(t.split()[0])==key(api)),'')
    if card('输入模态') or card('上下文窗口') or card('最大输出') or card('最大输出Tokens'):
        yield row(mid,100,'智谱模型文档',url[:-3],input_types=kinds(card('输入模态')),
          output_types=kinds(card('输出模态')),context_len=tokens(card('上下文窗口')),max_output=tokens(card('最大输出') or card('最大输出Tokens')))

def meta_models(ms,url,get):
    names=index(ms,12)
    for grid in md_tables(get(url)):
        if grid[0][:3]!=['Model ID','Input','Output']:continue
        for r in grid[1:]:
            if len(r)!=len(grid[0]):continue
            for code in r[0].split(','):
                mid=names.get(key(code))
                if not mid:continue
                yield row(mid,100,'Meta Model API 模型列表',url[:-3],
                    context_len=tokens(r[-1]) if grid[0][-1]=='Context window' else None,
                    input_types=kinds(r[1].replace('voice clips','audio')),
                    output_types={'Boxes and masks':'检测框、分割掩码','Audio, with a transcript':'音频、文本'}.get(r[2],kinds(r[2])))

def meta_cost(ms,url,get):
    names=index(ms,12)
    for section in get(url).split('\n### ')[1:]:
        title=section.splitlines()[0].strip()
        if not title.startswith(('Muse ','Segment Anything Model ')):continue
        for match in re.finditer(r'(?m)^(?:\|[^\n]+\|\s*$\n?)+',section):
            grid=next(md_tables(match[0]),None)
            if not grid:continue
            header=grid[0]
            # The sentence immediately introducing the table names the exact
            # endpoints. Ember 1.0 and 1.1 have separate tables under one heading.
            intro=section[:match.start()].strip().splitlines()[-1]
            ids=re.findall(r'\x60(muse-[\w.-]+)\x60',intro)
            if header==['Model','Usage','Price']:
                for code,usage,value in grid[1:]:
                    mid=names.get(key(code))
                    if mid and value.endswith(' per image'):
                        yield row(mid,100,'Meta Model API 定价',url[:-3],
                                  api_price=[table(['单价'],[[value.split()[0]+' / 张']],'美元 / 张')])
                continue
            if header[0]!='Usage':continue
            if 'per 1M tokens' in header[1]:
                values={r[0]:r[1:] for r in grid[1:]}
                if not {'Input','Output','Cached input'}<=values.keys():continue
                columns=['输入','输出','缓存命中']
                costs=[list(r) for r in zip(values['Input'],values['Output'],values['Cached input'])]
                if len(costs)>1:
                    if len(costs)!=2 or 'Up to 200K' not in header[1] or 'Over 200K' not in header[2]:continue
                    columns=['输入长度',*columns]
                    costs=[['≤ 200K',*costs[0]],['> 200K',*costs[1]]]
                tariff=table(columns,costs,'标准模式 · 美元 / 百万 tokens')
            elif header==['Usage','Price']:
                if not ids:
                    code={'Muse Voice Transcribe':'muse-voice-transcribe-1.0',
                          'Muse Realtime Voice':'muse-realtime-voice-1.0',
                          'Segment Anything Model 3.1':'sam-3.1'}.get(title)
                    if not code:continue
                    ids=[code]
                rows=[[item,amount.replace(' per hour',' / 小时').replace(' per minute',' / 分钟')
                       .replace(' per second',' / 秒')] for item,amount in grid[1:]]
                tariff=table(['计费项','单价'],rows,'美元')
            else:continue
            for code in ids:
                mid=names.get(key(code))
                if mid:yield row(mid,100,'Meta Model API 定价',url[:-3],api_price=[tariff])

def minimax_models(ms,url,get):
    names=index(ms,6)
    for grid in html_tables(get(url)):
        if grid[0][:2]!=['模型名称','上下文窗口']:continue
        for r in grid[1:]:
            mid=names.get(key(r[0]))
            if mid and tokens(r[1]):
                yield row(mid,96,'MiniMax 文本生成',url[:-3],context_len=tokens(r[1]))

def minimax_status(ms,url,get):
    names=index(ms,6)
    for grid in md_tables(get(url)):
        if grid[0]!=['模型名称','类型','状态']:continue
        for r in grid[1:]:
            mid=names.get(key(r[0]))
            if mid and len(r)==3:
                yield row(mid,100,'MiniMax 模型列表',url[:-3],availability=r[2])

def china_sheets(v,ms,url,get):
    groups=defaultdict(list)
    names=index(ms,v)
    s=get(url)
    for grid in (html_tables(s.split('### 模型海外')[0]) if v==7 else md_tables(s)):
        h=grid[0]
        if v==6 and minimax_media(grid,names,groups):continue
        if v==11:
            for r in grid[1:]:
                if h==['Model','Cost'] and len(r)==2:
                    mid=names.get(key(r[0]))
                    value=re.fullmatch(r'(\$[\d.]+) / (image|sec)',r[1])
                    if mid and value:
                        unit='张' if value[2]=='image' else '秒'
                        groups[mid,('单价',),'美元 / '+unit].append([value[1]+' / '+unit])
                code=find(r'Speech to Speech \((grok-voice-[\d.]+)\)',r[0])
                mid=names.get(key(code))
                if mid and len(r)==2:
                    yield row(mid,100,SITE[v],url[:-3],input_types='音频、文本',output_types='音频',
                        availability='已弃用' if 'Deprecated' in r[0] else None,
                        api_price=[table(['语音对话'],[[r[1].replace('hr)','hr) · ')]],'美元')])
        if v==11 and 'Context' not in h:continue
        if v==6 and '输入价格' not in ''.join(h):continue
        if v==4 and not re.search('单价|价格',str(h)):continue
        for r in grid[1:]:
            if len(r)!=len(h):continue
            col=1 if v==7 and '推理类型' in h[0] else 0
            code=re.split(r'\s|[（(]',r[col])[0]
            if v==11:
                code={'grok-4.20-0309-reasoning':'grok-4.20',
                      'grok-4.20-multi-agent-0309':'grok-4.20-multi-agent'}.get(code,code)
            mid=names.get(key(code))
            if not mid:continue
            fields={}
            if v==4:
                if '上下文' in h:fields['context_len']=tokens(r[h.index('上下文')])
                if '上下文长度' in h:fields['context_len']=tokens(r[h.index('上下文长度')])
                if '输入模态' in h:fields['input_types']=kinds(r[h.index('输入模态')])
            if v==11:fields['context_len']=tokens(r[1])
            if fields:yield row(mid,91,SITE[v],url[:-3],**fields)
            if v==7 and any('$' in x for x in r):continue
            if v==11:h=['模型与条件','上下文','输入','缓存输入','输出'] if len(h)==5 else h
            caption={4:'智谱开放平台',6:'MiniMax 国内',7:'国内 · 元 / 百万 tokens' if len(r)>2 else '国内',11:'美元 / 百万 tokens'}[v]
            groups[mid,tuple(h),caption].append(r)
    if v==7:
        for line in s.splitlines():
            if '限时免费' not in line:continue
            for code in re.findall(r'\bmimo-v[\w.-]+',line):
                mid=names.get(key(code))
                if mid and '-tts' in code:
                    groups[mid,('计费说明',),'小米 MiMo 语音合成'].append(['限时免费'])
    if v==6:
        for grid in html_tables(s):
            if '输出分辨率' not in grid[0]:continue
            for r in grid[1:]:
                mid=names.get(key(r[0].split()[0]))
                if mid and '¥' in str(r):
                    groups[mid,tuple(grid[0][1:]),'MiniMax 国内'].append(r[1:])
    yield from prices(groups,SITE[v],url[:-3])

def minimax_media(grid,names,groups):
    """The domestic media sheets quote per song, video, image or character, not text tokens."""
    head=grid[0]
    if head[0]=='模型' and '图片输出' in head[-1]:
        for r in grid[1:]:
            mid=names.get(key(r[0].split()[0]))
            if mid and len(r)==len(head):
                groups[mid,tuple(head),'MiniMax 国内 · 图片生成'].append(r)
        return True
    if head[-1] not in ('单价 元/视频','单价 元/张','单价 元/首','单价 元/万字符','单价 元/小时'):return False
    speech=head[:2]==['计费项','模型']
    if not speech and head[0]!='模型':return False
    for r in grid[1:]:
        if len(r)!=len(head) or not re.fullmatch(r'\d+(?:\.\d+)?',r[-1]):continue
        raw=r[1 if speech else 0]
        for code in re.split(r'\s+/\s+|\s+(?=image-)',raw):
            name=code.split('（')[0]
            mid=names.get(key(name))
            if speech and not mid:
                mid=names.get(key(re.sub('-(hd|turbo)$','',name)))
            if not mid:continue
            cols=('模型', '调用方式' if speech else '规格',head[-1])
            groups[mid,cols,'MiniMax 国内'].append([code,r[0] if speech else (r[1] if len(r)>2 else '—'),r[-1]])
    return True

SITE={4:'智谱 API 定价',6:'MiniMax 开放平台',7:'小米 MiMo 定价',11:'Grok 定价'}

def prices(groups,label,url,rank=100):
    docs=defaultdict(list)
    for (mid,h,caption),rows in groups.items():
        data=[list(r) for r in dict.fromkeys(tuple(r) for r in rows)]
        if data:docs[mid].append(table(list(h),data,caption))
    for mid,ts in docs.items():yield row(mid,rank,label,url,api_price=ts)

def kimi(ms,url,get):
    s=get(url)
    names=index(ms,5)
    # Parse the public price cells only. Never execute source markup.
    for match in re.finditer(r'(kimi-k[\w.-]+).{0,5}?((?:,\x60¥[\d.]+ / MTok\x60){3,5})',s):
        mid=names.get(key(match[1]))
        values=re.findall('¥[0-9.]+',match[2])
        if mid and len(values) in (3,5):
            yield row(mid,100,'Kimi 模型定价',url,api_price=[
                table(['输入','输出','缓存命中','缓存写入 5 分钟','缓存写入 1 小时'][:len(values)],[values],'元 / 百万 tokens')],
                context_len='1,048,576' if 'kimi-k3' in match[1] and '1,048,576' in s else
                ('262,144' if 'kimi-k2' in match[1] and '262,144' in s else None))

def deepseek(ms,url,get):
    names=index(ms,1)
    g=next(html_tables(get(url)))
    version=next(r for r in g if '模型版本' in r)[2:]
    for i,n in enumerate(version[1:],1):
        mid=names.get(key(n))
        if not mid:continue
        info=lambda term:next((r[-(len(version)-i)] for r in g if term in r),'')
        rows=[]
        for r in g:
            if any(j in r for j in ('空闲时段','高峰时段')):
                rows.append([r[-len(version)-1],r[-len(version)],r[-(len(version)-i)]])
        yield row(mid,100,'DeepSeek 官方定价',url,context_len=tokens(info('上下文长度')),
              max_output=tokens(info('输出长度').replace('最大','').strip()),
              input_types='文本、图像' if info('图像理解')=='支持' else '文本',output_types='文本',
              api_price=[table(['计费项','时段','价格'],rows,'每百万 tokens')] if rows else None)

def ali_specs(ms,url,get):
    conflicts=defaultdict(set)
    rows=list(_ali_specs(ms,url,get))
    for mid,_,_,_,fields in rows:
        if fields.get('context_len'):conflicts[mid].add(fields['context_len'])
    for mid,p,label,url,fields in rows:
        if len(conflicts[mid])>1:
            fields.pop('context_len',None)
            fields.pop('max_output',None)
        if fields:yield mid,p,label,url,fields

def _ali_specs(ms,url,get):
    names=index(ms,2)
    for g in html_tables(get(url)):
        h=g[0]
        if '模型' not in h[0]:continue
        for r in g[1:]:
            if len(r)!=len(h):continue
            mid=names.get(key(re.split('[ 及（]',r[0])[0]))
            if not mid:continue
            data=dict(zip(h,r))
            out=data.get('最大输出','')
            if len(out)>64:out=''
            fields=dict(context_len=tokens(data.get('上下文')),max_input=tokens(data.get('最大Token数') or data.get('最大 Token 数')),
             max_output=out if re.match(r'\d',out) else None,
             input_types=kinds(data.get('输入')),output_types=kinds(data.get('输出')),
             features='、'.join(k for k in ('思考模式','Function Calling','内置工具','结构化输出') if data.get(k)=='支持'))
            if '最大视频数' in h and '最大图片数' in h and not fields['input_types']:
                if data.get('最大视频数','').isdigit() and data.get('最大图片数','').isdigit():
                    fields.update(input_types='文本、图像、视频',output_types='文本')
            if any(fields.values()):
                yield row(mid,100,'阿里云百炼模型规格',url,**fields)

def ali_cost(ms,url,get):
    names=index(ms,2)
    groups=defaultdict(list)
    dom=html.fromstring(get(url))
    for t in dom.xpath('//table'):
        # Keep scope and local units. Omit free-trial quotas and promotional prose.
        area=next((p.get('id') for p in t.iterancestors() if re.search('北京|全球|国际|海外|新加坡|美国|部署|中国|香港',p.get('id',''))),'')
        grid=next(html_tables(html.tostring(t,encoding='unicode')),None)
        if not grid or not re.search('模型|Model',grid[0][0]):continue
        head=grid[0]
        if len(grid)>2 and grid[1][0]==head[0]:
            head=[a if a==b else a+' '+b for a,b in zip(head,grid[1])]
        cols=[j for j,n in enumerate(head) if j>0 and not re.search('免费|额度|权益|有效期|说明',n)]
        for r in grid[1:]:
            if len(r)!=len(head):continue
            code=find(r'^((?:qwen|wan|qwq|qvq|text-embedding-|happywan)[\w.-]*)',r[0])
            mid=names.get(key(code))
            if not mid:continue
            if any(len(r[j])>118 for j in cols):continue
            vals=[r[j] for j in cols]
            if not re.search(r'元|¥|免费',str(vals)+str(head)):continue
            if not any(re.search(r'\d|免费',x) for x in vals):continue
            labels=tuple(head[j].replace('单次请求的输入Token数','输入长度').replace('单次请求的输入Token范围','输入长度').replace('（每百万Token）',' / 百万 tokens').replace('服务部署范围','区域') for j in cols)
            area=re.sub(r'-\d+$','',area)
            caption='百炼 · '+(code if '区域' in labels else (area or code))
            groups[mid,labels,caption].append(vals)
    yield from prices(groups,'阿里云百炼模型价格',url)

def ark_specs(ms,url,get):
    names=index(ms,3)
    s=get(url)
    # The same ID appears in several task tables. Only the text generation table
    # describes its normal chat limits (the evaluation endpoint can be shorter).
    sections={part.splitlines()[0]:part for part in re.split(r'^## ',s,flags=re.M)[1:] if part.strip()}
    def blocks(section):
        for block in re.split(r'(?=^\|\s*\[doubao-)',section,flags=re.M):
            code=find(r'^\|\s*\[([\w.-]+)\]',block)
            mid=names.get(key(code))
            if mid:yield mid,clean(block.split('\n\n')[0])
    vision={mid for mid,_ in blocks(sections.get('视觉理解能力',''))}
    audio={mid for mid,_ in blocks(sections.get('音频理解能力',''))}
    for mid,block in blocks(sections.get('文本生成能力',s if not sections else '')):
        val=lambda t:find(t+r'[：:]\s*([\d,.]+[KM]?)',block)
        inputs='文本'+('、图像' if mid in vision else '')+('、音频' if mid in audio else '')
        yield row(mid,99,'火山方舟模型列表',url[:-3],input_types=inputs,output_types='文本',
                  availability='即将下线' if '即将下线' in block else None)
        if val('上下文窗口') or val('最大输出'):
            yield row(mid,100,'火山方舟模型列表',url[:-3],context_len=val('上下文窗口'),max_output=val('最大输出'),max_input=val('最大输入'))
    for section in ('视频生成能力','图片生成能力','音频生成能力','3D 生成能力','向量化能力'):
        for mid,block in blocks(sections.get(section,'')):
            if section=='向量化能力':
                yield row(mid,99,'火山方舟模型列表',url[:-3],
                          context_len=find(r'多模态向量化\s*\|\s*(\d+K)',block),
                          input_types=kinds(find(r'支持\s*([^|]+?)输入',block)),output_types='向量')
                continue
            media={'视频生成能力':'视频','图片生成能力':'图像','音频生成能力':'音频','3D 生成能力':'3D 模型'}[section]
            inputs=[]
            if re.search('文生|文本生成|全模态参考',block):inputs.append('文本')
            if re.search('图生|首帧|首尾帧|图片编辑|图文|交互编辑|全模态参考',block):inputs.append('图像')
            if re.search('视频翻配|编辑视频|延长视频|全模态参考',block):inputs.append('视频')
            if re.search('音频分轨|参考音频|全模态参考',block):inputs.append('音频')
            yield row(mid,99,'火山方舟模型列表',url[:-3],input_types='、'.join(inputs),output_types=media)
    for block in s.split('**模型 ID**')[1:]:
        mid=names.get(key(clean(block.split('**输入**')[0])))
        if mid:yield row(mid,100,'火山方舟模型列表',url[:-3],input_types=kinds(find(r'\*\*输入\*\*\s*(.+)',block)),output_types=kinds(find(r'\*\*输出\*\*\s*(.+)',block)))

def ark_cost(ms,url,get):
    names=defaultdict(list)
    for m in ms:
        if m['vendor_id']==3:
            names[key(re.sub(r'-\d{6}$','',m['api_id'] or m['name']))].append(m['id'])
    groups=defaultdict(list)
    body=get(url)
    sections=re.split(r'^### ',body,flags=re.M)
    for mode,g in ((clean(part.splitlines()[0]),grid) for part in sections if part.strip() for grid in md_tables(part)):
        h=g[0]
        if not h[0].startswith('模型'):continue
        targets=[]
        if '条件' in h and len(h) in (7,8):
            head=('输入长度（K）','非音频输入','音频输入','非音频命中','音频命中','输出')
            caption='方舟 · '+mode+' · 元 / 百万 tokens'
        elif '输出视频分辨率' in h and '输入不含视频' in g[1] and '元/M token' in g[2]:
            head=('输出分辨率','输入不含视频','输入包含视频')
            caption='方舟视频模型 · 元 / 百万 tokens'
        elif '元/' in str(h):
            head=tuple(h[1:])
            caption='方舟系列价格'
        else:continue
        for r in g[1:]:
            if len(r)<len(head)+1:continue
            if r[0] and r[0]!='^^':targets=names.get(key(r[0]),[])
            for mid in targets:groups[mid,head,caption].append(r[1:1+len(head)])
    yield from prices(groups,'火山方舟定价',url[:-3],94)


DEVS={8:'openai',9:'anthropic',10:'google',1:'deepseek',2:'alibaba-cn',4:'zhipuai',
      5:'moonshotai-cn',6:'minimax-cn',7:'xiaomi',11:'xai'}

def standard(input_cost,output_cost,cache=None,unit=1,caption='美元 / 百万 tokens'):
    vals=[('输入',input_cost),('输出',output_cost),('缓存命中',cache)]
    cells=[(k,'$'+format(round(v*unit,8),'g')) for k,v in vals if isinstance(v,(int,float)) and v>=0]
    if cells and any(v!='$0' for _,v in cells):
        return [table([k for k,v in cells],[[v for k,v in cells]],caption)]

def modelsdev(ms,url,get):
    data=json.loads(get(url))
    for v,provider in DEVS.items():
        names=index(ms,v)
        for api,m in data[provider]['models'].items():
            mid=names.get(key(api))
            if not mid or (v==1 and 'v4.1-flash' in m.get('canonical_model_id','') and 'v4.1' not in api):continue
            caps=m.get('modalities') or {}
            lim=m.get('limit') or {}
            c=m.get('cost') or {}
            opened=m.get('open_weights')
            price=standard(c.get('input'),c.get('output'),c.get('cache_read'),caption='目录参考 · 美元 / 百万 tokens')
            if 'text' not in caps.get('output',[]):price=None
            yield row(mid,55,'Models.dev · '+provider,'https://models.dev/#'+provider,
                input_types=kinds(str(caps.get('input'))),output_types=kinds(str(caps.get('output'))),
                openness={True:'开放权重',False:'未开放权重'}.get(opened),context_len=tokens(lim.get('context')),
                max_input=tokens(lim.get('input')),max_output=tokens(lim.get('output')),api_price=price,
                features='、'.join(name for k,name in [('reasoning','推理'),('tool_call','工具调用'),('structured_output','结构化输出')] if m.get(k)))

def media_cost(m):
    units={'token':('百万文本 tokens',1e6),'image_token':('百万图像 tokens',1e6),
           'audio_token':('百万音频 tokens',1e6),'second':('秒',1),'image':('张',1),'character':('万字符',1e4)}
    rows=[]
    for k,v in m.items():
        match=re.fullmatch(r'(input|output)_cost_per_(token|image_token|audio_token|character|second|image)(?:_(\d+p))?',k)
        if not match or not isinstance(v,(float,int)) or v<=0:continue
        unit,scale=units[match[2]]
        label=('输入' if match[1]=='input' else '输出')+(' · '+match[3] if match[3] else '')
        rows.append([label,'$'+format(v*scale,'.9g'),unit])
    if rows:return [table(['计费项','价格','单位'],rows,'目录参考 · 美元')]

def litellm(ms,url,get):
    providers={'openai':8,'openai_like':0,'anthropic':9,'gemini':10,'deepseek':1,'dashscope':2,
               'moonshot':5,'minimax':6,'xai':11,'zai':4,'xiaomi_mimo':7,'volcengine':3}
    names={v:index(ms,v) for v in set(providers.values()) if v}
    names[9]['claudeinstant1']='claude-instant'
    for name,m in json.loads(get(url)).items():
        p=m.get('litellm_provider')
        v=providers.get(p)
        if not v:continue
        model=name.removeprefix(p+'/')
        if '/' in model:continue
        # Explicit vendor snapshot aliases for older Anthropic versions.
        if v==9:
            model=re.sub(r'-\d{8}$','',model)
            model=re.sub(r'claude-(\d(?:-\d)?)-(haiku|sonnet|opus)$',r'claude-\2-\1',model)
            if name.endswith('20241022') and model=='claude-sonnet-3-5':model+='-v2'
        if v==1 and model in ('deepseek-chat','deepseek-reasoner','deepseek-flash','deepseek-v4-flash'):continue
        mid=names[v].get(key(model))
        if not mid:continue
        if m.get('mode') in ('image_generation','video_generation','audio_speech','audio_transcription'):
            fee=media_cost(m)
            if fee:yield row(mid,40,'LiteLLM · 媒体价格参考',
                 'https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json',api_price=fee)
            continue
        if m.get('mode') not in ('chat','completion','embedding','responses'):continue
        outputs=tokens(m.get('max_output_tokens')) if m.get('mode')!='embedding' else None
        inprice=m.get('input_cost_per_token')
        outprice=m.get('output_cost_per_token') if m.get('mode')!='embedding' else None
        fee=standard(inprice,outprice,m.get('cache_read_input_token_cost'),1e6,'目录参考 · 美元 / 百万 tokens')
        yield row(mid,40,'LiteLLM · 历史型号参考',
           'https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json',
           max_input=tokens(m.get('max_input_tokens')),max_output=outputs,api_price=fee,
           input_types='文本、图像' if m.get('supports_vision') else None,
           features='、'.join(s for k,s in [('supports_reasoning','推理'),('supports_function_calling','工具调用')] if m.get(k)))

def router(ms,url,get):
    vendors={'openai':8,'anthropic':9,'google':10,'deepseek':1,'qwen':2,'moonshotai':5,
             'minimax':6,'x-ai':11,'z-ai':4,'xiaomi':7,'meta-llama':12,'bytedance':3}
    names={v:index(ms,v) for v in vendors.values()}
    for m in json.loads(get(url))['data']:
        prefix,_,api=m['id'].partition('/')
        if prefix not in vendors or ':' in api:continue
        v=vendors[prefix]
        mid=names[v].get(key(api))
        if not mid or (v==1 and api=='deepseek-v4-flash'):continue
        arch=m.get('architecture') or {}
        cost=m.get('pricing') or {}
        if 'text' not in arch.get('output_modalities',[]):continue
        price=standard(float(cost.get('prompt') or 0),float(cost.get('completion') or 0),None,1e6,'OpenRouter 第三方参考 · 美元 / 百万 tokens')
        yield row(mid,28,'OpenRouter · 第三方托管规格','https://openrouter.ai/'+m['id'],
            context_len=tokens(m.get('context_length')),max_output=tokens(m.get('top_provider',{}).get('max_completion_tokens')),
            input_types=kinds(str(arch.get('input_modalities'))),output_types=kinds(str(arch.get('output_modalities'))),
            api_price=price)

AUTHORS={1:'deepseek-ai',2:'Qwen',3:'ByteDance-Seed',4:'zai-org',5:'moonshotai',6:'MiniMaxAI',
         7:'XiaomiMiMo',8:'openai',10:'google',11:'xai-org',12:'meta-llama'}
ALIASES={
 'gemma2b':'gemma-2b','gemma7b':'gemma-7b','gemma29b':'gemma-2-9b','gemma227b':'gemma-2-27b',
 'gemma31b':'gemma-3-1b-it','gemma34b':'gemma-3-4b-it','gemma312b':'gemma-3-12b-it','gemma327b':'gemma-3-27b-it',
 'llama4scout':'Llama-4-Scout-17B-16E-Instruct','llama4maverick':'Llama-4-Maverick-17B-128E-Instruct',
 'kimik2':'Kimi-K2-Instruct','kimiaudio':'Kimi-Audio-7B-Instruct','kimidev':'Kimi-Dev-72B',
 'kimivl':'Kimi-VL-A3B-Instruct','glm41vthinking':'GLM-4.1V-9B-Thinking','codegeex2':'codegeex2-6b',
 'deepseekocr2':'DeepSeek-OCR-2','deepseekvl7b':'deepseek-vl-7b-chat','deepseekvl13b':'deepseek-vl-1.3b-chat',
 'deepseekcoderv20614':'DeepSeek-Coder-V2-Instruct','deepseekv2lite':'DeepSeek-V2-Lite',
 'janusflow':'JanusFlow-1.3B','grok1':'grok-1','qwen35embedding':'Qwen3.5-Embedding',
 'qwen25vl32b':'Qwen2.5-VL-32B-Instruct','qwen15moea27b':'Qwen1.5-MoE-A2.7B',
 'qwen25omni7b':'Qwen2.5-Omni-7B','mimo':'MiMo-7B-Base','mimovl':'MiMo-VL-7B-RL',
 'mimoaudio':'MiMo-Audio-7B-Instruct','minimaxm1':'MiniMax-M1-80k','gpt2':'gpt2'}
PIPE={'text-generation':('文本','文本'),'image-text-to-text':('文本、图像','文本'),
      'text-to-image':('文本','图像'),'image-to-text':('图像','文本'),'image-to-image':('图像','图像'),
      'text-to-video':('文本','视频'),'text-to-speech':('文本','音频'),
      'automatic-speech-recognition':('音频','文本'),'feature-extraction':('文本','向量')}
def hf(ms,v,org,url,get):
    repos={key(r['id'].split('/')[-1]):r for r in json.loads(get(url)) if r['id'].split('/')[0].lower()==org.lower()}
    for m in ms:
        if m['vendor_id']!=v:continue
        n=key(m['name'])
        r=repos.get(n) or repos.get(key(ALIASES.get(n))) or repos.get(key(m['api_id']))
        if not r:continue
        card=r.get('cardData') or {}
        license_id=card.get('license')
        if isinstance(license_id,list):license_id=', '.join(license_id)
        if license_id=='other':license_id=card.get('license_name')
        if not license_id or license_id=='other':
            license_id='自定义许可，见模型卡' if card.get('license')=='other' else None
        if license_id in ('unknown','none'):license_id=None
        if not re.fullmatch(r'[\w.-]+/[\w.-]+',r['id']):continue
        link='https://huggingface.co/'+r['id']
        inp,out=PIPE.get(r.get('pipeline_tag'),(None,None))
        if n in ('qwenaudio','qwenaudiochat'):inp,out='文本、音频','文本'
        yield row(m['id'],80,'官方模型卡 · '+org,link,openness='开放权重',license=license_id,weights_url=link)
        if inp:yield row(m['id'],25,'模型卡任务标签 · 主要模态',link,input_types=inp,output_types=out)

def config(mid,url,get):
    c=json.loads(get(url))
    lengths=[c.get(k) or {} for k in ('text_config','language_config','llm_config')]+[c]
    size=next((z[k] for z in lengths if isinstance(z,dict) for k in ('max_position_embeddings','seq_length','max_sequence_length','n_positions') if z.get(k)),None)
    if size and isinstance(size,int) and 128<=size<=100000000:
        yield row(mid,65,'官方仓库 · 架构配置',url.replace('/raw/','/blob/'),position_limit=f'{size:,}')

URLS={
  "metam":"https://dev.meta.ai/docs/models.md",
  "metap":"https://dev.meta.ai/docs/pricing-rate-limits.md",
  "minitext":"https://platform.minimax.cn/docs/guides/text-generation.md",
  "minimodels":"https://platform.minimax.cn/docs/faq/models.md",
  "hfuByteDance-Seed":"https://huggingface.co/api/models?author=ByteDance-Seed&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "mmom":"https://mimo.mi.com/docs/zh-CN/quick-start/summary/model.md",
  "alira":"https://help.aliyun.com/zh/model-studio/newly-released-models.md",
  "devdata": "https://models.dev/api.json",
  "ortr": "https://openrouter.ai/api/v1/models",
  "llmcost": "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json",
  "oaindex": "https://developers.openai.com/api/docs/models.md",
  "aliprice": "https://help.aliyun.com/zh/model-studio/model-pricing",
  "dsprice": "https://api-docs.deepseek.com/zh-cn/quick_start/pricing",
  "clprice": "https://platform.claude.com/docs/en/about-claude/pricing.md",
  "clmodels": "https://platform.claude.com/docs/en/about-claude/models/overview.md",
  "miniprice": "https://platform.minimax.cn/docs/guides/pricing-paygo.md",
  "arklist": "https://ark.volcengine.com/region:cn-beijing/docs/model-list.md",
  "arkmd": "https://ark.volcengine.com/region:cn-beijing/docs/model-pricing.md",
  "aimd": "https://aistudio.google.com/docs/models.md",
  "aipricemd": "https://aistudio.google.com/docs/pricing.md",
  "glmx": "https://docs.bigmodel.cn/llms.txt",
  "xpm": "https://docs.grok.com/developers/models.md",
  "atext-generation-model": "https://help.aliyun.com/zh/model-studio/text-generation-model",
  "aembedding-rerank-model": "https://help.aliyun.com/zh/model-studio/embedding-rerank-model",
  "aomni": "https://help.aliyun.com/zh/model-studio/omni",
  "hfudeepseek-ai": "https://huggingface.co/api/models?author=deepseek-ai&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfuQwen": "https://huggingface.co/api/models?author=Qwen&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfuzai-org": "https://huggingface.co/api/models?author=zai-org&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfumoonshotai": "https://huggingface.co/api/models?author=moonshotai&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfuMiniMaxAI": "https://huggingface.co/api/models?author=MiniMaxAI&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfumeta-llama": "https://huggingface.co/api/models?author=meta-llama&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfuXiaomiMiMo": "https://huggingface.co/api/models?author=XiaomiMiMo&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfugoogle": "https://huggingface.co/api/models?author=google&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfuopenai": "https://huggingface.co/api/models?author=openai&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "hfuxai-org": "https://huggingface.co/api/models?author=xai-org&limit=1000&expand[]=cardData&expand[]=config&expand[]=pipeline_tag&expand[]=tags",
  "mimd": "https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go.md",
  "glmpr": "https://docs.bigmodel.cn/cn/guide/start/pricing.md",
  "kmd": "https://platform.kimi.com/docs/pricing/chat"
}

def mimo(ms,url,get):
    names=index(ms,7)
    for grid in html_tables(get(url)):
        for r in grid[1:]:
            for code in r[0].split():
                mid=names.get(key(code))
                if mid and len(r)>2 and '上下文窗口' in r[2]:
                    yield row(mid,100,'小米 MiMo 模型列表',url[:-3],
                        context_len=find(r'上下文窗口：([0-9KM]+)',r[2]),
                        max_output=find(r'最大输出：([0-9KM]+)',r[2]),features=r[1].replace(' ','、'))

def ali_news(ms,url,get):
    names=index(ms,2)
    for section in get(url).split('#### ')[1:]:
        code=section.splitlines()[0].strip()
        mid=names.get(key(code))
        if not mid:continue
        # These are the publisher's task labels. More specific I/O tables win.
        tags='、'.join(re.findall(r'update-tag">([^<]+)<',section.split('<hr')[0][:700]))
        hints=None
        if '文本向量' in tags:hints=('文本','向量')
        elif '语音识别' in tags:hints=('音频','文本')
        elif '语音合成' in tags and 'voice-' not in code:hints=('文本','音频')
        elif '图片生成' in tags:
            if 'edit' in code or '-i2i' in code:hints=('文本、图像','图像')
            elif 'image' in code or '-t2i' in code:hints=('文本','图像')
        elif '视频生成' in tags:
            if '-t2v' in code:hints=('文本','视频')
            elif '-i2v' in code or '-kf2v' in code:hints=('文本、图像','视频')
        elif '视觉理解' in tags and not re.search('embedding|rerank|image',code):
            hints=('文本、图像','文本')
        elif '文本生成' in tags and 'omni' not in code:hints=('文本','文本')
        if hints:
            yield row(mid,25,'百炼上架公告 · 主要模态',url[:-3],input_types=hints[0],output_types=hints[1])
        text=' '.join(html.fromstring(section.split('<hr')[0][:700]).text_content().split()) if '<p>' in section[:700] else ''
        length=find(r'(?:支持|具备|扩展至|长达|提供)\s*([0-9,.]+[KM])\s*(?:tokens?)?\s*(?:上下文|长上下文)',text)
        out=find(r'最大输出(?:长度)?(?:为|支持|提升至|达到)?\s*([0-9,.]+[KM])',text)
        length=length or find(r'上下文长度为\s*([0-9,]+)\s*Token',text)
        it=kinds(find(r'([文本音频图片像视、和及]+)输入',text))
        ot=kinds(find(r'([文本音频图片像视、和及]+)输出',text))
        if length or out or it or ot:
            yield row(mid,74,'百炼更新公告',url[:-3],context_len=length,max_output=out,input_types=it,output_types=ot)

def jobs(cat):
    from pathlib import Path
    ms=cat['models']
    jobs={'catalog':lambda get:listed(cat)}
    sites={'mmom':mimo,'alira':ali_news,'clmodels':claude,'clprice':claude_cost,'aipricemd':google_price,'kmd':kimi,'dsprice':deepseek,
           'minitext':minimax_models,'minimodels':minimax_status,'metam':meta_models,'metap':meta_cost,
           'atext-generation-model':ali_specs,'aomni':ali_specs,'aembedding-rerank-model':ali_specs,
           'aliprice':ali_cost,'arklist':ark_specs,'arkmd':ark_cost,
           'devdata':modelsdev,'llmcost':litellm,'ortr':router}
    for name,v in [('glmpr',4),('miniprice',6),('mimd',7),('xpm',11)]:
        sites[name]=partial(china_sheets,v)
    for name,fn in sites.items():
        candidates=ms
        if name in ('glmpr','miniprice','arkmd'):
            # A newly published model takes precedence over its undated entry.
            known={(m['vendor_id'],key(m['api_id'] or m['name'])) for m in ms}
            candidates=ms+[p for p in cat.get('pending',[]) if (p['vendor_id'],key(p['api_id'])) not in known]
        jobs[name]=partial(fn,candidates,URLS[name])
    for v,org in AUTHORS.items():
        jobs['hf:'+org]=partial(hf,ms,v,org,URLS['hfu'+org])
    manifest=json.loads(Path(__file__).with_name('spec_pages.json').read_text(encoding='utf8'))
    for m in ms:
        mid=m['id']
        v=m['vendor_id']
        spec=manifest.get(mid,{})
        if spec.get('config'):
            jobs['config:'+mid]=partial(config,mid,spec['config'])
        if v not in (4,8,10):continue
        api=spec.get('code') or m['api_id']
        if not api and v==4 and m['name'].startswith('GLM-'):api=m['name'].replace(' ','-').lower()
        if not api or not re.fullmatch(r'[a-zA-Z0-9.-]+',api):continue
        if spec.get('page'):
            jobs['page:'+mid]=partial({4:glm,8:openai,10:google}[v],mid,api,spec['page'])
        elif mid not in manifest:
            jobs['page:'+mid]=partial(discover,mid,v,api)
    return jobs

def discover(mid,v,api,get):
    name,fn,base={4:('glmx',glm,'https://docs.bigmodel.cn'),8:('oaindex',openai,'https://developers.openai.com'),
        10:('aimd',google,'https://aistudio.google.com')}[v]
    pattern=r'\]\(((?:https://docs.bigmodel.cn)?/[^) \n]*/'+re.escape(api)+r'(?:\.md)?)\)'
    path=find(pattern,get(URLS[name]))
    if path:
        url=path if path.startswith(base+'/') else base+path
        yield from fn(mid,api,url.removesuffix('.md')+'.md',get)
