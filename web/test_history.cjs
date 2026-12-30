const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const {historyRange,historyDays,orderPrices,archiveSeries,chooseSeries,bestMetric}=vm.runInNewContext(
  read('public/prices.js')+'\n'+read('public/history.js')+'\n({historyRange,historyDays,orderPrices,archiveSeries,chooseSeries,bestMetric})'
);
function revision(id,days,price,other={}){
  return {id,days,url:'https://example.com/price',rank:100,source:'Provider',
    tables:[{caption:'美元 / 百万 tokens',head:['输入','输出','缓存命中'],rows:[['$'+price,'$9','$0.2']]}],...other};
}
const first=revision(1,['2026-01-01','2026-01-03'],2);
const last=revision(2,['2026-01-04'],1.5);
const compare=(versions,key='input',start='',tier=0)=>historyRange(historyDays(versions),key,start,tier);

test('switching shared history links in the same tab renders the entire destination view',()=>{
  let onChange,drawn,parsed;
  const location={hash:'#list'},st={view:'list'};
  const search={value:''};
  const browser={URLSearchParams,location,st,$:()=>search,tabs:{list:true,prices:true},modal:{open:false},
    db:{models:[]},window:{addEventListener:(type,fn)=>{if(type==='hashchange')onChange=fn;}},
    modelHistory:{route:()=>{parsed=location.hash;}},clearFilters(){},toTop(){},render(){drawn=[st.view,parsed];}};
  const app=vm.runInNewContext(read('public/compare.js')+'\nmodelCompare',browser);
  assert.equal(app.init(),'list');
  for(const id of ['one','two']){
    location.hash='#prices?model='+id+(id==='one'?'&q=%E6%A8%A1%E5%9E%8B':'');
    onChange();
    assert.deepEqual(drawn,['prices',location.hash]);
    assert.equal(search.value,id==='one'?'模型':'');
  }
});

test('intraday revisions, missing observations, inclusive date limits and independent metrics',()=>{
  const earlier=revision(3,['2026-01-04'],1);
  const data=[earlier,first,last];
  const summary=compare(data);
  assert.equal(summary.pct,-50);
  assert.equal(summary.state,'down');
  assert.equal(summary.points.length,3);
  assert.equal(summary.samples.at(-1).editions.length,2);
  assert.equal(summary.events.length,1);
  assert.equal(summary.events[0].day,'2026-01-04');
  assert.equal(compare(data,'input','2026-01-04').state,'na');
  assert.equal(compare(data,'input','2026-01-05'),null);
  assert.equal(compare(data,'output').state,'flat');
  assert.equal(compare(data,'cached').state,'flat');
  assert.equal(compare(data,'service').state,'na');
});
test('a source, tier, unit or currency change starts a new series',()=>{
  for(const override of [{url:'https://example.com/elsewhere'},{source:'Directory',rank:25},
    {tables:[{caption:'美元 / 百万 tokens',head:['输入长度','输入'],rows:[['≤ 100,000 tokens','$0.2']]}]},
    {tables:[{caption:'美元 / 百万 tokens',head:['输入'],rows:[['$1 / image']]}]},
    {tables:[{caption:'人民币 / 百万 tokens',head:['输入'],rows:[['1 元']]}]}]){
    const s=compare([first,{...last,...override}]);
    assert.equal(s.state,'na');
    assert.equal(s.pct,null);
  }
  assert.equal(compare([first,revision(2,['2026-01-04'],'2.00')]).state,'flat');
});
test('free rates, positive changes and sorting by largest drop',()=>{
  const zero=revision(2,['2026-01-04'],0);
  const rise=revision(3,['2026-01-05'],3);
  assert.equal(compare([first,zero]).pct,-100);
  assert.equal(compare([zero,rise]).pct,null);
  assert.equal(compare([zero,rise]).state,'up');
  assert.equal(compare([first,rise]).pct,50);
  const sorted=[rise,last,zero].map(v=>({stats:compare([first,v])})).sort(orderPrices);
  assert.equal(sorted[0].stats.pct,-100);
  assert.equal(sorted[2].stats.pct,50);
});
test('secondary regions have their own history while base-tier prices stay fixed',()=>{
  const alt=(r,v)=>({...r,tables:[...r.tables,{caption:'国际',head:['区域','输入单价（元/百万 Token）'],rows:[['海外',v]]}]});
  const data=[alt(first,'4'),alt({...last,tables:first.tables},'2')];
  assert.equal(compare(data).state,'flat');
  assert.equal(compare(data,'input','',1).pct,-50);
});
test('identically named tiers keep their own values and changed context bands restart comparison',()=>{
  const paired=(r,v)=>({...r,tables:[r.tables[0],revision(0,[],v).tables[0]]});
  const a=paired(first,8),b=paired(last,4);
  const s=compare([a,b],'input','',1);
  assert.equal(s.first,8);
  assert.equal(s.now,4);
  assert.equal(s.pct,-50);
  assert.equal(compare([first,b]).state,'na');
  const byContext=(r,band)=>({...r,tables:[{caption:'人民币 / 百万 tokens',head:['上下文','输入'],rows:[[band,'6']]}]});
  assert.equal(compare([byContext(first,'<32K'),byContext(last,'<64K')]).state,'na');
});
test('all public snapshot revisions are accessible without synthesizing unsampled days',()=>{
  const data=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
  assert.ok(Object.keys(data.priceHistory).length>0);
  const byId=new Map(data.models.map(m=>[m.id,m]));
  for(const [id,vs] of Object.entries(data.priceHistory)){
    assert.ok(byId.has(id));
    const days=historyDays(vs);
    assert.equal(days.length,new Set(vs.flatMap(v=>v.days)).size);
    assert.ok(days.every(s=>s.editions.length&&s.rev.url.startsWith('https://')));
    for(const {rev} of days){
      assert.equal(new Set(rev.options.map(o=>o.key)).size,rev.options.length);
    }
    for(const metric of ['input','output','cached','service']){
      const summary=historyRange(days,metric,'');
      assert.ok(summary.pct===null||Number.isFinite(summary.pct));
      if(summary.state==='down')assert.ok(summary.now<summary.first);
    }
  }
});

