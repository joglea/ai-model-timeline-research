const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const snapshot=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
const {trendLine,feeTrendLine,trendGroups,trendScale,trendAsOf,archiveSeries,modelPrices,priceTrends,modelHistory,historyMetrics,apiCost,savingsInterval,intervalAsOf,intervalError,cumulativeCurve,cumulativeValue,cumulativeAxes}=vm.runInNewContext(
  ['prices','cost','list','history','trends'].map(n=>read('public/'+n+'.js')).join('\n')+
  '\n({trendLine,feeTrendLine,trendGroups,trendScale,trendAsOf,archiveSeries,modelPrices,priceTrends,modelHistory,historyMetrics,apiCost,savingsInterval,intervalAsOf,intervalError,cumulativeCurve,cumulativeValue,cumulativeAxes})',
  {URLSearchParams,snapshot,db:snapshot,$:()=>null});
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

const workload={input:10000,output:1000,hitRate:50,calls:100};
function historicalFee(id,cycle='cost',usage=workload,options={},from='',events=archive.filter(e=>e.model===id)){
  const row=events.length?{series:archiveSeries(events,[],id)}:undefined;
  return feeTrendLine({id},row,{cycle,source:'all',picks:new Map(),...options},from,modelPrices.price,usage);
}
function close(a,b){assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' ≠ '+b);}

test('one workload is priced at each archived tariff, independently of the current price sheet',()=>{
  modelPrices.configure({cny_per_usd:7},'USD');
  for(const [cycle,multiplier] of [['cost',1],['daily',100],['monthly',3000]]){
    const r=historicalFee('o3',cycle).range;
    close(r.initial.price.amount,.1025*multiplier);
    close(r.last.price.amount,.0205*multiplier);
    close(r.last.drop,80);
    assert.equal(r.fallback,false);
    assert.equal(r.last.rate.cost.cachedTokens,5000);
    const qwen=historicalFee('qwen-max',cycle).range;
    close(qwen.last.price.amount,.0336*multiplier/7);
    assert.equal(qwen.fallback,true);
    const zoom=historicalFee('o3',cycle,workload,{},'2025-06-01').range;
    assert.equal(zoom.points.length,1);
    close(zoom.points[0].drop,80);
  }
  modelPrices.configure({cny_per_usd:7},'CNY');
  const r=historicalFee('o3','monthly').range;
  close(r.last.price.amount,61.5*7);
  close(r.last.drop,80);
  assert.equal(r.last.price.code,'CNY-fee');
  const deep=historicalFee('deepseek-v4-pro','monthly').range;
  close(deep.initial.price.amount,267);
  close(deep.last.price.amount,63.375);
  assert.equal(apiCost.formatAmount(deep.last.price.amount,deep.last.price.code,'monthly'),'¥63.38');
  assert.equal(apiCost.formatAmount(deep.last.rate.cost.amount,'CNY-fee'),'¥0.021125');
  assert.ok(deep.points[1].price.amount>deep.points[2].price.amount);
});

test('cache reads use the rate on each date, matching the full input length before discounts',()=>{
  modelPrices.configure({cny_per_usd:7},'USD');
  const id='gemini-1-5-flash';
  const usage={...workload,input:128000,hitRate:100};
  const base=historicalFee(id,'cost',usage);
  assert.equal(base.pick.lane,'标准');
  assert.equal(base.range.initial.rate.cost.fallback,true);
  close(base.range.initial.price.amount,(128000*.35+1000*1.05)/1e6);
  assert.equal(base.range.last.rate.cost.fallback,false);
  close(base.range.last.price.amount,(128000*.01875+1000*.3)/1e6);
  const long=historicalFee(id,'cost',{...usage,input:128001},{picks:new Map([[id,base.pick]])});
  assert.equal(long.pick.lane,'>128K tokens');
  close(long.range.last.price.amount,(128001*.0375+1000*.6)/1e6);
  const noHit=historicalFee(id,'cost',{...usage,hitRate:0}).range;
  assert.equal(noHit.fallback,false);
  close(noHit.last.price.amount,(128000*.075+1000*.3)/1e6);
});

