"""Extract releases from dated first-party posts. Never date a release by its ID."""
import calendar
import re
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta, date
from email.utils import parsedate_to_datetime
from urllib.parse import urljoin
from lxml import html, etree

CN = timezone(timedelta(hours=8))
def today():
    return datetime.now(CN).date()

def text(node):
    return ' '.join(node.text_content().replace('\u200b','').split())

def clean(s):
    s = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', s)
    return ' '.join(s.replace('‑','-').replace('**','').replace('\u200b','').strip(' *>\n').split())

def en_date(s, month_ok=False):
    s = re.sub(r'(\d+)(st|nd|rd|th)\b',r'\1',s)
    m = re.search(r'(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(?:(\d{1,2}),?\s+)?(20\d{2})\b',s)
    if m and (m[2] or month_ok):
        return f'{m[3]}-{list(calendar.month_abbr).index(m[1]):02d}' + (f'-{int(m[2]):02d}' if m[2] else '')
    return ''

def classify(name, context=''):
    s=name.lower()
    if re.search(r'kf2v|s2v|vace|video|veo\b|sora|seedance|hailuo|genie|t2v|i2v|r2v|v2v|wan.*animate|gemini omni',s):return '视频'
    if re.search(r'image|imagen|seedream|seededit|dall|t2i|i2i',s):return '图像'
    if re.search(r'live\b|tts|asr|audio|voice|music|speech|whisper|transcri|realtime|lyria|s2s|语音|录音文件|声音复刻',s):return '音频'
    if 'embedding' in s:return '语言'
    if re.search(r'vision|llava|(?:-|\b)vl|ocr|omni|glm-\d(?:\.\d+)?v|gpt-4o|qvq|gemini|gemma 3|llama 4',s):return '多模态'
    if re.search('视频生成|视频编辑|文生视频',context):return '视频'
    if re.search('图像生成|图片生成|图像编辑',context):return '图像'
    if re.search('音频生成|语音合成|语音识别',context):return '音频'
    if re.search('视觉理解|图文理解|多模态|视觉推理|图片输入|图像输入',context):return '多模态'
    return '语言'

def brief(s):
    s=re.split(r'调用指南|调用方式|查看详情|了解更多|详见|https?://|【|请参考',clean(s))[0].strip()
    s=re.sub(r'^(?:新发布|模型发布|全新发布)[：: ]*','',s)
    s=re.split(r'(?<=[。！？])',s)[0]
    if not 8<=len(s)<=108 or re.search(r'[<>]|SOTA|世界第一|最智能|最强|全球第一|目前最|业界最|业界领先',s):return ''
    return s.rstrip('。；，')+'。'

@dataclass(frozen=True)
class Entry:
    name: str
    day: str
    kind: str='模型发布'
    category: str=''
    api: str=''
    summary: str=''
    url: str=''
    channel: str=''
    title: str=''
    is_api: bool=False

def deepseek(raw):
    day=''
    for n in html.fromstring(raw).xpath('//h2|//h3'):
        title=text(n)
        if n.tag=='h2':
            found=re.search(r'20\d\d-\d\d-\d\d',title)
            day=found[0] if found else ''
            continue
        m=re.match(r'(DeepSeek-[A-Za-z0-9.-]+)(?:\s|$)',title)
        if day and title.lower().startswith('deepseek-') and not m and n.getnext() is not None:
            body=title+' '+text(n.getnext())
            ver=re.search(r'升级为\s*(DeepSeek[- ][A-Za-z0-9.-]+)',body)
            if ver:
                yield Entry(ver[1].replace(' ','-').rstrip('.'),day,'版本更新',is_api=True)
        if not day or not m or m[1]=='DeepSeek-V4':continue
        name=m[1]
        kind='正式版' if day=='2026-08-13' else '正式版公测' if day=='2026-07-31' else '版本更新' if '更新' in title else '公开预览' if 'Exp' in name else '模型发布'
        nxt=n.getnext()
        body=text(nxt) if nxt is not None else ''
        yield Entry(name,day,kind,classify(name,body[:100]),summary=brief(body),is_api='API' in body)