const published=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
function timeline(mid){
  const records=historyDays(published.priceHistory[mid]||[]);
  return {series:archiveSeries(published.priceArchive[mid]||[],records,mid)};
}
test('compare historical rates by tier without treating separate sources as price cuts',()=>{
  const qwen=timeline('qwen-max');
  const base=chooseSeries(qwen,'input','events','');
  assert.equal(base.stats.first,40);
  assert.ok(Math.abs(base.stats.pct+94)<1e-6);
  assert.deepEqual(Array.from(base.stats.events,x=>x.day),['2024-09-19','2025-02-07']);
  assert.equal(chooseSeries(qwen,'output','events','','Batch').stats.now,4.8);
  assert.equal(chooseSeries(qwen,'input','events','2025-02-08'),undefined);
  assert.equal(chooseSeries(qwen,'input','daily','').stats.first,2.4);
  const initial={series:qwen.series.map(s=>({...s,days:s.days.filter(d=>d.day<='2026-12-29')}))};
  const daily=chooseSeries(initial,'input','all','').stats;
  assert.equal(daily.points.length,base.stats.points.length+2);
  assert.equal(daily.events.length,2);
  assert.equal(chooseSeries(initial,'input','all','2026-12-20').stats.pct,0);
});
test('retain launch evidence, date uncertainty, cache discounts and non-token prices',()=>{
  assert.equal(chooseSeries(timeline('o3'),'input','launch','').stats.pct,-80);
  const mini=chooseSeries(timeline('o1-mini'),'input','events','');
  assert.equal(mini.stats.rev.kind,'capture');
  assert.equal(mini.stats.latest,'2025-02-01');
  const pro=timeline('deepseek-v4-pro');
  assert.equal(chooseSeries(pro,'cached','events','').stats.pct,-97.5);
  assert.equal(chooseSeries(pro,'cached','official','').stats.now,1);
  assert.equal(chooseSeries(pro,'cached','events','','高峰时段').stats.now,0.3);
  const image=timeline('dall-e-3');
  assert.equal(bestMetric(image.series,'input'),'service');
  assert.equal(chooseSeries(image,'service','events','').stats.rate.code,'USD-image');
});
test('the offline archive keeps every public model and unique series choices',()=>{
  const ids=new Set(published.models.map(m=>m.id));
  for(const [mid,events] of Object.entries(published.priceArchive)){
    assert.ok(ids.has(mid));
    const row=timeline(mid);
    assert.equal(row.series.length,new Set(row.series.map(s=>s.key)).size,mid);
    assert.equal(row.series.flatMap(s=>s.days).filter(d=>d.rev.kind).length,events.length);
    for(const s of row.series){
      assert.ok(!s.days.some((d,i)=>i&&s.days[i-1].day>=d.day));
      if(s.directory)assert.ok(s.days.every(d=>d.rev.kind==='directory'));
    }
  }
});
