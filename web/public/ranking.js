'use strict';

const rankingPeriods={'7':'近 7 天','30':'近 30 天','90':'近 90 天',all:'累计降幅'};

// Work from the same comparable segment as the trend chart. Never fill a gap in sampled
// data with a price from outside the window. A dated adjustment can establish its own old rate.
function rankingWindow(points,asOf,period){
  if(!asOf||!points?.length)return null;
  const last=trendAsOf(points,asOf);
  if(!last)return null;
  let first=points[0];
  if(period!=='all'){
    const boundary=new Date(Date.parse(asOf)-Number(period)*86400000).toISOString().slice(0,10);
    if(last.day<=boundary)return null;
    const prior=trendAsOf(points,boundary);
    if(prior){
      const next=points[points.indexOf(prior)+1];
      const adjustment=next.rev.previous_prices&&['change','billing','promotion','version','added'].includes(next.rev.kind);
      first=prior.day===boundary||adjustment?prior:next;
    }
  }
  if(first.day>=last.day||first.rate.amount<=0)return null;
  const drop=100*(first.rate.amount-last.rate.amount)/first.rate.amount;
  return {first,last,drop:Number(drop.toPrecision(13))};
}
function rankingRows(catalog,asOf,filters,usage,convert){
  const result=[];
  const opts={...filters,picks:new Map()};
  const terms=(filters.query||'').toLowerCase().split(/\s+/).map(s=>s.replace(/[._-]/g,''));
  for(const row of catalog){
    const m=row.m;
    if(filters.vendor&&String(m.vendor_id)!==filters.vendor)continue;
    if(filters.category&&m.category!==filters.category)continue;
    if(!terms.every(s=>!s||m.search.includes(s)))continue;
    const line=filters.metric==='cost'?feeTrendLine(m,row,opts,'',convert,usage):trendLine(m,row,opts,'',convert);
    if(!line.range)continue;
    const windows={};
    for(const key of Object.keys(rankingPeriods))windows[key]=rankingWindow(line.range.points,asOf,key);
    if(Object.values(windows).some(Boolean))result.push({m,pick:line.pick,windows});
  }
  return result;
}
function rankChanges(rows,period){
  const visible=rows.filter(t=>t.windows[period])
    .map(t=>({...t,selected:t.windows[period]}));
  const compare=(a,b)=>b.selected.drop-a.selected.drop;
  visible.sort((a,b)=>compare(a,b)||b.selected.last.day.localeCompare(a.selected.last.day)||
    a.m.name.localeCompare(b.m.name,'zh-CN',{numeric:true})||a.m.id.localeCompare(b.m.id));
  visible.forEach((row,i)=>{
    row.place=i&&compare(row,visible[i-1])===0?visible[i-1].place:i+1;
  });
  return visible;
}

