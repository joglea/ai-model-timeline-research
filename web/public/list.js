'use strict';

// Lengths are ordered by the first stated limit. Extension modes stay in the detail sheet.
function listTokens(raw){
  const match=String(raw??'').replace(/,/g,'').match(/(\d+(?:\.\d+)?)\s*([KM]?)/i);
  if(!match)return null;
  const count=Number(match[1])*({K:1000,M:1000000}[match[2].toUpperCase()]||1);
  return Number.isFinite(count)&&count>0?count:null;
}

function listRecord(m){
  const s=m.spec||{}, day=m.primary.date;
  return {model:m,day,start:day.length===7?day+'-01':day,
    end:day.length===7?day+'-'+new Date(Date.UTC(+day.slice(0,4),+day.slice(5),0)).getUTCDate():day,
    context:listTokens(m.context_len),outputLimit:listTokens(m.max_output),rates:modelPrices.rates(m),
    cost:modelPrices.cost(m),open:isOpen(m)?'open':s.openness==='未开放权重'?'closed':'unknown'};
}
function listMatch(r,f,q,savedOnly){
  const m=r.model,s=m.spec||{};
  if(f.vendor&&+f.vendor!==m.vendor_id||f.category&&m.category!==f.category)return false;
  if(f.open&&r.open!==f.open||f.saved&&!savedOnly.has(m.id))return false;
  if(q&&!q.every(word=>m.search.includes(word)))return false;
  if(f.year&&!r.day.startsWith(f.year)||f.from&&r.end<f.from||f.to&&r.start>f.to)return false;
  if(f.context==='unknown'?r.context!==null:f.context&&!(r.context>=+f.context))return false;
  if(f.outputLimit==='unknown'?r.outputLimit!==null:f.outputLimit&&!(r.outputLimit>=+f.outputLimit))return false;
  if(f.inType&&!s.input_types?.split('、').includes(f.inType)||f.outType&&!s.output_types?.split('、').includes(f.outType))return false;
  if(f.currency==='priced')return !!s.api_price?.length;
  if(f.currency==='historical')return !!s.historical_price;
  if(f.currency==='unpriced')return !s.api_price?.length&&!s.historical_price;
  if(f.currency){
    const rates=f.side?[r.rates[f.side]]:Object.keys(priceSides).map(k=>r.rates[k]);
    return rates.some(p=>p?.code===f.currency&&(!f.low||p.amount>=+f.low)&&(!f.high||p.amount<=+f.high));
  }
  return true;
}
function listSort(key,dir){
  const price=['input','output','service'].includes(key);
  const recent=(a,b)=>{
    if(a.day.slice(0,7)===b.day.slice(0,7)&&a.day.length!==b.day.length)return b.day.length-a.day.length;
    return b.day.localeCompare(a.day);
  };
  return (a,b)=>{
    const tie=()=>recent(a,b)||a.model.name.localeCompare(b.model.name,'zh-CN',{numeric:true});
    if(key==='date'){
      if(a.day.slice(0,7)===b.day.slice(0,7)&&a.day.length!==b.day.length)return b.day.length-a.day.length;
      return a.day.localeCompare(b.day)*dir||tie();
    }
    if(key==='name')return a.model.name.localeCompare(b.model.name,'zh-CN',{numeric:true})*dir||tie();
    if(costPeriods[key])return compareCost(a.cost,b.cost,dir,key)||tie();
    if(price)return compareRate(a.rates[key],b.rates[key],dir)||tie();
    const left=a[key], right=b[key];
    if(left==null||right==null)return left==null&&right==null?tie():left==null?1:-1;
    return (left-right)*dir||tie();
  };
}

