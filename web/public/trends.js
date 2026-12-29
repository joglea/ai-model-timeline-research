'use strict';

// Derive cumulative reductions from the original quote. Windowing and currency only affect presentation.
function trendRange(series,metric,tier,from,convert){
  const stats=historyRange(series.days,metric,'',tier);
  if(!stats?.rate)return null;
  const initial=stats.points[0];
  const baseline=initial.rate.amount;
  const comparable=stats.points.length>1&&baseline>0;
  const point=p=>({...p,price:convert(p.rate),drop:comparable?100*((baseline-p.rate.amount)/baseline):null});
  const points=stats.points.filter(p=>p.day>=from).map(point);
  return {initial:point(initial),last:point(stats.points.at(-1)),points,comparable,
    launch:initial.rev.kind==='launch',unit:stats.rate.code.split('-')[1]};
}
function trendLine(m,row,filters,from,convert){
  const {metric,source}=filters;
  const wanted=filters.picks.get(m.id);
  const info=row&&chooseSeries(row,metric,source,'',wanted?.lane);
  const choices=[];
  if(info)for(const s of info.choices){
    const options=s.days.at(-1).rev.options;
    options.forEach((opt,tier)=>{
      const label=s.label+(options.length>1?' · '+opt.label:'');
      choices.push({series:s,lane:s.key,tier,label,rate:opt.rates[metric]});
    });
  }
  const pick=choices.find(c=>c.lane===wanted?.lane&&c.tier===wanted.tier)||
    choices.find(c=>c.rate)||choices[0];
  const range=pick&&trendRange(pick.series,metric,pick.tier,from,convert);
  const reason=!row?'暂无价格记录':!pick?'此来源无记录':!range?'缺少'+historyMetrics[metric]:
    !range.points.length?'区间内无记录':'';
  return {m,choices,pick,range,reason};
}
function trendGroups(lines,mode,preferred){
  // Different billing units must never share a price axis. With no FX quote, keep currencies apart.
  const counts=new Map();
  for(const row of lines)if(!row.reason){
    const key=mode==='drop'?row.range.unit:row.range.last.price.code;
    counts.set(key,(counts.get(key)||0)+1);
  }
  const keys=Array.from(counts.keys()).sort((a,b)=>counts.get(b)-counts.get(a));
  const unit=key=>key?.split('-').at(-1);
  const selected=keys.includes(preferred)?preferred:keys.find(k=>unit(k)===unit(preferred))||keys[0];
  const entries=lines.map(row=>{
    const r=row.range;
    const key=r&&(mode==='drop'?r.unit:r.last.price.code);
    const message=row.reason||(key!==selected?'其他计费单位':mode==='drop'&&!r.comparable?
      (r.initial.rate.amount===0?'基准价为零':'仅一条报价'):'');
    return {...row,message};
  });
  return {keys,selected,entries};
}
function trendScale(values){
  let low=0,high=0;
  for(const n of values){low=Math.min(low,n);high=Math.max(high,n);}
  const rough=(high-low||1)/4,scale=10**Math.floor(Math.log10(rough));
  const step=[1,1.5,2,2.5,3,4,5,10].map(k=>k*scale).find(n=>n>=rough)||scale*10;
  const floor=Math.floor(low/step)*step;
  const ceiling=high===low?1:Math.ceil(high/step)*step;
  const ticks=Array.from({length:Math.round((ceiling-floor)/step)+1},(_,i)=>Number((floor+i*step).toPrecision(10)));
  return {min:floor,max:ceiling,ticks};
}
function trendAsOf(points,day){
  let a=0,b=points.length;
  while(a<b){
    const mid=(a+b)>>>1;
    if(points[mid].day<=day)a=mid+1;
    else b=mid;
  }
  return points[a-1];
}

