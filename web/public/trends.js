'use strict';

const savingsMode=mode=>mode==='savings'||mode==='cumulative';
const dayMs=86400000;
const calendarDay=ms=>new Date(ms).toISOString().slice(0,10);
const validDay=day=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&calendarDay(Date.parse(day))===day;
function intervalError(from,to,latest){
  if(!validDay(from)||!validDay(to))return '请选择有效的开始和结束日期。';
  if(from>to)return '开始日期不能晚于结束日期。';
  if(to>latest)return '结束日期不能晚于最新报价日 '+latest+'。';
  return '';
}

function periodStart(period,latest){
  return period==='all'||!latest?'':calendarDay(Date.parse(latest)-(+period-1)*dayMs);
}
const intervalLength=(from,to)=>'含首尾共 '+((Date.parse(to)-Date.parse(from))/dayMs+1).toLocaleString('zh-CN')+' 天';
function savingsDateBar(state,from,to,latest,select){
  const choices=state.from?{...modelHistory.periods,custom:'自定义'}:modelHistory.periods;
  const field=(k,label,value)=>'<label>'+label+'<input type="date" name="'+k+'" aria-label="'+label+'" value="'+value+
    '" max="'+latest+'" required></label>';
  const error=intervalError(from,to,latest);
  return '<form class="tc-dates" aria-label="自定义日期" novalidate>'+
    select('period','时间范围',choices,state.from?'custom':state.period)+field('from','开始日期',from)+field('to','结束日期',to)+
    '<button type="submit" class="category">应用日期</button><span class="tc-length" aria-live="polite">'+
    (error?'':intervalLength(from,to))+'</span><span class="tc-date-error" role="alert">'+error+'</span></form>';
}
const totalMoney=(n,code)=>(n<0?'−':'')+apiCost.formatAmount(Math.abs(n),code,'daily');
const totalPct=t=>t.base>0?100*t.saved/t.base:null;
function bindSavingsDates(form,latest,apply){
  form.oninput=e=>{
    if(e.target.type!=='date')return;
    const {from,to}=form.elements;
    const changed=from.value!==from.defaultValue||to.value!==to.defaultValue;
    const error=intervalError(from.value,to.value,latest);
    form.querySelector('.tc-length').textContent=(error?'':intervalLength(from.value,to.value))+
      (changed?(error?'日期尚未应用':' · 尚未应用'):'');
    form.querySelector('.tc-date-error').textContent=error;
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const from=form.elements.from.value,to=form.elements.to.value;
    const error=intervalError(from,to,latest);
    if(error){form.querySelector('.tc-date-error').textContent=error;return;}
    apply({from,to,period:'all'});
  };
}

// Store just the ends of constant-price segments. Inside a segment the accumulated
// amount is linear, so any calendar day can be inspected without enumerating all days.
function savingsInterval(line,from,to,convert){
  if(line.reason||!line.range)return line;
  const {range,splitDay}=line;
  const {initial}=range;
  const start=from>initial.day?from:initial.day;
  if(start>to)return {...line,range:null,reason:'区间内尚未发布'};
  let end=to;
  if(splitDay&&splitDay>initial.day&&splitDay<=to)end=calendarDay(Date.parse(splitDay)-dayMs);
  if(start>end)return {...line,range:null,reason:'已改为分时计价'};
  const daily=p=>convert({amount:p.rate.cost.daily,code:p.rate.code}).amount;
  const budget=daily(initial),points=[];
  let days=0,spent=0,saved=0,fallback=initial.rate.cost.fallback;
  for(const [i,p] of range.points.entries()){
    const begin=Math.max(Date.parse(start),Date.parse(p.day));
    const next=range.points[i+1];
    const finish=Math.min(Date.parse(end),next?Date.parse(next.day)-dayMs:Infinity);
    if(begin>finish)continue;
    const actual=daily(p),length=(finish-begin)/dayMs+1;
    const sample=(day,n)=>({...p,day:calendarDay(day),quoteDay:p.day,dailyCost:actual,budget,
      totals:{days:days+n,base:budget*(days+n),spent:spent+actual*n,saved:saved+p.savings.daily*n}});
    points.push(sample(begin,1));
    if(length>1)points.push(sample(finish,length));
    days+=length;spent+=actual*length;saved+=p.savings.daily*length;
    fallback||=p.rate.cost.fallback;
  }
  const last=points.at(-1);
  return {...line,range:{...range,points,last,fallback,start,end,partial:end<to}};
}
function intervalAsOf(points,day){
  if(day>points.at(-1).day)return;
  const p=trendAsOf(points,day);
  if(!p||day===p.day)return p;
  const n=(Date.parse(day)-Date.parse(p.day))/dayMs;
  return {...p,day,totals:{days:p.totals.days+n,base:p.totals.base+p.budget*n,
    spent:p.totals.spent+p.dailyCost*n,saved:p.totals.saved+p.savings.daily*n}};
}

const cumulativeMetrics={amount:'累计节省金额',ratio:'累计节省比例',spent:'累计调用总费用',all:'三项同图'};
function cumulativeValue(t,key){
  if(key==='spent')return t.spent;
  if(key!=='ratio')return t.saved;
  // Ignore floating-point noise from the FX conversion when assigning ties.
  const ratio=totalPct(t);
  return ratio===null?null:Number(ratio.toPrecision(13));
}