const modelRanking=(()=>{
  const metrics={input:'输入价',output:'输出价',cost:'调用费用'};
  const defaults={metric:'input',period:'all',category:'',vendor:'',source:'all',cycle:'cost',show:'cuts',sort:'desc'};
  const state={...defaults};
  const pageSize=15;
  let data,seq=0,page=1,query='';
  function route(q){
    Object.assign(state,defaults);
    for(const [k,choices] of Object.entries({period:rankingPeriods,metric:metrics,cycle:costPeriods,source:modelHistory.sources})){
      if(Object.hasOwn(choices,q.get(k)))state[k]=q.get(k);
    }
    if(db.vendors.some(v=>String(v.id)===q.get('vendor')))state.vendor=q.get('vendor');
    if(Object.hasOwn(badge,q.get('category')))state.category=q.get('category');
    if(q.get('show')==='all')state.show='all';
    if(q.get('sort')==='asc')state.sort='asc';
    modelPrices.restoreCurrency(q.get('currency'));
    if(state.metric==='cost'&&q.has('in')&&q.has('out'))apiCost.restore({
      input:q.get('in'),output:q.get('out'),hitRate:q.get('hit'),calls:q.get('calls')
    });
    page=1;
  }
  function params(){
    const q=new URLSearchParams();
    if(modelPrices.currency())q.set('currency',modelPrices.currency());
    if(state.metric==='cost'&&apiCost.usage){
      const {input,output,hitRate,calls}=apiCost.usage;
      q.set('in',input);q.set('out',output);q.set('hit',hitRate);q.set('calls',calls);
    }
    return q;
  }
  function save(){
    const q=params();
    for(const [k,v] of Object.entries(state))if(v!==defaults[k])q.set(k,v);
    history.replaceState(null,'','#ranking'+(q.size?'?'+q:''));
  }
  function chart(rows){
    const q=params();
    q.set('ids',rows.map(t=>t.m.id).join(','));
    q.set('source',state.source);
    const fees=state.metric==='cost';
    q.set('chart',fees?'cost':'price');
    if(fees)q.set('cycle',state.cycle);else q.set('metric',state.metric);
    for(const t of rows)q.append('pick',[t.m.id,t.pick.tier,t.pick.lane].join(':'));
    return '#models?'+esc(q.toString());
  }
  function select(key,name,options){
    return '<label class="ph-select"><span>'+esc(options[state[key]])+'</span>'+icon('chevron-down')+
      '<select data-rank-filter="'+key+'" aria-label="'+name+'">'+Object.entries(options).map(([k,v])=>
        '<option value="'+esc(k)+'" '+(k===state[key]?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>';
  }
  function buttons(key,title,items){
    return '<div class="tc-tabs" role="group" aria-label="'+title+'">'+Object.entries(items).map(([k,v])=>
      '<button data-rank="'+key+'" data-value="'+k+'" aria-pressed="'+(state[key]===k)+'">'+v+'</button>').join('')+'</div>';
  }
  function toolbar(){
    const vendors=Object.fromEntries([['','全部厂商'],...db.vendors.map(v=>[v.id,v.name])]);
    const cats=Object.fromEntries([['','全部类型'],...Object.keys(badge).map(c=>[c,c])]);
    $('#toolbar').innerHTML=buttons('metric','降价指标',metrics)+'<div class="rk-filters">'+
      select('vendor','按厂商筛选',vendors)+select('category','按模型类型筛选',cats)+
      select('source','报价来源',modelHistory.sources)+'<button class="rk-reset" data-rank="reset">重置</button></div>';
  }
  const amount=p=>state.metric==='cost'?apiCost.formatAmount(p.price.amount,p.price.code,costField[state.cycle]):modelPrices.amount(p.price);
  function pct(n){
    if(!n)return '持平';
    return (n<0?'−':'')+(Math.abs(n)<.01?'&lt;0.01':parseFloat(Math.abs(n).toFixed(2)))+'%';
  }
  function valueCell(row,k){
    const w=row.windows[k],active=k===state.period;
    const desc=w?toDate(w.first.day)+' '+amount(w.first)+' → '+toDate(w.last.day)+' '+amount(w.last):'该区间没有足够的同档报价';
    const tone=!w||!w.drop?'':w.drop>0?' rk-cut':' rk-up';
    return '<td class="rk-value'+tone+(active?' rk-current':'')+'" title="'+esc(desc)+'"><small>'+rankingPeriods[k]+'</small>'+
      '<b>'+(w?pct(w.drop):'—')+'</b>'+(active&&w?.drop>0?'<i style="--cut:'+Math.min(100,w.drop)+'%"></i>':'')+'</td>';
  }
  function rowHtml(row){
    const {m,pick,selected:w,place}=row;
    const fees=state.metric==='cost',rev=w.last.rev;
    const unit=fees?costPeriods[state.cycle]:modelPrices.unit(w.last.price);
    const info=pick.label+' · '+modelHistory.label(rev);
    const fallback=fees&&(w.first.rate.cost.fallback||w.last.rate.cost.fallback);
    const note=fees?[fallback?'缺缓存价按普通价':'',w.last.rate.cost.warning].filter(Boolean).join(' · '):'';
    const quote=(p,side)=>'<td class="rk-quote"><small>'+side+'</small><b>'+amount(p)+'</b><span>'+toDate(p.day)+'</span></td>';
    return '<tr><td class="rk-place"><span class="rk-p'+Math.min(4,place)+'">'+place+'</span></td>'+
      '<th scope="row"><div class="rk-model"><span class="mc-logo">'+logo(m.vendor)+'</span><div>'+
      '<a href="'+chart([row])+'" title="查看'+esc(m.name)+'走势">'+esc(m.name)+'</a><small>'+esc(m.vendor.name)+' · '+esc(m.category)+' · '+(fees?'':'每')+esc(unit)+'</small>'+
      '<small title="'+esc(info)+'">'+esc(info)+'</small>'+(note?'<small class="fee-warn">'+esc(note)+'</small>':'')+'</div></div></th>'+
      quote(w.first,'基准')+quote(w.last,'最近')+Object.keys(rankingPeriods).map(k=>valueCell(row,k)).join('')+
      '<td class="rk-actions">'+modelCompare.button(m)+'</td></tr>';
  }
  function sortHeader(k,label){
    const active=state.period===k;
    const direction=state.sort==='asc'?'ascending':'descending';
    const arrow=active?(state.sort==='asc'?'↑':'↓'):'↕';
    return '<th scope="col" aria-sort="'+(active?direction:'none')+'"><button data-rank="order" data-value="'+k+
      '" aria-label="按'+label+'降幅排序">'+label+' <span>'+arrow+'</span></button></th>';
  }
  function draw(){
    if(st.view!=='ranking'||!data)return;
    const {catalog,latestDay}=data;
    const fees=state.metric==='cost',all=state.show==='all';
    const rows=fees&&!apiCost.usage?[]:rankingRows(catalog,latestDay,{...state,query:st.query},apiCost.usage,modelPrices.price);
    const ranked=rankChanges(rows,state.period);
    const drops=ranked.filter(row=>row.selected.drop>0);
    const shown=all?ranked:drops;
    const entries=state.sort==='asc'?[...shown].sort((a,b)=>b.place-a.place):shown;
    const pages=Math.ceil(entries.length/pageSize);
    page=Math.max(1,Math.min(pages,page));
    if(fees)apiCost.panel(ranked.length,state.cycle,null,true);
    else if($('#fee-panel'))$('#fee-panel').hidden=true;
    const hasFilters=state.vendor||state.category||state.source!=='all'||st.query;
    const invalid=fees&&!apiCost.usage;
    const none=invalid?'请先修正上方用量。':fees&&state.cycle!=='cost'&&!apiCost.usage.calls?'每日调用为零，无法计算费用降幅。':
      !ranked.length?'当前条件下没有足够的可比报价。':'这段时间内没有观察到降价。';
    const empty='<div class="rk-empty"><p>'+none+'</p>'+(!invalid?(
      (ranked.length&&!all?'<button class="category" data-rank="show" data-value="all">查看全部可比</button>':'')+
      (state.period!=='all'?'<button class="category" data-rank="period" data-value="all">看累计降幅</button>':'')+
      (hasFilters?'<button class="category" data-rank="reset">重置筛选</button>':'')):'')+'</div>';
    const periods=Object.fromEntries(Object.entries(rankingPeriods).map(([k,v])=>[k,v+' <span aria-hidden="true" title="降价模型数">'+rows.filter(t=>t.windows[k]?.drop>0).length+'</span>']));
    const label=fees?costPeriods[state.cycle]:metrics[state.metric];
    const table='<table class="rk-table" aria-label="'+label+'降幅排行"><thead><tr><th scope="col">排名</th><th scope="col">模型 / 报价来源</th>'+
      '<th scope="col">基准'+(fees?'费用':'价格')+'</th><th scope="col">最近'+(fees?'费用':'报价')+'</th>'+
      Object.entries(rankingPeriods).map(([k,t])=>sortHeader(k,k==='all'?'累计':t)).join('')+'<th scope="col">对比</th></tr></thead><tbody>'+
      entries.slice((page-1)*pageSize,page*pageSize).map(rowHtml).join('')+'</tbody></table>';
    const pager=(n,label)=>'<button class="category" data-rank="page" data-value="'+n+'" '+(n<1||n>pages?'disabled':'')+'>'+label+'</button>';
    const top=drops.slice(0,3);
    const head='<div class="rk-head"><div><b>'+label+'降幅</b><span>截至 '+(latestDay?toDate(latestDay):'—')+' · '+ranked.length+
      ' 个可比，<strong>'+drops.length+' 个降价</strong></span></div><div>'+
      (top.length>1?'<a class="rk-link" href="'+chart(top)+'">'+priceTrends.icon+'对比前 '+top.length+' 名</a>':'')+
      '<button class="rk-toggle" data-rank="show" data-value="'+(all?'cuts':'all')+'" aria-pressed="'+all+'">全部可比</button>'+
      '<button class="rk-sort" data-rank="direction">'+icon(state.sort==='asc'?'arrow-up-narrow-wide':'arrow-down-narrow-wide')+
      (state.sort==='asc'?'降幅从低到高':'降幅从高到低')+'</button></div></div>';
    $('#results').innerHTML='<section class="rk-board">'+modelPrices.strip(buttons('period','降幅排序区间',periods))+head+
      (entries.length?table:empty)+(pages>1?'<div class="rk-pager">'+pager(page-1,'上一页')+'<span>'+page+' / '+pages+'</span>'+pager(page+1,'下一页')+'</div>':'')+
      '</section><div class="rk-note">每个模型按默认可比档位计一次。降幅 =（基准值 − 最近值）÷ 基准值。累计从最早可比报价起算，近期开端缺报价时取区间内首条记录，有明确调价记录时可追溯到同档上次报价。'+
      '区间旁数字为降价模型数，负值表示涨价，缺记录或零基准显示「—」。第三方目录变动仅供参考。'+
      (fees?'同一用量下按各日价格估算，月费按 30 天计。缺缓存价时按普通输入价估算，不含缓存写入及存储费用。':'')+'</div>';
    save();
    updateMonth();
  }
  function render(){
    const on=st.view==='ranking',id=++seq;
    document.body.classList.toggle('rk-view',on);
    if(!on)return false;
    $('#companies').hidden=true;
    if(query!==st.query){page=1;query=st.query;}
    if($('#fee-panel')&&state.metric!=='cost')$('#fee-panel').hidden=true;
    toolbar();
    if(!data)$('#results').innerHTML='<div class="rk-empty">正在读取历史报价…</div>';
    modelHistory.dataset().then(result=>{
      if(seq!==id)return;
      data=result;draw();
    },()=>{
      if(seq!==id)return;
      data=null;
      $('#results').innerHTML='<div class="rk-empty">无法加载报价。<button class="category" data-rank="retry">重试</button></div>';
    });
    return true;
  }
  function change(b){
    const key=b.dataset.rankFilter;
    if(!key||st.view!=='ranking')return;
    state[key]=b.value;page=1;toolbar();draw();
    $('[data-rank-filter="'+key+'"]')?.focus({preventScroll:true});
  }
  function click(b){
    const {rank:key,value}=b.dataset;
    if(!key||st.view!=='ranking')return false;
    page=1;
    if(key==='retry'){render();return true;}
    if(key==='reset'){
      Object.assign(state,defaults);clearFilters();render();return true;
    }
    if(key==='page')page=Number(value);
    else if(key==='direction'||key==='order'&&state.period===value)state.sort=state.sort==='asc'?'desc':'asc';
    else if(key==='order'||key==='period'){state.period=value;state.sort='desc';}
    else if(key==='metric'){state.metric=value;toolbar();}
    else if(key==='show')state.show=value;
    draw();
    if(key==='page')$('.rk-head').scrollIntoView({block:'start'});
    else $('[data-rank="'+key+'"]'+(value&&key!=='show'?'[data-value="'+value+'"]':''))?.focus({preventScroll:true});
    return true;
  }
  function recalculate(cycle){
    if(cycle)state.cycle=cycle;
    page=1;draw();
  }
  return {render,route,click,change,recalculate};
})();