const priceTrends=(()=>{
  const iconMark='<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v17h18M6 8l5 5 4-4 6 6m-5 0h5v-5"/></svg>';
  const modes={price:'历史价格',drop:'累计降幅'};
  const settings=()=>({mode:'price',metric:'input',period:'all',source:'all',unit:'',hidden:new Set(),picks:new Map()});
  let state=settings(),watch,run=0;
  const colors=['#3265ef','#039878','#e47d16','#9960e5','#d94979','#0898c1','#86871f','#bb5035'];
  const color=i=>colors[i]||'hsl('+Math.round(i*137.508%360)+' 66% 48%)';
  const example=lookup=>['qwen-max','o3','gemini-1-5-flash','deepseek-v4-pro'].filter(id=>lookup.has(id));
  function reset(){state=settings();}
  function fromHistory(current,ids){
    reset();
    state.metric=current.metric;
    state.source=current.source;
    state.period=current.period;
    if(ids.includes(current.id)&&current.lane)state.picks.set(current.id,{lane:current.lane,tier:current.tier});
  }
  function restore(q){
    reset();
    if(q.get('chart')==='drop')state.mode='drop';
    for(const [k,opts] of Object.entries({metric:historyMetrics,source:modelHistory.sources,period:modelHistory.periods})){
      if(Object.hasOwn(opts,q.get(k)))state[k]=q.get(k);
    }
    modelPrices.restoreCurrency(q.get('currency'));
    state.unit=q.get('unit')||'';
    state.hidden=new Set((q.get('hide')||'').split(',').filter(Boolean));
    for(const value of q.getAll('pick')){
      const [id,tier,...name]=value.split(':');
      if(id&&/^\d{1,4}$/.test(tier)&&name.length)state.picks.set(id,{lane:name.join(':'),tier:+tier});
    }
  }
  function params(ids){
    const q=new URLSearchParams({chart:state.mode});
    if(modelPrices.currency())q.set('currency',modelPrices.currency());
    const hidden=ids.filter(id=>state.hidden.has(id));
    if(hidden.length)q.set('hide',hidden.join(','));
    const defaults=settings();
    for(const k of ['metric','period','source','unit'])if(state[k]!==defaults[k])q.set(k,state[k]);
    for(const id of ids){
      const pick=state.picks.get(id);
      if(pick)q.append('pick',[id,pick.tier,pick.lane].join(':'));
    }
    return q.toString();
  }
  function stop(){run++;watch?.disconnect();}
  function percent(n){
    if(n==null)return '—';
    const small=n!==0&&Math.abs(n)<.01;
    return (n<0?'−':'')+(small?'&lt;0.01':parseFloat(Math.abs(n).toFixed(2)))+'%';
  }
  const reduction=p=>'<span class="tc-pct '+(p>0?'cut':p<0?'rise':'')+'">'+percent(p)+'</span>';
  const money=rate=>modelPrices.amount(rate);
  const dot=t=>'<i aria-hidden="true" style="--line-color:'+t.color+'"></i>';
  const group=(key,name,opts)=>'<div class="tc-tabs" role="group" aria-label="'+name+'">'+
    Object.entries(opts).map(([v,label])=>'<button data-tc="'+key+'" data-val="'+v+'" aria-pressed="'+(state[key]===v)+'">'+label+'</button>').join('')+'</div>';
  const select=(key,name,items,value,extra='')=>'<label class="ph-select">'+
    '<span>'+esc(items[value])+'</span>'+icon('chevron-down')+'<select data-tc-select="'+key+'" aria-label="'+esc(name)+'" '+extra+'>'+
    Object.entries(items).map(([v,t])=>'<option value="'+esc(v)+'" '+(String(value)===v?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';

  const legend=t=>'<button class="tc-key" data-tc="toggle" data-val="'+esc(t.m.id)+'" aria-pressed="'+
    !state.hidden.has(t.m.id)+'" title="显示或隐藏 '+esc(t.m.name)+'">'+dot(t)+esc(t.m.name)+'</button>';
  function detail(t,i){
    const {m,range:r,pick,choices}=t;
    const historyLink=pick?' data-history="'+esc(m.id)+'" data-metric="'+state.metric+'" data-history-source="'+state.source+'" data-lane="'+esc(pick.lane)+'" data-tier="'+pick.tier+'"':'';
    const name=pick?'<button class="tc-name"'+historyLink+' title="查看单个模型的价格历史">'+esc(m.name)+icon('chevron-right')+'</button>':esc(m.name);
    const options=choices.map(c=>c.label+(!c.rate?' · 无此项':''));
    const lane=options.length>1?select('lane',m.name+' 报价档位',options,choices.indexOf(pick),'data-index="'+i+'"'):esc(pick?.label||'—');
    const cell=(p,label)=>'<div><b'+(p.price.original?' title="原价 '+money(p.rate)+'"':'')+'>'+money(p.price)+
      '</b><small>'+label+' · '+toDate(p.day)+'</small></div>';
    const issue=t.message||(!r.comparable?(r.initial.rate.amount===0?'基准价为零':'仅一条报价'):'');
    return '<div class="tc-row"><div class="tc-model">'+dot(t)+'<div>'+name+'<small>'+esc(m.vendor.name)+
      (r?' · '+modelHistory.label(r.last.rev):'')+'</small></div></div><div class="tc-lane">'+lane+
      (r?'<small>'+esc(listUnits[r.last.price.code])+'</small>':'')+'</div>'+
      (r?cell(r.initial,r.launch?'首发':'基准')+cell(r.last,'最近'):'<div>—</div><div>—</div>')+
      '<div class="tc-result">'+reduction(r?.last.drop)+'<small>'+(issue||'累计降幅')+'</small></div>'+
      '<button class="tc-remove" data-remove-model="'+esc(m.id)+'" aria-label="移除 '+esc(m.name)+'" title="移除模型">'+icon('x')+'</button></div>';
  }
  const empty=(text,buttons='')=>'<div class="tc-empty"><p>'+text+'</p>'+buttons+'</div>';
  const demo='<button class="category" data-mc="trend-example">查看降价示例</button>';
  async function render(models,updateLink){
    const seq=run;
    const target=$('#results');
    const ids=new Set(models.map(m=>m.id));
    for(const id of state.hidden)if(!ids.has(id))state.hidden.delete(id);
    for(const id of state.picks.keys())if(!ids.has(id))state.picks.delete(id);
    if(!models.length){
      target.innerHTML='<section class="mc-board tc-board">'+empty('选择多个模型，对比历史价格和累计降幅。',
        '<button class="primary" data-mc="choose">选择模型</button>'+demo)+'</section>';
      return;
    }
    target.innerHTML='<section class="mc-board tc-board" id="tc-board">'+empty('正在加载历史报价…')+'</section>';
    const board=$('#tc-board');
    let data;
    try{data=await modelHistory.dataset();}
    catch{
      if(seq===run)board.innerHTML=empty('历史报价加载失败。','<button class="category" data-mc="trends">重新加载</button>');
      return;
    }
    if(seq!==run)return;
    const byId=new Map(data.catalog.map(row=>[row.m.id,row]));
    let rows;
    function draw(){
      watch?.disconnect();
      const from=state.period==='all'||!data.latestDay?'':new Date(Date.parse(data.latestDay)-(+state.period-1)*86400000).toISOString().slice(0,10);
      const lines=models.map(m=>trendLine(m,byId.get(m.id),state,from,modelPrices.price));
      const drop=state.mode==='drop';
      const {keys,selected,entries}=trendGroups(lines,state.mode,state.unit);
      if(state.unit)state.unit=selected||'';
      const units=drop?billingUnits:listUnits;
      rows=entries.map((e,i)=>({...e,color:color(i)}));
      const eligible=rows.filter(t=>!t.message);
      const active=eligible.filter(t=>!state.hidden.has(t.m.id));
      const otherUnits=keys.length>1;
      const display=selected?units[selected]:'';
      const title=historyMetrics[state.metric]+(drop?'累计降幅':'')+(display?' · '+display:'');
      const filters=group('metric','报价类型',historyMetrics)+'<div class="tc-filters">'+
        (otherUnits?select('unit','计费单位',Object.fromEntries(keys.map(k=>[k,units[k]])),selected):'')+
        select('source','报价来源',modelHistory.sources,state.source)+select('period','时间范围',modelHistory.periods,state.period)+'</div>';
      const noPlot=eligible.length?empty('已隐藏所有曲线','<button class="category" data-tc="show">全部显示</button>'):
        empty(drop?'暂无可计算降幅的记录。需要至少两次同档报价，且基准价大于零。':'没有符合条件的报价，请切换报价类型、来源或时间范围。',
          '<button class="category" data-tc="reset">重置筛选</button>'+demo);
      board.innerHTML=modelPrices.strip(group('mode','走势指标',modes))+
        '<div class="tc-tools">'+filters+'</div><div class="tc-top"><h2>'+title+'</h2><span>已绘制 '+active.length+' / '+rows.length+' 个模型</span></div>'+
        '<div class="tc-keys">'+eligible.map(legend).join('')+'</div>'+
        (active.length?'<div class="tc-plot"></div>':noPlot)+
        '<div class="tc-note">按各模型同档首条可比报价计算累计降幅，负值表示涨价。切换区间只缩放图表，基准和下表不变。'+
        (modelPrices.currency()?'所有日期按上方同一汇率换算。':'')+
        (otherUnits?'不同计费单位或原币分组展示。':'')+'虚线连接非连续采样点，仅供参考。</div>'+
        '<div class="tc-table"><div class="tc-row tc-head"><div>模型 / 厂商</div><div>报价档位</div><div>基准价格</div><div>同档最近报价</div><div>累计降幅</div></div>'+
        rows.map(detail).join('')+'</div>';
      if(active.length)plot(board.querySelector('.tc-plot'),active,drop);
      updateLink();
    }
    board.onclick=e=>{
      const b=e.target.closest('[data-tc]');
      if(!b)return;
      const {tc:key,val}=b.dataset;
      if(key==='toggle'){
        if(state.hidden.has(val))state.hidden.delete(val);
        else state.hidden.add(val);
      }else if(key==='show')state.hidden.clear();
      else if(key==='reset')reset();
      else{
        if(state[key]===val)return;
        state[key]=val;
        if(key==='metric')state.unit='';
      }
      draw();
      Array.from(board.querySelectorAll('[data-tc]')).find(a=>a.dataset.tc===key&&a.dataset.val===val)?.focus({preventScroll:true});
    };
    board.onchange=e=>{
      const {tcSelect:key,index}=e.target.dataset;
      if(!key)return;
      if(key==='lane'){
        const row=rows[index],choice=row.choices[e.target.value];
        state.picks.set(row.m.id,{lane:choice.lane,tier:choice.tier});
        state.unit='';
      }else{
        state[key]=e.target.value;
        if(key==='source'){state.picks.clear();state.unit='';}
      }
      draw();
      Array.from(board.querySelectorAll('select')).find(a=>a.dataset.tcSelect===key&&a.dataset.index===index)?.focus({preventScroll:true});
    };
    draw();
  }

  function plot(box,rows,drop){
    const series=rows.map(r=>r.range.points);
    const days=[...new Set(series.flatMap(points=>points.map(p=>p.day)))].sort();
    const start=Date.parse(days[0]),end=Date.parse(days.at(-1));
    const value=p=>drop?p.drop:p.price.amount;
    const scale=trendScale(series.flatMap(points=>points.map(value)));
    const tick=n=>n.toLocaleString('en-US',{maximumSignificantDigits:6,useGrouping:false})+(drop?'%':'');
    const labels=scale.ticks.map(tick);
    const currency=rows[0].range.last.price.code.startsWith('USD-')?'$':'¥';
    let width=0;
    function paint(){
      const w=box.clientWidth;
      if(!w||width===w)return;
      width=w;
      const h=w<500?255:310,left=Math.min(w*.3,13+7*Math.max(...labels.map(t=>t.length))+(drop?0:7));
      const right=w-15,top=12,bottom=h-33;
      const x=day=>start===end?(left+right)/2:left+(right-left)*(Date.parse(day)-start)/(end-start);
      const y=p=>bottom-(bottom-top)*(p-scale.min)/(scale.max-scale.min);
      const fmt=n=>+n.toFixed(2);
      let svg=scale.ticks.map((n,i)=>'<path class="tc-grid'+(n===0?' tc-zero':'')+'" d="M'+left+' '+fmt(y(n))+'H'+right+'"/>'+
        '<text x="'+(left-9)+'" y="'+fmt(y(n)+4)+'" text-anchor="end">'+(drop?'':currency)+labels[i]+'</text>').join('');
      const intervals=start===end?0:Math.max(1,Math.min(7,Math.floor((right-left)/105),(end-start)/86400000));
      for(let i=0;i<=intervals;i++){
        const d=new Date(start+(end-start)*i/(intervals||1)).toISOString().slice(0,10);
        const anchor=!intervals?'middle':!i?'start':i===intervals?'end':'middle';
        svg+='<text x="'+fmt(x(d))+'" y="'+(h-8)+'" text-anchor="'+anchor+'">'+toDate(d)+'</text>';
      }
      rows.forEach(({color},j)=>{
        const points=series[j];
        let line='',gaps='',markers='';
        points.forEach((p,i)=>{
          const px=fmt(x(p.day)),py=fmt(y(value(p))),prev=points[i-1];
          if(prev){
            const move='M'+fmt(x(prev.day))+' '+fmt(y(value(prev)));
            const event=p.rev.kind&&!['directory','capture'].includes(p.rev.kind);
            if(event||Date.parse(p.day)-Date.parse(prev.day)===86400000)line+=move+'H'+px+'V'+py;
            else gaps+=move+'L'+px+' '+py;
          }
          if(i===0||i===points.length-1||value(p)!==value(prev)||points.length<12)
            markers+='<circle cx="'+px+'" cy="'+py+'" r="'+(i===points.length-1?4.5:3.5)+'"/>';
        });
        svg+='<g style="color:'+color+'"><path class="tc-line" d="'+line+'"/><path class="tc-line tc-dash" d="'+gaps+'"/>'+markers+'</g>';
      });
      box.innerHTML='<svg width="'+w+'" height="'+h+'" aria-hidden="true">'+svg+'<g class="tc-guide"></g></svg><div class="tc-tip" hidden></div>';
      const guide=box.querySelector('.tc-guide'),tip=box.querySelector('.tc-tip');
      box.tabIndex=0;
      box.setAttribute('role','slider');
      box.setAttribute('aria-label','历史报价日期，使用左右方向键查看');
      box.setAttribute('aria-valuemin','0');
      box.setAttribute('aria-valuemax',days.length-1);
      let index=days.length-1;
      function show(i,visible=true){
        index=Math.max(0,Math.min(days.length-1,i));
        const date=days[index],pos=fmt(x(date));
        let mark='<path d="M'+pos+' '+top+'V'+bottom+'"/>';
        const items=rows.map((r,j)=>{
          const point=trendAsOf(series[j],date);
          if(!point)return '';
          if(point.day===date)mark+='<circle style="color:'+r.color+'" cx="'+pos+'" cy="'+fmt(y(value(point)))+'" r="5"/>';
          return '<div>'+dot(r)+'<span>'+esc(r.m.name)+'<small>'+toDate(point.day)+'</small></span><b>'+money(point.price)+'</b>'+reduction(point.drop)+'</div>';
        });
        box.setAttribute('aria-valuenow',index);
        tip.innerHTML='<strong>'+toDate(date)+' 及此前最近报价</strong>'+items.join('');
        box.setAttribute('aria-valuetext',tip.textContent);
        if(!visible)return;
        guide.innerHTML=mark;tip.hidden=false;
        tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,pos>w/2?pos-tip.offsetWidth-14:pos+14))+'px';
        tip.style.top=w<500?(h+4)+'px':'4px';
      }
      const hide=()=>{guide.innerHTML='';tip.hidden=true;};
      show(index,false);
      box.onpointermove=box.onpointerdown=e=>{
        const px=e.clientX-box.getBoundingClientRect().left;
        const i=days.reduce((best,d,k)=>Math.abs(x(d)-px)<Math.abs(x(days[best])-px)?k:best,0);
        if(i!==index||tip.hidden)show(i);
      };
      box.onpointerleave=e=>{if(e.pointerType!=='touch')hide();};
      box.onblur=hide;
      box.onfocus=()=>show(index);
      box.onkeydown=e=>{
        const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:days.length-1}[e.key];
        if(e.key==='Escape')hide();
        if(next!=null){e.preventDefault();show(next);}
      };
    }
    watch=new ResizeObserver(paint);watch.observe(box);paint();
  }
  return {icon:iconMark,example,reset,fromHistory,restore,params,stop,render};
})();
