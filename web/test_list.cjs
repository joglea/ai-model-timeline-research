const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const file=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const {listRates,listSort,listMatch,listTokens,listRecord,listUnits,modelPrices,convertRate,compareRate}=vm.runInNewContext(
  file('public/prices.js')+'\n'+file('public/cost.js')+'\n'+file('public/list.js')+'\n({listRates,listSort,listMatch,listTokens,listRecord,listUnits,modelPrices,convertRate,compareRate})',
  {isOpen:m=>m.spec?.openness==='开放权重',esc:String});
const {models}=JSON.parse(file('ModelLog.html').match(/const snapshot=(\{.+\});\r?\n/)[1]);
const records=models.map(m=>listRecord({...m,primary:m.events.find(e=>e.is_primary)}));
const lookup=id=>records.find(r=>r.model.id===id);
const price=(head,rows,caption='')=>listRates([{head,rows,caption}]);
test('historical tariffs can be found without being treated as live prices or costs',()=>{
  const r=lookup('dall-e-3');
  assert.ok(listMatch(r,{currency:'historical'}));
  assert.ok(!listMatch(r,{currency:'unpriced'}));
  assert.ok(!listMatch(r,{currency:'priced'}));
  assert.equal(r.rates.service,null);
  assert.ok(!r.cost?.single);
  assert.equal(r.model.spec.historical_price.tables[0].rows.length,4);
  assert.equal(price(['单价 元/小时'],[['2.50']]).service.code,'CNY-hour');
});
test('non-monetary disclosures do not produce a zero price or enter the cost ranking',()=>{
  for(const id of ['gemini-1-5-flash-8b-exp-0924','lyria-realtime-exp','qwen4-max-preview','seed-world-1-0-preview']){
    const r=lookup(id);
    assert.ok(r.model.spec.historical_price.label);
    assert.ok(listMatch(r,{currency:'historical'}));
    assert.ok(!listMatch(r,{currency:'priced'}));
    assert.ok(!listMatch(r,{currency:'CNY-token'}));
    assert.equal(r.rates.service,null);
    assert.ok(r.cost?.single==null);
  }
});
test('free services and separate audio/video prices display without inventing a token rate',()=>{
  for(const id of ['cogvideox-flash','cogview-3-flash']){
    const r=lookup(id);
    assert.equal(modelPrices.serviceLines(r.model).join(''),'免费');
    assert.equal(r.cost.reason,'免费');
    assert.equal(r.rates.service,null);
  }
  const air=lookup('glm-realtime-air').model,flash=lookup('glm-realtime-flash').model;
  assert.equal(modelPrices.serviceLines(air).join(' '),'音频 ¥0.3/分钟 视频 ¥2.1/分钟');
  assert.equal(modelPrices.serviceLines(flash).join(' '),'音频 ¥0.18/分钟 视频 ¥1.2/分钟');
  assert.equal(modelPrices.cost(air).reason,'按分钟计费');
  assert.equal(modelPrices.rates(air).service,null);
  modelPrices.configure({cny_per_usd:6},'USD');
  assert.equal(modelPrices.serviceLines(air).join(' '),'音频 $0.05/分钟 视频 $0.35/分钟');
  modelPrices.configure(null,'CNY');
  for(const value of ['限时免费','免费体验','音频：0.1 元/分钟']){
    const model={spec:{api_price:[{head:['单价'],rows:[[value]]}]}};
    assert.equal(modelPrices.serviceLines(model),undefined);
  }
});
test('flat video and song fees stay separate from tokens and seconds',()=>{
  assert.equal(price(['单价 元/视频'],[['1.35']]).service.code,'CNY-video');
  assert.equal(price(['单价 美元 / 首'],[['$0.10']]).service.code,'USD-song');
  assert.equal(price(['单价 元/首'],[['1.0']]).service.code,'CNY-song');
});
test('lengths keep declared and extended limits distinct',()=>{
  assert.equal(listTokens('128K'),128000);
  assert.equal(listTokens('1,048,576'),1048576);
  assert.equal(listTokens('1M'),1000000);
  assert.equal(listTokens('32K（可扩展至 128K）'),32000);
  assert.equal(listTokens('131,072 (非思考); 262,144（思考+输出）'),131072);
  assert.equal(listTokens('n/a'),null);
  assert.equal(listTokens(null),null);
});
test('published model data is sorted numerically, by group, and nulls last in both directions',()=>{
  for(const dir of [1,-1]){
    for(const key of ['input','output','context','outputLimit','service']){
      const ordered=[...records].sort(listSort(key,dir));
      let missing=false,previous=null;
      for(const r of ordered){
        const v=(key in r)?r[key]:r.rates[key];
        if(v==null){missing=true;continue;}
        assert.equal(missing,false);
        if(previous!==null && v.code===previous.code)assert.ok(((v.amount??v)-(previous.amount??previous))*dir>=0);
        if(v.code)assert.ok(listUnits[v.code],v.code);
        previous=v;
      }
    }
    const byDate=[...records].sort(listSort('date',dir));
    for(let i=1;i<byDate.length;i++){
      const before=byDate[i-1].day,now=byDate[i].day;
      if(before.slice(0,7)===now.slice(0,7)&&before.length!==now.length)assert.ok(before.length>now.length);
      else assert.ok(now.localeCompare(before)*dir>=0);
    }
  }
});
test('price extraction preserves currencies, billing units, and first non-cache tier',()=>{
  const ds=price(['计费项','时段','价格'],[['百万tokens输入（缓存命中）','空闲','0.02元'],['百万tokens输入（缓存未命中）','空闲','1元'],['百万tokens输出','空闲','4元'],['百万tokens输出','高峰','8元']],'每百万 tokens');
  assert.equal(ds.input.amount,1);assert.equal(ds.output.amount,4);assert.equal(ds.input.code,'CNY-token');
  const ai=price(['计费项','价格','单位'],[['输入','$0.75','百万 tokens'],['输出','$3','百万 tokens']]);
  assert.equal(ai.input.code,'USD-token');assert.equal(ai.output.amount,3);
  assert.equal(price(['输出单价'],[['0.01 元/秒']]).output.code,'CNY-second');
  assert.equal(price(['输出单价'],[['0.01 元/张']]).output.code,'CNY-image');
  assert.equal(price(['计费项','价格','单位'],[['Price','$0.04','minute']]).service.code,'USD-minute');
  assert.equal(price(['输入单价'],[['限时优惠 1元/秒']]).input,null);
  assert.equal(price(['输入单价（元/百万 Tokens）'],[['免费']]).input.amount,0);
  assert.equal(price(['输入单价（元/百万 Tokens）'],[['限时免费']]).input,null);
  assert.equal(price(['单价（每个音色）'],[['0.01 元']]).service.code,'CNY-voice');
  const perMillion=v=>price(['计费项','美元 / 百万 tokens'],[['输入',v]]).input;
  assert.equal(perMillion('$2.00 or $0.003/min* (audio)').amount,2);
  assert.equal(perMillion('$2.00, prompts <= 200k tokens $4.00, prompts > 200k tokens').amount,2);
  assert.equal(perMillion('$0.75 through December 31, 2026. $1.50 starting January 1, 2027.'),null);
  assert.equal(price(['输出'],[['未公布']]).output,null);
  assert.equal(price(['输入'],[['1.5']]).input,null);
  assert.equal(listRates(null).input,null);
});
test('filters use inclusive bounds, exact modalities, and precision-aware dates',()=>{
  const r=lookup('gpt-6-3-astra');
  const f={currency:'USD-token',side:'input',low:'8',high:'8',context:'1000000',inType:'音频',outType:'文本',year:'2026',vendor:'8'};
  assert.ok(listMatch(r,f));
  for(const other of [{low:'9'},{outType:'图像'},{vendor:'2'},{currency:'CNY-token'},{year:'2025'},{side:'output'}])assert.ok(!listMatch(r,{...f,...other}));
  const month=listRecord({...r.model,primary:{date:'2024-02'}});
  assert.equal(month.end,'2024-02-29');
  assert.ok(listMatch(month,{from:'2024-02-29'}));
  assert.ok(!listMatch(month,{from:'2024-03-01'}));
  assert.ok(!listMatch(month,{to:'2024-01-31'}));
  assert.ok(!listMatch(month,{saved:true},[],new Set()));
  assert.ok(listMatch(month,{saved:true},[],new Set([r.model.id])));
});

