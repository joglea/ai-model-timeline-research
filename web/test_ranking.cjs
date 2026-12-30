const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const snapshot=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
const {modelPrices,modelHistory,rankingWindow,rankingRows,rankChanges,feeTrendLine,savingsInterval,rankingDates,archiveSeries,rankingView}=vm.runInNewContext(
  ['prices','cost','list','history','trends','ranking'].map(k=>read('public/'+k+'.js')).join('\n')+
  '\n({modelPrices,modelHistory,rankingWindow,rankingRows,rankChanges,feeTrendLine,savingsInterval,rankingDates,archiveSeries,rankingView})',{snapshot,db:snapshot,URLSearchParams});
const usage={input:10000,output:1000,calls:100,hitRate:50};
const compute=(data,filter={},u=usage)=>rankingRows(data.catalog,data.latestDay,
  {metric:'input',cycle:'cost',source:'all',...filter},u,modelPrices.price);
const sample=(day,amount,rev={})=>({day,rate:{amount},rev});
test('rolling windows use observed baselines and ignore stale snapshots, zero and future values',()=>{
  const day='2026-12-29';
  const points=[sample('2026-05-01',100),sample('2026-09-30',80),sample('2026-11-29',64),sample('2026-12-22',40),
    sample('2026-12-27',30),sample(day,20),sample('2026-12-30',1)];
  for(const [k,want] of Object.entries({'7':50,'30':68.75,'90':75,all:80})){
    const w=rankingWindow(points,day,k);
    assert.equal(w.drop,want);assert.equal(w.last.day,day);
  }
  assert.equal(rankingWindow(points.slice(0,4),day,'7'),null);
  assert.equal(rankingWindow([points[0],points[5]],day,'7'),null);
  assert.equal(rankingWindow([sample('2026-12-22',0),points[5]],day,'7'),null);
  assert.equal(rankingWindow([points[0],points[4],points[5]],day,'7').first.day,points[4].day);
  const event=sample(day,20,{kind:'change',previous_prices:{input:100}});
  assert.equal(rankingWindow([points[0],event],day,'7').drop,80);
  assert.equal(rankingWindow([points[0],{...event,rev:{kind:'directory',previous_prices:{input:100}}}],day,'7'),null);
});
test('ranks use unrounded changes, handle ties and do not mistake flat quotes for cuts',()=>{
  const asOf='2026-06-01';
  const rows=[20,10,10,100,130,10.001].map((n,i)=>({m:{name:String(i)},windows:{
    all:rankingWindow([sample('2026-05-01',100),sample(asOf,n)],asOf,'all')
  }}));
  const sorted=rankChanges(rows,'all');
  assert.equal(sorted.map(t=>t.place).join(','),'1,1,3,4,5,6');
  assert.equal(sorted.filter(t=>t.selected.drop>0).length,4);
  assert.equal(sorted.at(-1).selected.drop,-30);
  assert.equal(rankChanges(rows,'7').length,0);
});
test('ranking uses a single matching tariff per model, respects combined filters and separates input and output',async()=>{
  const data=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:7},'USD');
  const rows=compute(data);
  assert.equal(new Set(rows.map(t=>t.m.id)).size,rows.length);
  const max=rows.find(t=>t.m.id==='qwen-max');
  assert.equal(max.windows.all.drop,94);
  assert.equal(max.windows.all.last.price.amount,2.4/7);
  const filtered=compute(data,{metric:'output',vendor:String(max.m.vendor_id),category:max.m.category});
  assert.ok(filtered.every(t=>t.m.vendor_id===max.m.vendor_id&&t.m.category===max.m.category));
  assert.equal(filtered.find(t=>t.m.id==='qwen-max').windows.all.drop,92);
  assert.ok(compute(data,{source:'directory'}).every(t=>t.pick.series.directory));
  assert.equal(compute(data,{vendor:'-1'}).length,0);
});
test('fee rankings respond to cache and token mix, with fixed percentage across positive cycles and currencies',async()=>{
  const data=await modelHistory.dataset();
  const read=(m,u,cycle='cost')=>compute(data,{metric:'cost',source:'events',cycle},u).find(t=>t.m.id===m)?.windows.all;
  modelPrices.configure({cny_per_usd:7},'CNY');
  const ds='deepseek-v4-pro',single=read(ds,usage);
  assert.equal(read(ds,{...usage,hitRate:0}).drop,75);
  assert.ok(single.drop>76&&single.drop<77);
  assert.equal(read(ds,usage,'monthly').drop,single.drop);
  assert.equal(read(ds,{...usage,calls:0},'daily'),undefined);
  assert.equal(read('qwen-max',{...usage,output:0}).drop,94);
  assert.equal(read('qwen-max',{...usage,input:0}).drop,92);
  modelPrices.configure({cny_per_usd:7},'USD');
  assert.equal(read(ds,usage,'daily').drop,single.drop);
  assert.ok(Math.abs(read(ds,usage,'daily').last.price.amount-single.last.price.amount*usage.calls/7)<1e-10);
});