test('missing required rates, per-image quotes, zero, invalid input and absent FX never imply a discount',()=>{
  modelPrices.configure(null);
  const onlyInput=events([4,2]);
  const simulate=(usage,cycle='cost',items=onlyInput)=>historicalFee('example',cycle,usage,{},'',items);
  assert.equal(simulate(workload).reason,'缺输出价');
  assert.equal(simulate(null).reason,'用量无效');
  const inputOnly={...workload,output:0,calls:0};
  assert.equal(simulate(inputOnly).range.last.drop,50);
  assert.equal(simulate(inputOnly,'daily').range.last.price.amount,0);
  assert.equal(simulate(inputOnly,'monthly').range.last.drop,null);
  assert.equal(simulate(inputOnly,'cost',events([4,2],'image')).reason,'按张计费');
  const rows=['o3','qwen-max'].map(id=>historicalFee(id));
  assert.equal(trendGroups(rows,'price').keys.length,2);
  assert.equal(trendGroups(rows,'drop').keys.length,1);
});

test('daily estimates match the list calculator across published models and input brackets',async()=>{
  const {catalog}=await modelHistory.dataset();
  for(const input of [10000,250000]){
    const usage={...workload,input};
    apiCost.restore(usage);
    modelPrices.configure({cny_per_usd:7},'CNY');
    let checked=0;
    for(const row of catalog){
      const current=modelPrices.cost(row.m);
      if(current.reason)continue;
      const result=feeTrendLine(row.m,row,{cycle:'monthly',source:'daily',picks:new Map()},'',modelPrices.price,usage);
      assert.equal(result.reason,'',row.m.id);
      assert.equal(result.range.last.day,row.series.find(s=>s.daily).days.at(-1).day);
      close(result.range.last.price.amount,current.monthly);
      checked++;
    }
    assert.ok(checked>200);
  }
});

test('a fee chart keeps its cycle, filters and discount mode when shared',()=>{
  modelPrices.configure({cny_per_usd:7},'CNY');
  priceTrends.restore(new URLSearchParams('chart=cost&cycle=monthly&mode=drop&currency=USD&source=events&period=90'));
  assert.equal(priceTrends.fees,true);
  const q=new URLSearchParams(priceTrends.params(ids));
  for(const [k,v] of Object.entries({chart:'cost',cycle:'monthly',mode:'drop',currency:'USD',source:'events',period:'90'}))
    assert.equal(q.get(k),v);
  priceTrends.setFees(false);
  assert.equal(new URLSearchParams(priceTrends.params(ids)).get('chart'),'drop');
  priceTrends.restore(new URLSearchParams('chart=cost&cycle=invalid'));
  assert.equal(new URLSearchParams(priceTrends.params(ids)).get('cycle'),'cost');
});

