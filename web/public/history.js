'use strict';

// A daily point is the last successful quote that day. Earlier intraday versions remain inspectable.
const historyMetrics={input:'输入价',output:'输出价',cached:'缓存读取价',service:'服务单价'};
function quoteOptions(tables){
  const options=[];
  for(const t of tables){
    const byItem=t.head[0]==='计费项',timed=byItem&&t.head[1]==='时段';
    const sets=timed?[...new Set(t.rows.map(r=>r[1]))].map(time=>t.rows.filter(r=>r[1]===time)):
      byItem?[t.rows]:t.rows.filter(r=>r.some(Boolean)).map(row=>[row]);
    for(const rows of sets){
      const condition=timed?[rows[0][1]]:byItem?[]:rows[0].filter((v,i)=>
        v&&/区域|模式|条件|分辨率|任务类型|输入长度|单次请求|推理类型|产物|视频类型|上下文|范围|^模型(名称)?$|输入模态|输入语言|输出规格/.test(t.head[i]));
      const pixels=rows[0].map(v=>String(v).match(/^((?:[\d.]+M\s*<\s*)?P\s*≤\s*[\d.]+M)[：:]/)?.[1]).find(Boolean);
      if(pixels)condition.push(pixels);
      const rates=listRates([{...t,rows}]);
      const label=[t.caption,...condition].filter(Boolean).join(' · ')||'基础价';
      const key=JSON.stringify([t.caption||'',condition]).replace(/\s+/g,'');
      options.push({label,key,rates,table:t,rows});
    }
  }
  // Some providers publish multiple tables with the same heading. Keep their slots distinct.
  const groups=new Map();
  for(const opt of options){
    if(!groups.has(opt.key))groups.set(opt.key,[]);
    groups.get(opt.key).push(opt);
  }
  for(const group of groups.values())if(group.length>1)group.forEach((o,i)=>{
    o.key+=':'+group.length+':'+i;
    o.label+=' · 第 '+(i+1)+' 档';
  });
  return options;
}
function historyDays(versions){
  const byDate=new Map();
  for(const version of versions){
    const rev={...version,options:quoteOptions(version.tables)};
    for(const day of version.days){
      if(!byDate.has(day))byDate.set(day,[]);
      byDate.get(day).push(rev);
    }
  }
  return Array.from(byDate,([day,editions])=>{
    editions.sort((a,b)=>a.id-b.id);
    return {day,editions,rev:editions.at(-1)};
  }).sort((a,b)=>a.day.localeCompare(b.day));
}
function historyRange(days,metric,from,optionIndex=0){
  const samples=days.filter(s=>s.day>=from);
  if(!samples.length)return null;
  const last=samples.at(-1),rev=last.rev,option=rev.options[optionIndex];
  const rate=option?.rates[metric],points=[];
  // Do not cross price-sheet, region, tier, billing-unit, or currency changes.
  if(rate)for(let i=samples.length-1;i>=0;i--){
    const s=samples[i],v=s.rev;
    if(rev.series?v.series!==rev.series:(v.series||v.url!==rev.url||v.source!==rev.source||v.rank!==rev.rank))break;
    const slot=optionIndex===0?v.options[0]:v.options.find(x=>x.key===option.key);
    const p=slot?.rates[metric];
    if(!p||slot.key!==option.key||p.code!==rate.code||p.terms!==rate.terms)break;
    points.push({day:s.day,rate:p,rev:v});
  }
  points.reverse();
  const first=points[0]?.rate.amount,now=rate?.amount;
  const comparable=points.length>=2;
  const delta=comparable?now-first:null;
  const pct=!comparable?null:first>0?100*delta/first:now===0?0:null;
  const state=!comparable?'na':delta<0?'down':delta>0?'up':'flat';
  const events=points.filter((p,i)=>i&&p.rate.amount!==points[i-1].rate.amount);
  return {samples,points,rev,option,rate,delta,pct,state,events,first,now,latest:last.day};
}
function orderPrices(a,b){
  const bucket={down:0,up:1,flat:2,na:3};
  const x=a.stats,y=b.stats;
  return bucket[x.state]-bucket[y.state]||
    (x.state==='down'?x.pct-y.pct:(y.pct??0)-(x.pct??0))||
    Number(!x.rate)-Number(!y.rate)||b.m.primary.date.localeCompare(a.m.primary.date)||
    a.m.name.localeCompare(b.m.name,'zh-CN',{numeric:true});
}