const savingsRows=(data,u=usage,opts={})=>compute(data,{metric:'savings',cycle:'monthly',...opts},u);
const near=(n,expected)=>assert.ok(Math.abs(n-expected)<=1e-10*Math.max(1,Math.abs(expected)),n+' vs '+expected);
test('the most money saved can differ from the biggest percentage drop',async()=>{
  const data=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:7},'CNY');
  const pair=savingsRows(data,usage,{source:'events'}).filter(t=>['o3','qwen-max'].includes(t.m.id));
  const byRate=rankChanges(pair,'all');
  assert.equal(byRate[0].m.id,'qwen-max');
  for(const field of ['cost','daily','monthly']){
    const [o3,qwen]=rankChanges(pair,'all',field);
    assert.equal(o3.m.id,'o3');
    assert.equal(qwen.m.id,'qwen-max');
    near(o3.selected.savings.cost,.082*7);
    near(o3.selected.savings.daily,8.2*7);
    near(o3.selected.savings.monthly,246*7);
    near(qwen.selected.savings.monthly,1459.2);
    assert.equal(o3.selected.drop,80);
  }
});
test('all windows use the same two tariffs as percentage rankings and convert the unrounded net amount',async()=>{
  const data=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:6.68},'USD');
  const usd=savingsRows(data);
  modelPrices.configure({cny_per_usd:6.68},'CNY');
  const cny=new Map(savingsRows(data).map(t=>[t.m.id,t]));
  let compared=0;
  for(const row of usd)for(const [interval,w] of Object.entries(row.windows)){
    if(!w)continue;
    const other=cny.get(row.m.id).windows[interval];
    near(w.savings.cost,w.first.price.amount-w.last.price.amount);
    near(w.savings.daily,w.savings.cost*usage.calls);
    near(w.savings.monthly,w.savings.daily*30);
    assert.equal(w.drop,other.drop);
    assert.equal(other.savings.code,'CNY-fee');
    for(const k of ['cost','daily','monthly'])near(other.savings[k],6.68*w.savings[k]);
    compared++;
  }
  assert.ok(compared>200);
});
test('cache mix and workload drive savings, zero volume retains single cost and missing FX stays separated',async()=>{
  const data=await modelHistory.dataset();
  modelPrices.configure(null);
  const ds=u=>savingsRows(data,u,{source:'events'}).find(t=>t.m.id==='deepseek-v4-pro').windows.all.savings;
  const zero=ds({...usage,calls:0});
  near(zero.cost,.089-.021125);
  assert.equal(zero.daily,0);
  assert.equal(zero.monthly,0);
  near(ds({...usage,calls:200}).monthly,zero.cost*6000);
  near(ds({...usage,hitRate:0}).cost,.108);
  near(ds({...usage,input:0}).cost,.018);
  const all=savingsRows(data);
  assert.ok(all.some(t=>t.pick.rate.code==='USD-fee')&&all.some(t=>t.pick.rate.code==='CNY-fee'));
  for(const currency of ['USD','CNY']){
    const group=savingsRows(data,usage,{native:currency});
    assert.ok(group.length);
    assert.ok(group.every(t=>t.windows.all.savings.code===currency+'-fee'));
  }
});
test('savings handle increases, ties, and sub-cent differences without rounding the displayed totals first',()=>{
  const rows=[-.3,.004,.0041,.0041,0].map((v,i)=>({m:{id:String(i),name:String(i)},
    windows:{all:{last:{day:'2026-12-01'},savings:{monthly:v}}}}));
  const list=rankChanges(rows,'all','monthly');
  assert.equal(list.map(t=>t.place).join(','),'1,1,3,4,5');
  assert.equal(list.map(t=>t.m.id).join(','),'2,3,1,4,0');
});