test('savings compare each observation with the actual launch, including when the window starts later',()=>{
  modelPrices.configure({cny_per_usd:7},'USD');
  const options={mode:'savings'};
  for(const cycle of ['cost','daily','monthly']){
    const r=historicalFee('o3',cycle,workload,options,'2025-05-01').range;
    assert.ok(r.launch);
    assert.equal(r.initial.savings[cycle],0);
    assert.equal(r.initial.day,'2025-04-16');
    assert.equal(r.points.length,1);
    close(r.points[0].savings.cost,.082);
    close(r.points[0].savings.daily,8.2);
    close(r.points[0].savings.monthly,246);
    assert.equal(r.last.savings.code,'USD-fee');
  }
  const missing=historicalFee('qwen-max','cost',workload,options);
  assert.equal(missing.range,null);
  assert.match(missing.reason,/首发价/);
  const rows=events([12,8,4]);
  rows[0].kind='capture';rows[1].kind='launch';
  const range=historicalFee('test','cost',{...workload,output:0},options,'',rows).range;
  assert.equal(range.initial.day,rows[1].day);
  assert.equal(range.points.length,2);
  close(range.last.savings.cost,4*workload.input/1e6/7);
});
test('launch savings reflect changing cache tariffs, negative values, no FX and zero calls',()=>{
  modelPrices.configure(null);
  const options={mode:'savings'};
  const deep=historicalFee('deepseek-v4-pro','monthly',workload,options);
  close(deep.range.last.savings.monthly,203.625);
  assert.ok(deep.range.points[2].savings.cost>deep.range.points[1].savings.cost);
  const gem=historicalFee('gemini-1-5-flash','cost',workload,options);
  assert.ok(gem.range.initial.rate.cost.fallback);
  close(gem.range.last.savings.cost,.003+0.00078125);
  assert.equal(trendGroups([gem,deep],'savings').keys.length,2);
  const rise=historicalFee('rise','daily',{...workload,output:0,calls:0},options,'',events([1,3])).range;
  close(rise.last.savings.cost,-.02);
  assert.equal(rise.last.savings.daily,0);
  assert.equal(rise.last.savings.monthly,0);
  modelPrices.configure({cny_per_usd:7},'CNY');
  const usd=historicalFee('o3','daily',workload,options);
  close(usd.range.last.savings.monthly,246*7);
  assert.equal(trendGroups([usd,deep],'savings').keys.length,1);
});
test('launch savings mode and cycle survive sharing and do not replace price history',()=>{
  priceTrends.restore(new URLSearchParams('chart=cost&mode=savings&cycle=daily&period=30&currency=USD'));
  assert.ok(priceTrends.savings);
  const q=new URLSearchParams(priceTrends.params(ids));
  assert.equal(q.get('mode'),'savings');
  assert.equal(q.get('cycle'),'daily');
  assert.equal(q.get('period'),'30');
  assert.equal(q.get('currency'),'USD');
  priceTrends.setFees(false);
  assert.equal(new URLSearchParams(priceTrends.params(ids)).get('chart'),'price');
  priceTrends.openSavings('monthly');
  assert.equal(priceTrends.cycle,'monthly');
  assert.ok(priceTrends.fees&&priceTrends.savings);
});
test('all published savings start at a verified same-tier launch and reconcile with the fee curve',async()=>{
  const {catalog}=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:6.68},'CNY');
  apiCost.restore(workload);
  const candidates=priceTrends.launchOptions();
  assert.ok(candidates.has('o3')&&!candidates.has('qwen-max'));
  let count=0;
  for(const row of catalog){
    const result=feeTrendLine(row.m,row,{mode:'savings',cycle:'monthly',source:'all',picks:new Map()},'',modelPrices.price,workload);
    if(!result.range)continue;
    const {initial,points}=result.range;
    assert.equal(candidates.has(row.m.id),points.length>1);
    if(points.length===1)assert.equal(result.reason,'仅有首发价');
    assert.equal(initial.rev.kind,'launch');
    assert.ok(modelHistory.hasLaunch(row.m));
    for(const p of points){
      assert.equal(p.rate.code,initial.rate.code);
      close(p.savings.monthly,initial.price.amount-p.price.amount);
      close(p.savings.cost*workload.calls,p.savings.daily);
      close(p.savings.daily*30,p.savings.monthly);
    }
    count++;
  }
  assert.ok(count>50);
});

const accumulated=(id,from,to,usage=workload,options={},events)=>{
  const line=historicalFee(id,'daily',usage,{mode:'cumulative',...options},'',events);
  return savingsInterval(line,from,to,modelPrices.price);
};

test('calendar windows count both ends, apply cuts on their date and retain the pre-window tariff',()=>{
  modelPrices.configure({cny_per_usd:7},'USD');
  const r=accumulated('o3','2025-05-01','2025-06-30').range;
  assert.equal(r.last.totals.days,61);
  close(r.last.totals.saved,21*8.2);
  close(r.last.totals.base,61*10.25);
  close(r.last.totals.spent,40*10.25+21*2.05);
  close(intervalAsOf(r.points,'2025-06-09').totals.saved,0);
  close(intervalAsOf(r.points,'2025-06-10').totals.saved,8.2);
  close(intervalAsOf(r.points,'2025-06-16').totals.saved,7*8.2);
  close(accumulated('o3','2025-06-10','2025-06-10').range.last.totals.saved,8.2);
  close(accumulated('o3','2025-07-01','2025-07-31').range.last.totals.saved,31*8.2);
  assert.equal(accumulated('o3','2024-12-01','2025-01-01').reason,'区间内尚未发布');
  assert.equal(accumulated('o3','2025-01-01','2025-04-16').range.last.totals.days,1);
  assert.equal(accumulated('qwen-max','2025-06-01','2025-07-31').reason,'该档无可比首发价');
});