const archiveKind={launch:'首发价',change:'价格调整',version:'新版定价',promotion:'限时优惠',billing:'计费调整',added:'新增计费',capture:'历史报价',directory:'目录快照'};
function archiveSeries(events,days,mid){
  const groups=new Map();
  for(const ev of events){
    const key=JSON.stringify([ev.lane,ev.currency,ev.unit,ev.kind==='directory']);
    if(!groups.has(key))groups.set(key,{key,lane:ev.lane,items:[],directory:ev.kind==='directory'});
    groups.get(key).items.push(ev);
  }
  const output=[];
  const tierOrder=t=>t==='标准'?0:t==='空闲时段'?1:t.startsWith('>')?4:t==='Batch'?5:2;
  for(const group of groups.values()){
    const {key,lane,items,directory}=group;
    const samples=items.map(ev=>{
      const rates={};
      for(const [k,amount] of Object.entries(ev.prices))rates[k]={amount,code:ev.currency+'-'+ev.unit,terms:key};
      const rev={...ev,series:key,rank:directory?20:ev.authority==='report'?45:100,options:[{key,label:lane,rates}]};
      return {day:ev.day,rev,editions:[rev]};
    });
    const last=samples.at(-1);
    // Join only reviewed standard tariffs. The site sample must continue the same price and billing basis.
    if(!directory&&lane==='标准'&&last.rev.unit==='token'&&days.length){
      const sample=days.at(-1).rev;
      const matches=mid==='qwen-max'&&sample.source==='阿里云百炼模型价格'||
        (/^(?:gpt-|o[134])/.test(mid)&&sample.source==='OpenAI 模型文档'&&sample.tables[0]?.caption==='文本')||
        (mid.startsWith('claude-')&&sample.source==='Claude 标准定价');
      if(matches&&sample.rank>55){
        const base=historyRange(days,'input','');
        const standard=last.rev.options[0].rates;
        const start=base?.points[0]?.rev.options[0].rates;
        if(['input','output'].every(k=>standard[k]&&start?.[k]?.code===standard[k].code&&start[k].amount===standard[k].amount)){
          for(const p of base.points){
            if(p.day<=last.day)continue;
            const rates={};
            for(const [k,r] of Object.entries(p.rev.options[0].rates))if(r)rates[k]={...r,terms:key};
            const rev={...p.rev,series:key,options:[{key,label:lane,rates}]};
            samples.push({day:p.day,rev,editions:[rev]});
          }
        }
      }
    }
    output.push({key:lane,label:(directory?'目录':'历史')+' · '+lane,days:samples,directory,order:directory?10:tierOrder(lane)});
  }
  if(days.length)output.push({key:'daily',label:'每日采集',days,order:7,daily:true});
  return output.sort((a,b)=>a.order-b.order);
}
function chooseSeries(row,metric,source,from,preferred=''){
  const options=row.series.map(s=>{
    if(s.directory||s.daily)return s;
    if(source==='official')return {...s,days:s.days.filter(d=>d.rev.rank>55)};
    if(source==='events')return {...s,days:s.days.filter(d=>d.rev.kind)};
    return s;
  });
  const choices=options.filter(s=>{
    if(!s.days.length)return false;
    if(s.days.at(-1).day<from)return false;
    const latest=s.days.at(-1).rev;
    if(source==='daily')return s.daily;
    if(source==='events')return !s.daily&&!s.directory;
    if(source==='launch')return s.days.some(d=>d.rev.kind==='launch'&&d.day>=from);
    if(source==='directory')return s.directory;
    if(source==='official')return !s.directory&&s.days.every(d=>d.rev.rank>55);
    if(source==='reference')return s.directory||s.daily&&latest.rank<=55;
    return true;
  });
  if(!choices.length)return;
  const supports=s=>s.days.at(-1).rev.options[0]?.rates[metric];
  const pick=choices.find(s=>s.key===preferred)||choices.find(supports)||choices[0];
  const stats=historyRange(pick.days,metric,from);
  return {...row,choices,pick,days:pick.days,stats};
}
function bestMetric(choices,current){
  const has=k=>choices.some(s=>s.days.at(-1).rev.options[0]?.rates[k]);
  return has(current)?current:Object.keys(historyMetrics).find(has)||current;
}