def zhipu(raw):
    for d,b in re.findall(r'\*\*(20\d\d-\d\d-\d\d)\*\*\s+(.+?)(?=\n\*\*20\d\d-|\Z)',raw,re.S):
        h=clean(b.splitlines()[0])
        match=re.match(r'((?:GLM|CogVideoX|CogView|CodeGeeX|ChatGLM)[-0-9][A-Za-z0-9.\-]*)\s*(.*)',h,re.I)
        if not match or not re.search('上线|发布|开放',h) or re.search('下线|即将',h):continue
        api='API' in h
        intro=next((brief(line) for line in b.splitlines()[1:] if line.startswith('* ') and brief(line)), '')
        yield Entry(match[1],d,'API 上线' if api else '正式发布',classify(match[1],h),summary=intro,is_api=api)

def minimax(raw):
    for y,m,d,block in re.findall(r'^##\s+(20\d\d) 年 (\d+) 月(?: (\d+) 日)?(.*?)(?=^## |\Z)',raw,re.M|re.S):
        day=f'{y}-{int(m):02d}'+(f'-{int(d):02d}' if d else '')
        for name,detail in re.findall(r'\[card\] \[([^]]+)\]\([^)]+\)(.*?)(?=\[card\]|\Z)',block,re.S):
            for model in re.split(r' / ',name):
                model=re.sub(r'^MiniMax-(Speech|Music)',r'\1',model.strip())
                if not re.match(r'(?:MiniMax|Music|Speech|Image|Video|Hailuo|T2A|I2V|T2V)',model):continue
                if 'Internal' in model:continue
                model=model.replace('（Beta)',' Beta')
                yield Entry(model,day,category=classify(model,detail[:160]),summary=brief(detail))

def kimi(raw):
    for link in html.fromstring(raw).xpath('//a[starts-with(@href,"/news/")]'):
        s=text(link.getparent())
        title=re.match(r'(Kimi\s+K\d+(?:\.\d+)?(?:\s+(?:Flash|Pro|Code|Thinking|Turbo|Lite|Plus|Max))?)(?:\s*[：:，]|正式发布)',s,re.I)
        day=re.search(r'20\d\d-\d\d-\d\d',s)
        if title and day and re.match(r'/news/kimi-k[\d-]+',link.get('href')):
            yield Entry(title[1],day[0],category=classify(title[1],s.replace('图片和视频输入','多模态')),summary=brief(s[len(title[1]):].split('正式发布：')[-1].rstrip(day[0])),url=urljoin('https://www.kimi.com/',link.get('href')),title=title[1]+' 发布公告')

def kimi_api(raw):
    for year,m,block in re.findall(r'\*\*(20\d\d)年(\d+)月\*\*(.*?)(?=\*\*20\d\d年|\Z)',raw,re.S):
        month=f'{year}-{int(m):02d}'
        for line in block.splitlines():
            match=re.match(r'^(?:### [^A-Za-z]*|\* )?(Kimi K\d+(?:\.\d+)?(?: (?:Flash|Pro|Code|Thinking|Think|Turbo|Lite|Plus))?)\s*(?:正式|模型|现已)?(?:上线|发布)',line,re.I)
            if match:
                yield Entry(match[1],month,'API 上线',classify(match[1],line),is_api=True)

def qname(key):
    parts=key.split('-')
    return '-'.join(x.upper() if re.fullmatch(r'(?:a?\d+(?:\.\d+)?[bt]|vl|ocr|tts|asr|mt|omni3d|qvq|qwq|qv[ql]|t2v|i2v|r2v|i2i|t2i)',x,re.I) else x.capitalize() for x in parts)

def qwen(raw):
    rows={}
    day=''
    for n in html.fromstring(raw).xpath('//h3|//h4'):
        line=text(n)
        if n.tag=='h3':
            day=line if re.fullmatch(r'20\d\d-\d\d-\d\d',line) else ''
            continue
        key=line.lower()
        if not day or not re.fullmatch(r'(?:qwen|qwq|qvq|wan\d|text-embedding-|happywan)[a-z0-9.-]*',key):continue
        key=re.sub(r'-(?:us|intl|cn|eu|sg)$','',key)
        if re.search(r'(?:-latest|-\d{4,8})$',key):continue
        if key in rows and day>=rows[key].day:continue
        parts=[]
        for x in n.itersiblings():
            if x.tag in ('h3','h4','hr'):break
            if x.tag in ('div','p'):parts.append(text(x))
            if len(parts)>=4:break
        desc=next((brief(s) for s in parts if len(s)>20 and not s.startswith('服务部署范围') and brief(s)),'')
        category='视频' if key.startswith('happywan') else classify(key,' '.join(parts)[:78])
        rows[key]=Entry(qname(key),day,'平台上线',category,key,desc,is_api=True)
    yield from rows.values()

