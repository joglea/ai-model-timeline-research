'use strict';

// Token quantities refer to a single request. Use the same decimal K and M as the list.
function parseQuantity(raw){
  const s=String(raw).trim().replace(/，/g,',');
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return null;
  const n=Number(s.replaceAll(',',''));
  return Number.isSafeInteger(n)?n:null;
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
  const total=parts.input+parts.output;
  if(!Number.isFinite(total))return {reason:'超出计算范围'};
  const maxIn=listTokens(m.spec.max_input),maxOut=listTokens(m.max_output),context=listTokens(m.context_len);
  const warning=maxIn&&usage.input>maxIn?'超过输入上限':maxOut&&usage.output>maxOut?'超过输出上限':
    context&&usage.input+usage.output>context?'超过上下文':'';
  return {amount:total,code,...parts,band:tariff.band||'',warning};
}
function compareCost(a,b,dir){
  return compareRate(a?.reason?null:a,b?.reason?null:b,dir);
}

const apiCost=(()=>{
  const storage='modellog.tokens.v1',defaults={input:1000,output:1000};
  const number=new Intl.NumberFormat('en-US');
  const decimal=new Intl.NumberFormat('en-US',{maximumSignificantDigits:6,useGrouping:false});
  let usage=defaults;
  function restore(value){
    const input=parseQuantity(value?.input),output=parseQuantity(value?.output);
    if(input===null||output===null)return;
    usage={input,output};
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
  function money(cost,part='amount'){
    return (cost.code.startsWith('USD-')?'$':'¥')+decimal.format(cost[part]);
  }
  function cell(m,full=false){
    const cost=modelPrices.cost(m);
    if(cost.reason)return '<span class="fee-missing">'+esc(cost.reason)+'</span>';
    const parts='输入 '+money(cost,'input')+' · 输出 '+money(cost,'output');
    const note=cost.warning||cost.band||(m.spec?.evidence?.api_price?.rank<=55?'参考报价':'');
    const title=[parts,cost.band,cost.warning,'点击查看费用明细'].filter(Boolean).join(' · ');
    return '<button class="fee-total" data-cost="'+esc(m.id)+'" aria-label="'+esc(m.name+' 预估费用 '+money(cost)+' 查看明细')+'" title="'+esc(title)+'">'+
      money(cost)+'</button>'+(full?'<div class="fee-split"><span>输入 '+money(cost,'input')+'</span><span>输出 '+money(cost,'output')+'</span></div>':'')+
      (note?'<small class="fee-tag '+(cost.warning?'fee-warn':'')+'" title="'+esc(note)+'">'+esc(note)+'</small>':'');
  }
  function detail(m){
    const cost=modelPrices.cost(m),rates=modelPrices.rates(m);
    if(cost.reason)return;
    const lines=[['input','输入'],['output','输出']].map(([key,name])=>{
      const rate=rates[key];
      const formula=usage[key]?number.format(usage[key])+' × '+modelPrices.amount(rate)+' ÷ 1,000,000':'0 tokens';
      return '<div><span>'+name+'费<small>'+esc(formula)+'</small></span><b>'+money(cost,key)+'</b></div>';
    }).join('');
    const terms=[cost.band, m.spec.evidence?.api_price?.rank<=55?'参考报价':'',cost.warning?cost.warning+'，仅作费用参考':''].filter(Boolean);
    show('<div class="drawer-head"><h2 id="dialogtitle">费用明细</h2>'+closeBtn+'</div>'+
      '<h3 class="fee-model">'+esc(m.name)+'</h3><div class="fee-lines">'+lines+'<div><strong>预估合计</strong><b>'+money(cost)+'</b></div></div>'+
      (terms.length?'<p class="spec-tip">'+esc(terms.join(' · '))+'</p>':'')+
      '<p class="spec-tip">按每百万 tokens 单价计算，输入按未命中缓存计费。单价和费用分别显示舍入值，合计使用未舍入金额。</p>'+
      '<button class="mc-price-btn" data-quote="'+esc(m.id)+'">查看厂商原价与条件 '+icon('chevron-right')+'</button>');
  }
  function help(){
    show('<div class="drawer-head"><h2 id="dialogtitle">API 费用怎么算</h2>'+closeBtn+'</div><div class="about">'+
      '<p>预估费用 =（输入 tokens × 输入单价 + 输出 tokens × 输出单价）÷ 1,000,000。单价按每百万 tokens 计。两项可单独填 0。</p>'+
      '<p>按一次请求的输入长度匹配明确的价格档位，K 按千、M 按百万。多种模式优先使用首张价表中的常规报价，分时取首时段。默认不命中缓存，不另外计入工具、搜索、图片或时长等费用。实际计费的思考 tokens 请一并计入输出。</p>'+
      '<p>超过已收录的单次上限时，金额仅供参考，不模拟拆分请求。超出已知阶梯范围、未收录单价或无法按输入和输出 tokens 计费时不估算，排序时排在最后。</p>'+
      '<p>两页共用用量和币种。点击费用可核对明细。模型原价及适用条件以厂商公布的价表为准。</p></div>');
  }
  function change(panel){
    const fields=Array.from(panel.querySelectorAll('input'));
    const values=fields.map(el=>parseQuantity(el.value));
    fields.forEach((el,i)=>el.setAttribute('aria-invalid',String(values[i]===null)));
    usage=values.includes(null)?null:{input:values[0],output:values[1]};
    if(usage)try{localStorage.setItem(storage,JSON.stringify(usage));}catch{}
    modelPrices.invalidate();
    if(st.view==='list')modelList.recalculate();
    else modelCompare.recalculate();
  }
  function panel(count,order){
    let box=$('#fee-panel');
    if(!box){
      box=document.createElement('section');
      box.id='fee-panel';
      box.setAttribute('aria-label','API 费用计算器');
      const field=(key,label)=>'<label class="fee-field">'+label+'<span><input type="text" name="'+key+'" inputmode="numeric" aria-label="'+label+' tokens" autocomplete="off" maxlength="22" value="'+usage[key]+'"><i>tokens</i></span></label>';
      box.innerHTML='<div class="fee-title"><svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><rect x="4" y="2" width="16" height="20" rx="3"/><path d="M8 7h8M8 12h.1m3.9 0h.1m3.9 0h.1M8 16h.1m3.9 0h.1m3.9 0h.1"/></svg>API 费用计算'+
        '<button data-fee-help aria-label="计费说明" title="计费说明">'+icon('circle-help')+'</button></div>'+
        field('input','输入')+field('output','输出')+'<div class="fee-status" role="status"></div>'+
        '<button class="fee-sort" data-fee-sort></button>';
      $('#results').before(box);
      box.addEventListener('input',()=>change(box));
    }
    box.hidden=false;
    const status=box.querySelector('.fee-status');
    status.classList.toggle('fee-warn',!usage);
    status.textContent=usage?count+' 个可估算':'请输入非负整数';
    const button=box.querySelector('.fee-sort');
    button.disabled=!usage||count===0;
    button.classList.toggle('fee-active',!!order);
    button.innerHTML=icon(order===-1?'arrow-down-narrow-wide':'arrow-up-narrow-wide')+(order?order===1?'费用升序':'费用降序':'按费用排序');
    button.title=order===1?'切换到费用降序':'按费用从低到高排列';
  }
  function click(b){
    if(b.hasAttribute('data-fee-help'))help();
    else if(b.dataset.cost)detail(findModel(b.dataset.cost));
    else if(b.hasAttribute('data-fee-sort')){
      if(st.view==='list')modelList.sortCost();else modelCompare.sortCost();
    }else return false;
    return true;
  }
  return {init,panel,cell,click,restore,get usage(){return usage;}};
})();