const cumulative=(data,opts={},u=usage)=>rankChanges(compute(data,{
  metric:'cumulative',from:'2026-04-01',to:'2026-06-30',...opts
},u),'cumulative');
test('cumulative ranking uses each day in the custom window and only a documented launch baseline',async()=>{
  const data=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:7},'USD');
  const o3=(from,to)=>cumulative(data,{from,to}).find(t=>t.m.id==='o3')?.selected.last.totals;
  const total=o3('2025-05-01','2025-06-30');
  assert.equal(total.days,61);
  near(total.base,61*10.25);
  near(total.spent,40*10.25+21*2.05);
  near(total.saved,172.2);
  near(o3('2025-06-10','2025-06-10').saved,8.2);
  near(o3('2025-07-01','2025-07-31').saved,8.2*31);
  assert.equal(o3('2025-03-01','2025-03-31'),undefined);
  assert.equal(cumulative(data).find(t=>t.m.id==='qwen-max'),undefined);
  assert.equal(cumulative(data,{from:'2026-07-01'}).length,0);
  assert.equal(cumulative(data,{to:'2026-02-29'}).length,0);
  assert.equal(cumulative(data,{to:'2099-01-01'}).length,0);
  assert.equal(cumulative(data,{source:'daily'}).length,0);
});
test('ranking and chart agree across tiers, partial coverage, filters, usage and currencies',async()=>{
  const data=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:7},'CNY');
  const list=cumulative(data);
  const amount=t=>t.selected.last.totals.saved;
  assert.ok(list.length>20);
  assert.equal(list.length,new Set(list.map(t=>t.m.id)).size);
  for(const [i,t] of list.entries()){
    const raw=data.catalog.find(row=>row.m.id===t.m.id);
    const line=feeTrendLine(t.m,raw,{cycle:'cost',mode:'cumulative',source:'all',picks:new Map()},'',modelPrices.price,usage);
    const trend=savingsInterval(line,'2026-04-01','2026-06-30',modelPrices.price);
    near(amount(t),trend.range.last.totals.saved);
    if(i)assert.ok(amount(list[i-1])>=amount(t));
  }
  const ds=list.find(t=>t.m.id==='deepseek-v4-pro');
  assert.equal(ds.selected.last.totals.days,68);
  near(amount(ds),454.65);
  const opts={vendor:String(ds.m.vendor_id),category:ds.m.category};
  const filtered=cumulative(data,opts);
  assert.ok(filtered.length>0&&filtered.every(t=>t.m.vendor_id===ds.m.vendor_id&&t.m.category===ds.m.category));
  assert.equal(cumulative(data,{...opts,category:'invalid'}).length,0);
  const getDS=(dates,u)=>cumulative(data,{...opts,...dates},u).find(t=>t.m.id===ds.m.id);
  near(amount(getDS({},{...usage,calls:200})),909.30);
  assert.notEqual(amount(getDS({},{...usage,hitRate:0})),amount(ds));
  assert.ok(cumulative(data,opts,{...usage,calls:0}).every(t=>amount(t)===0&&t.place===1));
  assert.equal(getDS({to:'2026-08-31'}).selected.end,'2026-08-16');
  assert.equal(getDS({from:'2026-08-18',to:'2026-08-31'}),undefined);
  modelPrices.configure({cny_per_usd:7},'USD');
  const usd=new Map(cumulative(data).map(t=>[t.m.id,amount(t)]));
  for(const t of list)near(usd.get(t.m.id)*7,amount(t));
  modelPrices.configure(null);
  for(const native of ['USD','CNY']){
    const group=cumulative(data,{native});
    assert.ok(group.length&&group.every(t=>t.selected.last.price.code===native+'-fee'));
  }
});
test('cumulative places preserve sub-cent precision, ties, zero and cost increases',()=>{
  const rows=[-.3,.004,.0041,.0041,0].map((saved,i)=>({m:{id:String(i),name:String(i)},
    windows:{cumulative:{last:{day:'2026-12-01',totals:{saved}}}}}));
  const list=rankChanges(rows,'cumulative');
  assert.equal(list.map(t=>t.place).join(','),'1,1,3,4,5');
  assert.equal(list.map(t=>t.m.id).join(','),'2,3,1,4,0');
});
test('a temporary discount counts even if both ends of the selected range have the launch price',()=>{
  const latestDay='2024-03-02';
  const catalog=[[4,1,4],[4,7,4],[4,4,4]].map((amounts,i)=>{
    const m={id:String(i),name:String(i)};
    const events=amounts.map((input,j)=>({day:['2024-02-10','2024-02-29',latestDay][j],lane:'标准',
      prices:{input},unit:'token',currency:'CNY',kind:j?'change':'launch',authority:'official'}));
    return {m,series:archiveSeries(events,[],m.id)};
  });
  const data={catalog,latestDay};
  modelPrices.configure({cny_per_usd:7},'CNY');
  assert.equal(rankingDates(data,{}).from,'2024-02-10');
  const week=rankingDates(data,{period:'7'});
  assert.equal(week.from,'2024-02-25');
  const ranked=cumulative(data,week,{...usage,output:0});
  assert.equal(ranked.map(t=>t.m.id).join(','),'0,2,1');
  assert.equal(ranked[0].selected.last.totals.days,7);
  near(ranked[0].selected.last.totals.saved,6);
  near(ranked[2].selected.last.totals.saved,-6);
});

