'use strict';

// Extract tariff conditions for the preview. The values come from the shared price model.
// Keep the original table for the full price sheet, including caches and other tiers.
function pricePreview(tables) {
  const t = tables?.[0];
  if (!t?.head?.length || !t.rows?.length) return null;
  const [first] = t.rows, h = t.head;
  const caption = (t.caption || '').replace('Text tokens','文本').replace('Image tokens','图像').replace('Audio tokens','音频');
  const pairs = [], notes = [];
  let extra = tables.length > 1;
  if (h[0] === '计费项') {
    const split = h[1] === '时段';
    const items = t.rows.filter(r=>!split || first[1]===r[1]);
    const base = items.filter(r=>/输入|输出/.test(r[0]) && !/缓存命中|缓存输入|缓存写入/.test(r[0]));
    for (const r of (base.length ? base : items).slice(0,3)) {
      const k = r[0].replace('百万tokens','').replace('（缓存未命中）','').trim();
      const unit = !split && r[2] ? ' / '+r[2] : '';
      pairs.push([k, r[split?2:1]+unit]);
    }
    if (split) notes.push(first[1]+' · 普通输入为未命中缓存价');
    if (!split && h[1]!=='价格') notes.push(h[1]);
    extra ||= items.length>pairs.length || t.rows.length>items.length;
  } else {
    const metrics=[], fallback=[];
    h.forEach((text,i)=>{
      const val=first[i];
      if (!val || val==='-') return;
      if (/^(区域|模式|模型与条件|推理类型|输入长度|单次请求|输出分辨率|输出视频分辨率|输出视频类型|输出视频模式|输出图像分辨率|条件|产物|计费项|任务类型)/.test(text)) {
        notes.push((text.includes('（K）')?'K tokens · ':'')+val);
      } else if (/^(模型|上下文|简介|支持模态|输入模态)/.test(text)) {
        if (/[<≤≥>]|输入长度/.test(val)) notes.push(val);
      } else if (!/缓存|命中/.test(text) || /未命中/.test(text)) {
        const pair=[text,val];
        (/输入|输出|单价|价格/.test(text)?metrics:fallback).push(pair);
      }
    });
    // Keep all qualifiers when a table distinguishes modes, media or regions.
    const visible=metrics.length?metrics:fallback;
    for (const [k,v] of visible.slice(0,4)) {
      const label=k.replace('输入（未命中缓存）','输入').replace(/单价|价格/g,'').trim();
      pairs.push([label||'单价',v]);
    }
    extra ||= t.rows.length>1 || h.length>pairs.length || visible.length>4;
  }
  if (!pairs.length) {
    for (let i=0;i<h.length;i++) pairs.push([h[i],first[i]]);
    extra ||= t.rows.length>1;
  }
  if (caption) notes.unshift(caption);
  // A repeated unit belongs under the amounts, once per model.
  const units=pairs.map(([,v])=>v.match(/ \/ (百万(?:文本|图像|音频)? tokens|张|秒|万字符)$/)?.[1]);
  if (units[0] && units.every(u=>u===units[0])) {
    for (const r of pairs) r[1]=r[1].slice(0,-units[0].length-3);
    if (!notes.some(n=>n.includes(units[0]))) notes.push('每'+units[0]);
  }
  if (pairs.every(([k])=>/百万\s*tokens?/i.test(k)) && pairs.length) {
    for (const r of pairs) r[0]=r[0].replace(/[（(]?(?:每|元\/)?百万\s*tokens?[）)]?/i,'').trim()||'单价';
    notes.push((h.some(k=>k.includes('元/百万'))?'元 / ':'每')+'百万 tokens');
  }
  return {pairs,notes:[...new Set(notes)],extra};
}

