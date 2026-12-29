// Run with node --test test_compare.cjs. Uses the real formatting functions with fixture data.
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = name => fs.readFileSync(path.join(__dirname, 'public', name), 'utf8');
const compare = source('compare.js');
const preview = vm.runInNewContext(compare+'\npricePreview');
const plain = data => JSON.parse(JSON.stringify(data));

test('separate input and output, keep unit and cache details accessible',()=>{
  const p=preview([{caption:'文本',head:['计费项','价格','单位'],rows:[
    ['输入','$2','百万 tokens'],['缓存输入','$0.1','百万 tokens'],['输出','$8','百万 tokens']
  ]}]);
  assert.deepEqual(plain(p.pairs),[['输入','$2'],['输出','$8']]);
  assert.ok(p.notes.includes('每百万 tokens') && p.extra);
});

test('peak and off-peak records never mix or include cached input as the base price',()=>{
  const p=preview([{caption:'每百万 tokens',head:['计费项','时段','价格'],rows:[
    ['百万tokens输入（缓存命中）','空闲时段','0.1元'],['百万tokens输入（缓存未命中）','空闲时段','1元'],
    ['百万tokens输入（缓存未命中）','高峰时段','2元'],['百万tokens输出','空闲时段','4元'],['百万tokens输出','高峰时段','8元']
  ]}]);
  assert.deepEqual(plain(p.pairs),[['输入','1元'],['输出','4元']]);
  assert.match(p.notes.join(' '),/空闲时段/);
});

test('input bracket, resolution, units and unpriced models',()=>{
  const p=preview([{caption:'美元 / 百万 tokens',head:['输入长度','输入','输出'],rows:[['≤ 100,000 tokens','$0.10','$0.50'],['> 100,000 tokens','$0.50','$2.50']]}]);
  assert.equal(p.pairs[1][1],'$0.50');
  assert.ok(p.extra && p.notes.includes('≤ 100,000 tokens'));
  const video=preview([{caption:'视频',head:['输出视频分辨率','输出单价'],rows:[['720p','0.3 元/秒']]}]);
  assert.ok(video.notes.includes('720p'));
  assert.equal(video.pairs[0][1],'0.3 元/秒');
  assert.equal(preview(null),null);
  assert.equal(preview([]),null);
});

test('all stored tariffs can be compared without discarding the source tables',()=>{
  const snapshot=fs.readFileSync(path.join(__dirname,'ModelLog.html'),'utf8');
  const data=JSON.parse(snapshot.match(/const snapshot=(\{.+\});\r?\n/)[1]);
  let count=0;
  for(const m of data.models){
    const t=m.spec?.api_price;
    if(!t)continue;
    const before=JSON.stringify(t);
    const p=preview(t);
    assert.ok(p?.pairs.length && p.pairs.every(([k,v])=>k && v),m.id);
    assert.equal(JSON.stringify(t),before,m.id);
    count++;
  }
  assert.ok(count>0);
});

test('directory retries transient failures and stops on a permanent failure',async()=>{
  const app=source('app.js');
  const get=app.slice(app.indexOf('async function fetchCatalog()'),app.indexOf('async function boot()'));
  const check=async(status,expected)=>{
    let count=0;
    const fn=vm.runInNewContext(get+'\nfetchCatalog',{
      $:()=>({}),setTimeout:fn=>fn(),fetch:async()=>{count++;return count<3?{ok:false,status}:{ok:true,json:async()=>42}}
    });
    if(status===502)assert.equal(await fn(),42);
    else await assert.rejects(fn(),/HTTP 404/);
    assert.equal(count,expected);
  };
  await check(502,3);
  await check(404,1);
});
