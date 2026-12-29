const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const snapshot=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
const {modelPrices,modelHistory,rankingWindow,rankingRows,rankChanges}=vm.runInNewContext(
  ['prices','cost','list','history','trends','ranking'].map(k=>read('public/'+k+'.js')).join('\n')+
  '\n({modelPrices,modelHistory,rankingWindow,rankingRows,rankChanges})',{snapshot,db:snapshot,URLSearchParams});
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
