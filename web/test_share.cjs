'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {render}=require('./render-card.cjs');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const jsQR=require('jsqr');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
const snapshot=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
const client=['catalog','prices','cost','list','history','trends','ranking','qrcode','share-card','share']
  .map(k=>read('public/'+k+'.js')).join('\n');
const {modelCards,modelPrices,priceTrends,modelRanking,modelShare,apiCost,modelHistory}=vm.runInNewContext(
  client+'\nprepareModels(db);({modelCards,modelPrices,priceTrends,modelRanking,modelShare,apiCost,modelHistory})',
  {snapshot,db:snapshot,URLSearchParams,$:()=>null});
const ids='gpt-4o,o3,gemini-1-5-flash,deepseek-v4-pro';
const usage='&in=10000&out=1000&hit=50&calls=100&currency=CNY';
const dates='&from=2026-04-01&to=2026-06-30';
const models='#models?ids='+ids+usage;
const mixed=models+'&chart=cost&mode=cumulative&by=all'+dates;
const rank='#ranking?metric=cumulative&by=spent&full=1'+dates+usage;
async function build(hash){
  const q=new URLSearchParams(hash.split('?')[1]);
  modelPrices.configure(snapshot.exchange,q.get('currency'));
  if(hash.startsWith('#ranking'))modelRanking.route(q);
  if(q.has('chart'))priceTrends.restore(q);
  if(q.has('in'))apiCost.restore({input:q.get('in'),output:q.get('out'),calls:q.get('calls'),hitRate:q.get('hit')});
  return modelCards.build(hash);
}

test('comparison preserves selected order, cost cycle, currency and pagination',async()=>{
  const r=await build(models+'&order=monthly:1');
  assert.equal(r.labels[5],'每月费用');
  assert.equal(r.items.length,4);
  const first=r.items[0],m=snapshot.models.find(m=>m.name===first.name);
  const cost=modelPrices.cost(m);
  assert.equal(first.values[5],apiCost.formatAmount(cost.monthly,cost.code,'monthly'));
  assert.match(first.values[5],/^¥/);
  assert.match(r.sub,/50%.*100 次/);
  const usd=await build('#models?ids='+ids+',gpt-6-3-astra'+usage.replace('CNY','USD'));
  assert.equal(usd.pages,2);
  assert.equal(usd.items[0].name,'GPT-4o');
  assert.match(usd.items[0].values[5],/^\$/);
  assert.throws(()=>modelCards.draw(null,usd,2),/页码/);
});

test('price cards keep the visible series, tariff events and gaps',async()=>{
  const r=await build('#models?ids=gpt-4o,o3&hide=gpt-4o&chart=price&currency=USD');
  assert.equal(r.items.length,1);
  assert.equal(r.items[0].name,'o3');
  assert.equal(r.code,'USD-token');
  assert.ok(r.items[0].lines[0].samples.some(p=>p.step&&p.value===2));
  const single=await build('#prices?model=o3&metric=input&source=events');
  assert.ok(single.items[0].lines[0].samples.some(p=>p.step&&p.value===2));
  assert.match(single.note,/最近变价记录/);
  await assert.rejects(build('#models?ids=o3&hide=o3&chart=price'),/没有可分享/);
  await assert.rejects(build('#prices?model=missing'),/没有可分享/);
});

test('fees, savings and cumulative curves use the same workload and date range as the page',async()=>{
  const r=await build(mixed);
  assert.equal(r.pages,2);
  assert.equal(r.items[0].detail,'91 天');
  assert.equal(r.items[0].lines.length,3);
  const item=r.items.find(i=>i.name==='o3');
  const lines=Object.fromEntries(item.lines.map(l=>[l.key,l.samples.at(-1)]));
  assert.equal(lines.amount.day,'2026-06-30');
  assert.equal(lines.ratio.value,80);
  assert.ok(Math.abs(lines.amount.value-4*lines.spent.value)<1e-7);
  const per=await build(models+'&chart=cost&cycle=cost');
  const monthly=await build(models+'&chart=cost&cycle=monthly');
  const end=r=>r.items[0].lines[0].samples.at(-1).value;
  assert.ok(Math.abs(end(per)*3000-end(monthly))<1e-7);
  const savings=await build(models+'&chart=cost&mode=savings&cycle=daily'+dates);
  assert.match(savings.title,/每日节省金额/);
});

test('rank cards match sorted rows, filters and totals from the interactive leaderboard',async()=>{
  const r=await build(rank);
  const rows=modelRanking.selection(await modelHistory.dataset(),'').entries;
  assert.equal(r.pages,Math.ceil(rows.length/5));
  assert.equal(r.highlight,1);
  for(const [i,{m,score,place,selected}] of rows.entries()){
    assert.equal(r.items[i].name,m.name);
    assert.equal(r.items[i].place,place);
    assert.equal(r.items[i].values[1],apiCost.formatAmount(score,selected.last.price.code,'daily'));
  }
  const search=await build('#ranking?metric=input&q=o3&currency=USD');
  assert.ok(search.items.some(i=>i.name==='o3'));
  assert.match(search.sub,/按关键词筛选/);
  const cash=await build('#ranking?metric=savings&cycle=monthly'+usage);
  assert.equal(cash.labels.at(-1),'每月节省');
  assert.match(cash.items[0].values.at(-1),/^¥/);
});