test('cumulative estimates reflect each cache adjustment, daily volume, FX, and a change to time-of-day billing',()=>{
  modelPrices.configure(null);
  const range=u=>accumulated('deepseek-v4-pro','2026-04-01','2026-06-30',u).range;
  const r=range(workload);
  assert.equal(r.start,'2026-04-24');
  assert.equal(r.last.totals.days,68);
  close(r.last.totals.saved,454.65);
  close(range({...workload,calls:0}).last.totals.saved,0);
  close(range({...workload,calls:200}).last.totals.saved,909.3);
  const split=accumulated('deepseek-v4-pro','2026-08-01','2026-08-30',workload,{source:'launch'}).range;
  assert.ok(split.partial);
  assert.equal(split.end,'2026-08-16');
  assert.equal(split.last.totals.days,16);
  assert.equal(intervalAsOf(split.points,'2026-08-17'),undefined);
  assert.equal(accumulated('deepseek-v4-pro','2026-08-19','2026-08-30').reason,'已改为分时计价');
  modelPrices.configure({cny_per_usd:7},'USD');
  close(range(workload).last.totals.saved,454.65/7);
  modelPrices.configure({cny_per_usd:7},'CNY');
  close(accumulated('o3','2025-06-01','2025-06-30').range.last.totals.saved,172.2*7);
});

test('leap day, price increases, reversed dates and shareable cumulative controls',()=>{
  modelPrices.configure(null);
  const records=events([3,5,1]);
  records[0].day='2024-02-20';records[1].day='2024-02-29';records[2].day='2024-03-02';
  const r=accumulated('test','2024-02-28','2024-03-02',{...workload,output:0},{},records).range;
  assert.equal(r.last.totals.days,4);
  close(intervalAsOf(r.points,'2024-03-01').totals.saved,-4);
  close(r.last.totals.saved,-2);
  assert.equal(intervalError('2024-02-29','2024-02-29','2024-02-29'),'');
  assert.ok(intervalError('2025-02-29','2025-02-29','2026-12-01'));
  assert.ok(intervalError('2025-04-16','2025-03-08','2026-12-01'));
  assert.ok(intervalError('2026-01-01','2026-12-31','2026-12-01'));
  priceTrends.restore(new URLSearchParams('chart=cost&mode=cumulative&from=2024-02-28&to=2024-03-02'));
  const params=new URLSearchParams(priceTrends.params(ids));
  assert.equal(params.get('from'),'2024-02-28');
  assert.equal(params.get('to'),'2024-03-02');
  assert.equal(params.get('mode'),'cumulative');
  assert.ok(priceTrends.savings);
});

test('sparse interval calculation matches a day-by-day sum for every comparable published model',async()=>{
  const {catalog,latestDay}=await modelHistory.dataset();
  modelPrices.configure({cny_per_usd:6.68},'CNY');
  let count=0;
  for(const row of catalog){
    const raw=feeTrendLine(row.m,row,{mode:'cumulative',cycle:'daily',source:'all',picks:new Map()},'',modelPrices.price,workload);
    if(raw.reason)continue;
    const r=savingsInterval(raw,'2024-01-01',latestDay,modelPrices.price).range;
    if(!r)continue;
    let saved=0,days=0;
    for(let ms=Date.parse(r.start);ms<=Date.parse(r.end);ms+=86400000){
      const day=new Date(ms).toISOString().slice(0,10);
      const current=trendAsOf(raw.range.points,day);
      saved+=raw.range.initial.price.amount-current.price.amount;
      days++;
    }
    assert.equal(r.last.totals.days,days);
    close(r.last.totals.saved,saved);
    close(r.last.totals.base-r.last.totals.spent,saved);
    count++;
  }
  assert.ok(count>40);
});