test('the matrix and list use the same converted rates and never modify the quote',()=>{
  const snapshot=JSON.stringify(models);
  const quote={cny_per_usd:7.15};
  for(const target of ['CNY','USD']){
    modelPrices.configure(quote,target);
    const all=records.map(r=>listRecord(r.model));
    for(const [i,r] of all.entries()){
      const matrix=modelPrices.rows(r.model);
      for(const side of ['input','output','service']){
        const original=records[i].rates[side],shown=r.rates[side];
        if(!original){assert.equal(shown,null);continue;}
        assert.equal(shown.code,target+original.code.slice(3));
        const expected=original.code.startsWith(target)?original.amount:
          target==='CNY'?original.amount*7.15:original.amount/7.15;
        assert.equal(shown.amount,expected);
        assert.ok(listUnits[shown.code]);
        assert.ok(matrix.includes(modelPrices.amount(shown)+' <small>/ '+modelPrices.unit(shown)));
        if(expected>0)assert.notEqual(modelPrices.amount(shown).slice(1),'0');
      }
    }
    for(const key of ['input','output','service']){
      for(const dir of [-1,1]){
        const sorted=[...all].sort(listSort(key,dir));
        for(let i=1;i<sorted.length;i++){
          const a=sorted[i-1].rates[key],b=sorted[i].rates[key];
          assert.ok(compareRate(a,b,dir)<=0);
          if(b)assert.ok(a);
          if(a&&b&&a.code===b.code)assert.ok((b.amount-a.amount)*dir>=0);
        }
      }
    }
  }
  assert.equal(JSON.stringify(models),snapshot);
  modelPrices.configure(null);
});