test('X composer receives the preview URL, attribution and encoded title without sending a post',()=>{
  const url=modelCards.site+'/s/'+'a'.repeat(16);
  const intent=new URL(modelShare.intent('费用 & 模型 #1',url));
  assert.equal(intent.origin+intent.pathname,'https://x.com/intent/tweet');
  assert.equal(intent.searchParams.get('url'),url);
  assert.equal(intent.searchParams.get('text'),'费用 & 模型 #1 · ModelLog\n@xxxiT_Tixxx');
  assert.equal(modelCards.site,'https://modellog.xai-router.com');
});

function scan(image,width=1600){
  const c=createCanvas(width,width/2),ctx=c.getContext('2d');
  ctx.drawImage(image,0,0,c.width,c.height);
  const pixels=ctx.getImageData(0,0,c.width,c.height);
  const code=jsQR(pixels.data,c.width,c.height,{inversionAttempts:'dontInvert'});
  assert.ok(code,'QR not detected at width '+width);
  return code.data;
}

test('PNG QR uses the permanent short code and adds scan attribution at full and half size',async()=>{
  for(const [hash,page] of [[models,0],[models+'&chart=price',0],[mixed,1],[rank,1],['#prices?model=o3',0]]){
    const {png,title,shortKey,route}=await render(snapshot,hash,page);
    assert.equal(route,hash);
    assert.match(shortKey,/^[A-Za-z0-9_-]{16}$/);
    assert.ok(title);
    assert.equal(png.subarray(1,4).toString(),'PNG');
    assert.equal(png.readUInt32BE(16),1600);
    assert.equal(png.readUInt32BE(20),800);
    assert.ok(png.length>20000&&png.length<4000000);
    const image=await loadImage(png);
    for(const width of [1600,800])assert.equal(scan(image,width),modelCards.site+'/s/'+shortKey+'?qr=1');
  }
});

test('identical data reuses the URL, while other pages and options get independent immutable links',async()=>{
  const hash=mixed.replace('CNY','USD')+'&pick=o3%3A0%3A%E6%A0%87%E5%87%86&pick=gpt-4o%3A0%3A%E6%A0%87%E5%87%86';
  const first=await render(snapshot,hash,0);
  const second=await render(snapshot,hash,1);
  assert.equal(first.route,hash);
  assert.equal(second.route,hash);
  assert.equal(new URLSearchParams(first.route.split('?')[1]).getAll('pick').length,2);
  assert.notEqual(first.shortKey,second.shortKey);
  assert.notEqual(first.shortKey,(await render(snapshot,hash,0,'another-browser')).shortKey);
  assert.equal((await render(snapshot,hash,0)).shortKey,first.shortKey);
  assert.notEqual((await render(snapshot,hash.replace('USD','CNY'),0)).shortKey,first.shortKey);
  const hidden=models+'&chart=price&metric=output&hide=o3&source=events';
  const chart=await build(hidden);
  assert.ok(chart.items.every(row=>row.name!=='o3'));
  assert.equal((await render(snapshot,hidden,0)).route,hidden);
  assert.throws(()=>modelCards.draw(createCanvas(1,1),chart,0,''),/短链接/);
});

test('leaderboard link restores the corresponding table page and retains search and sort',async()=>{
  const report=await build(rank+'&sort=desc');
  const saved=await render(snapshot,rank+'&sort=desc',3);
  assert.equal(saved.route,rank+'&sort=desc&page=2');
  const q=new URLSearchParams(saved.route.split('?')[1]);
  modelRanking.route(q);
  assert.equal(modelRanking.offset,15);
  assert.equal(modelCards.route(report,0),rank+'&sort=desc');
  const vendor=snapshot.models.find(m=>m.id==='gpt-4o').vendor_id;
  const filtered='#ranking?metric=input&show=all&vendor='+vendor+'&q=GPT&currency=USD';
  assert.equal((await render(snapshot,filtered,0)).route,filtered);
});

test('long selections keep the same short format with only the QR marker',async()=>{
  const long='#models?ids='+snapshot.models.slice(0,80).map(m=>m.id).join(',')+usage;
  const {png,shortKey,route}=await render(snapshot,long,0);
  assert.equal(route,long);
  assert.match(shortKey,/^[A-Za-z0-9_-]{16}$/);
  assert.equal(scan(await loadImage(png),800),modelCards.site+'/s/'+shortKey+'?qr=1');
});