def qwen_repo(raw):
    for d,l in re.findall(r'^- (20\d\d-\d\d-\d\d): (.+)$',raw,re.M):
        if not re.search('Hugging Face|release|ModelScope',l):continue
        names=re.findall(r'\bQwen\d+(?:\.\d+)?(?:-[\w.]+)*?-\d+(?:\.\d+)?[BT](?:-A\d+[BT])?(?:-Instruct)?\b',l)
        if 'Qwen3.5.' in l and '397B-A17B' in l:names.append('Qwen3.5-397B-A17B')
        for name in names:
            yield Entry(name,d,'开放权重',classify(name,'多模态' if 'Qwen3.' in name else ''))

def ark(raw):
    current=''
    records={}
    for node in html.fromstring(raw).xpath('//span[starts-with(text(),"20") and not(ancestor::table)]|//tr'):
        if node.tag=='span':
            val=text(node)
            if re.fullmatch(r'20\d{4}(?:\d\d)?',val):
                current=val[:4]+'-'+val[4:6]+(('-'+val[6:]) if len(val)==8 else '')
            continue
        cols=[text(td) for td in node.xpath('./td')]
        if len(cols)<5 or not current or '字节跳动' not in cols[0]:continue
        key=cols[1].lower()
        if not re.fullmatch(r'(?:doubao|seed|skylark)[a-z0-9_.-]+',key):continue
        ver=cols[4] if current.startswith('2024') else cols[3]
        if not re.search('新发布|首次|新版本|版本更新|^更新$',ver):continue
        base=re.sub(r'-\d{6}$','',key)
        if key in records and current>=records[key].day:continue
        name=base.removeprefix('doubao-') if base.startswith('doubao-seed') else base
        name=re.sub(r'(?<!\d)(\d+)-(\d+)(?=-|$)',r'\1.\2',name)
        name=' '.join(x.upper() if re.fullmatch(r'\d+k|i2v|t2v|i2i',x) else x.capitalize() for x in name.split('-'))
        name=name.replace('Seed3d','Seed3D').replace('Seededit','SeedEdit')
        desc=brief(cols[-1]) if len(cols)>4 else ''
        kind='邀测' if '邀测' in ver else '版本更新' if '更新' in ver else '平台上线'
        records[key]=Entry(name,current,kind,classify(name,cols[2]),key,desc,is_api='邀测' not in ver)
    # Preserve existing family names for the initial release. Later dated IDs
    # have their own limits and must not overwrite the original API snapshot.
    seen=set()
    for code,e in sorted(records.items(),key=lambda item:(item[1].kind=='版本更新',item[1].day,item[0])):
        if e.name in seen and re.search(r'-\d{6}$',code):
            e=Entry(e.name+' · '+code[-6:],e.day,e.kind,e.category,code,e.summary,is_api=e.is_api)
        else:seen.add(e.name)
        yield e

def meta(raw):
    for a in html.fromstring(raw).xpath('//a[contains(@href,"/blog/")]'):
        h=text(a)
        match=re.match(r'(?:Introducing|Announcing|Meet|Releasing)\s+(.+)',h,re.I)
        if not match:continue
        day=en_date(text(a.getparent().getparent()).split(h,1)[-1][:28])
        if not day:continue
        for name in re.split(' and |, ',match[1].split(':')[0]):
            name=name.removeprefix('Meta ')
            if re.fullmatch(r'(?:Muse|Llama|SAM|DINO|Code Llama|Segment Anything|Movie Gen|Seamless|AudioCraft|MusicGen)[A-Za-z0-9 .-]{0,38}',name):
                yield Entry(name,day,category=classify(name,'多模态'),url=urljoin('https://ai.meta.com/',a.get('href')),title=h)

def grok(raw):
    year=today().year
    for n in html.fromstring(raw).xpath('//h2|//h3'):
        h=text(n)
        if n.tag=='h2':
            m=re.search(r'20\d\d',h)
            year=int(m[0]) if m else today().year
            continue
        if re.search(r'deprecat|retire|dropped|price|in the EU|end of life',h,re.I):continue
        m=re.match(r'(Grok (?:Voice (?:Transcribe )?|Build )?\d+(?:\.\d+)?(?: Fast| Mini| Pro)?)(?:\s+(?:is |models |and |available)|$)',h)
        if not m:continue
        prev=n.getparent().getparent().getprevious()
        if prev is None:continue
        d=en_date(text(prev)+', '+str(year))
        if d:yield Entry(m[1],d,'API 上线',is_api=True)
        if d and 'multi-agent' in h:yield Entry(m[1]+' Multi-Agent',d,'API 上线',is_api=True)