// Monetary totals are linear while a tariff is unchanged. A ratio of running totals
// can curve between changes, so include each intermediate day when it varies.
function cumulativeCurve(points,key){
  const curve=[];
  for(const [i,p] of points.entries()){
    const value=cumulativeValue(p.totals,key);
    if(value===null)continue;
    const prev=points[i-1],last=i===points.length-1;
    if(key==='ratio'&&prev&&prev.quoteDay===p.quoteDay&&value!==curve.at(-1)?.value){
      const end=Date.parse(p.day);
      for(let ms=Date.parse(prev.day)+dayMs;ms<end;ms+=dayMs){
        const day=calendarDay(ms);
        const ratio=cumulativeValue(intervalAsOf(points,day).totals,key);
        curve.push({day,value:ratio});
      }
    }
    curve.push({day:p.day,value,marker:last?4.5:!prev||prev.quoteDay!==p.quoteDay?3.5:0});
  }
  return curve;
}
// A shared zero keeps negative savings below the baseline on both axes.
function cumulativeAxes(money,ratios){
  const amount=trendScale(money),ratio=trendScale([...ratios,100]);
  const sides=(axis,sign)=>axis.ticks.filter(n=>n*sign>0).length;
  const above=Math.max(sides(amount,1),sides(ratio,1));
  const below=Math.max(sides(amount,-1),sides(ratio,-1));
  function align(axis){
    const step=(axis.max-axis.min)/(axis.ticks.length-1);
    const ticks=Array.from({length:above+below+1},(_,i)=>Number(((i-below)*step).toPrecision(10)));
    return {min:ticks[0],max:ticks.at(-1),ticks};
  }
  return [align(amount),align(ratio)];
}

