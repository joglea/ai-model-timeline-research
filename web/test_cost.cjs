const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const {models}=JSON.parse(read('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
const source=['prices','cost','list'].map(name=>read('public/'+name+'.js')).join('\n');
const {parseQuantity,parseHitRate,modelPrices,apiCost,listRecord,listSort,compareCost}=vm.runInNewContext(
  source+'\n({parseQuantity,parseHitRate,modelPrices,apiCost,listRecord,listSort,compareCost})',
  {$:()=>null,isOpen:()=>false,esc:String});
const setup=(input,output,ccy='USD',fx=7)=>{
  modelPrices.configure(fx?{cny_per_usd:fx}:null,ccy);
  apiCost.restore({input,output});
};
const fixture=(head,rows,caption='美元 / 百万 tokens')=>({
  name:'Example',primary:{date:'2026-01-01'},spec:{api_price:[{head,rows,caption}]}
});
const cost=m=>modelPrices.cost(m);
const close=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-10, String(value)+' vs '+expected);
test('quantities accept only nonnegative safe integers, including grouped input',()=>{
  for(const v of ['','  ','-7','2.5','-0','3e4','1,00','0xff','1234567890123456789',undefined])assert.equal(parseQuantity(v),null);
  for(const v of ['1,234','1，234','1234'])assert.equal(parseQuantity(v),1234);
  assert.equal(parseQuantity('0'),0);
});
test('sum full precision converted input and output, exclude cache, handle free and zero volume',()=>{
  const m=fixture(['计费项','价格','单位'],[['缓存输入','$0.01','百万 tokens'],['输入','$2','百万 tokens'],['输出','$6','百万 tokens']]);
  setup(10000,2000);
  close(cost(m).input,.02);close(cost(m).output,.012);close(cost(m).amount,.032);
  setup(10000,2000,'CNY');
  close(cost(m).amount,.224);
  const one=fixture(['输入'],[['$2']]);
  assert.equal(cost(one).reason,'缺输出价');
  setup(10000,0);
  close(cost(one).amount,.02);
  setup(0,0);
  assert.equal(cost(m).amount,0);
  assert.ok(cost(fixture(['计费项','价格','单位'],[['价格','$0.1','minute']],'')).reason);
  setup(0,2000);
  close(cost(fixture(['输出'],[['$4']])).amount,.008);
  assert.equal(cost(fixture(['输入','输出'],[['免费','免费']])).amount,0);
  assert.ok(cost({spec:{}}).reason);
});
test('input-length tiers charge the whole request at the matching rate with exact boundaries',()=>{
  const a=fixture(['单次请求的输入 Token 数','输入单价（每百万 Token）','输出单价（每百万 Token）'],
    [['0<Token≤32K','1 元','4 元'],['32K<Token≤128K','2 元','7 元']],'');
  const b=fixture(['输入长度（K）','非音频输入','输出'],[['输入长度 [0, 32]','0.60','3.60'],['','',''],['输入长度 (32, 128]','0.90','5.40']],'元 / 百万 tokens');
  for(const n of [32000,32001,128000,128001]){
    setup(n,1000,'CNY');
    if(n>128000){assert.equal(cost(a).reason,'超出报价区间');assert.ok(cost(b).reason);continue;}
    close(cost(a).amount,n<=32000?(n+4000)/1e6:(2*n+7000)/1e6);
    close(cost(b).amount,n<=32000?(.6*n+3600)/1e6:(.9*n+5400)/1e6);
  }
  const c=fixture(['模型与条件','输入','输出'],[['model (< 200k prompt tokens)','$2','$6'],['model (≥ 200k prompt tokens)','$4','$12']]);
  const d=fixture(['输入长度','输入','输出'],[['≤ 100,000 tokens','$1','$3'],['> 100,000 tokens','$2','$5']]);
  const e=fixture(['计费项','美元 / 百万 tokens'],[['输入','$2.00, prompts <= 200k tokens $4.00, prompts > 200k tokens'],['输出','$12.00, prompts <= 200k tokens $18.00, prompts > 200k']]);
  for(const n of [100000,100001,199999,200000,200001]){
    setup(n,1000);
    assert.equal(modelPrices.rates(c).input.amount,n<200000?2:4);
    assert.equal(modelPrices.rates(d).input.amount,n<=100000?1:2);
    assert.equal(modelPrices.rates(e).output.amount,n<=200000?12:18);
  }
});
test('list and comparison agree on total cost order, including gaps, warnings, zeroes and per-image models',()=>{
  const usd=fixture(['输入','输出'],[['$1','$15']]);
  const cny=fixture(['输入','输出'],[['¥12','¥30']],'元 / 百万 tokens');
  const missing=fixture(['输出单价'],[['0.1 元/张']],'');
  const free=fixture(['输入','输出'],[['$0','$0']]);
  usd.max_output='2K';
  for(const dir of [1,-1]){
    for(const [n,out] of [[10000,5],[1000,3000]]){
      setup(n,out);
      const samples=[usd,missing,free,cny];
      const result=samples.map(listRecord).sort(listSort('cost',dir)).map(r=>r.model);
      const compared=[...samples].sort((a,b)=>compareCost(cost(a),cost(b),dir));
      assert.deepEqual(result,compared);
      assert.equal(result.at(-1),missing);
      assert.equal(result[dir===1?0:2],free);
      const ascending=out===5?[free,usd,cny]:[free,cny,usd];
      assert.deepEqual(result.slice(0,3),dir===1?ascending:ascending.reverse());
      assert.equal(!!cost(usd).warning,out>2000);
    }
  }
});
test('catalog calculations remain finite, preserve source data and never treat missing prices as free',()=>{
  const before=JSON.stringify(models);
  for(const [n,out] of [[1000,1000],[201000,1000],[1000,0],[0,1000]]){
    setup(n,out,'CNY',6.7);
    for(const m of models){
      const x=cost(m);
      if(!m.spec?.api_price)assert.ok(x.reason);
      if(x.reason)continue;
      assert.equal(x.code,'CNY-token');
      assert.ok(Number.isFinite(x.amount)&&x.amount>=0);
      close(x.amount,x.input+x.output);
      assert.ok(apiCost.cell(m,true).includes(apiCost.cell(m).split('</button>')[0]));
    }
  }
  assert.equal(JSON.stringify(models),before);
});

test('settings accept fractional hit rates, default legacy links, and reject invalid calls',()=>{
  for(const raw of ['-1','101','100.01','NaN','','1e1','1,2'])assert.equal(parseHitRate(raw),null);
  assert.equal(parseHitRate('33.3%'),33.3);
  assert.equal(parseHitRate('0'),0);
  assert.equal(parseHitRate('100'),100);
  setup(10,20);
  assert.equal(apiCost.usage.hitRate,0);
  assert.equal(apiCost.usage.calls,100);
  apiCost.restore({input:90,output:0,calls:'2.1',hitRate:10});
  assert.equal(apiCost.usage.input,10);
});
test('cache reads use the selected input tier, independent of write fees and storage',()=>{
  const m=fixture(['输入长度','输入','输出','缓存命中','写入 5 分钟','缓存存储'],
    [['≤ 100,000 tokens','$1','$6','$0.2','$9','$10'],['> 100,000 tokens','$2','$8','$0.5','$20','$50']]);
  modelPrices.configure({cny_per_usd:7},'USD');
  apiCost.restore({input:200000,output:1000,hitRate:75,calls:1000});
  const c=cost(m);
  assert.equal(c.cachedTokens,150000);
  close(c.regularFee,0.1);close(c.cachedFee,0.075);close(c.input,0.175);
  close(c.amount,0.183);close(c.daily,183);close(c.monthly,5490);
  modelPrices.configure({cny_per_usd:7},'CNY');
  close(cost(m).monthly,5490*7);
  apiCost.restore({input:200000,output:0,hitRate:100,calls:0});
  close(cost(m).amount,.7);assert.equal(cost(m).daily,0);assert.equal(cost(m).monthly,0);
  assert.equal(cost(m).regularFee,0);
});
test('cache hits use only the same tariff and missing prices fall back to regular input',()=>{
  const empty=fixture(['输入','输出','缓存存储','缓存写入'],[['$4','$8','$0.1','$0.8']]);
  const free=fixture(['输入','输出','缓存命中'],[['$4','$8','免费']]);
  const rows=fixture(['计费项','价格','单位'],[['输入','$4','百万 tokens'],['Cache writes','$5','百万 tokens'],['Cached input','$0.1','百万 tokens'],['输出','$8','百万 tokens']]);
  const split=fixture(['计费项','时段','价格'],[['百万tokens输入（缓存命中）','低峰','0.2元'],['百万tokens输入（缓存未命中）','低峰','1元'],['百万tokens输出','低峰','4元'],['百万tokens输入（缓存命中）','高峰','0.4元']],'每百万 tokens');
  modelPrices.configure({cny_per_usd:7},'USD');
  apiCost.restore({input:1000,output:1000,hitRate:50,calls:100});
  assert.ok(cost(empty).fallback);close(cost(empty).amount,.012);
  assert.ok(!cost(free).fallback);close(cost(free).amount,.010);
  close(cost(rows).amount,.01005);
  close(cost(split).amount,.0046/7);
  assert.equal(modelPrices.rates(rows).input.amount,4);
  assert.equal(modelPrices.rates(rows).cached.amount,.1);
});
test('sorting all periods reorders after cache changes, keeps gaps last, and handles zero calls',()=>{
  const a=fixture(['输入','输出','缓存命中'],[['$4','$1','$0.1']]);
  const b=fixture(['输入','输出'],[['$2','$1']]);
  const unknown=fixture(['输入','输出'],[['未公布','-']]);
  for(const hitRate of [0,90]){
    apiCost.restore({input:10000,output:1000,hitRate,calls:123});
    for(const key of ['cost','daily','monthly'])for(const dir of [1,-1]){
      const items=[unknown,a,b];
      const result=items.map(listRecord).sort(listSort(key,dir)).map(r=>r.model);
      const compared=[...items].sort((x,y)=>compareCost(cost(x),cost(y),dir,key));
      assert.equal(result[0],(hitRate===0)===(dir===1)?b:a);
      assert.equal(result.at(-1),unknown);
      assert.deepEqual(result,compared);
    }
  }
  apiCost.restore({input:10000,output:1000,hitRate:90,calls:0});
  assert.equal(compareCost(cost(a),cost(b),1,'monthly'),0);
  assert.ok(compareCost(cost(a),cost(b),1,'cost')<0);
});
test('catalog cache rates and monthly estimates stay consistent with one request',()=>{
  setup(1000,1000,'CNY',6.8);
  apiCost.restore({input:1000,output:1000,hitRate:62.5,calls:200});
  let cached=0;
  for(const m of models){
    const c=cost(m);
    if(c.reason)continue;
    close(c.daily,c.amount*200);close(c.monthly,c.daily*30);
    if(c.hasCache){
      cached++;
      assert.equal(c.cachedTokens,625);
      assert.equal(c.regularTokens,375);
    }else{
      assert.ok(c.fallback);
      close(c.input,c.standardInput);
    }
  }
  assert.ok(cached>0);
});