def anthropic(raw):
    for block in re.split(r'^### ',raw,flags=re.M)[1:]:
        day=en_date(block.splitlines()[0])
        if not day:continue
        for line in block.splitlines()[1:]:
            item=clean(line)
            if not re.match(r"(?i)(?:we[’'](?:ve|re) |we )?(?:launch(?:ed|ing)|introduc(?:ed|ing)|releas(?:ed|ing))\s+(?:the )?Claude\b",item):continue
            first=re.split(r'\.\s|, (?:the |our |a |an |which )',item)[0]
            for mt in re.finditer(r'(Claude (?:Opus|Sonnet|Haiku|Fable|Mythos) \d+(?:\.\d+)?(?: Preview)?)\b(?: \(.(claude-[a-z0-9-]+).)?',first):
                yield Entry(mt[1],day,'API 上线','多模态',api=mt[2] or '',is_api=True)

def official_label(key):
    key=key.lower()
    if re.match(r'gpt-\d',key):
        return 'GPT-'+key[4:].replace('-',' ').replace('codex','Codex').title().replace(' Mini',' mini').replace(' Nano',' nano').replace('4O','4o')
    if key.startswith('gpt-'):
        return 'GPT-'+key[4:].title().replace('-', ' ')
    if re.match('o[134]',key):return key
    return key.replace('-',' ').title().replace(' Tts',' TTS').replace(' Api',' API')

def openai(raw):
    for sec in re.split(r'^### ',raw,flags=re.M)[1:]:
        m=re.search('20[0-9]{2}',sec.splitlines()[0])
        if not m:continue
        for b in re.split(r'^#### ',sec,flags=re.M)[1:]:
            parts=b.strip().split('\n\n',2)
            if len(parts)!=3:continue
            day=en_date(parts[0]+', '+m[0])
            intro=clean(parts[2]).replace(chr(96),'')
            if not day or not re.match(r"(?i)(?:(?:we[’'](?:ve|re) |we )?(?:released|introducing|launched|added) (?:the (?:new )?)?(?:GPT|o[134]|Sora|Whisper|DALL|text-embedding)|(?:GPT|o[134]|Sora|Whisper).{0,55} (?:is |are )?(?:now |generally )*available (?:in|on|via) (?:the )?(?:API|Responses|Chat Completions))",intro):continue
            for key in re.findall(r'Model: ([A-Za-z0-9.-]+)',parts[1]):
                key=key.lower()
                if not re.match(r'^(gpt-|o[134]|sora|whisper|dall|text-embedding)',key) or re.search(r'-latest|healthcare|-\d{4}-\d\d-\d\d',key):continue
                if key.replace('-','') not in re.sub(r'[- ]','',intro[:370].lower()):continue
                yield Entry(official_label(key),day,'API 上线',api=key,is_api=True)

def openai_news(raw):
    doc=etree.fromstring(raw.encode(),etree.XMLParser(resolve_entities=False,no_network=True))
    for item in doc.xpath('//item'):
        title=clean(item.findtext('title',''))
        link=item.findtext('link','')
        if not link.startswith('https://openai.com/index/'):continue
        m=re.fullmatch(r'(?:Introducing |Hello )?(GPT-\d+(?:\.\d+)?(?:o|[ -](?:Codex(?:-Spark|-Max)?|Astra|Terra|Sol|Luna|Instant|Pro|mini|nano|Cyber))?|Sora \d+|Whisper)(?:[:：].+| in the API| is here)?',title,re.I)
        if not m or m[1]=='GPT-2' or 'new-era-of' in link:continue
        day=parsedate_to_datetime(item.findtext('pubDate')).date().isoformat()
        yield Entry(m[1],day,'官方发布',url=link,title=title)