test('cumulative ratio follows each calendar day after a price cut, not the chord between endpoints',()=>{
  modelPrices.configure({cny_per_usd:7},'USD');
  const points=accumulated('o3','2025-05-01','2025-06-30').range.points;
  const curve=key=>cumulativeCurve(points,key);
  const ratio=curve('ratio');
  close(ratio.find(p=>p.day==='2025-06-09').value,0);
  for(let i=1;i<=21;i++){
    const day='2025-06-'+(i+9);
    const p=ratio.find(t=>t.day===day);
    close(p.value,80*i/(40+i));
    close(p.value,cumulativeValue(intervalAsOf(points,day).totals,'ratio'));
    if(i>1&&i<21)assert.ok(!p.marker);
  }
  close(curve('amount').at(-1).value,172.2);
  close(curve('spent').at(-1).value,453.05);
  close(ratio.at(-1).value,100*172.2/625.25);
  const single=accumulated('o3','2025-06-10','2025-06-10').range.points;
  close(cumulativeCurve(single,'ratio')[0].value,80);
  close(cumulativeCurve(single,'spent')[0].value,2.05);
});
test('both money curves follow currency and calls, with no ratio for zero budget or points after a cutoff',()=>{
  const curves=(currency,calls)=>{
    modelPrices.configure({cny_per_usd:7},currency);
    const {points}=accumulated('deepseek-v4-pro','2026-04-01','2026-08-31',{...workload,calls}).range;
    return Object.fromEntries(['amount','spent','ratio'].map(k=>[k,cumulativeCurve(points,k)]));
  };
  const usd=curves('USD',100),cny=curves('CNY',200),zero=curves('USD',0);
  for(const k of ['amount','spent','ratio']){
    assert.equal(usd[k][0].day,'2026-04-24');
    assert.equal(usd[k].at(-1).day,'2026-08-16');
    assert.equal(cny[k].length,usd[k].length);
    cny[k].forEach((p,i)=>close(p.value,usd[k][i].value*(k==='ratio'?1:14)));
  }
  assert.equal(zero.ratio.length,0);
  for(const k of ['amount','spent'])assert.ok(zero[k].length&&zero[k].every(p=>p.value===0));
});
test('overlaid scales share zero for negative savings, constant values and different scales',()=>{
  for(const [money,pct] of [[[0,0],[]],[[1,-8,240],[-250,75]],[[1e-6,2e-7],[0,25]],[[2020,-20],[-2,8]]]){
    const [a,b]=cumulativeAxes(money,pct);
    assert.equal(a.ticks.length,b.ticks.length);
    assert.equal(a.ticks.indexOf(0),b.ticks.indexOf(0));
    close(a.min/(a.max-a.min),b.min/(b.max-b.min));
    for(const [axis,values] of [[a,money],[b,pct]]){
      assert.ok(axis.max>axis.min);
      assert.ok(values.every(n=>n>=axis.min&&n<=axis.max));
    }
  }
});
test('cumulative metric and dates survive sharing, old and invalid links use the amount',()=>{
  for(const by of ['amount','ratio','spent','all','invalid']){
    priceTrends.restore(new URLSearchParams('chart=cost&mode=cumulative&by='+by+'&from=2025-05-01&to=2025-06-30&hide=o3&pick=o3:0:标准'));
    const q=new URLSearchParams(priceTrends.params(ids));
    assert.equal(q.get('mode'),'cumulative');
    assert.equal(q.get('by')||'amount',by==='invalid'?'amount':by);
    assert.equal(q.get('from'),'2025-05-01');
    assert.equal(q.get('to'),'2025-06-30');
    assert.equal(q.get('hide'),'o3');
    assert.equal(q.get('pick'),'o3:0:标准');
    priceTrends.setFees(false);
    assert.ok(!new URLSearchParams(priceTrends.params(ids)).has('by'));
  }
});