// Derive cumulative reductions from the original quote. Windowing and currency only affect presentation.
function trendRange(series,metric,tier,from,convert,savingsUsage=null){
  const stats=historyRange(series.days,metric,'',tier);
  if(!stats?.rate)return null;
  // Only a documented launch in the comparable tariff segment can anchor savings.
  // Find it before clipping by date so changing the zoom never rebases the series.
  const start=savingsUsage?stats.points.findIndex(p=>p.rev.kind==='launch'):0;
  if(start<0)return null;
  const segment=stats.points.slice(start);
  const initial=segment[0];
  const baseline=initial.rate.amount;
  const comparable=segment.length>1&&baseline>0;
  const point=p=>({...p,price:convert(p.rate),drop:comparable?100*((baseline-p.rate.amount)/baseline):null,
    savings:savingsUsage?feeSavings(initial,p,savingsUsage.calls,convert):null});
  const points=segment.filter(p=>p.day>=from).map(point);
  return {initial:point(initial),last:point(segment.at(-1)),points,comparable,
    launch:initial.rev.kind==='launch',unit:stats.rate.code.split('-')[1],
    fallback:segment.some(p=>p.rate.cost?.fallback)};
}
// Select the bracket on each original tariff before applying the share of cached tokens.
function feeOptions(m,rev,usage,cycle){
  const tariffs=new Map();
  return rev.options.map(opt=>{
    const {table,rows}=opt;
    let rates=opt.rates,tariff={};
    if(table&&usage){
      if(!tariffs.has(table))tariffs.set(table,selectTariff([table],usage.input));
      tariff=tariffs.get(table);
      const selected=tariff.tables[0];
      if(!tariff.blocked&&selected!==table){
        // Inline brackets replace entire rows. Ordinary length tiers select an existing row.
        if(table.head[0]==='计费项')rates=listRates([selected]);
        else if(!selected.rows.includes(rows[0]))return {...opt,rates:{},excluded:true};
      }
    }
    const cost=estimateTokenCost(m,rates,usage,tariff);
    if(cost.reason)return {...opt,rates:{},reason:cost.reason};
    const terms=JSON.stringify([usage.input?rates.input?.terms:null,usage.output?rates.output?.terms:null,tariff.band||'']);
    const rate={amount:cost[costField[cycle]],code:cost.code.split('-')[0]+'-fee',terms,cost};
    return {...opt,rates:{[cycle]:rate},band:tariff.band};
  });
}
function feeTrendLine(m,row,filters,from,convert,usage){
  const {cycle,source}=filters,wanted=filters.picks.get(m.id);
  const saving=savingsMode(filters.mode);
  const metric=usage?.input===0&&usage?.output?'output':'input';
  const info=row&&chooseSeries(row,metric,source,'',wanted?.lane);
  const choices=[];
  // The archive separates standard and long-context prices into different series.
  const fits=lane=>tokenBracket(lane.replace(/^0[–-](\d+K)$/i,'≤$1'),usage?.input??0);
  const long=row?.series.find(s=>/^>/.test(s.key)&&fits(s.key));
  for(const s of info?.choices||[]){
    if(fits(s.key)===false||long&&s.key==='标准')continue;
    const days=s.days.map(d=>({...d,rev:{...d.rev,options:feeOptions(m,d.rev,usage,cycle)}}));
    const options=days.at(-1).rev.options;
    options.forEach((opt,tier)=>{
      if(opt.excluded)return;
      const label=s.label+(options.length>1?' · '+opt.label:opt.band?' · '+opt.band:'');
      choices.push({series:{...s,days},lane:s.key,tier,label,rate:opt.rates[cycle],reason:opt.reason,
        launch:saving&&days.some(d=>d.rev.kind==='launch'&&d.rev.options.some(o=>o.key===opt.key&&o.rates[cycle]))});
    });
  }
  const pick=choices.find(c=>c.lane===wanted?.lane&&c.tier===wanted.tier)||
    choices.find(c=>c.lane===wanted?.lane&&c.rate)||choices.find(c=>c.launch&&c.rate)||choices.find(c=>c.rate)||choices[0];
  const range=pick?.rate&&trendRange(pick.series,cycle,pick.tier,from,convert,saving?usage:null);
  const reason=!usage?'用量无效':!row?'暂无价格记录':!info?'此来源无记录':!pick?'超出报价区间':
    saving&&pick.rate&&!range?'该档无可比首发价':
    saving&&range&&range.initial.day===range.last.day?'仅有首发价':
    !range?pick.reason||'缺少计费单价':!range.points.length?'区间内无记录':'';
  // A new peak/off-peak schedule replaces the flat tariff, even when filtered from view.
  const firstDay=lane=>row?.series.find(c=>c.key===lane)?.days[0].day;
  const peak=saving&&pick?.lane==='标准'&&firstDay('高峰时段');
  const splitDay=peak&&peak===firstDay('空闲时段')?peak:null;
  return {m,choices,pick,range,reason,metric,splitDay};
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
  const settings=()=>({mode:'price',by:'amount',metric:'input',fees:false,cycle:'cost',period:'all',from:'',to:'',source:'all',unit:'',hidden:new Set(),picks:new Map()});
  let state=settings(),watch,run=0,redraw;
  const colors=['#3265ef','#039878','#e47d16','#9960e5','#d94979','#0898c1','#86871f','#bb5035'];
  const color=i=>colors[i]||'hsl('+Math.round(i*137.508%360)+' 66% 48%)';
  const example=(lookup,fees=state.fees)=>[fees?'gpt-4o':'qwen-max','o3','gemini-1-5-flash','deepseek-v4-pro'].filter(id=>lookup.has(id));
  function reset(fees=false){state={...settings(),fees};}
  function openSavings(cycle,mode='savings',by='amount'){
    reset(true);
    state.mode=mode;
    state.by=by;
    state.cycle=cycle;
  }
  function resetSavings(){openSavings(state.cycle,state.mode,state.by);}
  function launchOptions(){
    const rows=modelHistory.launchRows();
    if(!rows||!apiCost.usage)return null;
    const filters={...settings(),fees:true,mode:'savings'};
    return new Set(rows.filter(row=>!feeTrendLine(row.m,row,filters,'',modelPrices.price,apiCost.usage).reason).map(row=>row.m.id));
  }
  function setFees(on){
    if(state.fees!==on)state.unit='';
    if(!on&&savingsMode(state.mode))state.mode='price';
    state.fees=on;
  }
  function recalculate(cycle){
    if(cycle)state.cycle=cycle;
    redraw?.();
  }
  function fromHistory(current,ids){
    reset();
    state.metric=current.metric;
    state.source=current.source;
    state.period=current.period;
    if(ids.includes(current.id)&&current.lane)state.picks.set(current.id,{lane:current.lane,tier:current.tier});
  }
  function restore(q){
    reset(q.get('chart')==='cost');
    if(q.get('chart')==='drop'||state.fees&&q.get('mode')==='drop')state.mode='drop';
    if(state.fees&&savingsMode(q.get('mode'))){
      state.mode=q.get('mode');
      if(state.mode==='cumulative'&&Object.hasOwn(cumulativeMetrics,q.get('by')))state.by=q.get('by');
      if(validDay(q.get('from'))&&validDay(q.get('to'))){
        state.from=q.get('from');state.to=q.get('to');
      }
    }
    if(state.fees&&Object.hasOwn(costPeriods,q.get('cycle')))state.cycle=q.get('cycle');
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
    const q=new URLSearchParams({chart:state.fees?'cost':state.mode});
    if(state.fees){
      q.set('cycle',state.cycle);
      if(state.mode!=='price')q.set('mode',state.mode);
      if(state.mode==='cumulative'&&state.by!=='amount')q.set('by',state.by);
      if(savingsMode(state.mode)&&state.from){q.set('from',state.from);q.set('to',state.to);}
    }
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
  function stop(){run++;redraw=null;watch?.disconnect();}
  function percent(n){
    if(n==null)return '—';
    const small=n!==0&&Math.abs(n)<.01;
    return (n<0?'−':'')+(small?'&lt;0.01':parseFloat(Math.abs(n).toFixed(2)))+'%';
  }
  const reduction=p=>'<span class="tc-pct '+(p>0?'cut':p<0?'rise':'')+'">'+percent(p)+'</span>';
  const money=rate=>rate.code.endsWith('-fee')?apiCost.formatAmount(rate.amount,rate.code,costField[state.cycle]):modelPrices.amount(rate);
  function feeAmount(p,part){
    const rate=modelPrices.price({amount:p.rate.cost[part],code:p.rate.code});
    return apiCost.formatAmount(rate.amount,rate.code,part);
  }
  function costTitle(p){
    const amount=part=>feeAmount(p,part);
    return ['输入 '+amount('input'),'输出 '+amount('output'),'单次 '+amount('amount'),'每日 '+amount('daily'),'每月 '+amount('monthly'),
      p.rate.cost.fallback?'无缓存价，按普通输入价估算':''].filter(Boolean).join(' · ');
  }
  function savedAmount(point,key){
    const {savings}=point,n=savings[key];
    return (n<0?'−':'')+apiCost.formatAmount(Math.abs(n),savings.code,costField[key]);
  }
  function savingsSummary(p){
    return '<div class="tc-saved-values">'+Object.entries(costPeriods).map(([key,name])=>{
      const n=p?.savings[key],label=name.slice(0,2)+'节省';
      const value='<b class="tc-pct '+(n>0?'cut':n<0?'rise':'')+'">'+(p?savedAmount(p,key):'—')+'</b>';
      return '<div class="'+(key===state.cycle?'tc-chosen':'')+'">'+(p===undefined?label:value+'<small>'+label+'</small>')+'</div>';
    }).join('')+'</div>';
  }
  function feeTipCells(point){
    return Object.entries(costPeriods).map(([key,name])=>{
      const label=name.slice(0,2)+(state.mode==='savings'?'节省':'');
      return '<b class="'+(key===state.cycle?'tc-highlight':'')+'">'+
        (point?'<span class="tc-short-label">'+label+' </span>'+(point.savings?savedAmount(point,key):feeAmount(point,costField[key])):label)+'</b>';
    }).join('');
  }
  const dot=t=>'<i aria-hidden="true" style="--line-color:'+t.color+'"></i>';
  const group=(key,name,opts)=>'<div class="tc-tabs" role="group" aria-label="'+name+'">'+
    Object.entries(opts).map(([v,label])=>'<button data-tc="'+key+'" data-val="'+v+'" aria-pressed="'+(state[key]===v)+'">'+label+'</button>').join('')+'</div>';
  const select=(key,name,items,value,extra='')=>'<label class="ph-select">'+
    '<span>'+esc(items[value])+'</span>'+icon('chevron-down')+'<select data-tc-select="'+key+'" aria-label="'+esc(name)+'" '+extra+'>'+
    Object.entries(items).map(([v,t])=>'<option value="'+esc(v)+'" '+(String(value)===v?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';

  const legend=t=>'<button class="tc-key" data-tc="toggle" data-val="'+esc(t.m.id)+'" aria-pressed="'+
    !state.hidden.has(t.m.id)+'" title="显示或隐藏 '+esc(t.m.name)+'">'+dot(t)+esc(t.m.name)+'</button>';
  const totalsLabels={base:'首发价预算',spent:'累计调用总费用',amount:'累计节省金额',ratio:'累计节省比例'};
  const activeMetric=key=>key!=='base'&&(key===state.by||state.by==='all');
  function totalCells(p,tip=false,header=false){
    const t=p?.totals;
    return Object.entries(totalsLabels).map(([key,label])=>{
      const chosen=activeMetric(key)?' tc-chosen':'';
      if(header)return '<div class="tc-total'+chosen+'">'+label+'</div>';
      const value=t?(key==='base'?t.base:cumulativeValue(t,key)):null;
      const text=value==null?'—':key==='ratio'?percent(value):totalMoney(value,p.price.code);
      const tone=(key==='ratio'||key==='amount')&&value?(value<0?' rise':' cut'):'';
      if(tip){
        if(key==='ratio')return '<span class="tc-pct'+tone+chosen+'">'+text+'</span>';
        const short={base:'首发价预算',spent:'调用总费用',amount:'节省金额'};
        return '<b class="tc-total'+(tone?' tc-pct'+tone:'')+chosen+'"><span class="tc-short-label">'+short[key]+' </span>'+text+'</b>';
      }
      return '<div class="tc-total'+chosen+'"><b class="'+(tone?'tc-pct'+tone:'')+'">'+text+'</b><small>'+label+'</small></div>';
    }).join('');
  }
  function lineKey(){
    return '<div class="tc-styles">'+[['amount','节省金额 · 左轴'],['spent','调用总费用 · 左轴'],['ratio','节省比例 · 右轴']].map(([key,label])=>
      '<span><svg width="24" height="10" aria-hidden="true"><path class="tc-line tc-'+key+'" d="M2 5H22"/></svg>'+label+'</span>').join('')+'</div>';
  }
  function detail(t,i){
    const {m,range:r,pick,choices}=t;
    const saving=savingsMode(state.mode),cumulative=state.mode==='cumulative';
    const historyLink=pick?' data-history="'+esc(m.id)+'" data-metric="'+(t.metric||state.metric)+'" data-history-source="'+state.source+'" data-lane="'+esc(pick.lane)+'" data-tier="'+pick.tier+'"':'';
    const name=pick?'<button class="tc-name"'+historyLink+' title="查看单个模型的价格历史">'+esc(m.name)+icon('chevron-right')+'</button>':esc(m.name);
    const options=choices.map(c=>c.label+(!c.rate?' · '+(c.reason||'无此项'):c.launch?' · 含首发价':''));
    const lane=options.length>1?select('lane',m.name+' 报价档位',options,choices.indexOf(pick),'data-index="'+i+'"'):esc(pick?.label||'—');
    const cell=(p,label)=>'<div><b'+(state.fees?' title="'+costTitle(p)+'"':p.price.original?' title="原价 '+money(p.rate)+'"':'')+'>'+money(p.price)+
      '</b><small>'+label+' · '+toDate(p.day)+'</small></div>';
    const issue=t.message||(!r?.comparable?(r?.initial.rate.amount===0?'基准价为零':'仅一条报价'):'');
    const onlyLaunch=saving&&r&&r.initial.day===r.last.day;
    const note=[r&&state.fees&&r.fallback?'缺缓存价时按普通价':'',r?.last.rate.cost?.warning,
      r?.partial?'之后改为分时计价':'',cumulative||saving&&!onlyLaunch&&r?t.message:''].filter(Boolean).join(' · ');
    const span=r?.start?'<small>'+toDate(r.start)+' – '+toDate(r.end)+' · '+r.last.totals.days+' 天</small>':'';
    const result=saving?(r&&!onlyLaunch?savingsSummary(r.last):'<div class="tc-no-launch">'+esc(issue)+'</div>'):
      '<div class="tc-result">'+reduction(r?.last.drop)+'<small>'+(issue||'累计降幅')+'</small></div>';
    return '<div class="tc-row"><div class="tc-model">'+dot(t)+'<div>'+name+'<small>'+esc(m.vendor.name)+
      (r?' · '+modelHistory.label(r.last.rev):'')+'</small></div></div><div class="tc-lane">'+lane+
      (saving&&r?.start?span:r&&!cumulative?'<small>'+(state.fees?costPeriods[state.cycle]+' · '+priceCurrencies[r.last.price.code.split('-')[0]]:esc(listUnits[r.last.price.code]))+'</small>':'')+
      (note?'<small class="fee-warn">'+esc(note)+'</small>':'')+'</div>'+
      (cumulative?totalCells(r?.last):(r?cell(r.initial,r.launch?'首发':'基准')+(onlyLaunch?'<div>—</div>':cell(r.last,r.start?'期末':'最近')):'<div>—</div><div>—</div>')+result)+
      '<button class="tc-remove" data-remove-model="'+esc(m.id)+'" aria-label="移除 '+esc(m.name)+'" title="移除模型">'+icon('x')+'</button></div>';
  }
  const empty=(text,buttons='')=>'<div class="tc-empty"><p>'+text+'</p>'+buttons+'</div>';
  const demo=()=>'<button class="category" data-mc="trend-example">'+(savingsMode(state.mode)?'查看节省示例':'查看降价示例')+'</button>';
  function selection(models,data){
    const byId=new Map(data.catalog.map(row=>[row.m.id,row]));
    const fees=state.fees,saving=savingsMode(state.mode),cumulative=state.mode==='cumulative';
    const interval=cumulative||saving&&!!state.from;
    const preset=periodStart(state.period,data.latestDay);
    const raw=models.map(m=>fees?feeTrendLine(m,byId.get(m.id),state,interval?'':preset,modelPrices.price,apiCost.usage):
      trendLine(m,byId.get(m.id),state,preset,modelPrices.price));
    const to=state.to||data.latestDay;
    const from=state.from||preset||raw.map(t=>t.range?.initial.day).filter(Boolean).sort()[0]||to;
    const dateError=interval&&intervalError(from,to,data.latestDay);
    const lines=dateError?raw.map(t=>({...t,range:null,reason:'请修正日期'})):
      interval?raw.map(t=>savingsInterval(t,from,to,modelPrices.price)):raw;
    const {keys,selected,entries}=trendGroups(lines,state.mode,state.unit);
    const rows=entries.map((e,i)=>({...e,color:color(i),
      message:e.message||(cumulative&&state.by==='ratio'&&e.range?.last.totals.base===0?'首发价预算为零':'')}));
    const eligible=rows.filter(t=>!t.message);
    const active=eligible.filter(t=>!state.hidden.has(t.m.id));
    return {rows,active,eligible,keys,selected,interval,from,to,dateError,state};
  }
  async function render(models,updateLink){
    const seq=run;
    const target=$('#results');
    const ids=new Set(models.map(m=>m.id));
    for(const id of state.hidden)if(!ids.has(id))state.hidden.delete(id);
    for(const id of state.picks.keys())if(!ids.has(id))state.picks.delete(id);
    if(!models.length){
      target.innerHTML='<section class="mc-board tc-board">'+empty('选择多个模型，对比'+(state.fees?'历史调用费用和相对首发价的节省金额。':'历史价格和累计降幅。'),
        '<button class="primary" data-mc="choose">选择模型</button>'+demo())+'</section>';
      return;
    }
    target.innerHTML='<section class="mc-board tc-board" id="tc-board">'+empty('正在加载历史报价…')+'</section>';
    const board=$('#tc-board');
    let data;
    try{data=await modelHistory.dataset();}
    catch{
      if(seq===run)board.innerHTML=empty('历史报价加载失败。','<button class="category" data-mc="'+(state.fees?'fees':'trends')+'">重新加载</button>');
      return;
    }
    if(seq!==run)return;
    let rows;
    function draw(){
      watch?.disconnect();
      const fees=state.fees,saving=savingsMode(state.mode),cumulative=state.mode==='cumulative';
      const ratio=cumulative&&state.by==='ratio',mixed=cumulative&&state.by==='all';
      const {rows:lines,active,eligible,keys,selected,interval,from,to,dateError}=selection(models,data);
      rows=lines;
      if(fees)apiCost.panel(lines.filter(t=>!t.reason).length,state.cycle,null,cumulative?'cumulative':saving?'launch':true);
      const drop=state.mode==='drop';
      if(state.unit)state.unit=selected||'';
      const units=fees?{'USD-fee':'美元','CNY-fee':'人民币',fee:''}:drop?billingUnits:listUnits;
      const otherUnits=keys.length>1;
      const display=selected&&!ratio?units[selected]:'';
      const title=(cumulative?(mixed?'区间累计对比':cumulativeMetrics[state.by]):saving?'较首发价'+costPeriods[state.cycle].slice(0,2)+'节省':fees?costPeriods[state.cycle]:historyMetrics[state.metric])+
        (drop?'累计降幅':'')+(display?' · '+display:'');
      const filters=(fees?'':group('metric','报价类型',historyMetrics))+'<div class="tc-filters">'+
        (otherUnits?select('unit','计费单位',Object.fromEntries(keys.map(k=>[k,units[k]])),selected):'')+
        select('source','报价来源',modelHistory.sources,state.source)+(saving?'':select('period','时间范围',modelHistory.periods,state.period))+'</div>';
      const noPlot=dateError?empty('请重新选择日期。'):fees&&!apiCost.usage?empty('请先修正上方的用量设置。'):
        ratio&&rows.some(t=>t.message==='首发价预算为零')&&!eligible.length?empty('首发价预算为零，无法计算累计节省比例。请检查用量、调用次数或报价档位。'):
        eligible.length?empty('已隐藏所有曲线','<button class="category" data-tc="show">全部显示</button>'):
        empty(saving?'当前筛选下没有可用的同档首发价或区间报价，请调整来源、时间或选择有首发价的模型。':
          drop?'暂无可计算降幅的记录。需要至少两次同档报价，且基准价大于零。':'没有符合条件的报价，请切换报价类型、来源或时间范围。',
          '<button class="category" data-tc="reset">重置筛选</button>'+demo());
      const controls=group('mode','走势指标',fees?{price:'调用费用',drop:'累计降幅',savings:'节省金额',cumulative:'累计节省'}:modes);
      const explanation=cumulative?'从所选开始日与模型首发日中较晚的一天起算，含结束日。累计调用总费用按每日历史报价和用量估算。'+
        '累计节省金额 = 同期首发价预算 − 累计调用总费用。节省比例为累计节省金额占同期预算的百分比，预算为零时不绘制比例。负值表示多支出。':
        saving?'节省金额 = 同档首发费用 − 当期费用。负值表示比首发时多花的钱。缺少可比首发价的模型不绘图。':
        '按各模型同档首条可比'+(fees?'费用':'报价')+'计算累计降幅，负值表示涨价。';
      const unavailable=saving?rows.filter(t=>t.message):[];
      const columns=cumulative?totalCells(null,false,true):
        '<div>'+(saving?'首发':'基准')+(fees?'费用':'价格')+'</div><div>'+(interval?'期末':'同档最近')+(fees?'费用':'报价')+'</div>'+
        (saving?savingsSummary():'<div>累计降幅</div>');
      board.innerHTML=modelPrices.strip(fees?filters+controls:controls)+
        (saving?savingsDateBar(state,from,to,data.latestDay,select):'')+
        (fees?'':'<div class="tc-tools">'+filters+'</div>')+'<div class="tc-top"><h2>'+title+'</h2>'+
        (cumulative?group('by','区间累计指标',cumulativeMetrics):'')+'<span>已绘制 '+active.length+' / '+rows.length+' 个模型</span></div>'+
        '<div class="tc-keys">'+eligible.map(legend).join('')+'</div>'+
        (mixed&&active.length?lineKey():'')+
        (unavailable.length&&active.length?'<div class="tc-skipped">未绘制 · '+unavailable.map(t=>esc(t.m.name)+'（'+esc(t.message)+'）').join('、')+'</div>':'')+
        (active.length?'<div class="tc-plot"></div>':noPlot)+
        '<div class="tc-note">'+explanation+
        (interval?'调价当日使用新价，未记录调价的日期沿用此前最近同档报价。已知改为分时计价后停止估算。':'切换区间只缩放图表，基准和下表不变。')+
        (fees?(cumulative?'按每天相同调用量估算。':'月费按 30 天计算。')+'缺缓存读取价时按普通输入价估算，不含缓存写入和存储费。':'')+
        (modelPrices.currency()?'所有日期按上方同一汇率换算。':'')+
        (otherUnits?'不同计费单位或原币分组展示。':'')+(interval?'':'虚线连接非连续采样点，仅供参考。')+'</div>'+
        '<div class="tc-table'+(cumulative?' tc-sum':saving?' tc-saved':'')+'"><div class="tc-row tc-head"><div>模型 / 厂商</div><div>报价档位</div>'+columns+'</div>'+
        rows.map(detail).join('')+'</div>';
      if(saving)bindSavingsDates(board.querySelector('.tc-dates'),data.latestDay,dates=>{
        Object.assign(state,dates);draw();
      });
      if(active.length)plot(board.querySelector('.tc-plot'),active,drop,saving,interval?{from,to,cumulative}:null);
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
      else if(key==='reset'){
        if(savingsMode(state.mode))resetSavings();else reset(state.fees);
      }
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
      if(key==='period'){
        if(e.target.value==='custom')return;
        state.period=e.target.value;state.from=state.to='';
      }else if(key==='lane'){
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
    redraw=draw;
    draw();
  }

  function plot(box,rows,drop,saving,interval){
    const series=rows.map(r=>r.range.points);
    const cumulative=interval?.cumulative;
    const days=interval?null:[...new Set(series.flatMap(points=>points.map(p=>p.day)))].sort();
    const start=Date.parse(interval?interval.from:days[0]),end=Date.parse(interval?interval.to:days.at(-1));
    const lastIndex=interval?(end-start)/dayMs:days.length-1;
    const mixed=cumulative&&state.by==='all',percentAxis=drop||cumulative&&state.by==='ratio';
    const keys=mixed?['spent','amount','ratio']:[state.by];
    const curves=cumulative?series.map(points=>keys.map(key=>({key,samples:cumulativeCurve(points,key)}))):null;
    const value=p=>saving?p.savings[state.cycle]:drop?p.drop:p.price.amount;
    const values=series.flatMap(points=>points.map(p=>cumulative?p.totals:value(p)));
    const [scale,second]=mixed?
      cumulativeAxes(values.flatMap(t=>[t.spent,t.saved]),values.map(totalPct).filter(n=>n!=null)):
      [trendScale(cumulative?values.map(t=>cumulativeValue(t,state.by)):values)];
    const tick=n=>n.toLocaleString('en-US',{maximumSignificantDigits:6,useGrouping:false});
    const labels=scale.ticks.map(n=>tick(n)+(percentAxis?'%':''));
    const rightLabels=second?.ticks.map(n=>tick(n)+'%');
    const currency=rows[0].range.last.price.code.startsWith('USD-')?'$':'¥';
    let width=0;
    function paint(){
      const w=box.clientWidth;
      if(!w||width===w)return;
      width=w;
      const h=w<500?255:310,left=Math.min(w*.3,13+7*Math.max(...labels.map(t=>t.length))+(percentAxis?0:7));
      const right=w-(mixed?Math.min(w*.25,12+7*Math.max(...rightLabels.map(t=>t.length))):15),top=12,bottom=h-33;
      const x=day=>start===end?(left+right)/2:left+(right-left)*(Date.parse(day)-start)/(end-start);
      const y=(p,key)=>{
        const axis=mixed&&key==='ratio'?second:scale;
        return bottom-(bottom-top)*(p-axis.min)/(axis.max-axis.min);
      };
      const fmt=n=>+n.toFixed(2);
      let svg=scale.ticks.map((n,i)=>'<path class="tc-grid'+(n===0?' tc-zero':'')+'" d="M'+left+' '+fmt(y(n))+'H'+right+'"/>'+
        '<text x="'+(left-9)+'" y="'+fmt(y(n)+4)+'" text-anchor="end">'+(percentAxis?'':currency)+labels[i]+'</text>'+
        (mixed?'<text x="'+(right+9)+'" y="'+fmt(y(n)+4)+'">'+rightLabels[i]+'</text>':'')).join('');
      const intervals=start===end?0:Math.max(1,Math.min(7,Math.floor((right-left)/105),(end-start)/86400000));
      for(let i=0;i<=intervals;i++){
        const d=new Date(start+(end-start)*i/(intervals||1)).toISOString().slice(0,10);
        const anchor=!intervals?'middle':!i?'start':i===intervals?'end':'middle';
        svg+='<text x="'+fmt(x(d))+'" y="'+(h-8)+'" text-anchor="'+anchor+'">'+toDate(d)+'</text>';
      }
      rows.forEach(({color},j)=>{
        if(cumulative){
          for(const {key,samples} of curves[j]){
            if(!samples.length)continue;
            let line='',markers='';
            for(const p of samples){
              const px=fmt(x(p.day)),py=fmt(y(p.value,key));
              line+=(line?'L':'M')+px+' '+py;
              if(p.marker)markers+='<circle cx="'+px+'" cy="'+py+'" r="'+p.marker+'"/>';
            }
            svg+='<g style="color:'+color+'"><path class="tc-line'+(mixed?' tc-'+key:'')+'" d="'+line+'"/>'+markers+'</g>';
          }
          return;
        }
        const points=series[j];
        let line='',gaps='',markers='';
        points.forEach((p,i)=>{
          const px=fmt(x(p.day)),py=fmt(y(value(p))),prev=points[i-1];
          if(prev){
            const move='M'+fmt(x(prev.day))+' '+fmt(y(value(prev)));
            const event=p.rev.kind&&!['directory','capture'].includes(p.rev.kind);
            if(interval||event||Date.parse(p.day)-Date.parse(prev.day)===dayMs)line+=move+'H'+px+'V'+py;
            else gaps+=move+'L'+px+' '+py;
          }
          if(i===0||i===points.length-1||(interval?p.quoteDay!==prev.quoteDay:value(p)!==value(prev)||points.length<12))
            markers+='<circle cx="'+px+'" cy="'+py+'" r="'+(i===points.length-1?4.5:3.5)+'"/>';
        });
        svg+='<g style="color:'+color+'"><path class="tc-line" d="'+line+'"/><path class="tc-line tc-dash" d="'+gaps+'"/>'+markers+'</g>';
      });
      box.innerHTML='<svg width="'+w+'" height="'+h+'" aria-hidden="true">'+svg+'<g class="tc-guide"></g></svg><div class="tc-tip" hidden></div>';
      const guide=box.querySelector('.tc-guide'),tip=box.querySelector('.tc-tip');
      if(state.fees){
        tip.classList.add('tc-fees');
        tip.classList.toggle('tc-narrow',w<520);
      }
      box.tabIndex=0;
      box.setAttribute('role','slider');
      box.setAttribute('aria-label',(cumulative?cumulativeMetrics[state.by]:saving?'较首发价节省金额':'历史报价日期')+'，使用左右方向键查看');
      box.setAttribute('aria-valuemin','0');
      box.setAttribute('aria-valuemax',lastIndex);
      let index=lastIndex;
      function show(i,visible=true){
        index=Math.max(0,Math.min(lastIndex,i));
        const date=interval?calendarDay(start+index*dayMs):days[index],pos=fmt(x(date));
        let mark='<path d="M'+pos+' '+top+'V'+bottom+'"/>';
        const items=rows.map((r,j)=>{
          const point=interval?intervalAsOf(series[j],date):trendAsOf(series[j],date);
          if(!point)return interval?'<div><span>'+dot(r)+esc(r.m.name)+'</span><span class="tc-outside">'+
            (date<series[j][0].day?'尚未发布':'已改分时计价')+'</span></div>':'';
          if(point.day===date)for(const key of keys){
            const n=cumulative?cumulativeValue(point.totals,key):value(point);
            if(n!=null)mark+='<circle style="color:'+r.color+'" cx="'+pos+'" cy="'+fmt(y(n,key))+'" r="5"/>';
          }
          const fallback=point.rate.cost?.fallback?' · 按普通价':saving&&r.range.initial.rate.cost.fallback?' · 首发按普通价':'';
          const model=esc(r.m.name)+'<small>'+(cumulative?point.totals.days+' 天':toDate(point.quoteDay||point.day))+fallback+'</small>';
          if(cumulative)return '<div><span>'+dot(r)+model+'</span>'+totalCells(point,true)+'</div>';
          if(state.fees)return '<div><span>'+dot(r)+model+'</span>'+feeTipCells(point)+reduction(point.drop)+'</div>';
          return '<div>'+dot(r)+'<span>'+model+'</span><b>'+money(point.price)+'</b>'+reduction(point.drop)+'</div>';
        });
        box.setAttribute('aria-valuenow',index);
        const head=cumulative?'<strong>截至 '+toDate(date)+' · '+(mixed?'区间累计对比':cumulativeMetrics[state.by])+'</strong><div class="tc-tip-head"><span>模型 / 计入天数</span><b>首发价预算</b><b>调用总费用</b><b>节省金额</b><span>节省比例</span></div>':
          state.fees?'<strong>截至 '+toDate(date)+(saving?' 较首发价节省金额':' 的费用估算')+'</strong>'+
          '<div class="tc-tip-head"><span>模型 / 报价日期</span>'+feeTipCells()+'<span>'+(saving?'较首发降幅':'累计降幅')+'</span></div>':
          '<strong>'+toDate(date)+' 及此前最近报价</strong>';
        tip.innerHTML=head+items.join('');
        // Keep adjacent currency and percentage values distinct for screen readers.
        const spoken=cumulative?[tip.firstElementChild.textContent,...Array.from(tip.children).slice(2).map(row=>
          Array.from(row.children,(cell,i)=>(i===4?'节省比例 ':'')+
            (i===0?Array.from(cell.childNodes,n=>n.textContent).filter(Boolean).join('，'):cell.textContent)).join('，')
        )].join('。'):tip.textContent;
        box.setAttribute('aria-valuetext',spoken);
        if(!visible)return;
        guide.innerHTML=mark;tip.hidden=false;
        tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,pos>w/2?pos-tip.offsetWidth-14:pos+14))+'px';
        tip.style.top=w<(state.fees?520:500)?(h+4)+'px':'4px';
      }
      const hide=()=>{guide.innerHTML='';tip.hidden=true;};
      show(index,false);
      box.onpointermove=box.onpointerdown=e=>{
        const px=e.clientX-box.getBoundingClientRect().left;
        const i=interval?Math.round(lastIndex*(px-left)/(right-left)):
          days.reduce((best,d,k)=>Math.abs(x(d)-px)<Math.abs(x(days[best])-px)?k:best,0);
        if(i!==index||tip.hidden)show(i);
      };
      box.onpointerleave=e=>{if(e.pointerType!=='touch')hide();};
      box.onblur=hide;
      box.onfocus=()=>show(index);
      box.onkeydown=e=>{
        const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:lastIndex}[e.key];
        if(e.key==='Escape')hide();
        if(next!=null){e.preventDefault();show(next);}
      };
    }
    watch=new ResizeObserver(paint);watch.observe(box);paint();
  }
  return {icon:iconMark,example,reset,fromHistory,restore,params,stop,render,selection,setFees,recalculate,openSavings,resetSavings,launchOptions,
    get fees(){return state.fees;},get savings(){return savingsMode(state.mode);},get cycle(){return state.cycle;}};
})();