const modelHistory=(()=>{
  const periods={'7':'近 7 天','30':'近 30 天','90':'近 90 天',all:'全部时间'};
  const sources={all:'全部来源',events:'历史定价',launch:'含首发价',official:'厂商报价',daily:'每日采集',directory:'目录快照',reference:'第三方参考'};
  const states={all:'全部',down:'降价',up:'涨价',flat:'持平',na:'暂无可比'};
  const defaults={metric:'input',period:'all',vendor:'',source:'all',status:'all',model:'',tier:0,lane:''};
  const state={...defaults},size=12;
  let autoMetric=false;
  let catalog,launchIds,request,error=false,observer,latestDay,selection,results=[],page=1,query='',lastFetch=0;
  const official=rev=>rev.rank>55;
  const label=rev=>({archive:'官网存档',directory:'目录快照',report:'媒体报道',official:'厂商公告'})[rev.authority]||(official(rev)?'厂商报价':rev.rank?'第三方参考':'原始记录');
  const amount=p=>p?modelPrices.amount(p):'—';
  const code=p=>listUnits[p?.code]||'';
  const trend='<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 3v17h18M6 8l5 5 4-4 6 6m-5 0h5v-5"/></svg>';
  const entry=(m,small=false)=>m.has_archive||m.spec?.api_price?.length?'<button class="ph-link'+(small?' ph-mini':'')+'" data-history="'+esc(m.id)+'" title="价格历史" aria-label="'+esc(m.name)+' 价格历史">'+trend+(small?'':'价格历史')+'</button>':'';
  const deviate=s=>{
    if(s.state==='na')return !s.rate?'暂无该项':s.samples.length>1?'口径变化':'仅一次记录';
    if(!s.delta)return '持平';
    const n=Math.abs(s.pct||0);
    return (s.delta<0?'↓ ':'↑ ')+(s.pct===null?'由免费转付费':n<0.01?'不足 0.01%':parseFloat(n.toFixed(2))+'%');
  };
  const change=s=>'<span class="ph-delta '+s.state+'">'+deviate(s)+'</span>';
  const tag=rev=>'<span class="ph-tag '+(official(rev)?'official':'')+'">'+label(rev)+'</span>';
  const sourceLink=rev=>/^https:\/\//.test(rev.url)?refLink(rev.url,rev.source||'原始来源'):esc(rev.source||'原始来源');
  const choose=(k,name,opts,extra='',active=state[k])=>'<label class="ph-select '+extra+'"><span>'+esc(opts[active])+'</span>'+icon('chevron-down')+
    '<select aria-label="'+name+'" data-ph-select="'+k+'">'+Object.entries(opts).map(([v,t])=>'<option value="'+esc(v)+'" '+(v===String(active)?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
  function route(){
    const [view,params]=location.hash.slice(1).split('?');
    if(view!=='prices')return;
    const q=new URLSearchParams(params);
    Object.assign(state,defaults);
    for(const [k,options] of Object.entries({metric:historyMetrics,period:periods,source:sources,status:states})){
      if(Object.hasOwn(options,q.get(k)))state[k]=q.get(k);
    }
    if(db.vendors.some(v=>String(v.id)===q.get('vendor')))state.vendor=q.get('vendor');
    state.model=q.get('model')||'';
    state.lane=q.get('lane')||'';
    query=q.get('q')||'';
    modelPrices.restoreCurrency(q.get('currency'));
    autoMetric=!!state.model&&!q.has('metric');
    if(/^\d{1,4}$/.test(q.get('tier')))state.tier=Number(q.get('tier'));
    page=1;
  }
  function saveRoute(){
    const q=new URLSearchParams();
    for(const [k,value] of Object.entries(state))if(value!==defaults[k])q.set(k,value);
    if(st.query)q.set('q',st.query);
    if(modelPrices.currency())q.set('currency',modelPrices.currency());
    history.replaceState(null,'','#prices'+(q.size?'?'+q:''));
  }
  function dataset(){
    if(catalog&&(snapshot||Date.now()-lastFetch<=300000))return Promise.resolve({catalog,latestDay});
    if(request)return request;
    request=(async()=>{
      async function read(url){
        const response=await fetch(url);
        if(!response.ok)throw Error('HTTP '+response.status);
        return response.json();
      }
      const [data,archive]=snapshot?[snapshot.priceHistory,snapshot.priceArchive||{}]:
        await Promise.all([read('/api/price-history'),read('/api/price-archive')]);
      catalog=db.models.filter(m=>data[m.id]?.length||archive[m.id]?.length).map(m=>{
        const days=historyDays(data[m.id]||[]);
        return {m,series:archiveSeries(archive[m.id]||[],days,m.id)};
      });
      latestDay=catalog.flatMap(x=>x.series.map(s=>s.days.at(-1).day)).sort().at(-1);
      launchIds=new Set(Object.keys(archive).filter(id=>archive[id].some(e=>e.kind==='launch')));
      lastFetch=Date.now();
      return {catalog,latestDay};
    })().finally(()=>{request=null;});
    return request;
  }
  async function load(){
    error=false;
    try{await dataset();}catch(e){console.error(e);error=true;}
    if(st.view==='prices')draw();
  }
  function renderHistory(){
    const on=st.view==='prices';
    document.body.classList.toggle('ph-view',on);
    if(!on){observer?.disconnect();return false;}
    $('#companies').hidden=true;
    if(query!==st.query){page=1;query=st.query;state.tier=0;}
    if(!catalog||(!snapshot&&Date.now()-lastFetch>300000))load();
    draw();return true;
  }
  function section(vendors){
    const all=Object.fromEntries([['','全部厂商'],...db.vendors.map(v=>[v.id,v.name])]);
    $('#toolbar').innerHTML='<div class="ph-tabs" role="group" aria-label="价格指标">'+
      Object.entries(historyMetrics).map(([k,t])=>'<button data-ph-metric="'+k+'" aria-pressed="'+(state.metric===k)+'">'+t+'</button>').join('')+
      '</div><div class="ph-filters">'+choose('vendor','筛选价格厂商',all,'ph-vendors-mobile')+choose('source','报价来源',sources)+choose('period','时间范围',periods)+
      '<button class="primary ph-trend-open" data-mc="compare-trends">'+trend+'对比走势</button></div>';
    const rows=[{id:'',name:'全部厂商'},...db.vendors];
    return '<aside class="ph-vendors ph-card"><div class="ph-v-head"><b>厂商</b><span>可比</span><span>降价</span></div>'+
      rows.map(v=>{
        const data=v.id?vendors.filter(r=>r.m.vendor_id===v.id):vendors;
        const total=data.filter(r=>r.stats.state!=='na').length,down=data.filter(r=>r.stats.state==='down').length;
        return '<button data-ph-vendor="'+v.id+'" aria-pressed="'+(String(v.id)===state.vendor)+'"><span>'+
          (v.id?logo(v):icon('building-2'))+esc(v.name)+'</span><span>'+total+'</span><strong class="'+(down?'down':'')+'">'+down+'</strong></button>';
      }).join('')+'<p>按原币和同一档位统计。目录变动不代表厂商调价。</p></aside>';
  }
  function draw(){
    observer?.disconnect();
    const el=$('#results');
    if(!catalog){
      $('#toolbar').innerHTML='';
      el.innerHTML='<div class="empty">'+(error?'暂时无法读取价格历史。<button class="primary" data-ph="retry">重试</button>':'正在读取历史报价…')+'</div>';return;
    }
    if(!latestDay){el.innerHTML='<div class="empty">还没有可用的历史报价。</div>';return;}
    const start=state.period==='all'?'':new Date(Date.parse(latestDay)-(+state.period-1)*86400000).toISOString().slice(0,10);
    if(autoMetric){
      autoMetric=false;
      const row=catalog.find(x=>x.m.id===state.model);
      const info=row&&chooseSeries(row,state.metric,state.source,start,state.lane);
      if(info)state.metric=bestMetric(state.lane?[info.pick]:info.choices,state.metric);
    }
    const words=st.query.toLowerCase().split(/\s+/).map(s=>s.replace(/[._-]/g,'')).filter(Boolean);
    const vendors=catalog.filter(({m})=>words.every(w=>m.search.includes(w)))
      .map(r=>chooseSeries(r,state.metric,state.source,start)).filter(Boolean);
    const panel=section(vendors);
    const group=vendors.filter(r=>!state.vendor||String(r.m.vendor_id)===state.vendor);
    const matched=group.filter(r=>state.status==='all'||r.stats.state===state.status).sort(orderPrices);
    results=matched;
    let pos=matched.findIndex(r=>r.m.id===state.model);
    if(pos<0){pos=0;state.tier=0;state.lane='';}
    selection=matched[pos];
    if(selection){
      const {m}=selection;
      const picked=selection.choices.find(s=>s.key===state.lane)||selection.pick;
      selection.picked=picked;
      if(state.lane!==picked.key)state.lane='';
      if(!picked.days.at(-1).rev.options[state.tier])state.tier=0;
      selection.detail=historyRange(picked.days,state.metric,start,state.tier);
      state.model=m.id;page=Math.floor(pos/size)+1;
    }else{state.model='';state.lane='';page=1;}
    const counts=Object.entries(states).map(([k,v])=>{
      const n=k==='all'?group.length:group.filter(r=>r.stats.state===k).length;
      return '<button data-ph-state="'+k+'" aria-pressed="'+(state.status===k)+'">'+v+' <b class="'+k+'">'+n+'</b></button>';
    }).join('');
    const noResults='<div class="empty">'+icon('search')+'<h2>没有匹配的价格记录</h2><p>换个厂商、计费项或搜索关键词试试。</p><button class="primary" data-ph="reset">重置筛选</button></div>';
    el.innerHTML='<div class="ph-grid">'+panel+'<div class="ph-right"><div class="ph-counts" role="group" aria-label="按价格变化筛选">'+counts+'</div>'+
      (selection?chart(selection)+table(matched):noResults)+'</div></div>';
    const tableBody=el.querySelector('.ph-table tbody');
    if(tableBody)tableBody.onclick=e=>{
      if(!e.target.closest('button'))e.target.closest('tr')?.querySelector('[data-ph-model]')?.click();
    };
    saveRoute();updateMonth();
    if(selection?.detail?.points.length)plot(selection.detail.points);
  }
  function chart({m,detail:s,picked,choices}){
    const {points,rev,rate,option}=s;
    const lanes=Object.fromEntries(choices.map(c=>[c.key,c.label]));
    const selector=choices.length>1?choose('lane','价格系列',lanes,'ph-tier',picked.key):'';
    const next=choices.filter(c=>!c.directory&&!c.daily&&c!==picked&&c.days[0].day>s.latest).sort((a,b)=>a.days[0].day.localeCompare(b.days[0].day));
    const later=next.filter(c=>c.days[0].day===next[0].days[0].day);
    const split=later.length?'<div class="ph-switch">'+toDate(later[0].days[0].day)+' 起另有'+
      later.map(c=>'<button data-ph-lane="'+esc(c.key)+'">'+esc(c.key)+'</button>').join('、')+'报价</div>':'';
    const type=picked.directory?'目录报价':picked.daily?'每日采集':'历史定价';
    const subtitle=picked.directory?'日期为目录更新日':picked.daily?'图中日期为采集日':'点击价格点查看出处';
    const options=Object.fromEntries(rev.options.map((o,i)=>[i,(i+1)+' · '+o.label]));
    const tier=rev.options.length>1?choose('tier','价格档位',options,'ph-tier'):'';
    const span=points.length?toDate(points[0].day)+' – '+toDate(s.latest):toDate(s.latest);
    const plotArea=rate?'<div class="ph-measure"><div class="ph-price"><small>'+(rev.kind?'末次记录':'最新'+historyMetrics[state.metric])+'</small>'+
      '<b>'+amount(rate)+'</b><span>/ '+esc(modelPrices.unit(rate))+'</span>'+change(s)+'</div>'+
      '<div class="ph-range"><b>'+span+'</b><small>'+points.length+' 条记录 · '+s.events.length+' 次变价</small></div></div>'+
      '<div id="ph-plot" role="slider" tabindex="0" aria-label="'+esc(m.name)+' 价格走势图，左右键切换日期，回车查看原始报价" aria-valuemin="1" aria-valuemax="'+points.length+'"></div>'+
      '<div class="ph-legend"><button id="ph-point"></button><small>'+(points.length===1?'仅一条可比记录':points.length<s.samples.length?'仅展示最近同口径报价':subtitle)+'</small></div>':
      '<div class="ph-unavailable">'+trend+'<b>这一档没有可比较的'+historyMetrics[state.metric]+'</b><p>可切换计费项或查看原始价表。</p></div>';
    return '<section class="ph-chart ph-card" aria-label="价格走势"><div class="ph-chart-top"><div class="ph-chart-title">'+
      '<span class="mc-logo">'+logo(m.vendor)+'</span><div><button data-model="'+esc(m.id)+'">'+esc(m.name)+'</button>'+
      '<div>'+esc(m.vendor.name)+tag(rev)+'</div></div></div>'+
      '<div class="ph-actions">'+(rate?modelShare.button(true):'')+modelCompare.button(m)+'<button class="ph-records" data-ph="records">'+icon('history')+'历史报价</button></div></div>'+
      '<div class="ph-terms"><span>'+historyMetrics[state.metric]+'走势</span>'+selector+tier+'</div>'+plotArea+
      '<div class="ph-caption"><span>'+sourceLink(rev)+'</span><span title="'+esc(option?.label)+'">'+(tier?'按所选档位绘制':type+' · '+esc(option?.label))+'</span>'+
      '<button class="ph-fees" data-mc="compare-fees">费用走势 '+icon('arrow-right')+'</button></div>'+
      milestones(s,picked)+split+'</section>';
  }
  function movement(rev,k){
    const before=rev.previous_prices?.[k],after=rev.prices?.[k];
    if(before==null||after==null||before===after)return '';
    const delta=after-before;
    return change({state:delta<0?'down':'up',delta,pct:rev.change_pct[k]??null});
  }
  function milestones(s,picked){
    if(picked.daily)return '';
    const k=state.metric,all=s.samples.filter(({rev:r})=>r.kind&&r.prices[k]!=null);
    const first=all[0];
    if(!first)return '';
    const changed=all.filter(x=>x===first||movement(x.rev,k)||x.rev.kind==='billing');
    const visible=changed.length>4?[first,...changed.slice(-3)]:changed;
    const body=visible.map(({day,rev:r})=>{
      const rate=r.options[0].rates[k],prev=r.previous_prices[k];
      const old=prev!=null&&prev!==rate.amount?'<del>'+amount({...rate,amount:prev})+'</del> → ':'';
      return '<button class="ph-milestone" data-ph-day="'+day+'"><time>'+toDate(day)+'</time><span>'+archiveKind[r.kind]+
        '</span><span>'+old+'<b>'+amount(rate)+'</b></span><span>'+movement(r,k)+'</span>'+icon('chevron-right')+'</button>';
    }).join('');
    return '<div class="ph-events"><div><b>'+(picked.directory?'目录变动':'历史价格节点')+'</b>'+
      '<button data-ph="records">全部记录 '+s.samples.length+icon('chevron-right')+'</button></div>'+body+
      (picked.directory?'<small>按目录更新时间展示，可能包含渠道报价变化和资料修正。</small>':
      '<small>按同档前价计算涨跌。'+(all.some(x=>x.rev.kind==='capture')?'“历史报价”按可查记录日标记。':'')+'点选日期可核对原文。</small>')+'</div>';
  }

  function plot(points){
    const area=$('#ph-plot'),readout=$('#ph-point');
    const values=points.map(p=>p.rate.amount),dates=points.map(p=>Date.parse(p.day));
    const min=Math.min(...values),max=Math.max(...values),last=points.length-1;
    const pad=(max-min)*.18||max*.14||.1;
    const lo=Math.max(0,min-pad),hi=max+pad;
    const scale=Math.pow(10,Math.floor(Math.log10((hi-lo)/4)));
    const step=[1,2,2.5,5,10].map(k=>k*scale).find(k=>k>=(hi-lo)/4)||scale*10;
    const low=Math.max(0,Math.floor(lo/step)*step),high=Math.ceil(hi/step)*step;
    const symbol=points[0].rate.code.startsWith('CNY')?'¥':'$';
    let selected=last,positions=[],width=0;
    function focus(i){
      selected=Math.max(0,Math.min(i,last));
      const p=points[selected],pos=positions[selected];
      const value=toDate(p.day)+' · '+(archiveKind[p.rev.kind]||'采集价')+' · '+amount(p.rate);
      area.setAttribute('aria-valuenow',selected+1);
      area.setAttribute('aria-valuetext',value);
      $('#ph-guide').setAttribute('transform','translate('+pos.x+',0)');
      $('#ph-focus').setAttribute('cy',pos.y);
      readout.dataset.phDay=p.day;
      readout.innerHTML=value+' '+movement(p.rev,state.metric)+icon('chevron-right');
      readout.title='查看当天原始报价';
    }
    function paint(){
      width=area.clientWidth;
      if(!width)return;
      const h=area.clientHeight,base=h-28,top=12;
      const ticks=Array.from({length:Math.round((high-low)/step)+1},(_,i)=>low+i*step);
      const yLabels=ticks.map(n=>symbol+Number(n.toPrecision(10)));
      const left=Math.max(38,Math.max(...yLabels.map(t=>t.length))*7+10),right=width-25;
      const x=d=>last?left+(right-left)*(d-dates[0])/(dates[last]-dates[0]):(left+right)/2;
      const y=n=>base-(base-top)*(n-low)/(high-low);
      positions=points.map((p,i)=>({x:x(dates[i]),y:y(values[i])}));
      const guides=ticks.map((n,i)=>'<line x1="'+left+'" x2="'+right+'" y1="'+y(n)+'" y2="'+y(n)+'" class="ph-gridline"/>'+
        '<text text-anchor="end" x="'+(left-9)+'" y="'+(y(n)+4)+'">'+yLabels[i]+'</text>').join('');
      const count=Math.max(1,Math.min(last,Math.floor((right-left)/(width<500?76:105))));
      const labels=Array.from({length:last?count+1:1},(_,i)=>{
        const d=dates[0]+Math.round((dates[last]-dates[0])/86400000*i/count)*86400000;
        const day=new Date(d).toISOString().slice(0,10);
        return '<text text-anchor="middle" x="'+x(d)+'" y="'+(h-5)+'">'+(dates[last]-dates[0]>300*86400000?day.slice(2).replaceAll('-','.'):day.slice(5).replace('-','.'))+'</text>';
      }).join('');
      let strokes='',dots='',fill='',segment=[];
      const finish=()=>{
        if(segment.length>1){
          const path=segment.map(p=>p.x+','+p.y).join(' ');
          fill+='<polygon points="'+segment[0].x+','+base+' '+path+' '+segment.at(-1).x+','+base+'" fill="url(#ph-fade)"/>';
          strokes+='<polyline class="ph-stroke" points="'+path+'"/>';
        }
        segment=[];
      };
      for(let i=0;i<=last;i++){
        const p=positions[i];
        if(i&&(dates[i]-dates[i-1]>86400000||points[i-1].rev.kind&&!points[i].rev.kind)){
          finish();
          const before=positions[i-1];
          const announced=points[i].rev.kind&& !['directory','capture'].includes(points[i].rev.kind);
          strokes+=announced?'<polyline class="ph-stroke" points="'+before.x+','+before.y+' '+p.x+','+before.y+' '+p.x+','+p.y+'"/>':
            '<line class="ph-gap" x1="'+before.x+'" y1="'+before.y+'" x2="'+p.x+'" y2="'+p.y+'"/>';
        }
        segment.push(p);
        if(last<22||!i||i===last||values[i]!==values[i-1])dots+='<circle class="ph-dot '+(points[i].rev.kind==='launch'?'ph-launch':'')+'" cx="'+p.x+'" cy="'+p.y+'" r="3.8"/>';
      }
      finish();
      area.innerHTML='<svg width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="ph-fade" x1="0" y1="0" x2="0" y2="1">'+
        '<stop offset="0%" stop-color="currentColor" stop-opacity=".17"/><stop offset="100%" stop-color="currentColor" stop-opacity=".012"/>'+
        '</linearGradient></defs>'+guides+fill+strokes+dots+labels+'<g id="ph-guide"><line x1="0" x2="0" y1="'+top+'" y2="'+base+'"/>'+
        '<circle id="ph-focus" r="5" cx="0"/></g></svg>';
      focus(selected);
    }
    paint();
    observer=new ResizeObserver(()=>{if(area.clientWidth!==width)paint();});
    observer.observe(area);
    function nearest(e){
      const px=e.clientX-area.getBoundingClientRect().left;
      let lo=0,hi=last;
      while(lo<hi){
        const mid=Math.floor((lo+hi)/2);
        if(px<(positions[mid].x+positions[mid+1].x)/2)hi=mid;
        else lo=mid+1;
      }
      return lo;
    }
    area.onpointermove=e=>{if(e.pointerType!=='touch')focus(nearest(e));};
    area.onclick=e=>{focus(nearest(e));records(points[selected].day);};
    area.onkeydown=e=>{
      const dest={ArrowLeft:selected-1,ArrowRight:selected+1,Home:0,End:last};
      if(Object.hasOwn(dest,e.key)){e.preventDefault();focus(dest[e.key]);}
      if(e.key==='Enter'||e.key===' '){e.preventDefault();records(points[selected].day);}
    };
  }
  function table(rows){
    const pages=Math.ceil(rows.length/size);
    const pageBtn=(n,title,disabled)=>'<button class="ph-page" data-ph-page="'+n+'" '+(disabled?'disabled':'')+'>'+title+'</button>';
    return '<section class="ph-card ph-sheet"><div class="ph-sheet-top"><h2>价格变化</h2><span>'+historyMetrics[state.metric]+' · '+rows.length+' 个模型</span>'+
      '<small>降幅优先</small></div><div class="ph-table"><table><thead><tr><th>模型</th><th>期初价</th><th>末次记录</th><th>区间涨跌</th><th>变价记录日</th></tr></thead><tbody>'+
      rows.slice((page-1)*size,page*size).map(({m,stats:s})=>'<tr class="'+(state.model===m.id?'ph-current':'')+'">'+
        '<th scope="row"><div class="ph-model-tools">'+modelCompare.button(m)+'<button data-ph-model="'+esc(m.id)+'"><span class="mc-logo">'+logo(m.vendor)+'</span><span><b>'+esc(m.name)+'</b><small>'+
        esc(m.vendor.name)+' · '+label(s.rev)+'</small></span></button></div></th>'+
        '<td>'+(s.points.length>1?amount(s.points[0].rate):'—')+'</td><td>'+amount(s.rate)+'<small>'+esc(code(s.rate).split(' / ')[1]||'')+'</small></td>'+
        '<td>'+change(s)+'</td><td>'+(s.events.length?toDate(s.events.at(-1).day):'—')+'</td></tr>').join('')+
      '</tbody></table></div>'+(pages>1?'<div class="ph-pager">'+pageBtn(page-1,'上一页',page===1)+'<span>'+page+' / '+pages+'</span>'+pageBtn(page+1,'下一页',page===pages)+'</div>':'')+'</section>'+
      '<p class="ph-note">每个模型优先展示历史定价，其次为每日采集和第三方目录。区间涨跌按所选范围内同币种、同档位的首末报价计算，节点涨跌按同档前价计算。历史定价包含官网公告、存档和媒体报道。每日取北京时间最后一次采集价。虚线表示未连续观察，变价记录日可能晚于实际生效日。历史记录不代表仍可调用。</p>';
  }
  function rawTables(rev){
    return rev.tables.map(t=>'<p class="cost-label">'+esc(t.caption||'报价表')+'</p><div class="cost-grid" tabindex="0"><table><thead><tr>'+
      t.head.map(k=>'<th>'+esc(k)+'</th>').join('')+'</tr></thead><tbody>'+
      t.rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>').join('');
  }
  function records(day='',offset=0){
    if(!selection)return;
    const {m,detail:s}=selection;
    const head=title=>'<div class="drawer-head"><h2 id="dialogtitle">'+title+'</h2>'+closeBtn+'</div><h3 class="ph-model">'+esc(m.name)+'</h3>';
    if(day){
      const found=s.samples.find(x=>x.day===day);
      if(!found)return;
      show(head('原始报价 · '+toDate(day))+
        '<button class="ph-back" data-ph="records">'+icon('arrow-left')+'全部记录</button>'+
        found.editions.slice().reverse().map((rev,i)=>{
          if(rev.kind){
            const rows=Object.entries(rev.options[0].rates).map(([k,p])=>{
              const prev=rev.previous_prices[k];
              return '<tr><th>'+historyMetrics[k]+'</th><td>'+(prev==null?'—':amount({...p,amount:prev}))+
                '</td><td>'+amount(p)+'</td><td>'+(movement(rev,k)||(prev!=null?'持平':'—'))+'</td></tr>';
            }).join('');
            const rate=Object.values(rev.options[0].rates)[0];
            return '<p class="spec-tip">'+archiveKind[rev.kind]+' · '+esc(rev.lane)+' · '+esc(code(rate))+'</p>'+
              '<div class="cost-grid"><table><thead><tr><th>计费项</th><th>前价</th><th>本次报价</th><th>涨跌</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
              '<p class="spec-tip">'+esc(rev.note||'')+'</p><div class="cost-source">'+tag(rev)+sourceLink(rev)+'</div>'+
              (rev.reference?'<div class="cost-source">'+refLink(rev.reference,rev.reference.includes('lmprices.com')?'LM Prices 历史索引':'交叉核对')+'</div>':'')+
              (rev.kind==='directory'?'<p class="spec-tip">目录文件更新日，第三方快照仅供参考。</p>':'');
          }
          const time=rev.checked.startsWith(day)?rev.checked:rev.at.startsWith(day)?rev.at:'';
          const when=time?' · '+time.slice(11,16):'';
          const content='<div class="cost-source">'+sourceLink(rev)+tag(rev)+'</div>'+rawTables(rev);
          return i?'<details class="cost-extra"><summary>当日较早版本'+when+'</summary>'+content+'</details>':
            '<p class="spec-tip">当日最后记录'+when+'（北京时间）</p>'+content;
        }).join('')+(found.rev.kind?'':'<p class="spec-tip">保留采集时的原币、单位和适用条件。价表修订也可能来自来源或解析方式的变化。</p>'));
      return;
    }
    const history=s.samples.slice().reverse();
    const items=history.slice(offset,offset+30);
    const rows=items.map(x=>{
      const option=state.tier?x.rev.options.find(o=>o.key===s.option?.key):x.rev.options[0];
      return '<tr><th><button data-ph-day="'+x.day+'">'+toDate(x.day)+'</button><small>'+(archiveKind[x.rev.kind]||'采集价')+' · '+label(x.rev)+(x.editions.length>1?' · '+x.editions.length+' 版':'')+'</small></th>'+
        Object.keys(historyMetrics).map(k=>{
          const p=option?.rates[k];
          return '<td>'+amount(p)+(p?'<small>'+esc(modelPrices.unit(p))+'</small>'+movement(x.rev,k):'')+'</td>';
        }).join('')+'</tr>';
    }).join('');
    show(head('历史报价')+'<p class="spec-tip">'+history.length+' 条记录 · '+esc(state.tier?s.option.label:selection.picked.label)+'。点击日期查看计价条件和来源。</p>'+
      '<div class="cost-grid ph-log" tabindex="0"><table><thead><tr><th>日期</th><th>输入</th><th>输出</th><th>缓存读取</th><th>服务单价</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
      (history.length>30?'<div class="ph-pager"><button data-ph-offset="'+(offset-30)+'" '+(!offset?'disabled':'')+'>上一页</button><span>'+ (offset+1)+'–'+(offset+items.length)+' / '+history.length+'</span><button data-ph-offset="'+(offset+30)+'" '+(offset+items.length>=history.length?'disabled':'')+'>下一页</button></div>':''));
  }
  function click(b){
    const d=b.dataset;
    if(d.history){
      const m=findModel(d.history);
      if(!m)return false;
      if(modal.open)modal.close();
      const basic=listRates(m.spec?.api_price);
      const metric=d.metric||Object.keys(historyMetrics).find(k=>basic[k])||'input';
      Object.assign(state,defaults,{model:m.id,metric,period:'all',source:d.historySource||'all',lane:d.lane||'',tier:Number(d.tier)||0});
      autoMetric=!d.metric;
      st.view='prices';clearFilters();saveRoute();render();toTop();return true;
    }
    if(st.view!=='prices')return false;
    if(d.phLane){switchLane(d.phLane);draw();return true;}
    if(d.ph==='retry'){load();draw();return true;}
    if(d.phDay||d.ph==='records'||d.phOffset!==undefined){records(d.phDay,Number(d.phOffset)||0);return true;}
    if(d.ph==='reset'){
      Object.assign(state,defaults);
      st.query='';$('#query').value='';render();return true;
    }
    if(d.phModel){
      state.model=d.phModel;
      autoMetric=state.status==='all';
    }else if(d.phMetric){
      state.metric=d.phMetric;
      if(selection?.detail?.option?.rates[state.metric]){draw();return true;}
      if(!selection?.choices.some(x=>x.days.at(-1).rev.options[0]?.rates[state.metric]))state.model='';
    }else if(d.phVendor!==undefined){
      state.vendor=d.phVendor;state.model='';
    }else if(d.phState){
      state.status=d.phState;state.model='';
    }else if(d.phPage){
      const target=results[(Number(d.phPage)-1)*size];
      if(!target)return true;
      state.model=target.m.id;
    }else return false;
    state.tier=0;state.lane='';
    draw();
    if(d.phModel||d.phPage||d.phVendor!==undefined)$('.ph-counts')?.scrollIntoView({block:'start'});
    return true;
  }
  function switchLane(key){
    const picked=selection?.choices.find(c=>c.key===key);
    if(!picked)return;
    state.lane=key;state.tier=0;
    state.metric=bestMetric([picked],state.metric);
  }
  function changeControl(b){
    const key=b.dataset.phSelect;
    if(!key||st.view!=='prices')return;
    if(key==='tier')state.tier=Number(b.value);
    else if(key==='lane')switchLane(b.value);
    else{
      state.lane='';
      state[key]=b.value;state.tier=0;
      if(key==='vendor')state.model='';
    }
    draw();
    $('[data-ph-select="'+key+'"]')?.focus({preventScroll:true});
  }
  return {render:renderHistory,click,change:changeControl,entry,route,dataset,sources,periods,label,
    hasLaunch:m=>launchIds?.has(m.id)??!!m.launch_price,
    launchRows:()=>catalog?.filter(row=>launchIds.has(row.m.id)),
    current:()=>({id:selection?.m.id,metric:state.metric,period:state.period,source:state.source,
      lane:selection?.picked.key,tier:state.tier})};
})();
