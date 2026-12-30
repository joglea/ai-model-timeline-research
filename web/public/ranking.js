'use strict';

const rankingPeriods={'7':'近 7 天','30':'近 30 天','90':'近 90 天',all:'累计降幅'};
const savingColumns={drop:'费用降幅',cost:'单次节省',daily:'每日节省',monthly:'每月节省'};
const cumulativeColumns={amount:'累计节省金额',ratio:'累计节省比例',spent:'实际调用总费用'};
const defaultDirection=key=>key==='spent'?'asc':'desc';
const feeMetric=key=>key==='cost'||savingsMode(key);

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
  const savings=filters.metric==='savings',cumulative=filters.metric==='cumulative';
  if(cumulative&&intervalError(filters.from,filters.to,asOf))return result;
  // Zero calls still permit a per-request comparison and give zero day/month savings.
  const opts={...filters,cycle:savings||cumulative?'cost':filters.cycle,picks:new Map()};
  if(cumulative)opts.mode='cumulative';
  const terms=(filters.query||'').toLowerCase().split(/\s+/).map(s=>s.replace(/[._-]/g,''));
  for(const row of catalog){
    const m=row.m;
    if(filters.vendor&&String(m.vendor_id)!==filters.vendor)continue;
    if(filters.category&&m.category!==filters.category)continue;
    if(!terms.every(s=>!s||m.search.includes(s)))continue;
    const line=feeMetric(filters.metric)?feeTrendLine(m,row,opts,'',convert,usage):trendLine(m,row,opts,'',convert);
    if(!line.range||line.reason)continue;
    if((savings||cumulative)&&filters.native&&line.range.last.price.code!==filters.native+'-fee')continue;
    if(cumulative){
      // Keep the chart's exact final value, including any days before the first in-window cut.
      const {range}=savingsInterval(line,filters.from,filters.to,convert);
      if(range)result.push({m,pick:line.pick,windows:{cumulative:range}});
      continue;
    }
    const windows={};
    for(const key of Object.keys(rankingPeriods)){
      const w=rankingWindow(line.range.points,asOf,key);
      if(w&&savings)w.savings=feeSavings(w.first,w.last,usage.calls,convert);
      windows[key]=w;
    }
    if(Object.values(windows).some(Boolean))result.push({m,pick:line.pick,windows});
  }
  return result;
}
function rankChanges(rows,period,field='drop',direction='desc'){
  const visible=rows.filter(t=>t.windows[period]).map(t=>{
    const selected=t.windows[period];
    const score=period==='cumulative'?cumulativeValue(selected.last.totals,field):
      field==='drop'?selected.drop:selected.savings[field];
    return {...t,selected,score};
  });
  // A zero launch budget has no defined saving percentage in either direction.
  const compare=(a,b)=>a.score===null||b.score===null?Number(a.score===null)-Number(b.score===null):
    direction==='asc'?a.score-b.score:b.score-a.score;
  visible.sort((a,b)=>compare(a,b)||b.selected.last.day.localeCompare(a.selected.last.day)||
    a.m.name.localeCompare(b.m.name,'zh-CN',{numeric:true})||a.m.id.localeCompare(b.m.id));
  visible.forEach((row,i)=>{
    row.place=row.score===null?null:i&&compare(row,visible[i-1])===0?visible[i-1].place:i+1;
  });
  return visible;
}

function rankingView(rows,{metric,by,sort,show,period,cycle,full,from,to}){
  const cumulative=metric==='cumulative',savings=metric==='savings';
  const order=cumulative?by:savings&&by!=='drop'?cycle:'drop';
  const all=show==='all'||(show==='auto'&&order==='spent');
  if(cumulative){
    const complete=rows.filter(({windows:{cumulative:w}})=>w.start===from&&w.end===to);
    const eligible=full?complete:rows;
    const cuts=eligible.filter(row=>row.windows.cumulative.last.totals.saved>0);
    const entries=rankChanges(all?eligible:cuts,'cumulative',order,sort);
    const top=entries.filter(row=>row.place!==null).slice(0,3);
    const maxValue=entries.reduce((n,row)=>Math.max(n,row.score??0),0);
    return {order,all,entries,top,maxValue,count:eligible.length,cutCount:cuts.length,partialCount:rows.length-complete.length};
  }
  const ranked=rankChanges(rows,period,order);
  const drops=ranked.filter(row=>row.selected.drop>0);
  const shown=all?ranked:drops;
  const entries=sort==='asc'?[...shown].sort((a,b)=>b.place-a.place):shown;
  return {order,all,entries,top:drops.slice(0,3),maxValue:savings?drops[0]?.selected.savings[cycle]:0,
    count:ranked.length,cutCount:drops.length};
}

