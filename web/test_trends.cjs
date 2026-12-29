const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const snapshot=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
const {trendLine,trendGroups,trendScale,trendAsOf,archiveSeries,modelPrices,priceTrends,modelHistory,historyMetrics}=vm.runInNewContext(
  ['prices','history','trends'].map(n=>read('public/'+n+'.js')).join('\n')+
  '\n({trendLine,trendGroups,trendScale,trendAsOf,archiveSeries,modelPrices,priceTrends,modelHistory,historyMetrics})',
  {URLSearchParams,snapshot,db:snapshot});
const archive=JSON.parse(read('price_archive.json'));
const ids=['qwen-max','o3','gemini-1-5-flash','deepseek-v4-pro'];
function line(id,filters={},from='',events=archive.filter(e=>e.model===id)){
  const row=events.length?{series:archiveSeries(events,[],id)}:undefined;
  return trendLine({id},row,{metric:'input',source:'all',picks:new Map(),...filters},from,modelPrices.price);
}
const events=(values,unit='token')=>values.map((amount,i)=>({day:'2025-04-0'+(i+1),lane:'标准',prices:{input:amount},
  kind:i?'change':'launch',currency:'CNY',unit,authority:'official'}));

test('cross-vendor prices use one quote for all dates, reductions use original amounts',()=>{
  modelPrices.configure({cny_per_usd:7},'CNY');
  const cny=ids.map(id=>line(id));
  assert.equal(cny[1].range.initial.price.amount,70);
  assert.equal(cny[1].range.last.price.amount,14);
  assert.equal(cny[0].range.initial.price.amount,40);
  assert.equal(cny[0].range.launch,false);
  assert.equal(cny[1].range.launch,true);
  assert.deepEqual(cny.map(t=>+t.range.last.drop.toFixed(2)),[94,80,78.57,75]);
  assert.equal(trendGroups(cny,'price').keys.length,1);
  modelPrices.configure({cny_per_usd:7},'USD');
  const usd=ids.map(id=>line(id));
  assert.equal(usd[0].range.last.price.amount,2.4/7);
  assert.equal(usd[1].range.last.price.amount,2);
  assert.deepEqual(usd.map(t=>t.range.last.drop),cny.map(t=>t.range.last.drop));
});
test('zoom keeps baseline and lane, date lookup never borrows future quotes',()=>{
  const t=line('o3',{},'2025-06-01');
  assert.equal(t.range.points.length,1);
  assert.equal(t.range.initial.day,'2025-04-16');
  assert.equal(t.range.points[0].drop,80);
  assert.equal(trendAsOf(t.range.points,'2025-05-25'),undefined);
  assert.equal(trendAsOf(t.range.points,'2025-06-11').day,'2025-06-10');
  assert.equal(line('o3',{},'2099-01-01').reason,'区间内无记录');
  const gem=line('gemini-1-5-flash');
  const alt=gem.choices.find(c=>c.label.includes('>128K'));
  const picked=line(gem.m.id,{picks:new Map([[gem.m.id,alt]])});
  assert.equal(picked.range.initial.rate.amount,.7);
  assert.equal(picked.range.last.rate.amount,.15);
  assert.equal(line('qwen-max',{source:'launch'}).reason,'此来源无记录');
});
test('no FX, different units, missing data, single observations and zero baselines',()=>{
  modelPrices.configure(null);
  const mixed=[line('o3'),line('qwen-max'),line('image',{},'',events([5,3],'image'))];
  const grouped=trendGroups(mixed,'price','CNY-token');
  assert.equal(grouped.keys.length,3);
  assert.equal(grouped.entries.filter(t=>!t.message).length,1);
  assert.equal(trendGroups(mixed,'drop').keys.length,2);
  assert.equal(trendGroups(mixed,'drop','CNY-image').selected,'image');
  assert.equal(trendGroups(mixed,'price','USD-image').selected,'CNY-image');
  const invalid=[line('missing'),line('single',{},'',events([3])),line('zero',{},'',events([0,3])),
    line('missing-metric',{metric:'cached'},'',events([2,1]))];
  assert.equal(trendGroups(invalid,'drop').entries.filter(t=>!t.message).length,0);
  assert.equal(trendGroups(invalid,'price').entries.filter(t=>!t.message).length,2);
  assert.equal(invalid[2].range.last.drop,null);
  const rise=line('rise',{},'',events([2,3]));
  assert.equal(rise.range.last.drop,-50);
  for(const values of [[0],[-50,100],[.00001,.00004],[-140,0]]){
    const s=trendScale(values);
    assert.ok(s.min<=Math.min(...values)&&s.max>=Math.max(...values)&&s.max>s.min);
  }
});
test('shared links retain chart options and ignore unknown IDs and invalid controls',()=>{
  modelPrices.configure({cny_per_usd:7},'CNY');
  priceTrends.restore(new URLSearchParams('chart=drop&metric=output&period=30&source=events&unit=token&currency=USD&pick=o3:2:abc:xyz&hide=o3,missing'));
  const q=new URLSearchParams(priceTrends.params(ids));
  assert.equal(q.get('currency'),'USD');
  assert.equal(q.get('metric'),'output');
  assert.equal(q.get('source'),'events');
  assert.equal(q.get('unit'),'token');
  assert.equal(q.get('chart'),'drop');
  assert.equal(q.get('hide'),'o3');
  assert.equal(q.get('period'),'30');
  assert.equal(q.get('pick'),'o3:2:abc:xyz');
  priceTrends.restore(new URLSearchParams('period=1&source=unknown&chart=unknown&pick=o3:NaN:test'));
  assert.equal(priceTrends.params(ids),'chart=price&currency=USD');
});

test('every published historical point gives the same reduction in both currencies',async()=>{
  const {catalog}=await modelHistory.dataset();
  assert.equal(catalog.length,new Set([...Object.keys(snapshot.priceArchive),...Object.keys(snapshot.priceHistory)]).size);
  const rate=snapshot.exchange?.cny_per_usd||7;
  for(const metric of Object.keys(historyMetrics)){
    const series=currency=>{
      modelPrices.configure({cny_per_usd:rate},currency);
      return catalog.map(row=>trendLine(row.m,row,{metric,source:'all',picks:new Map()},'',modelPrices.price));
    };
    const cny=series('CNY'),usd=series('USD');
    assert.ok(cny.some(row=>row.range?.comparable));
    cny.forEach((row,i)=>{
      const other=usd[i];
      assert.equal(row.reason,other.reason);
      if(row.reason)return;
      assert.equal(row.range.points.length,other.range.points.length);
      row.range.points.forEach((p,j)=>{
        const q=other.range.points[j];
        assert.equal(q.day,p.day);
        assert.equal(q.drop,p.drop);
        assert.equal(p.price.code,'CNY-'+row.range.unit);
        assert.equal(q.price.code,'USD-'+row.range.unit);
        assert.ok(Math.abs(p.price.amount-q.price.amount*rate)<1e-10*Math.max(1,p.price.amount));
      });
    });
  }
});
