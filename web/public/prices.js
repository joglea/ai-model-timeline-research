'use strict';

// Extract comparable first-tier amounts only. Ambiguous quotes stay available in full.
function listRates(tables){
  const first=tables?.[0], rates={input:null,output:null,service:null,cached:null};
  if(!first?.rows?.length)return rates;
  const {head,rows,caption=''}=first;
  function cacheKind(label){
    if(/未命中|未缓存|uncached|cache miss/i.test(label))return '';
    if(/写入|存储|储存|创建|write|storage|creation/i.test(label))return 'skip';
    if(/缓存命中|命中缓存|缓存读取|读取缓存|缓存输入|非音频命中|cached input|cache[_ -]?(read|hit)/i.test(label))return 'cached';
    return /缓存|命中|cache/i.test(label)?'skip':'';
  }
  function add(side,label,raw,unit='',scope=''){
    if(!side||side==='skip'||rates[side]||raw==null||raw==='')return;
    const value=String(raw).trim();
    if(/免费体验|折|限时|原价|starting |through |until |新用户/i.test(value))return;
    const base=value==='免费'?'0':value
      .replace(/^(\$[\d.]+) or ~?\$[\d.]+\/min\*?\s*\([^)]*\)$/i,'$1')
      .replace(/^(\$[\d.]+), prompts <=? [\d.]+k? tokens .+$/i,'$1')
      .replace(/^文本输入[：:]\s*([\d.]+)\s*元\s*图片输入[：:]\s*\1\s*元$/,'$1元');
    const m=base.match(/^(?:(?:文本输入|输入图像|输入|P\s*≤\s*[\d.]+M)[：:]\s*)?([$¥￥]?)\s*(\d+(?:\.\d+)?(?:e-\d+)?)\s*(元)?(?:$|(?=[/（(\s]))/);
    if(!m)return;
    const context=[label,unit,caption].join(' ');
    const usd=m[1]==='$'||/美元|\bUSD\b/i.test(context);
    const cny=!!m[3]||/[¥￥]/.test(m[1])||/(?:^|[^美])元\s*\//.test(context);
    if(usd===cny)return;
    const tail=base.slice(m[0].length).trim();
    // Separate units written directly with a price from explanatory equivalents.
    const explicit=tail.match(/^(?:\/|per\s+)\s*(百万\s*tokens?|1M tokens?|张|秒|分钟|万字符|小时|次|minute|min\b|second|image)/i);
    const basis=explicit?.[1]||unit||context;
    const kind=/百万(?:文本|音频|图像)?\s*tokens?|(?:^|\W)1?M\s+tokens?|MTok/i.test(basis)?'token':
      /张|\bimage\b/i.test(basis)?'image':/秒|\bsecond\b/i.test(basis)?'second':
      /分钟|\bmin(?:ute)?\b/i.test(basis)?'minute':/万字符/.test(basis)?'chars':
      /小时/.test(basis)?'hour':/元\s*\/次|^次$/.test(basis)?'call':/每个音色/.test(basis)?'voice':
      /元\s*\/\s*首/.test(basis)?'song':/元\s*\/\s*视频/.test(basis)?'video':null;
    if(!kind||(side==='cached'&&kind!=='token'))return;
    if(!explicit && tail && !/^[（(]/.test(tail))return;
    if((base.match(/\$/g)||[]).length>1 && !/^\s*\(text\b/i.test(tail)&&!explicit)return;
    const amount=Number(m[2]);
    if(!Number.isFinite(amount))return;
    const code=(usd?'USD':'CNY')+'-'+kind;
    const tier=value.match(/prompts?\s*[<>≤≥]=?\s*[\d,.]+[KM]?/i)?.[0]||'';
    const terms=[label,scope,unit,tier].join('|').toLowerCase().replace(/\s+/g,'');
    rates[side]={amount,code,terms,description:[caption,scope,label,value,unit].filter(Boolean).join(' · ')};
  }
  if(head[0]==='计费项'){
    const split=head[1]==='时段';
    for(const r of rows){
      if(split&&r[1]!==rows[0][1])continue;
      const side=/输入|\binput\b/i.test(r[0])||(/^Embeddings$/i.test(caption)&&r[0]==='Cost')?'input':
        /输出|\boutput\b/i.test(r[0])?'output':'service';
      add(cacheKind(r[0])||side,r[0],r[split?2:1],split?'':r[2]||head[1],split?r[1]:'');
    }
  }else{
    const r=rows[0];
    for(let i=0;i<head.length;i++){
      const k=head[i];
      if(k==='单价'&&/^输入[：:]\s*[\d.]+\s*元\/百万\s*Tokens?.*输出[：:]\s*不计费$/i.test(r[i])){
        add('input','输入',r[i]);
        add('output','输出（不计费）','0 元/百万 tokens');
        continue;
      }
      if(/输入包含|分辨率|输出视频类型|输出视频模式|输入长度|单次请求|输入模态|输入语言|输出规格/.test(k))continue;
      const side=/输入和输出|输入不含/.test(k)?'service':/输入/.test(k)?'input':/输出/.test(k)?'output':
        /^(单价|语音对话)/.test(k)?'service':null;
      add(cacheKind(k)||side,k,r[i],'',r.filter((v,j)=>j!==i&&/区域|分辨率|范围|模式|条件|输入长度|单次请求|模型名称/.test(head[j])).join(' · '));
    }
  }
  return rates;
}

// The quoted unit never changes. Only convert the money attached to that unit.
const billingUnits={token:'百万 tokens',image:'张',second:'秒',minute:'分钟',chars:'万字符',hour:'小时',call:'次',voice:'个音色',song:'首',video:'条视频'};
const priceCurrencies={CNY:'人民币',USD:'美元'};
const listUnits=Object.fromEntries(Object.entries(billingUnits).flatMap(([key,unit])=>
  Object.entries(priceCurrencies).map(([ccy,name])=>[ccy+'-'+key,name+' / '+unit])));
const priceSides={input:'输入价',output:'输出价',service:'服务单价'};
const unitOrder=Object.keys(listUnits);
function compareRate(a,b,direction){
  if(!a||!b)return a?-1:b?1:0;
  if(a.code!==b.code)return unitOrder.indexOf(a.code)-unitOrder.indexOf(b.code)||a.code.localeCompare(b.code);
  return (a.amount-b.amount)*direction;
}
function exchangeValue(value,from,to,rate){
  if(from===to)return value;
  if(!Number.isFinite(rate)||rate<=0)return null;
  if(from==='USD'&&to==='CNY')return value*rate;
  if(from==='CNY'&&to==='USD')return value/rate;
  return null;
}
function convertRate(raw,target,rate){
  if(!raw||!target)return raw;
  const [from,unit]=raw.code.split('-');
  if(from===target)return raw;
  const amount=exchangeValue(raw.amount,from,target,rate);
  if(amount===null)return raw;
  return {...raw,amount,code:target+'-'+unit,original:raw};
}
// Keep the submitted bounds in their original currency so toggling repeatedly is lossless.
function priceBounds(filter,target,rate){
  if(!listUnits[filter.currency]||!target)return filter;
  const [from,unit]=filter.currency.split('-');
  if(from===target)return filter;
  const change=x=>x===''?'':String(exchangeValue(Number(x),from,target,rate));
  return {...filter,currency:target+'-'+unit,low:change(filter.low),high:change(filter.high)};
}
const modelPrices=(()=>{
  const storage='modellog.currency.v1';
  const source='https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html';
  const standard=new Intl.NumberFormat('en-US',{maximumFractionDigits:12,useGrouping:false});
  const converted=new Intl.NumberFormat('en-US',{maximumSignificantDigits:6,useGrouping:false});
  let preference='CNY',quote=null,cache=new WeakMap();
  const currency=()=>quote?preference:'';
  function configure(data,desired=preference){
    if(Object.hasOwn(priceCurrencies,desired))preference=desired;
    quote=data&&Number.isFinite(data.cny_per_usd)&&data.cny_per_usd>0?data:null;
    cache=new WeakMap();
  }
  function price(raw){return convertRate(raw,currency(),quote?.cny_per_usd);}
  // A free endpoint or two distinct minute prices cannot supply a single sortable token rate.
  function serviceNote(tables){
    if(tables?.length!==1||tables[0].rows?.length!==1)return;
    const {head,rows:[row]}=tables[0];
    const value=row[head.indexOf('单价')];
    if(!value||head.some((k,i)=>!['模型名称','简介','规格','支持模态','单价'].includes(k)&&
      !(k==='Batch API 定价'&&row[i]==='不支持')))return;
    if(value==='免费')return {reason:'免费',lines:['免费']};
    const pair=value.match(/^音频[：:]\s*(\d+(?:\.\d+)?)\s*元\/分钟[；;]\s*视频[：:]\s*(\d+(?:\.\d+)?)\s*元\/分钟$/);
    if(!pair)return;
    const perMinute=v=>amount(price({amount:Number(v),code:'CNY-minute'}))+'/分钟';
    return {reason:'按分钟计费',lines:['音频 '+perMinute(pair[1]),'视频 '+perMinute(pair[2])]};
  }
  function pricing(m){
    if(!cache.has(m)){
      const usage=apiCost.usage;
      const tariff=selectTariff(m.spec?.api_price,usage?.input??0);
      const raw=listRates(tariff.tables);
      const rates=Object.fromEntries(Object.entries(raw).map(([side,p])=>[side,price(p)]));
      const note=!tariff.blocked&&!Object.values(raw).some(Boolean)&&serviceNote(tariff.tables);
      const cost=note?{reason:note.reason}:calculateRequest(m,rates,usage,tariff);
      cache.set(m,{tariff,rates,cost,lines:note?.lines});
    }
    return cache.get(m);
  }
  const rates=m=>pricing(m).rates;
  function amount(p){
    const value=(p.original?converted:standard).format(p.amount);
    return (p.code.startsWith('USD-')?'$':'¥')+(value==='0'&&p.amount>0?p.amount.toExponential(3):value);
  }
  function unit(p){return billingUnits[p.code.split('-')[1]];}
  function info(p){
    return (p.original?'原价 '+amount(p.original)+' / '+unit(p)+' · ':'')+p.description;
  }
  function strip(tools=''){
    const toggle=Object.entries(priceCurrencies).map(([key,name])=>
      '<button data-fx="'+key+'" aria-label="'+name+'" aria-pressed="'+(currency()===key)+'" '+(!quote?'disabled':'')+'>'+
      '<span aria-hidden="true">'+(key==='CNY'?'¥':'$')+'</span> '+name+'</button>').join('');
    const rate=quote?'<a class="fx-rate" href="'+source+'" target="_blank" rel="noopener noreferrer" title="欧洲央行参考汇率 · '+esc(quote.source)+' · '+esc(quote.rate_date)+'">'+
      '<span>1 美元 ≈ '+quote.cny_per_usd.toFixed(4)+' 元</span><span>ECB · '+esc(toDate(quote.rate_date))+
      (snapshot?' · 快照':quote.cached?' · 缓存':'')+' '+icon('arrow-up-right')+'</span></a>':
      '<span class="fx-rate">暂无汇率，显示原币报价</span>';
    return '<div class="fx-strip"><div class="fx-toggle" role="group" aria-label="API 价格币种">'+toggle+'</div>'+rate+tools+'</div>';
  }
  function rows(m,showOriginal=false){
    const all=rates(m);
    return Object.entries({...priceSides,cached:'缓存读取价'}).map(([side,label])=>{
      const p=all[side];
      if(!p)return '';
      return '<div title="'+esc(info(p))+'"><span>'+label+'</span><b>'+amount(p)+
        ' <small>/ '+unit(p)+'</small>'+(showOriginal&&p.original?'<small class="fx-original">原价 '+amount(p.original)+'</small>':'')+'</b></div>';
    }).join('');
  }
  function launch(raw,currency='USD'){
    if(!raw)return '';
    return raw.split(' / ').map(v=>Number.isFinite(Number(v))?amount(price({amount:Number(v),code:currency+'-token'})):v).join(' / ');
  }
  function redraw(){
    if(st.view==='ranking')return modelRanking.recalculate();
    if(!['list','models'].includes(st.view))return;
    const grid=$('.ml-grid'),top=grid?.scrollTop;
    if(st.view==='list')modelList.render();else modelCompare.render();
    if(grid&&$('.ml-grid'))$('.ml-grid').scrollTop=top;
  }
  function choose(value){
    if(!quote||!Object.hasOwn(priceCurrencies,value)||preference===value)return;
    configure(quote,value);
    try{localStorage.setItem(storage,value);}catch{}
    redraw();$('[data-fx="'+value+'"]')?.focus({preventScroll:true});
  }
  function init(data){
    let preferred;
    try{preferred=localStorage.getItem(storage);}catch{}
    configure(data,preferred);
    if(snapshot)return;
    let due=Date.now()+(quote?900000:60000);
    async function check(){
      if(document.hidden||modal.open||Date.now()<due)return;
      due=Date.now()+60000;
      try{
        const response=await fetch('/api/exchange');
        if(!response.ok)return;
        const newer=await response.json();
        if(modal.open||!newer||!(newer.cny_per_usd>0)||!Number.isFinite(newer.cny_per_usd))return;
        if(quote&&newer.rate_date<quote.rate_date)return;
        due=Date.now()+900000;
        if(!quote||quote.cny_per_usd!==newer.cny_per_usd||quote.rate_date!==newer.rate_date||quote.cached!==newer.cached||quote.source!==newer.source){
          configure(newer);redraw();
        }
      }catch{/* The last downloaded rate and its date stay visible. */}
    }
    setInterval(check,60000);
    document.addEventListener('visibilitychange',check);
  }
  return {init,configure,currency,choose,price,rates,unit,amount,info,rows,strip,launch,
    restoreCurrency:value=>{if(Object.hasOwn(priceCurrencies,value))configure(quote,value);},
    serviceLines:m=>pricing(m).lines,
    cost:m=>pricing(m).cost,tariff:m=>pricing(m).tariff,invalidate:()=>{cache=new WeakMap();},
    bounds:f=>priceBounds(f,currency(),quote?.cny_per_usd)};
})();