const modelList=(()=>{
  const columns={name:'模型名称',date:'发布时间',...costPeriods,context:'上下文',outputLimit:'最大输出',...priceSides};
  const lengths={'':'不限','8000':'≥ 8K','32000':'≥ 32K','64000':'≥ 64K','128000':'≥ 128K','256000':'≥ 256K','512000':'≥ 512K','1000000':'≥ 1M',unknown:'暂无数据'};
  const access={'':'所有开放状态',open:'开放权重',closed:'未开放权重',unknown:'尚未核实'};
  const defaults={vendor:'',category:'',year:'',from:'',to:'',context:'',outputLimit:'',open:'',inType:'',outType:'',currency:'',side:'',low:'',high:'',saved:false};
  const filter={...defaults};
  let records, matching=[], visible=[], page=1, size=25, sortKey='date',dir=-1,lastQuery='',units={};
  const chevrons='<svg class="ml-arrows icon" aria-hidden="true" viewBox="0 0 16 16"><path d="M4.5 6 8 2.5 11.5 6"/><path d="m4.5 10 3.5 3.5 3.5-3.5"/></svg>';
  const dash='<span class="ml-na" title="暂无可用数据">—</span>';
  const numfmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:10});
  function options(data,current,placeholder){
    const choices=Array.isArray(data)?data:Object.entries(data);
    return (placeholder!==undefined?'<option value="">'+esc(placeholder)+'</option>':'')+
      choices.map(([k,v])=>'<option value="'+esc(k)+'" '+(String(current)===String(k)?'selected':'')+'>'+esc(v)+'</option>').join('');
  }
  function quick(field,label,data,prefix=''){
    const value=filter[field];
    const name=value?data.find(([k])=>String(k)===value)?.[1]:label;
    return '<label class="select ml-filter '+(value?'ml-chosen':'')+'"><span>'+esc(value?prefix+name:name)+'</span>'+icon('chevron-down')+
      '<select aria-label="筛选'+label+'" data-ml-field="'+field+'">'+options(data,value,label)+'</select></label>';
  }
  const priceLabel=()=>({priced:'有报价',historical:'有历史计费资料',unpriced:'无报价'})[filter.currency]||units[modelPrices.bounds(filter).currency];
  const shortBound=v=>v===''?'':String(Number(Number(v).toPrecision(8)));
  function advancedActive(){
    return ['from','to','inType','outType','outputLimit','open','saved'].filter(k=>filter[k]).length;
  }
  function toolbar(){
    const price=!!filter.currency,priceText=price?priceLabel():'API 价格',extra=advancedActive();
    const hasAny=Object.keys(defaults).some(k=>filter[k]!==defaults[k])||!!st.query;
    $('#toolbar').innerHTML=
      quick('vendor','全部厂商',db.vendors.map(v=>[v.id,v.name]))+
      quick('category','全部类型',Object.keys(badge).map(k=>[k,k]))+
      quick('year','发布年份',years.map(y=>[y,y+' 年']))+
      quick('context','上下文',Object.entries(lengths).filter(([k])=>k),'上下文 ')+
      '<button data-ml="price" title="'+esc(priceText)+'" class="category ml-filter '+(price?'ml-chosen':'')+'"><span>'+esc(priceText)+'</span>'+icon('chevron-down')+'</button>'+
      '<button data-ml="more" class="category ml-filter '+(extra?'ml-chosen':'')+'">'+icon('sliders-horizontal')+'更多筛选'+(extra?' · '+extra:'')+'</button>'+
      (hasAny?'<button class="ml-reset" data-ml="reset">重置</button>':'')+
      '<span class="ml-count" aria-live="polite">共 <b>'+matching.length+'</b> 个版本</span>';
  }
  function field(label,key,control){
    return '<label class="ml-field"><span>'+label+'</span>'+control.replace('~','name="'+key+'"')+'</label>';
  }
  function menu(label,key,opts,value=filter[key]){
    return field(label,key,'<select ~>'+options(opts,value)+'</select>');
  }
  function priceDialog(){
    const active=modelPrices.bounds(filter);
    const amount=(label,k)=>field(label,k,'<input ~ type="number" step="any" min="0" value="'+esc(shortBound(active[k]))+'" placeholder="不限">');
    const html=menu('计价方式','currency',{'':'全部模型',priced:'有 API 报价',historical:'有历史计费资料',unpriced:'无计费资料',...units},active.currency)+
      '<div id="ml-money">'+menu('计费项','side',{'':'任一计费项',input:'输入价',output:'输出价',service:'服务单价'})+
      '<div class="ml-fields">'+amount('最低价（含）','low')+amount('最高价（含）','high')+'</div></div>'+
      '<p class="ml-copy">选择计费单位后可限制价格区间。'+(modelPrices.currency()?'各厂商报价统一按'+priceCurrencies[modelPrices.currency()]+'筛选，切换币种时上下限也会换算。':'暂无汇率，按原币种分别筛选。')+'输入价不含缓存优惠，未区分输入输出的报价列为服务单价。明确的输入长度阶梯按用量匹配。</p>';
    openForm('API 价格筛选','price',html);
    const update=()=>$('#ml-money').hidden=!units[$('#ml-form').elements.currency.value];
    $('#ml-form').elements.currency.onchange=update;update();
  }
  function moreDialog(){
    const date=(label,name)=>field(label,name,'<input ~ type="date" value="'+esc(filter[name])+'">');
    const types=k=>Object.fromEntries([['','不限'],...Array.from(new Set(records.flatMap(r=>(r.model.spec?.[k]||'').split('、')))).filter(Boolean).sort().map(t=>[t,t])]);
    openForm('更多筛选','more','<div class="ml-fields">'+date('发布起日','from')+date('发布止日','to')+
      menu('最大输出','outputLimit',lengths)+menu('权重状态','open',access)+menu('支持的输入','inType',types('input_types'))+
      menu('支持的输出','outType',types('output_types'))+'</div>'+
      '<label class="ml-check"><input name="saved" type="checkbox" '+(filter.saved?'checked':'')+'>只看我的收藏</label>'+
      '<p class="ml-copy">日期使用年鉴的主要发布节点。仅精确到月的记录，在该月与范围有交集时显示。使用起止日期会替代发布年份。输入输出类型包含按任务归类的记录。</p>');
  }
  function openForm(title,kind,contents){
    show('<form id="ml-form"><div class="drawer-head"><h2 id="dialogtitle">'+title+'</h2>'+
      '<button type="button" class="iconbtn" data-close aria-label="关闭">'+icon('x')+'</button></div>'+contents+
      '<p id="ml-error" role="alert"></p><div class="ml-actions"><button type="button" data-ml="clear-'+kind+'">清除此组</button>'+
      '<button type="button" class="category" data-close>取消</button><button type="submit" class="primary">应用筛选</button></div></form>');
    const form=$('#ml-form');
    form.onsubmit=e=>{
      e.preventDefault();
      const data=Object.fromEntries(new FormData(form));
      const error=text=>$('#ml-error').textContent=text;
      if(kind==='price'){
        if(!units[data.currency])Object.assign(data,{side:'',low:'',high:''});
        if(data.low!==''&&data.high!==''&&+data.low>+data.high)return error('最低价不能大于最高价。');
        const active=modelPrices.bounds(filter);
        if(data.currency===active.currency&&data.low===shortBound(active.low)&&data.high===shortBound(active.high)){
          Object.assign(data,{currency:filter.currency,low:filter.low,high:filter.high});
        }
      }else{
        if(data.from&&data.to&&data.from>data.to)return error('起日不能晚于止日。');
        data.saved=!!data.saved;
        if(data.from||data.to)filter.year='';
      }
      Object.assign(filter,data);modal.close();refresh();
      if(kind==='price'&&units[modelPrices.bounds(filter).currency])reveal(filter.side||'input');
    };
  }
  function activeFilters(){
    const chips=[];
    const chip=(id,label)=>chips.push('<button data-ml-remove="'+id+'" aria-label="移除筛选 '+esc(label)+'">'+esc(label)+icon('x')+'</button>');
    if(filter.from||filter.to)chip('date',(filter.from||'不限')+' 至 '+(filter.to||'不限'));
    if(filter.outputLimit)chip('outputLimit','最大输出 '+lengths[filter.outputLimit]);
    if(filter.open)chip('open',access[filter.open]);
    if(filter.inType)chip('inType','输入 '+filter.inType);
    if(filter.outType)chip('outType','输出 '+filter.outType);
    if(filter.saved)chip('saved','只看收藏');
    if(listUnits[filter.currency]){
      const {low,high}=modelPrices.bounds(filter);
      const range=low!==''||high!==''?' '+(shortBound(low)||'0')+' – '+(shortBound(high)||'不限'):'';
      chip('price',(columns[filter.side]||'任一计费项')+range+' '+priceLabel());
    }
    return chips.length?'<div class="ml-chips">'+chips.join('')+'</div>':'';
  }
  function heading(key){
    const selected=sortKey===key, order=dir>0?'ascending':'descending';
    return '<th scope="col" '+(selected?'aria-sort="'+order+'"':'')+'><button data-ml-sort="'+key+'" aria-label="按'+columns[key]+'排序">'+
      columns[key]+(selected?'<span class="ml-arrow '+(dir===-1?'down':'')+'">'+icon('arrow-up')+'</span>':chevrons)+'</button></th>';
  }
  function tokenCell(raw,value,title){
    if(!value)return dash;
    const isRange=/[（(–]/.test(raw);
    const simple=String(raw).replace(/,/g,'').trim();
    const text=/^\d+(?:\.\d+)?$/i.test(simple)?numfmt.format(value):String(raw).split(/[\s（(]/)[0];
    return '<span title="'+esc(title+' · '+raw+' tokens')+'">'+esc(text==='最高'?raw:text)+'</span>'+(isRange?'<small>依配置</small>':'');
  }
  function rateCell(m,p){
    if(!p)return dash;
    const caption=listUnits[p.code]||p.code;
    const price=modelPrices.amount(p);
    const unit=modelPrices.unit(p);
    const ref=m.spec.evidence?.api_price?.rank<=55;
    return '<button class="ml-quote" data-quote="'+esc(m.id)+'" title="'+esc(modelPrices.info(p))+'" aria-label="'+esc(m.name+' '+price+' '+caption+' 查看完整报价')+'">'+
      '<span>'+esc(price)+'</span><small>'+esc(unit==='百万 tokens'?'百万 tokens':'每'+unit)+(ref?' 参考':'')+'</small></button>';
  }
  function priceCells(r){
    const m=r.model,{input,output,service}=r.rates;
    if(!m.spec?.api_price?.length&&m.spec?.historical_price){
      const past=m.spec.historical_price;
      return '<td colspan="2" class="ml-service"><button data-quote="'+esc(m.id)+'" class="ml-quote"><span>'+esc(past.label||'历史价表')+'</span><small>'+esc(past.day)+'</small></button></td>';
    }
    if(!input&&!output&&m.spec?.api_price?.length){
      const lines=modelPrices.serviceLines(m);
      if(lines)return '<td colspan="2" class="ml-service"><button data-quote="'+esc(m.id)+'" class="ml-quote"><span>'+
        lines.map(esc).join('<br>')+'</span></button></td>';
      return '<td colspan="2" class="ml-service">'+(service?'<span class="ml-service-label">单价</span>'+rateCell(m,service):
        '<button data-quote="'+esc(m.id)+'" class="ml-complex">查看报价 '+icon('chevron-right')+'</button>')+'</td>';
    }
    return '<td>'+rateCell(m,input)+'</td><td>'+rateCell(m,output)+'</td>';
  }
  function row(r){
    const m=r.model,s=m.spec||{}, id=esc(m.id),name=esc(m.name);
    const accessText={open:'开放权重',closed:'未开放',unknown:'未核实'}[r.open];
    const types=[['input_types','输入'],['output_types','输出']].map(([field,label])=>{
      const note=s.evidence?.[field]?.rank===5?'（按任务归类）':'';
      return '<span title="'+esc(label+' · '+(s[field]||'暂无数据')+note)+'"><i>'+label[1]+'</i>'+esc((s[field]||'—').replaceAll('、',' / '))+(note?'<sup>*</sup>':'')+'</span>';
    }).join('');
    return '<tr><td><input type="checkbox" data-ml-pick="'+id+'" aria-label="对比 '+name+'"></td>'+
      '<th scope="row"><div class="ph-list-name"><button class="ml-name" data-model="'+id+'" title="'+name+'"><span class="mc-logo">'+logo(m.vendor)+'</span><span><b>'+name+'</b><small>'+esc(m.vendor.name)+'</small></span></button>'+modelHistory.entry(m,true)+'</div></th>'+
      Object.keys(costPeriods).map(k=>'<td class="fee-cell">'+apiCost.cell(m,false,k)+'</td>').join('')+
      '<td><time datetime="'+r.day+'">'+toDate(r.day)+'</time><small>'+esc(m.primary.kind)+'</small></td>'+
      '<td><span class="badge '+badge[m.category]+'">'+esc(m.category)+'</span></td>'+
      '<td>'+tokenCell(m.context_len,r.context,'上下文')+'</td><td>'+tokenCell(m.max_output,r.outputLimit,'最大输出')+'</td>'+
      '<td class="ml-types">'+types+'</td>'+priceCells(r)+'<td><span class="ml-access '+r.open+'" title="'+esc(s.license||s.openness||'未核实')+'">'+accessText+'</span></td></tr>';
  }
  function summary(){
    const grouped=priceSides[sortKey]&&!listUnits[filter.currency];
    const note=grouped?(modelPrices.currency()?'同一计费单位内排序':'按币种和单位分别排序'):'点击费用查看明细，点击单价查看原价';
    return modelPrices.strip('<span class="fx-note">'+note+'</span>'+
      '<label class="ml-order">'+icon(dir===1?'arrow-up-narrow-wide':'arrow-down-narrow-wide')+'<span>'+columns[sortKey]+(dir===1?'升序':'降序')+'</span>'+icon('chevron-down')+
      '<select aria-label="选择排序方式" id="ml-order">'+options(Object.entries(columns).flatMap(([k,name])=>[[-1,'降序'],[1,'升序']].map(([n,label])=>[k+':'+n,name+label])),sortKey+':'+dir)+'</select></label>');
  }
  function pagination(pages){
    const nums=[];
    for(let n=1;n<=pages;n++){
      if(n!==1&&n!==pages&&Math.abs(page-n)>1)continue;
      if(nums.length&&nums.at(-1)+1<n)nums.push(0);
      nums.push(n);
    }
    const btn=(n,label,disabled=false,aria='')=>'<button data-ml-page="'+n+'" '+(aria?'aria-label="'+aria+'" ':'')+(disabled?'disabled':'')+' '+(page===n?'aria-current="page"':'')+'>'+label+'</button>';
    return '<div class="ml-pages"><select id="ml-size" aria-label="每页条数">'+options([[25,'25 条 / 页'],[50,'50 条 / 页'],[100,'100 条 / 页'],[0,'显示全部']],size)+'</select>'+
      '<div>'+btn(page-1,icon('arrow-left')+'<span>上一页</span>',page===1,'上一页')+
      nums.map(n=>n?btn(n,n):'<span>…</span>').join('')+btn(page+1,'<span>下一页</span>'+icon('arrow-right'),page===pages,'下一页')+'</div></div>';
  }

  function syncSelection(){
    if(st.view!=='list')return;
    let count=0;
    for(const b of $$('[data-ml-pick]')){
      const yes=modelCompare.has(b.dataset.mlPick);
      b.checked=yes;b.closest('tr').classList.toggle('ml-selected',yes);
      if(yes)count++;
    }
    const all=$('#ml-all');
    if(all){all.checked=count===visible.length;all.indeterminate=count>0&&count<visible.length;}
  }
  function reveal(key){
    const grid=$('.ml-grid');
    if(!grid||grid.scrollWidth<=grid.clientWidth)return;
    const fixed=$('[data-ml-sort="name"]').closest('th').getBoundingClientRect().right;
    const button=$('[data-ml-sort="'+(key==='service'?'input':key)+'"]');
    if(!button||key==='name'){grid.scrollLeft=0;return;}
    const column=button.closest('th').getBoundingClientRect();
    const room=grid.getBoundingClientRect().left+grid.clientWidth-fixed;
    const width=key==='service'?button.closest('th').nextElementSibling.getBoundingClientRect().right-column.left:column.width;
    grid.scrollLeft+=column.left-fixed-Math.max(0,(room-width)/2);
  }
  function draw(){
    const scroll=$('.ml-grid')?.scrollLeft;
    const terms=st.query.toLowerCase().split(/\s+/).map(q=>q.replace(/[._-]/g,'')).filter(Boolean);
    if(lastQuery!==st.query){page=1;lastQuery=st.query;}
    const active=modelPrices.bounds(filter);
    matching=records.filter(r=>listMatch(r,active,terms,saved)).sort(listSort(sortKey,dir));
    const pages=size?Math.max(1,Math.ceil(matching.length/size)):1;
    page=Math.max(1,Math.min(page,pages));
    visible=size?matching.slice((page-1)*size,page*size):matching;
    toolbar();
    apiCost.panel(matching.filter(r=>!r.cost.reason).length,sortKey,dir);
    const body=visible.length?'<div class="ml-board">'+summary()+
      '<div class="ml-grid" tabindex="0" role="region" aria-label="模型参数，可横向滚动查看"><table class="ml-table" aria-label="模型参数列表">'+
      '<colgroup>'+[40,205,124,110,115,108,72,94,93,126,96,96,90].map(w=>'<col style="width:'+w+'px">').join('')+'</colgroup>'+
      '<thead><tr><th><input type="checkbox" id="ml-all" aria-label="选择本页所有模型" title="选择本页所有模型"></th>'+
      heading('name')+Object.keys(costPeriods).map(heading).join('')+heading('date')+'<th scope="col">类型</th>'+heading('context')+heading('outputLimit')+
      '<th scope="col">输入 / 输出</th>'+heading('input')+heading('output')+'<th scope="col">权重状态</th></tr></thead>'+
      '<tbody>'+visible.map(row).join('')+'</tbody></table></div>'+pagination(pages)+'</div>':
      '<div class="ml-board">'+summary()+'<div class="empty">'+icon('search')+'<h2>没有匹配的模型</h2><p>调整价格、日期或搜索条件后再试。</p><button class="primary" data-ml="reset">清除筛选</button></div></div>';
    $('#results').innerHTML=activeFilters()+body+
      '<p class="ml-note">默认按主要发布节点排序，缺失项排在最后。长度以 tokens 计，K 按千、M 按百万折算。* 表示按任务归类。预估费用按输入、输出用量计算，优先匹配输入长度档位，其他条件取基础报价或首时段。单价按计费单位分别排序。点击金额可查看计费条件。</p>';
    const grid=$('.ml-grid');
    if(grid&&scroll!=null)grid.scrollLeft=scroll;
    else if(grid&&(priceSides[sortKey]||costPeriods[sortKey]))reveal(sortKey);
    syncSelection();updateMonth();
  }
  function render(){
    const on=st.view==='list';
    $('#work').classList.toggle('ml-active',on);
    document.body.classList.toggle('ml-view',on);
    if(!on)return false;
    $('#companies').hidden=true;
    records=db.models.map(listRecord);
    const supported=new Set(records.flatMap(r=>Object.values(r.rates).map(p=>p?.code)));
    units=Object.fromEntries(Object.entries(listUnits).filter(([k])=>supported.has(k)));
    draw();return true;
  }
  function refresh(resetPage=true){
    if(resetPage)page=1;
    draw();
    const main=$('#main');
    if(main.getBoundingClientRect().top<$('.mast').offsetHeight)main.scrollIntoView({behavior:'instant'});
  }
  function remove(field){
    const groups={price:['currency','side','low','high'],date:['from','to'],more:['from','to','open','outputLimit','inType','outType','saved']};
    (groups[field]||[field]).forEach(k=>filter[k]=defaults[k]);
    refresh();
  }
  function click(b){
    const d=b.dataset;
    if(d.mlSort){
      dir=d.mlSort===sortKey?-dir:(['date','context','outputLimit'].includes(d.mlSort)?-1:1);
      sortKey=d.mlSort;refresh();
      $('[data-ml-sort="'+sortKey+'"]')?.focus({preventScroll:true});
    }else if(d.mlRemove)remove(d.mlRemove);
    else if(d.mlPage){page=Number(d.mlPage);refresh(false);}
    else if(d.ml==='price')priceDialog();
    else if(d.ml==='more')moreDialog();
    else if(d.ml==='reset'){
      Object.assign(filter,defaults);st.query='';$('#query').value='';$('#clear').hidden=true;$('kbd').hidden=false;
      sortKey='date';dir=-1;refresh();reveal('name');
    }else if(d.ml?.startsWith('clear-')){modal.close();remove(d.ml.slice(6));}
    else return false;
    return true;
  }
  function change(b){
    if(st.view!=='list')return;
    if(b.dataset.mlPick)modelCompare.select([b.dataset.mlPick],b.checked);
    else if(b.id==='ml-all')modelCompare.select(visible.map(r=>r.model.id),b.checked);
    else if(b.id==='ml-size'){size=Number(b.value);refresh();}
    else if(b.id==='ml-order'){
      const [k,n]=b.value.split(':');
      sortKey=k;dir=Number(n);refresh();reveal(k);
    }else if(b.dataset.mlField){
      const k=b.dataset.mlField;
      filter[k]=b.value;
      if(k==='year')filter.from=filter.to='';
      refresh();
      $('[data-ml-field="'+k+'"]')?.focus({preventScroll:true});
    }
  }
  function recalculate(){
    render();reveal(costPeriods[sortKey]?sortKey:'cost');
  }
  function sortCost(period){
    dir=sortKey===period?-dir:1;
    sortKey=period;page=1;draw();reveal(period);
  }
  return {render,change,click,syncSelection,recalculate,sortCost,savedChanged:()=>{if(st.view==='list'&&filter.saved)draw();}};
})();