def google(raw):
    if '<html' in raw[:500]:
        raw=html.fromstring(raw).xpath('//pre')[0].text_content()
    for section in re.split('^## ',raw,flags=re.M)[1:]:
        day=en_date(section.splitlines()[0])
        if not day:continue
        for item in re.split(r'^\*\s+',section,flags=re.M)[1:]:
            s=clean(item)
            if not re.match(r'(?i)(?:released|launched|introducing|announced|(?:Gemini|Veo|Imagen|Lyria|Gemma|Genie).{1,82}(?:generally available|released|preview\*?:))',s):continue
            if re.search(r'deprecat|shut down|file search|support for|pricing|increased|extension|example|dashboard|[Gg]rounding|features? for',s[:80],re.I):continue
            keys=re.findall(chr(96)+r'((?:gemini-|veo-|imagen-|lyria-|gemma-|genie-)[a-zA-Z0-9.\-]+)'+chr(96),s[:260])
            for key in dict.fromkeys(keys[:1]):
                if key=='gemini-api' or (key=='gemini-2.0-flash' and day=='2025-08-18'):continue
                if key.endswith('-latest') or any(w in key for w in ['agent','-tools','-batch']):continue
                pref=s.split(chr(96)+key)[0].rstrip(' (')
                name=official_label(key)
                nm=re.search(r'((?:Gemini|Veo|Imagen|Lyria|Gemma|Genie) [A-Za-z0-9 .-]{1,46})$',pref)
                if nm and len(keys)==1 and not re.search(r' (?:is |model|on |for |with |API |and )',nm[0]):name=nm[1]
                if key in ('gemini-4-neon','gemini-4-hydrogen','gemini-4-carbon'):name='Gemini '+key.split('-')[-1].title()
                yield Entry(name,day,'API 上线',classify(name+' '+key),key,is_api=True)

def kimi_research(raw):
    for link in html.fromstring(raw).xpath('//a[starts-with(@href,"/en/blog/kimi-")]'):
        label=text(link.getparent())
        m=re.fullmatch(r'(Kimi\s*(?:K\d+(?:\.\d+)?|Linear|Audio|VL)(?: (?:Thinking|Flash|Pro|Code|Turbo|Lite))?)\s*(20\d\d-\d\d-\d\d)',label)
        if m and m[1]!='Kimi K3':
            yield Entry(m[1],m[2],'技术发布',url=urljoin('https://www.kimi.com/',link.get('href')),title=m[1]+' 技术博客')

def mimo_api(raw):
    doc=html.fromstring(raw)
    dates=re.split(r'(20\d\d-\d\d-\d\d)\s+(?=mimo-v)',text(doc.xpath('//body')[0]),flags=re.I)
    for day,b in zip(dates[1::2], dates[2::2]):
        m=re.match(r'(mimo-v[\w.-]+)\s*(系列)?发布',b,re.I)
        if not m: continue
        keys=re.findall(r'(mimo-v[\w.-]+)\s*[:：]',b,re.I) if m[2] else []
        for key in keys or [m[1]]:
            name='MiMo-'+'-'.join(x.upper() if x.lower() in ('tts','asr') else x.title().replace('Ultraspeed','UltraSpeed') for x in key.split('-')[1:])
            cat=classify(name,b[:200].replace('全模态','多模态'))
            yield Entry(name,day,'API 上线',cat,key.lower(),is_api=True)

def mimo(raw, get):
    # The blog index renders titles as divs. Follow first-party permalinks only.
    names=set()
    for n in html.fromstring(raw).xpath('//*[not(*) and contains(text(),"MiMo-")]'):
        m=re.fullmatch(r'(?:Introducing |Xiaomi )?(MiMo-V\d+(?:\.\d+)?(?:-[a-zA-Z0-9]+)*)(?: [Ss]eries)?',text(n))
        if m:names.add(m[1])
    if not names:raise ValueError('MiMo 首页未发现型号')
    for name in sorted(names):
        key=name.lower().replace('.','-').removesuffix('-series')
        url='https://mimo.xiaomi.com/'+key
        try:
            page=html.fromstring(get(url))
        except Exception:
            if key.startswith('mimo-v') and key not in ('mimo-v2-5','mimo-v2-pro'):continue
            raise
        for n in page.xpath('//script|//style|//footer'): n.drop_tree()
        s=text(page)
        day=en_date(s[:155],True)
        if not day or 'mimo' not in s[:130].lower():continue
        kind='开放权重' if re.search('open-sourcing|open-source',s[:310],re.I) else '模型发布'
        yield Entry(name.removesuffix('-Series'),day,kind,classify(name,s[:120]),url=url,title=name)
