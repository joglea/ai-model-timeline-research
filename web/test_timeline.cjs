const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');
const src=fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8');
const select=(from,to)=>src.slice(src.indexOf(from),src.indexOf(to,src.indexOf(from)));
const st={view:'timeline',desc:true,year:'recent'},years=['2026','2023','2022'];
const run=vm.runInNewContext(select('function defaultYear','function clearFilters')+
  select('function feed(','let frame;')+'\n({feed,defaultYear,inYear,jumpYear})',
  {st,years,latest:years[0],card:()=>'',when:m=>m,weekdays:[],render(){},updateMonth(){},$:()=>null});

test('integration, community and migration evidence do not count as releases',()=>{
  const state={};
  const when=vm.runInNewContext(select('function when(m)','function notify(')+'\nwhen',{st:state});
  for(const kind of ['模型卡记录','社区记录','接入记录','迁移记录','平台接入']){
    const record={kind},m={events:[record],primary:record};
    state.kind=kind==='平台接入'?'platform':'card';
    assert.equal(when(m),record);
    for(state.kind of ['release','api'])assert.equal(when(m),undefined);
    const launch={kind:'API 上线',is_api:1};
    m.events.push(launch);
    for(state.kind of ['release','api'])assert.equal(when(m),launch);
  }
});
test('timeline starts in 2023, while earlier records, annual comparison and bookmarks remain accessible',()=>{
  assert.equal(run.defaultYear(),'recent');
  assert.equal(run.inYear('2023-01','recent'),true);
  assert.equal(run.inYear('2022-12-31','recent'),false);
  assert.equal(run.inYear('2022-12-31','all'),true);
  assert.equal(run.inYear('2024-04','2023'),false);
  st.view='compare';assert.equal(run.defaultYear(),'2026');
  st.view='saved';assert.equal(run.defaultYear(),'all');st.view='timeline';
});
test('show every year, disable empty years, open older years without losing filters',()=>{
  const counts=new Map([['2023',1],['2022',1]]);
  const result=run.feed([{date:'2023-01-01'}],counts);
  assert.match(result,/data-jump-year="2026" disabled/);
  assert.match(result,/data-jump-year="2023".*data-jump-year="2022"/);
  st.desc=false;
  assert.match(run.feed([],counts),/data-jump-year="2022".*data-jump-year="2023"/);
  st.vendor=2;run.jumpYear('2023');assert.equal(st.year,'recent');
  run.jumpYear('2022');assert.equal(st.year,'all');assert.equal(st.vendor,2);
});