test('mixed currencies interleave within units, bounds follow the selected currency, and rate updates invalidate cache',()=>{
  const items=[['$2','百万 tokens'],['¥9','百万 tokens'],['$1','百万 tokens'],['¥0.01','张'],['未知','百万 tokens']].map(([n,u])=>({
    primary:{date:'2026-01-01'},name:n,spec:{api_price:[{head:['计费项','价格','单位'],rows:[['输入',n,u]]}]}
  }));
  const range={currency:'CNY-token',side:'input',low:'7',high:'9'};
  for(const target of ['CNY','USD','CNY']){
    modelPrices.configure({cny_per_usd:7},target);
    const arr=items.map(listRecord).sort(listSort('input',1));
    assert.deepEqual(arr.map(r=>r.model.name),['$1','¥9','$2','¥0.01','未知']);
    assert.deepEqual(arr.filter(r=>listMatch(r,modelPrices.bounds(range))).map(r=>r.model.name),['$1','¥9']);
    assert.equal(modelPrices.bounds(range).low,target==='CNY'?'7':'1');
    assert.equal(modelPrices.launch('1 / 4'),target==='CNY'?'¥7 / ¥28':'$1 / $4');
  }
  modelPrices.configure({cny_per_usd:6.75},'CNY');
  assert.equal(modelPrices.rates(items[0]).input.amount,13.5);
  modelPrices.configure(null);
  assert.equal(modelPrices.rates(items[0]).input.code,'USD-token');
  assert.equal(modelPrices.rates(items[1]).input.code,'CNY-token');
  assert.equal(convertRate({amount:2,code:'USD-hour'},'CNY',0).code,'USD-hour');
  assert.equal(convertRate({amount:0,code:'USD-minute'},'CNY',7).amount,0);
});