test('cumulative sort modes use the same window but distinguish savings, ratio and total spend',()=>{
  const rows=[[1000,600],[100,20],[10,10],[50,25],[200,100],[0,4]].map(([base,spent],i)=>({
    m:{id:String(i),name:String(i)},windows:{cumulative:{last:{day:'2026-12-01',totals:{base,spent,saved:base-spent}}}}
  }));
  const view=(by,sort,show='auto')=>rankingView(rows,{metric:'cumulative',by,sort,show});
  const ids=v=>v.entries.map(t=>t.m.id).join(',');
  assert.equal(ids(view('amount','desc')),'0,4,1,3');
  const ratio=view('ratio','desc');
  assert.equal(ids(ratio),'1,3,4,0');
  assert.equal(ratio.entries.map(t=>t.place).join(','),'1,2,2,4');
  assert.equal(ids(view('spent','asc')),'5,2,1,3,4,0');
  assert.equal(ids(view('spent','asc','cuts')),'1,3,4,0');
  assert.equal(ids(view('spent','desc','all')),'0,4,3,1,2,5');
  const asc=view('ratio','asc','all');
  assert.equal(ids(asc),'2,0,3,4,1,5');
  assert.equal(asc.entries.at(-1).place,null);
  assert.equal(asc.entries[0].place,1);
  assert.equal(asc.top.map(t=>t.m.id).join(','),'2,0,3');
  assert.equal(view('spent','asc').top.map(t=>t.m.id).join(','),'5,2,1');
});

test('full-window sorting excludes later launches and early cutoffs before assigning places and picking the top three',async()=>{
  const data=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:7},'USD');
  for(const [from,to] of [['2026-04-01','2026-06-30'],['2026-06-01','2026-08-31']]){
    const options={metric:'cumulative',by:'spent',from,to,sort:'asc',show:'auto'};
    const rows=compute(data,options);
    const list=rankingView(rows,{...options,full:'1'});
    assert.ok(rows.some(t=>t.m.id==='deepseek-v4-pro'));
    assert.ok(!list.entries.some(t=>t.m.id==='deepseek-v4-pro'));
    assert.ok(list.entries.length&&list.partialCount>0);
    assert.equal(list.count+list.partialCount,rows.length);
    assert.equal(list.top[0].place,1);
    assert.ok(list.entries.every(t=>t.selected.start===from&&t.selected.end===to));
  }
});

test('total spend sums historic prices and percentage compares against the full launch budget',async()=>{
  const data=await modelHistory.dataset();
  const window={metric:'cumulative',from:'2025-05-01',to:'2025-06-30'};
  const load=(by,sort,usageOverride=usage)=>rankingView(compute(data,window,usageOverride),{...window,by,sort,show:'all'}).entries;
  const o3=entries=>entries.find(t=>t.m.id==='o3');
  modelPrices.configure({cny_per_usd:7},'USD');
  const ratio=load('ratio','desc'),spent=load('spent','asc');
  near(o3(ratio).score,172.2/625.25*100);
  near(o3(spent).score,453.05);
  near(o3(load('spent','asc',{...usage,calls:200})).score,906.10);
  const zero=load('ratio','desc',{...usage,calls:0});
  assert.ok(zero.length&&zero.every(t=>t.place===null&&t.score===null));
  const free=load('spent','asc',{...usage,calls:0});
  assert.ok(free.length&&free.every(t=>t.place===1&&t.score===0));
  modelPrices.configure({cny_per_usd:7},'CNY');
  const cnyRatio=load('ratio','desc'),cnySpent=load('spent','asc');
  assert.equal(cnyRatio.map(t=>t.m.id).join(','),ratio.map(t=>t.m.id).join(','));
  for(const [i,row] of cnySpent.entries()){
    near(row.score,spent[i].score*7);
    near(cnyRatio[i].score,ratio[i].score);
  }
});
test('ratio sorting handles increased costs and preserves meaningful fractions below display precision',()=>{
  const rows=[.01001,.01002,0,-1,1/3,100/300].map((saved,i)=>({
    m:{id:String(i),name:String(i)},windows:{cumulative:{last:{day:'2026-03-31',totals:{saved,base:100,spent:100-saved}}}}
  }));
  const list=rankChanges(rows,'cumulative','ratio');
  assert.equal(list.map(t=>t.m.id).join(','),'4,5,1,0,2,3');
  assert.equal(list.map(t=>t.place).join(','),'1,1,3,4,5,6');
});
