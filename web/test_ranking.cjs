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