function rankingDates({catalog,latestDay},{from,to,period='all'}){
  // Keep the same calendar window when vendor, model type or usage changes.
  const start=from||periodStart(period,latestDay)||catalog.flatMap(r=>r.series.flatMap(s=>
    s.days.filter(d=>d.rev.kind==='launch').map(d=>d.day))).sort()[0]||latestDay;
  return {from:start,to:to||latestDay};
}

const modelRanking=(()=>{
  const metrics={input:'输入价',output:'输出价',cost:'调用费用',savings:'节省金额',cumulative:'累计节省'};
  const defaults={metric:'input',period:'all',from:'',to:'',full:'',category:'',vendor:'',source:'all',cycle:'cost',show:'auto',sort:'desc',by:'amount',native:'CNY'};
  const state={...defaults};
  const isSavings=()=>state.metric==='savings';
  const isCumulative=()=>state.metric==='cumulative';
  const activeColumn=()=>isCumulative()?state.by:isSavings()?(state.by==='drop'?'drop':state.cycle):state.period;
  const pageSize=15;
  const pageForOffset=offset=>1+Math.floor(offset/pageSize);
  let data,dates,seq=0,page=1,query='';
  function route(q){
    Object.assign(state,defaults);
    for(const [k,choices] of Object.entries({period:rankingPeriods,metric:metrics,cycle:costPeriods,source:modelHistory.sources})){
      if(Object.hasOwn(choices,q.get(k)))state[k]=q.get(k);
    }
    if(db.vendors.some(v=>String(v.id)===q.get('vendor')))state.vendor=q.get('vendor');
    if(Object.hasOwn(badge,q.get('category')))state.category=q.get('category');
    if(['all','cuts'].includes(q.get('show')))state.show=q.get('show');
    if(isCumulative()&&Object.hasOwn(cumulativeColumns,q.get('by')))state.by=q.get('by');
    if(isCumulative()&&q.get('full')==='1')state.full='1';
    state.sort=['asc','desc'].includes(q.get('sort'))?q.get('sort'):defaultDirection(state.by);
    if(isSavings()){
      if(!Object.hasOwn(costPeriods,q.get('cycle')))state.cycle='monthly';
      if(q.get('by')==='drop')state.by='drop';
    }
    if(savingsMode(state.metric)&&q.get('native')==='USD')state.native='USD';
    if(isCumulative()&&validDay(q.get('from'))&&validDay(q.get('to'))){
      state.from=q.get('from');state.to=q.get('to');state.period='all';
    }
    modelPrices.restoreCurrency(q.get('currency'));
    if(feeMetric(state.metric)&&q.has('in')&&q.has('out'))apiCost.restore({
      input:q.get('in'),output:q.get('out'),hitRate:q.get('hit'),calls:q.get('calls')
    });
    query=q.get('q')||'';
    page=/^[1-9]\d{0,4}$/.test(q.get('page'))?Number(q.get('page')):1;
  }
  function params(){
    const q=new URLSearchParams();
    if(modelPrices.currency())q.set('currency',modelPrices.currency());
    if(feeMetric(state.metric)&&apiCost.usage){
      const {input,output,hitRate,calls}=apiCost.usage;
      q.set('in',input);q.set('out',output);q.set('hit',hitRate);q.set('calls',calls);
    }
    return q;
  }
  function save(){
    const q=params();
    if(st.query)q.set('q',st.query);
    if(page>1)q.set('page',page);
    for(const [k,v] of Object.entries(state))if(v!==defaults[k])q.set(k,v);
    if(isSavings())q.set('cycle',state.cycle);
    if(!isCumulative()){q.delete('from');q.delete('to');q.delete('full');}
    else{
      q.delete('cycle');
      if(state.by==='spent')q.set('sort',state.sort);
    }
    history.replaceState(null,'','#ranking'+(q.size?'?'+q:''));
  }
  function chartParams(){
    const q=params();
    q.set('source',state.source);
    const fees=feeMetric(state.metric);
    q.set('chart',fees?'cost':'price');
    if(isCumulative()){
      q.set('mode','cumulative');q.set('by',state.by);q.set('from',dates.from);q.set('to',dates.to);
      if(!modelPrices.currency())q.set('unit',state.native+'-fee');
    }else if(fees)q.set('cycle',state.cycle);
    else q.set('metric',state.metric);
    return q;
  }
  function openSavings(){
    if(isCumulative())priceTrends.restore(chartParams());
    else priceTrends.openSavings(state.cycle);
  }
  function chart(rows){
    const q=chartParams();
    q.set('ids',rows.map(t=>t.m.id).join(','));
    for(const t of rows)q.append('pick',[t.m.id,t.pick.tier,t.pick.lane].join(':'));
    return '#models?'+esc(q.toString());
  }
  function select(key,name,options,value=state[key]){
    return '<label class="ph-select"><span>'+esc(options[value])+'</span>'+icon('chevron-down')+
      '<select data-rank-filter="'+key+'" aria-label="'+name+'">'+Object.entries(options).map(([k,v])=>
        '<option value="'+esc(k)+'" '+(k===value?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>';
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
      select('source','报价来源',modelHistory.sources)+'<button class="rk-reset" data-rank="reset">重置</button>'+modelShare.button()+'</div>';
  }
  function amount(p){
    if(!feeMetric(state.metric))return modelPrices.amount(p.price);
    const field=costField[state.cycle];
    const converted=isSavings()?modelPrices.price({amount:p.rate.cost[field],code:p.rate.code}):p.price;
    return apiCost.formatAmount(converted.amount,converted.code,field);
  }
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
  function savingCell(w,key,maxSaving){
    const active=key===activeColumn(),percent=key==='drop';
    const value=percent?w.drop:w.savings[key];
    const tone=value>0?' rk-cut':value<0?' rk-up':'';
    const text=percent?pct(value):(value<0?'−':'')+apiCost.formatAmount(Math.abs(value),w.savings.code,costField[key]);
    const bar=active&&value>0?'<i style="--cut:'+(percent?Math.min(100,value):100*value/maxSaving)+'%"></i>':'';
    return '<td class="rk-value'+tone+(active?' rk-current':'')+'"><small>'+savingColumns[key]+'</small><b>'+text+'</b>'+bar+'</td>';
  }
  function cumulativeCells(w,maxValue){
    const {totals:t,price}=w.last;
    const money=n=>totalMoney(n,price.code);
    function cell(key){
      const value=cumulativeValue(t,key),active=state.by===key;
      const text=key==='ratio'?(value===null?'—':pct(value)):money(value);
      const tone=key==='spent'?' rk-spent':value>0?' rk-cut':value<0?' rk-up':'';
      const bar=active&&value>0?'<i style="--cut:'+(key==='ratio'?Math.min(100,value):100*value/maxValue)+'%"></i>':'';
      return '<td class="rk-value'+tone+(active?' rk-current':'')+'"><small>'+cumulativeColumns[key]+
        '</small><b>'+text+'</b>'+bar+'</td>';
    }
    return '<td class="rk-quote rk-span"><small>计入区间</small><b>'+t.days.toLocaleString('zh-CN')+' 天</b>'+
      '<span>'+toDate(w.start)+' – '+toDate(w.end)+'</span></td>'+
      '<td class="rk-quote"><small>首发价预算</small><b>'+money(t.base)+'</b></td>'+
      cell('spent')+cell('ratio')+cell('amount');
  }
  function rowHtml(row,maxValue){
    const {m,pick,selected:w,place}=row;
    const fees=feeMetric(state.metric),rev=w.last.rev;
    const cumulative=isCumulative();
    const unit=cumulative?'':fees?costPeriods[state.cycle]:modelPrices.unit(w.last.price);
    const info=pick.label+' · '+modelHistory.label(rev);
    const fallback=cumulative?w.fallback:fees&&(w.first.rate.cost.fallback||w.last.rate.cost.fallback);
    const note=fees?[w.partial?'转分时计价，提前截止':'',fallback?'缺缓存价按普通价':'',w.last.rate.cost.warning].filter(Boolean).join(' · '):'';
    const quote=(p,side)=>'<td class="rk-quote"><small>'+side+'</small><b>'+amount(p)+'</b><span>'+toDate(p.day)+'</span></td>';
    return '<tr><td class="rk-place"><span class="rk-p'+Math.min(4,place??4)+'">'+(place??'—')+'</span></td>'+
      '<th scope="row"><div class="rk-model"><span class="mc-logo">'+logo(m.vendor)+'</span><div>'+
      '<a href="'+chart([row])+'" title="查看'+esc(m.name)+'走势">'+esc(m.name)+'</a><small>'+esc(m.vendor.name)+' · '+esc(m.category)+(unit?' · '+(fees?'':'每')+esc(unit):'')+'</small>'+
      '<small title="'+esc(info)+'">'+esc(info)+'</small>'+(note?'<small class="fee-warn">'+esc(note)+'</small>':'')+'</div></div></th>'+
      (cumulative?cumulativeCells(w,maxValue):
        quote(w.first,'基准')+quote(w.last,'最近')+(isSavings()?Object.keys(savingColumns).map(k=>savingCell(w,k,maxValue)):
          Object.keys(rankingPeriods).map(k=>valueCell(row,k))).join(''))+
      '<td class="rk-actions">'+modelCompare.button(m)+'</td></tr>';
  }
  function sortHeader(k,label){
    const active=activeColumn()===k;
    const direction=state.sort==='asc'?'ascending':'descending';
    const arrow=active?(state.sort==='asc'?'↑':'↓'):'↕';
    return '<th scope="col" aria-sort="'+(active?direction:'none')+'"><button data-rank="order" data-value="'+k+
      '" aria-label="按'+label+(savingsMode(state.metric)?'':'降幅')+'排序">'+label+' <span>'+arrow+'</span></button></th>';
  }
  function periodTabs(rows){
    const labels=Object.entries(rankingPeriods).map(([k,v])=>{
      const count=rows.filter(t=>t.windows[k]?.drop>0).length;
      return [k,(isSavings()&&k==='all'?'全部时间':v)+' <span aria-hidden="true" title="降价模型数">'+count+'</span>'];
    });
    return buttons('period','对比区间',Object.fromEntries(labels));
  }
  function columns(fees){
    if(isCumulative())return '<th scope="col">计入区间</th><th scope="col">首发价预算</th>'+
      ['spent','ratio','amount'].map(k=>sortHeader(k,cumulativeColumns[k])).join('');
    const quoteLabel=isSavings()?({cost:'单次费用',daily:'日费',monthly:'月费'})[state.cycle]:fees?'费用':'价格';
    return '<th scope="col">基准'+quoteLabel+'</th><th scope="col">最近'+(fees?quoteLabel:'报价')+'</th>'+
      Object.entries(isSavings()?savingColumns:rankingPeriods).map(([k,t])=>sortHeader(k,k==='all'?'累计':t)).join('');
  }
  function note(){
    const formula=isCumulative()?
      '累计节省 = 计入天数内按首发价的预算 − 按每日历史报价计算的费用。每个模型从所选开始日与首发日中较晚的一天起算，含结束日。'+
      '调价当天使用新价，其余日期沿用最近同档报价。缺可比首发价或后续报价的模型不参与排名，已知改为分时计价后停止估算。'+
      '累计节省比例 = 累计节省金额 ÷ 首发价预算。预算为零时不参与比例排名。实际调用总费用按计入天数和历史价估算，计入天数不同会影响总额。'+
      '先排名再舍入，负节省表示多支出。所有日期使用同一参考汇率。':
      (isSavings()?'单次节省 = 基准单次费用 − 最近单次费用。每日节省按调用次数换算，每月按 30 天计算。所有金额先计算再舍入。':'')+
      '每个模型按默认可比档位计一次。降幅 =（基准值 − 最近值）÷ 基准值。累计从最早可比报价起算，近期开端缺报价时取区间内首条记录，有明确调价记录时可追溯到同档上次报价。'+
      '区间旁数字为降价模型数，负值表示涨价，缺记录或零基准显示「—」。第三方目录变动仅供参考。';
    return '<div class="rk-note">'+formula+
      (feeMetric(state.metric)?'同一用量下按各日价格估算。缺缓存价时按普通输入价估算，不含缓存写入及存储费用。':'')+'</div>';
  }
  function selection(data,query){
    const {catalog,latestDay}=data;
    const fees=feeMetric(state.metric),cumulative=isCumulative();
    const localOnly=savingsMode(state.metric)&&!modelPrices.currency();
    const dates=cumulative?rankingDates(data,state):null;
    const dateError=cumulative&&intervalError(dates.from,dates.to,latestDay);
    const filters={...state,...dates,native:localOnly?state.native:'',query};
    const rows=fees&&!apiCost.usage?[]:rankingRows(catalog,latestDay,filters,apiCost.usage,modelPrices.price);
    return {...rankingView(rows,filters),state,dates,dateError,localOnly,rows,fees,cumulative,latestDay};
  }
  function draw(){
    if(st.view!=='ranking'||!data)return;
    const view=selection(data,st.query);
    dates=view.dates;
    const savings=isSavings();
    const {order,all,entries,top,maxValue,count,cutCount,partialCount,dateError,localOnly,rows,fees,cumulative,latestDay}=view;
    const pages=Math.ceil(entries.length/pageSize);
    page=Math.max(1,Math.min(pages,page));
    if(fees)apiCost.panel(count,state.cycle,null,savings||cumulative?state.metric:true);
    else if($('#fee-panel'))$('#fee-panel').hidden=true;
    const hasFilters=state.vendor||state.category||state.source!=='all'||st.query;
    const invalid=fees&&!apiCost.usage;
    const none=dateError?'请重新选择日期。':invalid?'请先修正上方用量。':fees&&!apiCost.usage.input&&!apiCost.usage.output?'请输入非零的输入或输出用量。':
      cumulative?(!count&&partialCount?'没有模型覆盖完整区间，请缩短日期范围或关闭「仅看完整区间」。':
        !count?'所选区间内没有可比较的首发价和同档报价，请调整日期或筛选条件。':
        !apiCost.usage.calls?'每天调用 0 次，累计节省为 0。':'这段时间内没有净节省的模型。'):
      !savings&&fees&&state.cycle!=='cost'&&!apiCost.usage.calls?'每日调用为零，无法计算费用降幅。':
      !count?'当前条件下没有足够的可比报价。':'这段时间内没有观察到降价。';
    const empty='<div class="rk-empty"><p>'+none+'</p>'+(!invalid?(
      (count&&!all?'<button class="category" data-rank="show" data-value="all">查看全部可比</button>':'')+
      (state.period!=='all'||cumulative&&state.from?'<button class="category" data-rank="period" data-value="all">'+(cumulative?'查看全部时间':'看累计降幅')+'</button>':'')+
      (hasFilters?'<button class="category" data-rank="reset">重置筛选</button>':'')):'')+'</div>';
    const label=cumulative?cumulativeColumns[order]:savings?savingColumns[order]:(fees?costPeriods[state.cycle]:metrics[state.metric])+'降幅';
    const table='<table class="rk-table'+(cumulative?' rk-cumulative':savings?' rk-savings':'')+'" aria-label="'+label+'排行"><thead><tr><th scope="col">排名</th><th scope="col">模型 / 报价来源</th>'+
      columns(fees)+'<th scope="col">对比</th></tr></thead><tbody>'+
      entries.slice((page-1)*pageSize,page*pageSize).map(row=>rowHtml(row,maxValue)).join('')+'</tbody></table>';
    const pager=(n,label)=>'<button class="category" data-rank="page" data-value="'+n+'" '+(n<1||n>pages?'disabled':'')+'>'+label+'</button>';
    const sortName=order==='ratio'?'比例':order==='spent'?'费用':order==='drop'?'降幅':'金额';
    const title=cumulative?select('cumulativeOrder','累计节省排序依据',cumulativeColumns,order):
      savings?select('savingOrder','节省排序依据',savingColumns,order):'<b>'+label+'</b>';
    const head='<div class="rk-head"><div>'+title+'<span>'+(cumulative?'':'截至 '+(latestDay?toDate(latestDay):'—')+' · ')+count+
      ' 个可比，<strong>'+cutCount+(cumulative?' 个净节省':' 个降价')+'</strong></span></div><div>'+
      (savings||cumulative?'<button class="rk-link" data-mc="rank-savings">'+priceTrends.icon+(cumulative?'自选模型看走势':'首发节省走势')+'</button>':'')+
      (top.length>1?'<a class="rk-link" href="'+chart(top)+'">'+priceTrends.icon+'对比前 '+top.length+' 名</a>':'')+
      '<button class="rk-toggle" data-rank="show" data-value="'+(all?'cuts':'all')+'" aria-pressed="'+all+'">全部可比</button>'+
      '<button class="rk-sort" data-rank="direction">'+icon(state.sort==='asc'?'arrow-up-narrow-wide':'arrow-down-narrow-wide')+
      sortName+(state.sort==='asc'?'从低到高':'从高到低')+'</button></div></div>';
    const native=localOnly?select('native','原币分组',{CNY:'仅人民币报价',USD:'仅美元报价'}):'';
    const coverage=cumulative?'<div class="rk-coverage">'+
      (partialCount?'<span>'+partialCount+' 个模型仅覆盖部分日期</span>':'')+
      '<button class="rk-toggle" data-rank="full" aria-pressed="'+!!state.full+'">仅看完整区间</button></div>':'';
    const zero=cumulative&&order==='ratio'&&count&&!apiCost.usage.calls?
      '<div class="rk-zero">每天调用 0 次，首发价预算为 0，无法计算累计节省比例。</div>':
      savings&&apiCost.usage?.calls===0?'<div class="rk-zero">每天调用 0 次，每日和每月节省额均为 0。降幅按单次费用计算。</div>':'';
    const controls=cumulative?savingsDateBar(state,dates.from,dates.to,latestDay,select):'';
    $('#results').innerHTML='<section class="rk-board">'+modelPrices.strip(native+(cumulative?coverage:periodTabs(rows)))+controls+head+zero+
      (entries.length?table:empty)+(pages>1?'<div class="rk-pager">'+pager(page-1,'上一页')+'<span>'+page+' / '+pages+'</span>'+pager(page+1,'下一页')+'</div>':'')+
      '</section>'+note();
    if(cumulative)bindSavingsDates($('.rk-board .tc-dates'),latestDay,range=>{
      Object.assign(state,range);page=1;draw();
    });
    save();
    updateMonth();
  }
  function render(){
    const on=st.view==='ranking',id=++seq;
    document.body.classList.toggle('rk-view',on);
    if(!on)return false;
    $('#companies').hidden=true;
    if(query!==st.query){page=1;query=st.query;}
    if($('#fee-panel')&&!feeMetric(state.metric))$('#fee-panel').hidden=true;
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
  function setSavingOrder(key){
    state.by=key==='drop'?'drop':'amount';
    if(key!=='drop')state.cycle=key;
    state.sort='desc';
  }
  function setCumulativeOrder(key){
    state.by=key;
    state.sort=defaultDirection(key);
  }
  function change(b){
    const key=b.dataset.rankFilter;
    if(!key||st.view!=='ranking')return;
    if(key==='cumulativeOrder')setCumulativeOrder(b.value);
    else if(key==='savingOrder')setSavingOrder(b.value);
    else if(key==='period'){
      if(b.value==='custom')return;
      state.from=state.to='';state.period=b.value;
    }else state[key]=b.value;
    page=1;toolbar();draw();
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
    else if(key==='full')state.full=state.full?'':'1';
    else if(key==='direction'||key==='order'&&activeColumn()===value)state.sort=state.sort==='asc'?'desc':'asc';
    else if(key==='order'&&isCumulative())setCumulativeOrder(value);
    else if(key==='order'&&isSavings())setSavingOrder(value);
    else if(key==='order'||key==='period'){state.from=state.to='';state.period=value;state.sort='desc';}
    else if(key==='metric'){
      if(value!==state.metric){
        if(value==='savings'&&(!feeMetric(state.metric)||isCumulative()))state.cycle='monthly';
        state.by='amount';state.sort='desc';
        state.metric=value;toolbar();
      }
    }
    else if(key==='show')state.show=value;
    draw();
    if(key==='page')$('.rk-head').scrollIntoView({block:'start'});
    else $('[data-rank="'+key+'"]'+(value&&key!=='show'?'[data-value="'+value+'"]':''))?.focus({preventScroll:true});
    return true;
  }
  function recalculate(cycle){
    if(cycle&&isSavings())setSavingOrder(cycle);
    else if(cycle)state.cycle=cycle;
    page=1;draw();
  }
  return {render,route,click,change,recalculate,openSavings,selection,pageForOffset,get offset(){return (page-1)*pageSize;}};
})();
