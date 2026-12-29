'use strict';

// Token quantities refer to a single request. Use the same decimal K and M as the list.
function parseQuantity(raw){
  const s=String(raw).trim().replace(/，/g,',');
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return null;
  const n=Number(s.replaceAll(',',''));
  return Number.isSafeInteger(n)?n:null;
}
const monthDays=30;
const costPeriods={cost:'单次费用',daily:'每日费用',monthly:'每月费用'};
const costField={cost:'amount',daily:'daily',monthly:'monthly'};

// Convert the unrounded difference once for all three periods.
function feeSavings(first,last,calls,convert){
  const native=first.rate.cost.amount-last.rate.cost.amount;
  const {amount,code}=convert({amount:native,code:first.rate.code});
  const daily=calls?amount*calls:0;
  return {code,cost:amount,daily,monthly:daily*monthDays};
}
function parseHitRate(raw){
  const text=String(raw).trim().replace(/[%％]$/,'').trim();
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text))return null;
  const n=Number(text);
  return Number.isFinite(n)&&n>=0&&n<=100?n:null;
}
function tokenBracket(value,n){
  const text=value.replace(/(\d),(?=\d{3}\b)/g,'$1').replaceAll(' ','').replaceAll('<=','≤').replaceAll('>=','≥');
  const match=text.match(/^(\d+(?:\.\d+)?[KM]?)([<≤])tokens?([<≤])(\d+(?:\.\d+)?[KM]?)$/i);
  if(match){
    const lo=listTokens(match[1])||0,hi=listTokens(match[4]);
    return (lo===0&&n===0||(match[2]==='<'?n>lo:n>=lo))&&(match[3]==='<'?n<hi:n<=hi);
  }
  const single=text.match(/(?:^|\()([<≤>≥])(\d+(?:\.\d+)?[KM]?)(?:prompt)?(?:tokens?)?\)?$/i);
  if(!single)return null;
  const edge=listTokens(single[2]);
  return {'<':n<edge,'≤':n<=edge,'>':n>edge,'≥':n>=edge}[single[1]];
}
function selectTariff(tables,input){
  const t=tables?.[0];
  if(!t?.rows?.length)return {tables};
  const {head,rows}=t;
  const pick=(selected,band)=>({tables:[{...t,rows:selected},...tables.slice(1)],band});
  const col=head.findIndex(k=>/单次请求.*输入|输入长度|模型与条件/.test(k));
  if(col>=0){
    const lengthInK=/输入长度[（(]K[）)]/i.test(head[col]);
    let hasLimits=false;
    for(const row of rows){
      const label=String(row[col]||'').trim();
      if(!label||label==='-'||label==='无阶梯计价')continue;
      let fits;
      if(lengthInK){
        const r=label.match(/([[(])\s*([\d.]+)\s*,\s*([\d.]+)\s*([\])])/);
        if(!r)continue;
        const low=Number(r[2])*1000,high=Number(r[3])*1000;
        fits=(r[1]==='['?input>=low:input>low)&&(r[4]===']'?input<=high:input<high);
      }else fits=tokenBracket(label,input);
      if(fits===null)continue;
      hasLimits=true;
      if(fits)return pick([row],label+(lengthInK?' K tokens':''));
    }
    if(hasLimits)return {tables,blocked:'超出报价区间'};
    if(rows.length>1&&rows.some(row=>/[<>≤≥]/.test(row[col])))return {tables,blocked:'档位不明'};
  }
  // A few price sheets put both prompt-length brackets in the same cell.
  if(head[0]==='计费项'&&rows.some(row=>/prompts?\s*[<>≤≥]/i.test(row[1]))){
    let band='',failed=false;
    const selected=rows.map(row=>{
      if(!/prompts?\s*[<>≤≥]/i.test(row[1]))return row;
      const brackets=Array.from(row[1].matchAll(/(\$[\d.]+),\s*prompts?\s*([<>]=?|[≤≥])\s*([\d,.]+[KM]?)/gi));
      const hit=brackets.find(r=>tokenBracket(r[2]+r[3],input));
      if(!hit){failed=true;return row;}
      band='输入 '+hit[2]+' '+hit[3]+' tokens';
      return [row[0],hit[1],...row.slice(2)];
    });
    return failed?{tables,blocked:'档位不明'}:pick(selected,band);
  }
  const band=head[1]==='时段'?rows[0][1]:/短上下文/.test(t.caption)?'短上下文':'';
  return {tables,band};
}
function calculateRequest(m,rates,usage,tariff){
  if(!usage)return {reason:'用量无效'};
  if(!m.spec?.api_price?.length)return {reason:'暂无报价'};
  return estimateTokenCost(m,rates,usage,tariff);
}
// Archived tariffs remain usable even after a model loses its current price sheet.
function estimateTokenCost(m,rates,usage,tariff){
  if(!usage)return {reason:'用量无效'};
  if(tariff.blocked)return {reason:tariff.blocked};
  const token=p=>p?.code?.endsWith('-token');
  const {input,output}=rates;
  if(!token(input)&&!token(output)){
    const p=input||output||rates.service;
    if(!p)return {reason:'报价待核算'};
    return {reason:token(p)?'未区分用量':'按'+modelPrices.unit(p).replace(/^个/,'')+'计费'};
  }
  const parts={};
  let code;
  for(const [key,name] of [['input','输入'],['output','输出']]){
    const rate=rates[key],count=usage[key];
    if(count===0){parts[key]=0;continue;}
    if(!token(rate))return {reason:rate?name+'按'+modelPrices.unit(rate)+'计费':'缺'+name+'价'};
    if(code&&code!==rate.code)return {reason:'缺少汇率'};
    code=rate.code;
    parts[key]=count*rate.amount/1000000;
  }
  code=code||(token(input)?input:output).code;
  // The hit percentage is the share of the entire prompt billed as a cache read.
  // Keep the original input length for selecting the tariff and validating limits.
  const hitRate=usage.hitRate??0,calls=usage.calls??100;
  const hasCache=!!input&&token(rates.cached)&&rates.cached.code===input.code;
  const discountRequested=hitRate>0&&usage.input>0;
  const cachedTokens=hasCache?usage.input*(hitRate/100):0;
  const regularTokens=usage.input-cachedTokens;
  const cachedFee=cachedTokens?cachedTokens*rates.cached.amount/1e6:0;
  const regularFee=regularTokens?regularTokens*input.amount/1e6:0;
  const standardInput=parts.input;
  parts.input=regularFee+cachedFee;
  const total=parts.input+parts.output,daily=total*calls,monthly=daily*monthDays;
  if(!Number.isFinite(monthly))return {reason:'超出计算范围'};
  const maxIn=listTokens(m.spec?.max_input),maxOut=listTokens(m.max_output),context=listTokens(m.context_len);
  const warning=maxIn&&usage.input>maxIn?'超过输入上限':maxOut&&usage.output>maxOut?'超过输出上限':
    context&&usage.input+usage.output>context?'超过上下文':'';
  return {amount:total,daily,monthly,code,...parts,band:tariff.band||'',warning,
    cachedTokens,regularTokens,cachedFee,regularFee,standardInput,hasCache,
    fallback:discountRequested&&!hasCache};
}
function compareCost(a,b,dir,period='cost'){
  if(!a||!b||a.reason||b.reason||a.code!==b.code)
    return compareRate(a?.reason?null:a,b?.reason?null:b,dir);
  const field=costField[period];
  return (a[field]-b[field])*dir;
}