const modelCompare=(()=>{
  const storage='modellog.compare.v1';
  const exampleIds=['gpt-6-3-astra','claude-sonnet-5-6','deepseek-v4-1-flash-1214'];
  const glyph={
    fee:'<rect x="4" y="2" width="16" height="20" rx="3"/><path d="M8 7h8M8 12h.1m3.9 0h.1m3.9 0h.1M8 16h.1m3.9 0h.1m3.9 0h.1"/>',
    plus:'<path d="M5 12h14M12 5v14"/>',
    columns:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M6.5 9h2M15.5 9h2M6.5 13h2M15.5 13h2"/>',
    link:'<path d="M10 13a5 5 0 0 0 7.6.5l3-3a5 5 0 0 0-7-7l-1.8 1.8M14 11a5 5 0 0 0-7.6-.5l-3 3a5 5 0 0 0 7 7l1.8-1.8"/>'
  };
  const svg=name=>'<svg aria-hidden="true" class="icon" viewBox="0 0 24 24">'+glyph[name]+'</svg>';
  const urlName='models';
  const missing='<span class="mc-na">暂无数据</span>';
  const hint=s=>'<small class="mc-hint">'+esc(s)+'</small>';
  const norm=s=>s.toLowerCase().replace(/[\s._-]/g,'');
  const smallLogo=v=>'<span class="mc-logo">'+logo(v)+'</span>';
  let ids=[], draft, examples=false, pristine=true, differences=false, ordered=[],lookup,resize;
  let priceOrder='',trends=false,chooseTrends=false,chooseFees=false,chooseSavings=false;
  let beforeRankingPreview=null;
  function valid(items) {
    return [...new Set((Array.isArray(items)?items:[]).filter(id=>lookup.has(id)))];
  }
  function readRoute() {
    const [view,query]=location.hash.slice(1).split('?');
    const params=new URLSearchParams(query);
    if(view==='prices'||view==='ranking'){
      st.query=params.get('q')||'';
      $('#query').value=st.query;
      if(view==='prices')modelHistory.route();
      else modelRanking.route(params);
    }
    if(view===urlName){
      if(st.view==='ranking'&&params.has('ids'))beforeRankingPreview={ids,pristine,differences};
      trends=['price','drop','cost'].includes(params.get('chart'));
      if(trends)priceTrends.restore(params);
      else modelPrices.restoreCurrency(params.get('currency'));
    }
    priceOrder=/^(cost|daily|monthly|input|output|service):-?1$/.test(params.get('order'))?params.get('order'):'';
    if (view===urlName && params.has('ids')) {
      if(params.has('in')&&params.has('out'))apiCost.restore({input:params.get('in'),output:params.get('out'),
        hitRate:params.get('hit'),calls:params.get('calls')});
      ids=valid(params.get('ids').split(','));
      pristine=false;examples=false;
      differences=params.get('diff')==='1' && ids.length>1;
    }
    return Object.hasOwn(tabs,view)?view:'timeline';
  }
  function init() {
    ordered=[...db.models].sort((a,b)=>b.primary.date.localeCompare(a.primary.date) || a.name.localeCompare(b.name));
    lookup=new Map(ordered.map(m=>[m.id,m]));
    try {
      const local=localStorage.getItem(storage);
      if (local!==null) {ids=valid(JSON.parse(local));pristine=false;}
    }catch{}
    window.addEventListener('hashchange',()=>{
      if (modal.open)modal.close();
      clearFilters();st.view=readRoute();render();toTop();
    });
    return readRoute();
  }
  function hash(){
    const usage=apiCost.usage;
    const tokens=ids.length&&usage?'&in='+usage.input+'&out='+usage.output+'&hit='+usage.hitRate+'&calls='+usage.calls:'';
    return '#models?ids='+ids.map(encodeURIComponent).join(',')+(differences?'&diff=1':'')+(priceOrder?'&order='+priceOrder:'')+tokens+
      (trends?'&'+priceTrends.params(ids):modelPrices.currency()?'&currency='+modelPrices.currency():'');
  }
  function setSelection(list) {
    beforeRankingPreview=null;
    ids=valid(list);pristine=false;examples=false;
    if(!ids.length)priceOrder='';
    if (ids.length<2) differences=false;
    try{localStorage.setItem(storage,JSON.stringify(ids));}catch{}
  }
  function activeDemo(){
    const list=valid(exampleIds);
    if (list.length>=2)return list;
    const seen=new Set();
    return ordered.filter(m=>!seen.has(m.vendor_id)&&seen.add(m.vendor_id)).slice(0,3).map(m=>m.id);
  }
  function button(m,full=false) {
    const yes=ids.includes(m.id);
    const desc=(yes?'从对比中移除 ':'加入对比 ')+m.name;
    return '<button class="mc-pick'+(full?' mc-full':'')+'" data-pick="'+esc(m.id)+'" aria-label="'+esc(desc)+'" title="'+esc(desc)+'" aria-pressed="'+yes+'">'+
      (yes?icon('check'):svg('columns'))+'<span>'+(yes?'已加入':full?'加入对比':'对比')+'</span></button>';
  }
  function tray(){
    let bar=$('#mc-tray');
    if(!bar) {
      bar=document.createElement('aside');bar.id='mc-tray';bar.setAttribute('aria-label','已选模型');document.body.appendChild(bar);
    }
    bar.hidden=st.view===urlName||st.view==='shares'||!ids.length||examples;
    document.body.classList.toggle('has-tray',!bar.hidden);
    if(bar.hidden)return;
    bar.innerHTML='<button class="mc-tray-list" data-mc="choose" title="编辑对比清单"><span class="mc-faces">'+
      ids.slice(0,4).map(id=>smallLogo(lookup.get(id).vendor)).join('')+
      '</span><span aria-live="polite">已选 <b>'+ids.length+'</b> 个模型</span></button>'+
      '<button data-mc="clear" class="mc-clear">清空</button>'+(st.view==='prices'?
      '<button class="primary" data-mc="compare-trends">对比走势 '+icon('arrow-right')+'</button>':
      '<button class="primary" data-nav="models">去对比 '+icon('arrow-right')+'</button>');
  }
  function sync(){
    if (st.view===urlName) page();
    tray();
    if(st.view==='list')modelList.syncSelection();
    $$('[data-pick]').forEach(b=>{
      const m=lookup.get(b.dataset.pick);
      if(ids.includes(m.id)!==(b.getAttribute('aria-pressed')==='true')) {
        const focus=b===document.activeElement, parent=b.parentElement;
        b.outerHTML=button(m,b.classList.contains('mc-full'));
        if(focus)parent.querySelector('[data-pick]')?.focus({preventScroll:true});
      }
    });
  }
  function toggle(id) {
    if (examples && st.view!==urlName)ids=[];
    setSelection(ids.includes(id)?ids.filter(i=>i!==id):[...ids,id]);
    sync();
  }
  function select(list,checked){
    const changed=new Set(list);
    setSelection(checked?[...ids,...list]:ids.filter(id=>!changed.has(id)));
    sync();
  }
  function picker(text='',plot=st.view===urlName&&trends,seed='',fees=plot&&st.view===urlName&&priceTrends.fees) {
    chooseTrends=plot;
    chooseFees=fees;
    chooseSavings=fees&&(st.view==='ranking'||st.view===urlName&&priceTrends.savings);
    const candidates=chooseSavings?priceTrends.launchOptions():null;
    draft=new Set(examples&&st.view!==urlName?[]:ids);
    if(seed)draft.add(seed);
    show('<div class="mc-picker"><div class="drawer-head"><h2 id="dialogtitle">选择对比模型</h2>'+closeBtn+'</div>'+
      '<div class="mc-find"><label>'+icon('search')+'<input id="mc-search" type="search" autocomplete="off" placeholder="搜索模型、厂商或 API ID" aria-label="搜索对比模型"></label>'+
      '<select id="mc-vendor" aria-label="按厂商筛选模型"><option value="">全部厂商</option>'+
      db.vendors.map(v=>'<option value="'+v.id+'">'+esc(v.name)+'</option>').join('')+'</select></div>'+
      '<div id="mc-chips"></div><div class="mc-count"><span id="mc-total"></span>'+
      (plot?'<label><input id="mc-quoted" type="checkbox" checked>'+(candidates?'首发价可比':chooseSavings?'有首发价':'有报价')+'</label>':'')+
      '<label><input id="mc-saved" type="checkbox">只看收藏</label></div>'+
      '<div id="mc-list" aria-label="模型列表"></div>'+
      '<div class="mc-confirm"><button class="mc-clear" data-mc="resetDraft">清空已选</button><button class="category" data-close>取消</button>'+
      '<button class="primary" data-mc="apply" id="mc-apply">查看对比</button></div></div>');
    const input=$('#mc-search'), vendor=$('#mc-vendor'), fav=$('#mc-saved'), list=$('#mc-list');
    let limit=50;
    function filter(reset=true) {
      if(reset){limit=50;list.scrollTop=0;}
      const queries=input.value.toLowerCase().trim().split(/\s+/).map(norm);
      const quoted=$('#mc-quoted')?.checked;
      const available=m=>chooseSavings?(candidates?.has(m.id)??modelHistory.hasLaunch(m)):m.has_archive||m.spec?.api_price?.length;
      const rows=ordered.filter(m=>(!quoted||available(m))&&(!vendor.value||m.vendor_id===+vendor.value)&&(!fav.checked||saved.has(m.id))&&queries.every(q=>m.search.includes(q)));
      $('#mc-total').textContent=rows.length+' 个匹配版本';
      list.innerHTML=rows.slice(0,limit).map(m=>'<label class="mc-option">'+smallLogo(m.vendor)+
        '<span><b>'+esc(m.name)+'</b><small>'+esc(m.vendor.name)+' · '+esc(m.category)+' · '+toDate(m.primary.date)+'</small></span>'+
        '<input aria-label="'+esc(m.name)+'" type="checkbox" value="'+esc(m.id)+'" '+(draft.has(m.id)?'checked':'')+'></label>').join('')+
        (rows.length>limit?'<button id="mc-more">显示更多模型 '+icon('chevron-down')+'</button>':'')+
        (!rows.length?'<p class="mc-noresults">没有匹配的模型，请调整搜索或筛选条件。</p>':'');
      const more=$('#mc-more');
      if(more)more.onclick=()=>{const prev=limit;limit+=50;filter(false);list.querySelectorAll('input')[prev]?.focus({preventScroll:true});};
    }
    input.value=text;
    input.oninput=vendor.onchange=fav.onchange=()=>filter();
    if(plot)$('#mc-quoted').onchange=()=>filter();
    list.onchange=e=>{
      const b=e.target;
      if(b.checked)draft.add(b.value);else draft.delete(b.value);
      updatePicker();
    };
    filter();updatePicker();input.focus({preventScroll:true});
  }
  function updatePicker(){
    $('#mc-chips').innerHTML=Array.from(draft,id=>'<button data-unpick="'+esc(id)+'" aria-label="从待选中移除 '+esc(lookup.get(id).name)+'">'+esc(lookup.get(id).name)+icon('x')+'</button>').join('');
    $$('#mc-list input').forEach(i=>i.checked=draft.has(i.value));
    $('#mc-apply').textContent=(chooseSavings?'查看节省走势':chooseFees?'查看费用走势':chooseTrends?'查看走势':'查看对比')+'（'+draft.size+'）';
    $('#mc-apply').disabled=draft.size===0;
  }

  function evidence(m,k) {
    const source=m.spec?.evidence?.[k];
    if (!source)return '';
    const mark=source.rank===5?'按任务归类':source.rank===25?'主要模态':
      source.rank===28?'第三方托管':source.rank<=55?'目录参考':'';
    return mark?hint(mark):'';
  }
  function priceCell(m){
    const s=m.spec||{}, tariff=modelPrices.tariff(m),p=pricePreview(tariff.tables);
    if(!p&&s.historical_price){
      const past=s.historical_price;
      return hint((past.label||'历史报价')+' · '+past.day)+
        '<button data-quote="'+esc(m.id)+'" class="mc-price-btn">'+(past.label?'查看计费说明':'查看历史价表')+icon('chevron-right')+'</button>'+modelHistory.entry(m);
    }
    if(!p)return modelHistory.entry(m)||missing;
    const ref=s.evidence?.api_price;
    const rows=modelPrices.rows(m),lines=modelPrices.serviceLines(m);
    const notes=p.notes.filter(text=>!/(美元|人民币|元\s*\/|每百万|USD|CNY)/i.test(text));
    return (rows?'<div class="mc-rates fx-rows">'+rows+'</div>':lines?lines.map(esc).join('<br>'):hint('报价条件较复杂，未计入排序'))+
      (tariff.blocked?hint('超出报价区间，单价展示首档'):rows&&notes.length?hint(notes.join(' · ')):'')+
      (ref&&ref.rank<=55?hint(ref.source):'')+
      '<button data-quote="'+esc(m.id)+'" class="mc-price-btn">'+(rows?'查看原价':'查看报价')+icon('chevron-right')+'</button>'+modelHistory.entry(m);
  }
  const spec=(k,v)=>[specNames[k],m=>m.spec?.[k]??m[k],(m,x)=>
    (v==='tokens'?esc(String(x).replace(/^\d+$/,n=>Number(n).toLocaleString('en-US')))+' <span class="mc-unit">tokens</span>':esc(x))+evidence(m,k)];
  function badgeOpen(m,x){
    return '<span class="mc-open '+(x==='开放权重'?'is-open':'')+'">'+esc(x)+'</span>'+evidence(m,'openness');
  }
  const event=(title,find)=>[title,m=>{
    const e=find(m);
    return e?[e.date,e.kind]:null;
  },(m,[date,kind])=>toDate(date)+(title===kind?'':hint(kind))];
  function matrixRows(models){
    const api=m=>m.events.find(e=>e.is_api);
    const weights=m=>m.events.find(e=>e.kind==='开放权重');
    const groups=[
      ['',Object.entries(costPeriods).map(([period,label])=>[label,m=>{
        const fee=modelPrices.cost(m);
        return fee.reason||[fee.code,fee[costField[period]]];
      },m=>apiCost.cell(m,true,period)])],
      ['发布时间',[
        event('发布日期',m=>m.primary),
        ...[api,weights].filter(get=>!models.every(m=>get(m)===m.primary))
          .map(get=>event(get===api?'API 上线':'开放权重日期',get))
      ]],
      ['模型规格',[
        ['模型类型',m=>m.category,(m,x)=>'<span class="badge '+badge[x]+'">'+esc(x)+'</span>'],
        spec('context_len','tokens'),spec('max_output','tokens'),spec('max_input','tokens'),
        spec('input_types'),spec('output_types'),spec('features')
      ]],
      ['API 计费',[
        ['API 价格',m=>m.spec?.api_price||m.spec?.historical_price,priceCell],
        ['首发价',m=>m.launch_price,(m,x)=>esc(modelPrices.launch(x,m.launch_currency))+hint('输入 / 输出 · 每百万 tokens')],
        spec('availability'),
        ['API 模型 ID',m=>m.api_id,(m,x)=>'<code>'+esc(x)+'</code>']
      ]],
      ['开源与许可',[
        ['权重开放情况',m=>isOpen(m)?'开放权重':m.spec?.openness,badgeOpen],
        ['模型许可',m=>m.spec?.license,(m,x)=>esc(({mit:'MIT','apache-2.0':'Apache 2.0'})[x]||x)],
        ['权重仓库',m=>m.spec?.weights_url,(m,x)=>refLink(x,'官方模型仓库')]
      ]],
      ['资料',[
        ['版本简介',m=>m.summary,(m,x)=>'<p class="mc-description">'+esc(x)+'</p>'],
        ['发布来源',m=>db.sources[m.primary.sources[0]]?.url,(m,x)=>refLink(x,'查看原文')]
      ]]
    ];
    const required=new Set(['发布日期','上下文窗口','最大输出','输入类型','输出类型','API 价格','权重开放情况','模型许可']);
    return groups.map(([label,rows])=>{
      let html='';
      for (const [title,read,display] of rows) {
        const values=models.map(read);
        const equal=new Set(values.map(v=>JSON.stringify(v??null))).size===1;
        if(differences&&equal)continue;
        if(!required.has(title)&&!values.some(Boolean))continue;
        html+='<tr><th scope="row">'+esc(title)+'</th>'+values.map((v,i)=>{
          const content=v==null||v===''?missing:(display?display(models[i],v):esc(v));
          return '<td>'+content+'</td>';
        }).join('')+(models.length===1?'<td aria-hidden="true"></td>':'')+'</tr>';
      }
      if (!html)return '';
      if(!label)return '<tbody class="fee-compare">'+html+'</tbody>';
      return '<tbody'+(label==='API 计费'?' id="mc-billing"':'')+'><tr class="mc-section"><th scope="rowgroup">'+esc(label)+'</th><td colspan="'+Math.max(2,models.length)+'"></td></tr>'+html+'</tbody>';
    }).join('');
  }
  function column(m){
    return '<th scope="col"><div class="mc-col"><div class="mc-org">'+smallLogo(m.vendor)+esc(m.vendor.name)+'</div>'+
      '<button class="mc-remove iconbtn" title="移出对比" aria-label="移除 '+esc(m.name)+'" data-remove-model="'+esc(m.id)+'">'+icon('x')+'</button>'+
      '<button class="mc-name" data-model="'+esc(m.id)+'">'+esc(m.name)+'</button></div></th>';
  }
  function watchColumns(scroller){
    const arrows=scroller.querySelector('.mc-move');
    const update=()=>{
      const end=scroller.scrollWidth-scroller.clientWidth;
      arrows.hidden=end<2;
      arrows.firstElementChild.disabled=scroller.scrollLeft<1;
      arrows.lastElementChild.disabled=scroller.scrollLeft>=end-1;
    };
    scroller.addEventListener('scroll',update,{passive:true});
    resize=new ResizeObserver(update);
    resize.observe(scroller);
    update();
  }
  function stepColumn(dir){
    const scroller=$('.mc-scroll');
    const width=scroller.querySelector('thead th:nth-child(2)').getBoundingClientRect().width;
    const pos=scroller.scrollLeft/width;
    scroller.scrollLeft=width*(dir>0?Math.floor(pos+.01)+1:Math.ceil(pos-.01)-1);
  }
  function priceTools(){
    const sortLabels={...costPeriods,...priceSides};
    const options=Object.entries(sortLabels).flatMap(([side,label])=>[1,-1].map(dir=>{
      const key=side+':'+dir;
      return '<option value="'+key+'" '+(priceOrder===key?'selected':'')+'>'+label+(dir===1?'升序':'降序')+'</option>';
    }));
    return modelPrices.strip('<span class="fx-note">'+(priceSides[priceOrder.split(':')[0]]?'同一计费单位内排序':'点击费用查看明细')+'</span>'+
      '<label class="ml-order">'+icon(priceOrder.endsWith(':-1')?'arrow-down-narrow-wide':'arrow-up-narrow-wide')+
      '<span>'+(priceOrder?sortLabels[priceOrder.split(':')[0]]+(priceOrder.endsWith(':-1')?'降序':'升序'):'按选择顺序')+'</span>'+icon('chevron-down')+
      '<select id="mc-order" aria-label="对比模型排序"><option value="">按选择顺序</option>'+options.join('')+'</select></label>');
  }
  function page(sortChanged=false){
    resize?.disconnect();
    priceTrends.stop();
    if(pristine){ids=trends?priceTrends.example(lookup):activeDemo();examples=true;pristine=false;}
    const n=ids.length, models=ids.map(id=>lookup.get(id));
    if(priceOrder&&!trends){
      const [side,dir]=priceOrder.split(':');
      models.sort((a,b)=>costPeriods[side]?compareCost(modelPrices.cost(a),modelPrices.cost(b),Number(dir),side):
        compareRate(modelPrices.rates(a)[side],modelPrices.rates(b)[side],Number(dir)));
    }
    const prior=$('.mc-scroll');
    const left=prior?.scrollLeft||0, top=prior?.scrollTop||0;
    const updateLink=()=>history.replaceState(null,'',examples&&!differences&&!priceOrder&&!trends?'#models':hash());
    updateLink();
    $('#toolbar').innerHTML='<div class="mc-tools"><div class="mc-views" role="group" aria-label="对比方式">'+
      '<button data-mc="matrix" aria-pressed="'+(!trends)+'">'+svg('columns')+'参数对比</button>'+
      '<button data-mc="trends" aria-pressed="'+(trends&&!priceTrends.fees)+'">'+priceTrends.icon+'价格走势</button>'+
      '<button data-mc="fees" aria-pressed="'+(trends&&priceTrends.fees)+'">'+svg('fee')+'费用走势</button></div>'+
      '<button class="primary" data-mc="choose">'+svg('plus')+'添加模型</button>'+
      (n?'<span class="mc-summary">'+(examples?'示例组合 · ':'')+n+' 个模型 · '+new Set(models.map(m=>m.vendor_id)).size+' 家厂商</span>':'')+'</div>'+
      (n?'<div class="mc-tools">'+(n>1&&!trends?'<label class="mc-diff"><input type="checkbox" id="mc-diff" '+(differences?'checked':'')+'>只看差异</label>':'')+
      modelShare.button()+(snapshot?'':'<button class="category" data-mc="copy" title="保存当前配置并复制永久短链接">'+svg('link')+'复制链接</button>')+
      '<button data-mc="clear" class="mc-clear">清空</button></div>':'');
    if(trends){
      if((!n||!priceTrends.fees)&&$('#fee-panel'))$('#fee-panel').hidden=true;
      priceTrends.render(models,updateLink);
      return;
    }
    if(!n) {
      if($('#fee-panel'))$('#fee-panel').hidden=true;
      $('#results').innerHTML='<section class="mc-empty">'+svg('columns')+'<h2>选择要对比的模型</h2><p>从不同厂商或同一系列中选择多个版本，查看发布时间、规格与价格。</p>'+
        '<button class="primary" data-mc="choose">'+svg('plus')+'选择模型</button><button class="category" data-mc="example">查看示例</button></section>';
      return;
    }
    const [metric,direction]=priceOrder.split(':');
    apiCost.panel(models.filter(m=>!modelPrices.cost(m).reason).length,metric,Number(direction));
    const add=n===1?'<th scope="col"><button data-mc="choose" class="mc-add-col">'+svg('plus')+'再选一个模型</button></th>':'';
    $('#results').innerHTML='<div class="mc-board">'+priceTools()+'<div class="mc-scroll" tabindex="0" aria-label="模型横向对比，可滚动查看"><table class="mc-matrix" style="--n:'+Math.max(n,2)+'">'+
      '<thead><tr><th scope="col"><span class="mc-corner">'+svg('columns')+'对比项目</span>'+
      '<div class="mc-move" hidden><button data-mc="left" aria-label="向左查看模型">'+icon('arrow-left')+'</button>'+
      '<button data-mc="right" aria-label="向右查看模型">'+icon('arrow-right')+'</button></div></th>'+models.map(column).join('')+add+'</tr></thead>'+
      matrixRows(models)+'</table></div></div>'+
      '<p class="mc-notes">预估费用为输入费与输出费合计，优先匹配输入长度档位，其他条件取基础报价或首时段。无法估算的项目排在最后。单价按相同计费单位排序，首发价按所示参考汇率折算。点击费用或原价可核对计费条件。</p>';
    const scroller=$('.mc-scroll');
    scroller.scrollLeft=sortChanged?0:left;scroller.scrollTop=top;
    const billing=$('#mc-billing');
    if(costPeriods[metric]&&sortChanged)scroller.scrollTop=0;
    else if(priceSides[metric]&&billing&&(sortChanged||!prior)){
      scroller.scrollTop+=billing.getBoundingClientRect().top-scroller.querySelector('thead th').getBoundingClientRect().bottom;
    }
    watchColumns(scroller);
  }
  function renderComparison(){
    const on=st.view===urlName;
    if(!on && examples){ids=[];examples=false;pristine=true;differences=false;}
    // Preview links leave the user's comparison tray intact unless they edit the selection.
    if(!on&&beforeRankingPreview){
      ({ids,pristine,differences}=beforeRankingPreview);
      beforeRankingPreview=null;
    }
    $('#work').classList.toggle('mc-active',on);
    $('#query').readOnly=on;
    $('#query').placeholder=on?'搜索并添加模型':'搜索模型或厂商';
    $('body').classList.toggle('mc-view',on);
    if(on)page();else{resize?.disconnect();priceTrends.stop();}
    tray();
    return on;
  }
  function click(b) {
    const d=b.dataset;
    if(d.pick){toggle(d.pick);return true;}
    if(d.unpick){draft.delete(d.unpick);updatePicker();return true;}
    if(d.removeModel){toggle(d.removeModel);return true;}
    if(d.quote) {
      detail(lookup.get(d.quote));
      const source=modal.querySelector('.cost-source');
      if(source)modal.scrollTop+=source.getBoundingClientRect().top-modal.getBoundingClientRect().top-60;
      return true;
    }
    if(!d.mc)return false;
    switch(d.mc){
      case 'left':stepColumn(-1);break;
      case 'right':stepColumn(1);break;
      case 'choose':picker();break;
      case 'matrix':trends=false;page();break;
      case 'fees':
      case 'trends':
        if(!trends&&examples){ids=priceTrends.example(lookup,d.mc==='fees');priceTrends.reset();}
        priceTrends.setFees(d.mc==='fees');
        trends=true;page();break;
      case 'trend-example':
        examples=true;ids=priceTrends.example(lookup);differences=false;priceOrder='';
        if(priceTrends.savings)priceTrends.resetSavings();else priceTrends.reset(priceTrends.fees);
        page();break;
      case 'rank-savings':picker('',true,'',true);break;
      case 'compare-fees':
        picker('',true,modelHistory.current().id,true);break;
      case 'compare-trends':{
        const current=modelHistory.current();
        if(ids.length<2)picker('',true,current.id);
        else{priceTrends.fromHistory(current,ids);trends=true;navigate(urlName);}
        break;
      }
      case 'copy':modelShare.copy();break;
      case 'resetDraft':draft.clear();updatePicker();break;
      case 'apply':
        if(!draft.size)break;
        setSelection([...draft]);
        if(chooseSavings&&st.view==='ranking')modelRanking.openSavings();
        if(chooseTrends&&st.view==='prices'){
          priceTrends.fromHistory(modelHistory.current(),ids);
          priceTrends.setFees(chooseFees);
        }
        trends=chooseTrends;modal.close();navigate(urlName);break;
      case 'clear':setSelection([]);sync();break;
      case 'example':examples=true;ids=activeDemo();page();break;
    }
    return true;
  }
  function search(){if(st.view===urlName){picker();return true;}return false;}
  function change(input){
    if(input.id==='mc-order'){
      priceOrder=input.value;page(true);$('#mc-order').focus({preventScroll:true});
    }
    if(input.id==='mc-diff') {
      differences=input.checked;page();$('#mc-diff')?.focus({preventScroll:true});
    }
  }
  function recalculate(){
    if(trends&&priceTrends.fees)return priceTrends.recalculate();
    page();
    const scroller=$('.mc-scroll');
    if(scroller)scroller.scrollTop=0;
  }
  function sortCost(period){
    if(trends&&priceTrends.fees)return priceTrends.recalculate(period);
    priceOrder=period+(priceOrder===period+':1'?':-1':':1');
    page(true);
  }
  return {init,render:renderComparison,button,click,change,search,select,recalculate,sortCost,hash,has:id=>ids.includes(id)};
})();
