'use strict';
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = (name,cls='icon') => '<svg aria-hidden="true" class="'+cls+'"><use href="#i-'+name+'"/></svg>';
const logo = v => icon(v.icon,'logo '+(['grok','openai','kimi-color','xiaomimimo'].includes(v.icon)?'mono':''));
const ico = {全部:'layout-grid',语言:'messages-square',多模态:'boxes',图像:'image',视频:'video',音频:'audio-lines'};
const tabs = {timeline:'发布时间线',list:'模型列表',prices:'价格历史',ranking:'降价排行',compare:'厂商对比',models:'模型对比',saved:'我的收藏'};
const eventNames = {primary:'全部记录',release:'模型发布',api:'API 上线',weights:'权重发布日',platform:'平台上线',research:'研究发布',card:'模型卡与接入记录'};
const weekdays = ['周日','周一','周二','周三','周四','周五','周六'];
let db, byVendor, latest, years, saved, timer;
const st = {view:'timeline', year:'', vendor:0, cat:'全部', kind:'primary', desc:true, query:''};
const toDate = d => d.replace(/-/g,'.');
const findModel = id => db.models.find(m=>m.id===id);
const dayDiff = (a,b) => a?.length===10 && b?.length===10 ? Math.round((Date.parse(a)-Date.parse(b))/86400000) : null;
function when(m){
  const records=['模型卡记录','社区记录','接入记录','迁移记录'];
  const platforms=['平台上线','第三方上架','平台接入'];
  if(st.kind==='weights') return m.events.find(e=>e.kind==='开放权重');
  if(st.kind==='api') return m.events.find(e=>e.is_api);
  if(st.kind==='research') return m.events.find(e=>['研究发布','研究论文','技术报告','系统卡发布'].includes(e.kind));
  if(st.kind==='platform') return m.events.find(e=>platforms.includes(e.kind));
  if(st.kind==='card') return m.events.find(e=>records.includes(e.kind));
  if(st.kind==='release') return m.events.find(e=>!records.includes(e.kind)&&!platforms.includes(e.kind)&&
    !['研究发布','研究论文','技术报告','系统卡发布','API 下线'].includes(e.kind));
  return m.primary;
}
function notify(t){
  $('#toast').textContent=t; $('#toast').classList.add('shown');
  clearTimeout(timer);timer=setTimeout(()=>$('#toast').classList.remove('shown'),2100);
}
function toTop(){window.scrollTo({top:0,behavior:'instant'})}
function defaultYear(){
  return st.view==='compare'?latest:st.view==='timeline'?'recent':'all';
}
function inYear(date,year){
  return year==='all'||(year==='recent'?date.slice(0,4)>='2023':date.startsWith(year));
}
function clearFilters(){
  Object.assign(st,{cat:'全部',query:'',vendor:0,kind:'primary',year:defaultYear(),desc:true});
  $('#query').value='';
}
function navigate(view){
  if(view!==st.view || view==='timeline'){
    st.view=view; clearFilters();
    if(view==='compare') st.year=latest;
  }
  history.replaceState(null,'','#'+view);
  render();toTop();
}
function init(data){
  db=data;byVendor=prepareModels(db);
  years=[...new Set(db.models.flatMap(m=>m.events.map(e=>e.date.slice(0,4))))].sort().reverse();latest=years[0];
  saved=new Set(db.saved);
  if(!db.local)try{saved=new Set(JSON.parse(localStorage.modelSaved||'[]'))}catch{}
  modelPrices.init(db.exchange);
  apiCost.init();
  if(!snapshot)tabs.shares='分享记录';
  st.view=modelCompare.init();
  st.year=defaultYear();
  $('#stats').innerHTML='<span>收录 <b>'+db.vendors.length+'</b> 家厂商</span> · <span><b>'+db.models.length+'</b> 个模型版本</span><i></i><span class="updated">更新于 '+toDate(db.checked)+'</span>';
  $('#loading').hidden=true;$('#work').hidden=false;
  render();
}
function select(field,options,svg,cls=''){
 return '<label class="select '+cls+'">'+(svg?icon(svg):'')+'<span>'+esc(options[st[field]])+'</span>'+icon('chevron-down')+
 '<select data-field="'+field+'" aria-label="'+({year:'筛选年份',vendor:'筛选厂商',kind:'选择日期口径'})[field]+'">'+
 Object.entries(options).sort((a,b)=>field==='year'?yearOrder(b[0])-yearOrder(a[0]):0).map(([key,label])=>'<option value="'+key+'" '+(String(st[field])===key?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>';
}
function yearOrder(value){return value==='recent'?10001:value==='all'?10000:Number(value)}
function filterRow(){
  let y=Object.fromEntries(years.map(yr=>[yr,yr+' 年']));
  if(st.view!=='compare') y.all='全部年份';
  if(st.view==='timeline') y.recent='2023 至今';
  const vendors=Object.fromEntries(db.vendors.map(v=>[v.id,v.name]));
  $('#toolbar').innerHTML='<div class="categories">'+Object.keys(ico).map(c=>'<button class="category '+(st.cat===c?'active':'')+'" aria-pressed="'+(st.cat===c)+'" data-cat="'+c+'">'+icon(ico[c])+c+'</button>').join('')+'</div>'+
    '<div class="tools">'+(st.view!=='compare'?select('vendor',{0:'全部厂商',...vendors},'building-2','mobile-filter'):'')+
    select('kind',eventNames,'')+select('year',y,'calendar-days')+(st.view==='compare'?'':'<button id="sort" class="sort" title="'+(st.desc?'最新优先，切换到最早优先':'最早优先，切换到最新优先')+'">'+icon(st.desc?'arrow-down-narrow-wide':'arrow-up-narrow-wide')+'</button>')+'</div>';
}
function render(){
  const compare=st.view==='compare';
  $('#nav').innerHTML=Object.entries(tabs).map(([id,title])=>'<button data-nav="'+id+'" class="'+(id===st.view?'active':'')+'" '+(id===st.view?'aria-current="page"':'')+'>'+title+'</button>').join('');
  $('h1').textContent=({timeline:'AI 模型发布年鉴',list:'模型列表',prices:'价格历史',ranking:'模型降价排行榜',compare:'厂商发布时间对比',models:'模型对比',saved:'我的收藏',shares:'分享记录'})[st.view];
  $('#work').classList.toggle('compare',compare);
  $('#companies').hidden=compare||st.view==='models';
  $('#clear').hidden=!st.query;
  $('kbd').hidden=!!st.query;
  if($('#fee-panel'))$('#fee-panel').hidden=!['list','models','ranking'].includes(st.view);
  const comparing=modelCompare.render();
  const listing=modelList.render();
  const ranking=modelRanking.render();
  const records=shareRecords.render();
  if(modelHistory.render()||listing||comparing||ranking||records)return;
  filterRow();
  const q=st.query.toLowerCase().replace(/[\s._-]/g,'');
  const filtered=db.models.filter(m=>m.search.includes(q) && (st.view!=='saved'||saved.has(m.id)) && (st.cat==='全部'||st.cat===m.category) && when(m));
  let subset=filtered.filter(m=>inYear(when(m).date,st.year));
  const counts=new Map();
  for(const m of filtered)if(!st.vendor||m.vendor_id===st.vendor){
    const y=when(m).date.slice(0,4);
    counts.set(y,(counts.get(y)||0)+1);
  }
  const vendors=[{id:0,name:'全部厂商'},...db.vendors];
  $('#companies').innerHTML='<h2>模型厂商'+(st.vendor?'<button data-vendor="0">重置</button>':icon('sliders-horizontal'))+'</h2>'+
   vendors.map(v=>'<button class="company '+(st.vendor===v.id?'selected':'')+'" data-vendor="'+v.id+'" aria-pressed="'+(st.vendor===v.id)+'">'+(v.id?logo(v):icon('layout-grid'))+esc(v.name)+'<small>'+subset.filter(m=>!v.id||m.vendor_id===v.id).length+'</small></button>'+(v.id?'':'<hr>')).join('');
  if(st.vendor&&!compare)subset=subset.filter(m=>m.vendor_id===st.vendor);
  subset.sort((a,b)=>{
    let x=when(a).date,y=when(b).date;
    if(x.slice(0,7)===y.slice(0,7)&&x.length!==y.length)return y.length-x.length;
    return (st.desc?-1:1)*x.localeCompare(y)
  });
  const noSaved=st.view==='saved'&&!saved.size;
  $('#results').innerHTML=(!compare&&(subset.length||counts.size)) ? feed(subset,counts) : subset.length ? chart(subset):
    '<div class="empty">'+icon(noSaved?'bookmark':'search')+'<h2>'+(noSaved?'还没有收藏模型':'没有匹配的模型')+'</h2><p>'+(noSaved?'点击模型卡片右上角的书签，即可在这里查看。':'换个关键词，或清除当前的筛选条件。')+'</p><button class="primary" '+(noSaved?'data-nav="timeline"':'data-reset')+'>'+(noSaved?'浏览时间线':'清除筛选')+'</button></div>';
  updateMonth();
}
function savedButton(m){
 const yes=saved.has(m.id);
 return '<button class="iconbtn '+(yes?'saved':'')+'" data-save="'+m.id+'" title="'+(yes?'取消收藏':'收藏模型')+'" aria-label="'+(yes?'取消收藏 ':'收藏 ')+esc(m.name)+'" aria-pressed="'+yes+'">'+icon('bookmark')+'</button>';
}
function tags(m){
 return '<span class="badge '+badge[m.category]+'">'+m.category+'</span>'+(isOpen(m)?'<span class="badge open">开放权重</span>':'');
}
function card(m){
 const e=when(m);
 const origin=e.sources.map(id=>db.sources[id]);
 const src=origin.find(s=>s.publisher===m.vendor.name)||origin[0];
 return '<article class="card"><div class="tile">'+logo(m.vendor)+'</div><div class="card-content"><div class="title-row"><button class="modelname" data-model="'+m.id+'">'+esc(m.name)+'</button>'+tags(m)+'</div>'+
 '<div class="cardline"><span>'+esc(m.vendor.name)+'</span>'+(e.kind==='开放权重'?'':'<span>'+esc(e.kind)+'</span>')+''+(m.context_len?'<span>'+esc(m.context_len)+' 上下文</span>':'')+'</div><p class="desc">'+esc(m.summary)+'</p></div>'+
 '<div class="opts">'+modelCompare.button(m)+savedButton(m)+'<a href="'+esc(src.url)+'" target="_blank" rel="noopener noreferrer" title="官方原文 · '+esc(src.publisher)+'" aria-label="查看 '+esc(m.name)+' 的官方原文">'+icon('arrow-up-right')+'</a></div></article>'
}
function feed(rows,counts){
 const months=new Map();
 for(const m of rows){
   let d=when(m).date,key=d.slice(0,7);
   if(!months.has(key))months.set(key,new Map());
   const days=months.get(key);
   if(!days.has(d))days.set(d,[]);
   days.get(d).push(m);
 }
 const rail='<div class="monthnav" aria-label="时间线快速跳转"><div class="yearnav" role="group" aria-label="年份快速跳转">'+
   (st.desc?years:[...years].reverse()).map(y=>{
     const count=counts.get(y)||0;
     return '<button data-jump-year="'+y+'" '+(count?'':'disabled')+' title="'+y+' 年 · '+count+' 个模型">'+y+'</button>';
   }).join('')+'</div><div class="monthlinks" role="group" aria-label="月份快速跳转"></div></div>';
 let out='<div class="feed">'+rail+'<div>';
 if(!rows.length)out+='<div class="empty"><h2>所选年份没有匹配的模型</h2><button class="primary" data-all-years>查看全部年份</button></div>';
 for(const [ym,days] of months){
   let n=Array.from(days.values()).flat().length;
   out+='<section class="month" id="m'+ym+'"><div class="month-title"><h2>'+ym.slice(0,4)+' 年 '+Number(ym.slice(5))+' 月</h2><span class="count">'+n+'</span></div>';
   for(const [day,items] of days){
     const exact=day.length===10;
     out+='<div class="day"><time class="date" datetime="'+day+'"><strong>'+(exact?day.slice(5).replace('-','.'):(Number(day.slice(5))+' 月'))+'</strong><small>'+(exact?weekdays[new Date(day+'T12:00:00').getDay()]:'仅到月')+'</small></time><div class="daystack">'+items.map(card).join('')+'</div></div>';
   }
   out+='</section>';
 }
 return out+'</div></div>';
}
function jumpYear(year){
 if(!year||!inYear(year,st.year)){
   st.year='all';
   render();
 }
 const target=year?$('.month[id^="m'+year+'"]'):$('.month');
 target?.scrollIntoView({behavior:'instant',block:'start'});
 updateMonth();
}
let frame;
function updateMonth(){
 const rail=$('.monthlinks');
 $('#top').hidden=scrollY<500;
 if(!rail)return;
 const sections=$$('.month');
 if(!sections.length)return;
 let sec=sections[0];
 for(const s of sections)if(s.getBoundingClientRect().top<=innerHeight*0.35)sec=s;
 if(scrollY+innerHeight>=document.documentElement.scrollHeight-8)sec=sections.at(-1);
 const y=sec.id.slice(1,5),key=y+(st.desc?'-d':'-a');
 if(rail.dataset.key!==key){
   rail.dataset.key=key;
   for(const b of $$('.yearnav button')){
     const active=b.dataset.jumpYear===y;
     b.classList.toggle('active',active);
     if(active)b.setAttribute('aria-current','date');else b.removeAttribute('aria-current');
     if(active&&b.parentElement.scrollWidth>b.parentElement.clientWidth)b.parentElement.scrollLeft=b.offsetLeft-(b.parentElement.clientWidth-b.offsetWidth)/2;
   }
   rail.innerHTML=Array.from({length:12},(_,i)=>{
     const n=st.desc?12-i:1+i,id='m'+y+'-'+String(n).padStart(2,'0');
     return '<button data-jump="'+id+'" '+(document.getElementById(id)?'':'disabled')+'>'+n+' 月</button>'
   }).join('');
 }
 for(const b of rail.querySelectorAll('button')) b.classList.toggle('active',b.dataset.jump===sec.id);
}
window.addEventListener('scroll',()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(updateMonth)},{passive:true});
function monthModels(vendor,month){
 return db.models.filter(m=>m.vendor_id===vendor&&when(m)?.date.startsWith(month)&&(st.cat==='全部'||st.cat===m.category)&&m.search.includes(st.query.toLowerCase().replace(/[\s._-]/g,''))).sort((a,b)=>when(b).date.localeCompare(when(a).date));
}
function chart(rows){
 const months=Array.from({length:12},(_,i)=>st.year+'-'+String(i+1).padStart(2,'0'));
 const vendors=db.vendors.map(v=>[v,rows.filter(m=>m.vendor_id===v.id)]).sort((a,b)=>b[1].length-a[1].length);
 const head='<div class="lane head"><div>模型厂商</div>'+months.map((m,i)=>'<div>'+(i+1)+' 月</div>').join('')+'<div>合计</div></div>';
 const body=vendors.map(([v,models])=>'<div class="lane"><div>'+logo(v)+esc(v.name)+'</div>'+months.map(ym=>{
   const arr=models.filter(m=>when(m).date.startsWith(ym));
   const n=arr.length,detail=arr.map(m=>m.name).join('、');
   return '<div>'+(n?'<button style="--n:'+Math.min(n,4)+'" data-cell="'+v.id+'_'+ym+'" title="'+esc(detail)+'" aria-label="'+esc(v.name)+' '+ym+' '+n+' 条记录">'+n+'</button>':'')+'</div>';
 }).join('')+'<div>'+models.length+'</div></div>').join('');
 return '<section class="comparebox"><div class="chart-title"><h2>'+st.year+' 年发布分布</h2><span>'+rows.length+' 条记录</span></div><div class="scrollchart"><div class="chart">'+head+body+'</div></div><p class="key">按已收录记录统计，点击数字查看当月模型。<span>少</span><i></i><i></i><i></i><i></i>多</p></section>';
}
const modal=$('#modal');
const closeBtn='<button class="iconbtn" data-close aria-label="关闭">'+icon('x')+'</button>';
function show(markup){
 modal.innerHTML=markup;
 if(!modal.open)modal.showModal();
 modal.scrollTop=0;
 modal.querySelector('[data-close]').focus({preventScroll:true});
}
function showGroup(value){
 const [id,month]=value.split('_'),rows=monthModels(+id,month);
 show('<div class="drawer-head"><h2 id="dialogtitle">'+esc(byVendor[id].name)+' · '+month.replace('-',' 年 ')+' 月</h2>'+closeBtn+'</div>'+rows.map(m=>'<div class="group-entry"><small>'+toDate(when(m).date)+'</small>'+card(m)+'</div>').join(''));
}
const specNames={context_len:'上下文窗口',max_input:'最大输入',max_output:'最大输出',input_types:'输入类型',output_types:'输出类型',openness:'权重开放情况',license:'模型许可',weights_url:'权重仓库',api_price:'API 价格',availability:'API 状态',position_limit:'配置上限',features:'支持能力'};
function refLink(url,text){
 return '<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(text)+' '+icon('arrow-up-right')+'</a>';
}
function specPanel(m){
 const s=m.spec;
 if(!s)return '';
 const ev=s.evidence;
 const item=(key,value)=>{
   const proof=ev[key];
   const flag=proof?.rank===5 && key!=='openness'?'按任务归类':proof?.rank===28?'第三方托管':proof?.rank===25?'主要模态':proof?.rank<=55 && proof.rank>5?'目录参考':'';
   const suffix=['context_len','max_input','max_output'].includes(key)&&value?' tokens':'';
   return '<div class="prop"><span>'+specNames[key]+'</span><b>'+(value?esc(value)+suffix:'<em>暂无可靠数据</em>')+(flag?'<small>'+flag+'</small>':'')+'</b></div>';
 };
 let section='<h3>模型规格</h3><div class="props specs">'+
   item('input_types',s.input_types)+item('output_types',s.output_types);
 if(m.context_len||m.max_output||s.max_input||['语言','多模态'].includes(m.category)){
   section+=item('context_len',m.context_len)+(s.max_input?item('max_input',s.max_input):'')+item('max_output',m.max_output);
 }
 if(s.features)section+=item('features',s.features);
 if(s.availability)section+=item('availability',s.availability);
 section+='</div>';
 if(s.position_limit){
  section+='<p class="spec-tip">权重配置中的序列或位置上限为 '+esc(s.position_limit)+'。实际可用长度取决于部署方式。</p>';
 }
 section+='<h3>开源与许可</h3><div class="props specs">'+item('openness',s.openness)+(s.license?item('license',s.license):'')+'</div>';
 if(s.weights_url)section+='<div class="spec-tip">'+refLink(s.weights_url,'官方模型仓库')+'</div>';
 if(isOpen(m))section+='<p class="spec-tip">开放权重不代表训练数据与代码全部公开，商用和再分发请核对许可。</p>';
 const tablesHtml=tables=>tables.map((t,i)=>{
    const body='<div class="cost-grid" tabindex="0"><table><thead><tr>'+t.head.map(k=>'<th>'+esc(k)+'</th>').join('')+'</tr></thead><tbody>'+
     t.rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    return i?'<details class="cost-extra"><summary>'+esc(t.caption||'其他计费项')+'</summary>'+body+'</details>':
     (t.caption?'<p class="cost-label">'+esc(t.caption)+'</p>':'')+body;
   }).join('');
 const pricing=ev.api_price, past=s.historical_price;
 section+='<h3>API 价格</h3>';
 if(s.api_price){
   const summary=modelPrices.rows(m,true);
   section+='<div class="cost-source">'+refLink(pricing.url,pricing.source)+'<time>'+esc(toDate(pricing.date.slice(0,10)))+' 记录</time></div>';
   section+=modelHistory.entry(m);
   const tariff=modelPrices.tariff(m);
   if(summary)section+='<div class="fx-detail"><div class="mc-rates fx-rows">'+summary+'</div><p>'+esc(tariff.blocked?'超出可估算范围，展示首档':tariff.band||'基础报价')+' · '+(modelPrices.currency()?'按'+priceCurrencies[modelPrices.currency()]+'显示':'原币显示')+'，完整计价条件见下方原价表</p></div>';
   section+='<h4 class="fx-table-title">原始报价</h4>'+tablesHtml(s.api_price);
   section+='<p class="spec-tip">展示最近收录的报价。地区、上下文长度和调用模式可能影响费用。历史报价不代表当前仍可调用。</p>';
 }else if(!past)section+='<p class="spec-tip">尚未收录该版本的当前报价。</p>'+modelHistory.entry(m);
 if(past){
   const proof=ev.historical_price;
   section+='<h4 class="fx-table-title">'+esc(past.label||'历史价表')+' · '+esc(toDate(past.day))+'</h4>'+
     '<div class="cost-source">'+refLink(proof.url,proof.source)+'</div>'+
     '<p class="spec-tip">'+esc(past.note)+' 历史记录仅供查阅，不计入当前费用。</p>'+
     (s.api_price?'':modelHistory.entry(m))+tablesHtml(past.tables);
 }
 const bySource=new Map();
 for(const [k,e] of Object.entries(ev)){
   if(k==='api_price'||k==='historical_price'||k==='weights_url')continue;
   const key=e.url+'|'+e.source;
   if(!bySource.has(key))bySource.set(key,{...e,fields:[]});
   bySource.get(key).fields.push(specNames[k]);
 }
 return section+'<details class="spec-refs"><summary>规格来源与记录日期</summary>'+Array.from(bySource.values(),r=>
    '<div>'+refLink(r.url,r.source)+'<p>'+esc(r.fields.join('、'))+' · '+esc(toDate(r.date.slice(0,10)))+'</p></div>').join('')+'</details>';
}
function detail(m){
 const prev=db.models.find(p=>p.name===m.predecessor);
 const gap=prev?dayDiff(m.primary.date,prev.primary.date):null;
 const props=[['研发厂商',m.vendor.name],['主要发布节点',m.primary.kind+' · '+toDate(m.primary.date)],...(!m.spec?[['上下文长度',m.context_len],['最大输出',m.max_output]]:[]),['首发价 · 输入 / 输出',m.launch_price?modelPrices.launch(m.launch_price,m.launch_currency)+' 每百万 tokens':null],['API 模型 ID',m.api_id]];
 const main='<div class="drawer-head"><div class="tile">'+logo(m.vendor)+'</div><div class="dtitle"><h2 id="dialogtitle">'+esc(m.name)+'</h2>'+tags(m)+'</div>'+modelCompare.button(m,true)+savedButton(m)+closeBtn+'</div>'+
 '<p class="lead">'+esc(m.summary)+'</p><div class="props">'+props.filter(x=>x[1]).map(([k,v])=>'<div class="prop"><span>'+k+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>'+
 (prev?'<button class="prev" data-model="'+prev.id+'">'+icon('history')+'<span>上一版本</span><b>'+esc(prev.name)+'</b>'+(gap>0?'<span>相隔 '+gap+' 天</span>':'')+icon('chevron-right')+'</button>':'');
 let events='<h3>发布记录</h3>';
 for(const e of m.events){
   events+='<div class="milestone"><div class="tdesc"><time>'+toDate(e.date)+'</time><b>'+esc(e.kind)+'</b></div><p>'+esc(e.channel)+'</p>'+(e.note?'<p>'+esc(e.note)+'</p>':'')+'<div class="linkrow">'+e.sources.map(i=>'<a href="'+esc(db.sources[i].url)+'" target="_blank" rel="noopener noreferrer">'+esc(db.sources[i].publisher)+' · 查看原文 '+icon('arrow-up-right')+'</a>').join('')+'</div></div>';
 }
 show(main+specPanel(m)+events);
}
function about(){
 const sr=db.spec_report;
 const specStatus=sr?.checked&&!snapshot?'<p>规格与报价检查于 '+esc(sr.checked.slice(0,16).replace('T',' '))+' 完成。'+sr.passed+' / '+sr.total+' 项检查成功。</p>':'';
 const reports=db.reports||[], passed=reports.filter(x=>x.status==='ok').length;
 const reportTime=reports.map(x=>x.finished_at).sort().at(-1);
 const status=(!reports.length||snapshot)?'':'<h3>官网采集</h3><p>每日北京时间 08:00 检查更新。最近一次检查于 '+esc(reportTime.slice(0,16).replace('T',' '))+' 完成。'+passed+' / '+reports.length+' 个来源读取成功。'+(passed<reports.length?'失败的来源会重试，已有记录保留。':'')+'</p>';
 show('<div class="drawer-head"><h2 id="dialogtitle">数据说明</h2>'+closeBtn+'</div><div class="about"><p>收录 '+db.vendors.length+' 家厂商的 '+db.models.length+' 个模型及独立版本，共 '+db.models.reduce((n,m)=>n+m.events.length,0)+' 条时间记录。数据截至 '+toDate(db.checked)+'。根据官方公告、开发文档和模型仓库整理，历史记录仍在补充。</p>'+status+specStatus+'<h3>规格和报价</h3><p>优先采用厂商文档、定价表和模型卡，缺失项参考公开模型目录。标有“按任务归类”的输入和输出为用途推断，可能不完整。最大输入、最大输出及上下文是不同限制，通常不能同时取到最大值。</p><p>搜索“开放权重”可查到已收录权重信息的版本。开源许可、调用限制与价格请查看各模型的规格来源。日期为本站记录日期。</p><h3>如何理解日期</h3><p>“全部记录”按各版本主要节点排列。“模型发布”排除仅有研究资料、模型卡或平台上架信息的版本。论文按作者的研究公告或投稿时间记录，模型卡按官方仓库的 README 提交时间记录，两者均不代表正式上线时间。仅有月份的资料排在当月末尾，不推算具体日期。各来源沿用原文日期。</p><p>“API 上线”和“权重发布日”只展示已核实相应节点的模型。没有权重标签不代表闭源。接入平台上架、后续转正和退役时间可在详情中查看。</p><h3>对比范围</h3><p>厂商对比按当前筛选后的模型数统计。版本间隔按本站收录的同系列可比版本计算。首发价与后续 API 报价分开记录。</p><h3>数据存储</h3><p>'+(snapshot?'当前为离线快照，收藏仅保存在本浏览器。':db.local?'模型数据与本机收藏保存在 SQLite 数据库中。':'模型数据来自年鉴数据库。我的收藏仅保存在当前浏览器中。')+'</p>'+(snapshot?'':'<a target="_blank" href="/licenses">字体与图标许可 ↗</a>')+'</div>');
}
async function bookmark(id){
 const add=!saved.has(id);
 try{
   if(db.local){
     const res=await fetch('/api/bookmarks/'+id,{method:add?'PUT':'DELETE'});
     if(!res.ok)throw Error();
   }
   const next=new Set(saved);
   if(add)next.add(id);else next.delete(id);
   if(!db.local)localStorage.modelSaved=JSON.stringify([...next]);
   saved=next;
   $$('[data-save="'+id+'"]').forEach(btn=>btn.outerHTML=savedButton(findModel(id)));
   if(st.view==='saved')render();
   modelList.savedChanged();
   if(!modal.open)notify(add?'已添加到我的收藏':'已取消收藏');
 }catch{if(modal.open)modal.close();notify('收藏未能保存，请检查本地存储。')}
}
function updateTheme(){
 const dark=document.documentElement.dataset.theme==='dark';
 $('#theme').innerHTML=icon(dark?'sun':'moon');
 $('#theme').title=dark?'切换浅色模式':'切换深色模式';
 $('#theme').setAttribute('aria-label',$('#theme').title);wave();
}
document.addEventListener('click',e=>{
 if(e.target===modal){
   const r=modal.getBoundingClientRect();
   if(e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right)modal.close();
 }
 const b=e.target.closest('button,[data-nav]');
 if(!b)return;
 const d=b.dataset;
 if(d.share!=null)return modelShare.open();
 if(b.id==='theme'){
   const t=document.documentElement.dataset.theme==='dark'?'light':'dark';
   document.documentElement.dataset.theme=t;try{localStorage.modelTheme=t}catch{} updateTheme();return;
 }
 if(!db)return;
 if(d.fx)return modelPrices.choose(d.fx);
 if(shareRecords.click(b)||modelHistory.click(b))return;
 if(apiCost.click(b))return;
 if(modelCompare.click(b)||modelList.click(b)||modelRanking.click(b))return;
 if(d.nav){e.preventDefault();if(modal.open)modal.close();navigate(d.nav);return}
 if(d.save)return bookmark(d.save);
 if(d.model)return detail(findModel(d.model));
 if(d.cell)return showGroup(d.cell);
 if(d.close!=null)return modal.close();
 if(d.about!=null)return about();
 if(d.jumpYear||d.allYears!==undefined)return jumpYear(d.jumpYear);
 if(d.jump)return document.getElementById(d.jump)?.scrollIntoView({behavior:'instant'});
 if(b.id==='top')return toTop();
 if(b.id==='sort')st.desc=!st.desc;
 else if(d.vendor!=null)st.vendor=st.vendor===+d.vendor?0:+d.vendor;
 else if(d.cat)st.cat=d.cat;
 else if(d.reset!=null)clearFilters();
 else if(b.id==='clear'){st.query='';$('#query').value='';$('#query').focus()}
 else return;
 render();if(scrollY>$('.hero').offsetHeight)$('#main').scrollIntoView();
});
document.addEventListener('change',e=>{
 modelHistory.change(e.target);
 modelCompare.change(e.target);
 modelList.change(e.target);
 modelRanking.change(e.target);
 const f=e.target.dataset.field;
 if(!f)return;
 st[f]=f==='vendor'?+e.target.value:e.target.value;
 render();
 if(f==='year')toTop();
});
$('#query').addEventListener('click',()=>modelCompare.search());
$('#query').addEventListener('input',e=>{st.query=e.target.value.trim();if(db){render();toTop()}});
document.addEventListener('keydown',e=>{
 if(modal.open)return;
 if(e.target.id==='query'&&e.key==='Enter'&&modelCompare.search())return;
 if((e.key==='/'&&!e.target.matches('input,select'))||((e.metaKey||e.ctrlKey)&&e.key==='k')){
   e.preventDefault();if(modelCompare.search())return;$('#query').focus();$('#query').select()
 }
 if(e.key==='Escape'&&e.target.id==='query'){$('#clear').click();e.target.blur()}
});

// A regularly sampled surface keeps the individual dots crisp at any device scale.
function wave(){
 const c=$('#wave'),w=c.clientWidth,h=c.clientHeight,dpr=Math.min(2,devicePixelRatio||1);
 c.width=w*dpr;c.height=h*dpr;
 const ctx=c.getContext('2d');ctx.scale(dpr,dpr);
 const dark=document.documentElement.dataset.theme==='dark',mobile=w<680;
 const start=mobile?w*.43:Math.max(w*.32,350),width=w-start;
 const hill=(x,c,s)=>Math.exp(-Math.pow((x-c)/s,2));
 for(let j=0;j<=47;j++){
  const t=j/47;
  for(let i=0;i<width+12;i+=5.1){
   const x=i/width, u=x+0.06*t;
   const y=h*(.59 +.54*t -.43*hill(u,.36+t*.12,.13) *(.44+.45*t) -.52*hill(u,.78+t*.21,.135+.03*t) +.13*Math.sin(u*11+t*5.7-1.1)+.04*Math.sin(20*u+2*t));
   const fade=Math.min(1,Math.max(0,(x-.04)*1.9))*Math.min(1,(h-y)/25);
   if(y>h||fade<.02)continue;
   const a=fade*(.43+.39*Math.sin(.3+Math.PI*t))*(mobile?.26:.84)*(dark?.85:1);
   ctx.fillStyle='hsla('+(207+29*x+5*t)+',95%,'+(dark?72:58)+'%,'+a+')';
   ctx.beginPath();ctx.arc(start+i+Math.sin(t*3+x*6)*20 + t*28,y,.9+.32*t,0,2*Math.PI);ctx.fill();
  }
 }
}
window.addEventListener('resize',()=>{wave();updateMonth()});
// Reuse the footer's public links as icon shortcuts in the wide header.
$('.header-tools').insertBefore($('footer .project-links').cloneNode(true),$('#theme'));
updateTheme();
async function fetchCatalog(){
 for(let attempt=0;attempt<3;attempt++){
  try{
   const r=await fetch('/api/catalog');
   if(r.ok)return await r.json();
   if(r.status<500)throw Object.assign(new Error('HTTP '+r.status),{permanent:true});
   throw new Error('HTTP '+r.status);
  }catch(error){
   if(attempt===2||error.permanent)throw error;
   $('#loading').textContent='连接中断，正在重新获取模型记录…';
   await new Promise(resolve=>setTimeout(resolve,800*(attempt+1)));
  }
 }
}
async function boot(){
 try{
  const data=snapshot||await fetchCatalog();
  init(data);
 }catch(e){console.error(e);$('#loading').innerHTML='暂时无法读取模型数据。 <button onclick="location.reload()">重新加载</button>'}
}
boot();