const apiCost=(()=>{
  const storage='modellog.tokens.v1',defaults={input:1000,output:1000,hitRate:0,calls:100};
  const number=new Intl.NumberFormat('en-US',{maximumFractionDigits:6});
  const decimal=new Intl.NumberFormat('en-US',{maximumSignificantDigits:6});
  const volume=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  let usage=defaults;
  function restore(value){
    const input=parseQuantity(value?.input),output=parseQuantity(value?.output);
    const hitRate=parseHitRate(value?.hitRate??defaults.hitRate),calls=parseQuantity(value?.calls??defaults.calls);
    if([input,output,hitRate,calls].includes(null))return;
    usage={input,output,hitRate,calls};
    modelPrices.invalidate();
    const panel=$('#fee-panel');
    if(panel)for(const field of panel.querySelectorAll('input')){
      field.value=usage[field.name];
      field.removeAttribute('aria-invalid');
    }
  }
  function init(){
    try{restore(JSON.parse(localStorage.getItem(storage)));}catch{}
  }
  function formatAmount(n,code,part='amount'){
    const format=Math.abs(n)>=1&&['daily','monthly'].includes(part)?volume:decimal;
    // Remove multiplication noise at half-cent boundaries only when formatting totals.
    const display=format===volume&&Math.abs(n)<1e12?Number(n.toPrecision(15)):n;
    return (code.startsWith('USD-')?'$':'¥')+format.format(display);
  }
  const money=(cost,part='amount')=>formatAmount(cost[part],cost.code,part);
  function cell(m,full=false,period='cost'){
    const cost=modelPrices.cost(m);
    if(cost.reason)return '<span class="fee-missing" title="'+esc(cost.reason)+'">'+(period==='cost'?esc(cost.reason):'—')+'</span>';
    const single=period==='cost',field=costField[period];
    const parts='输入 '+money(cost,'input')+' · 输出 '+money(cost,'output');
    const cacheNote=cost.fallback?'无缓存价，按原价':cost.cachedTokens?'缓存命中 '+usage.hitRate+'%':'';
    const note=cost.warning||cacheNote||cost.band||(m.spec?.evidence?.api_price?.rank<=55?'参考报价':'');
    const title=[parts,cacheNote,cost.band,cost.warning,'每天 '+number.format(usage.calls)+' 次 · 每月 '+monthDays+' 天','点击查看费用明细'].filter(Boolean).join(' · ');
    return '<button class="fee-total" data-cost="'+esc(m.id)+'" aria-label="'+esc(m.name+' '+costPeriods[period]+' '+money(cost,field)+' 查看明细')+'" title="'+esc(title)+'">'+
      money(cost,field)+'</button>'+(full&&single?'<div class="fee-split"><span>输入 '+money(cost,'input')+'</span><span>输出 '+money(cost,'output')+'</span></div>':'')+
      (single&&note?'<small class="fee-tag '+(cost.warning||cost.fallback?'fee-warn':'')+'" title="'+esc(note)+'">'+esc(note)+'</small>':'');
  }
  function detail(m){
    const cost=modelPrices.cost(m),rates=modelPrices.rates(m);
    if(cost.reason)return;
    const line=(label,formula,key)=>'<div><span>'+label+'<small>'+esc(formula)+'</small></span><b>'+money(cost,key)+'</b></div>';
    const formula=(tokens,rate)=>tokens?number.format(tokens)+' × '+modelPrices.amount(rate)+' ÷ 1,000,000':'0 tokens';
    const cached=cost.cachedTokens>0;
    const lines=line(cached?'未命中输入费':'输入费',formula(cost.regularTokens,rates.input),'regularFee')+
      (cached?line('缓存读取费',formula(cost.cachedTokens,rates.cached),'cachedFee'):'')+
      line('输出费',formula(usage.output,rates.output),'output')+
      line('单次费用','输入费与输出费合计','amount')+
      line('每日费用','单次费用 × '+number.format(usage.calls)+' 次','daily')+
      line('每月费用','每日费用 × '+monthDays+' 天','monthly');
    const terms=[cost.band, m.spec.evidence?.api_price?.rank<=55?'参考报价':'',cost.warning?cost.warning+'，仅作费用参考':''].filter(Boolean);
    const cacheDesc=cost.fallback?'未收录适用的缓存读取单价，全部输入按普通单价估算。':
      cached?'缓存命中率 '+usage.hitRate+'%，按命中的输入 tokens 计收缓存读取费。':'未使用缓存折扣。';
    show('<div class="drawer-head"><h2 id="dialogtitle">费用明细</h2>'+closeBtn+'</div>'+
      '<h3 class="fee-model">'+esc(m.name)+'</h3><p class="spec-tip">'+cacheDesc+'</p><div class="fee-lines">'+lines+'</div>'+
      (terms.length?'<p class="spec-tip">'+esc(terms.join(' · '))+'</p>':'')+
      '<p class="spec-tip">按每百万 tokens 单价估算，不含缓存写入与存储费。各项使用未舍入金额计算。</p>'+
      '<button class="mc-price-btn" data-quote="'+esc(m.id)+'">查看厂商原价与条件 '+icon('chevron-right')+'</button>');
  }
  function help(){
    show('<div class="drawer-head"><h2 id="dialogtitle">API 费用怎么算</h2>'+closeBtn+'</div><div class="about">'+
      '<p>单次费用 =（未命中输入量 × 普通输入价 + 命中输入量 × 缓存读取价 + 输出量 × 输出价）÷ 1,000,000。</p>'+
      '<p>缓存命中率表示每次请求的输入 tokens 中按缓存读取价计费的比例。未收录适用的缓存读取价时，全部输入按普通输入价估算。费用不含额外的缓存写入、存储、工具、搜索等费用。</p>'+
      '<p>每日费用 = 单次费用 × 每天调用次数。每月费用按 30 天相同用量估算。按未舍入金额计算，再分别显示结果。</p>'+
      '<p>按命中前的完整输入长度匹配价格档位，K 按千、M 按百万。多种模式优先使用首张价表的基础报价，分时取首时段。思考 tokens 请计入输出。</p>'+
      '<p>超出已知单次上限会标注提示，不模拟拆分。缺少必要单价或超出报价区间时不估算，排序时排在最后。</p></div>');
  }
  function change(panel){
    const fields=Array.from(panel.querySelectorAll('input'));
    const values={};
    for(const el of fields){
      const n=el.name==='hitRate'?parseHitRate(el.value):parseQuantity(el.value);
      values[el.name]=n;
      el.setAttribute('aria-invalid',String(n===null));
    }
    usage=Object.values(values).includes(null)?null:values;
    if(usage)try{localStorage.setItem(storage,JSON.stringify(usage));}catch{}
    modelPrices.invalidate();
    if(st.view==='ranking')modelRanking.recalculate();
    else if(st.view==='list')modelList.recalculate();
    else modelCompare.recalculate();
  }
  function panel(count,period,dir,trend=false){
    let box=$('#fee-panel');
    if(!box){
      box=document.createElement('section');
      box.id='fee-panel';
      box.setAttribute('aria-label','API 费用计算器');
      const field=(key,label,suffix,aria=label)=>'<label class="fee-field">'+label+'<span><input type="text" name="'+key+'" inputmode="'+(key==='hitRate'?'decimal':'numeric')+'" aria-label="'+aria+'" autocomplete="off" maxlength="22" value="'+usage[key]+'"><i>'+suffix+'</i></span></label>';
      box.innerHTML='<div class="fee-intro"><div class="fee-title"><svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><rect x="4" y="2" width="16" height="20" rx="3"/><path d="M8 7h8M8 12h.1m3.9 0h.1m3.9 0h.1M8 16h.1m3.9 0h.1m3.9 0h.1"/></svg>API 费用计算'+
        '<button data-fee-help aria-label="计费说明" title="计费说明">'+icon('circle-help')+'</button></div>'+
        '<div class="fee-status" role="status"></div></div>'+
        field('input','单次输入','tokens','输入 tokens')+field('output','单次输出','tokens','输出 tokens')+
        field('hitRate','缓存命中率','%')+field('calls','每天调用次数','次')+
        '<div class="fee-order"><span>按费用排序 · 每月按 '+monthDays+' 天</span><div class="fee-buttons">'+
        Object.entries(costPeriods).map(([key,label])=>'<button class="fee-sort" data-fee-sort="'+key+'" aria-label="'+label+'排序">'+label.slice(0,2)+'</button>').join('')+'</div></div>';
      $('#results').before(box);
      box.addEventListener('input',()=>change(box));
    }
    box.hidden=false;
    box.classList.toggle('fee-cumulative',trend==='cumulative');
    const savings=trend==='savings',launch=trend==='launch';
    box.querySelector('.fee-order>span').textContent=(launch?'节省周期':savings?'按节省额排序':trend?'费用周期':'按费用排序')+' · 每月按 '+monthDays+' 天';
    const status=box.querySelector('.fee-status');
    status.classList.toggle('fee-warn',!usage);
    status.textContent=usage?count+(st.view==='ranking'?' 个可比':' 个可估算'):box.querySelector('[name=hitRate][aria-invalid=true]')?'命中率须为 0–100%':'请输入非负整数';
    for(const button of box.querySelectorAll('[data-fee-sort]')){
      const key=button.dataset.feeSort,active=key===period;
      button.disabled=!trend&&(!usage||count===0);
      button.classList.toggle('fee-active',active);
      button.setAttribute('aria-pressed',String(active));
      button.setAttribute('aria-label',savings||launch?costPeriods[key].slice(0,2)+'节省金额':costPeriods[key]+(trend?'':'排序'));
      button.innerHTML=costPeriods[key].slice(0,2)+(trend?'':icon(active&&dir===-1?'arrow-down-narrow-wide':'arrow-up-narrow-wide'));
      button.title=launch?'查看'+costPeriods[key].slice(0,2)+'节省走势':savings?'按'+costPeriods[key].slice(0,2)+'节省金额排序':
        trend?'查看'+costPeriods[key]+'走势':'按'+costPeriods[key]+(active&&dir===1?'降序':'升序')+'排列';
    }
  }
  function click(b){
    if(b.hasAttribute('data-fee-help'))help();
    else if(b.dataset.cost)detail(findModel(b.dataset.cost));
    else if(b.dataset.feeSort){
      if(st.view==='ranking')modelRanking.recalculate(b.dataset.feeSort);
      else if(st.view==='list')modelList.sortCost(b.dataset.feeSort);else modelCompare.sortCost(b.dataset.feeSort);
    }else return false;
    return true;
  }
  return {init,panel,cell,click,restore,formatAmount,get usage(){return usage;}};
})();
