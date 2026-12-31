'use strict';

const shareRecords=(()=>{
  const types={all:'全部类型',comparison:'模型对比',price:'价格走势',cost:'费用走势',ranking:'降价排行',history:'价格历史'};
  const label={comparison:'columns',price:'chart-no-axes-column',cost:'chart-gantt',ranking:'list-filter',history:'history'};
  const paths={
    eye:'<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    qr:'<path d="M4 8V4h4m8 0h4v4M4 16v4h4m8 0h4v-4M2 12h20"/>',
    download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
    refresh:'<path d="M20 11a8 8 0 1 0-2 6m2-12v6h-6"/>',
    columns:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>'
  };
  const glyph=name=>paths[name]?'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">'+paths[name]+'</svg>':icon(name);
  const date=seconds=>new Date((seconds+8*3600)*1000).toISOString().slice(0,16).replace('T',' ');
  const count=n=>n==null?'—':n.toLocaleString('zh-CN');
  const filters={type:'all',from:'',to:''};
  const range={period:'7',start:'',end:''},order={sort:'visits',dir:'desc'};
  let current=1,items=[],lastQuery='',pending,delay,resize,single=null;
  const path=row=>(row.id.length===16?'/s/':'/share/')+row.id;
  const url=row=>modelCards.site+path(row);
  const ext=' target="_blank" rel="noopener noreferrer"';
  function actions(row,i){
    return '<div class="sr-actions"><button type="button" data-sr-copy="'+i+'">'+icon('copy')+'复制链接</button>'+
      '<a href="'+path(row)+'.png" download="ModelLog-'+row.id+'.png">'+glyph('download')+'下载图片</a>'+
      '<a href="'+esc(modelShare.intent(row.title,url(row)))+'"'+ext+'><svg aria-hidden="true" class="sr-x"><use href="#i-social-x"/></svg>分享到 X</a></div>';
  }
  function metric(row){
    return '<div class="sr-metrics">'+
      '<div class="sr-counts"><small>区间</small><span>'+glyph('eye')+'访问 <b>'+count(row.periodVisits)+'</b></span>'+
      '<span>'+glyph('qr')+'扫码 <b>'+count(row.periodScans)+'</b></span></div>'+
      '<div class="sr-counts"><small>累计</small><span>'+glyph('eye')+'访问 <b>'+count(row.visits)+'</b></span>'+
      '<span>'+glyph('qr')+'扫码 <b>'+count(row.scans)+'</b></span></div></div>';
  }
  function card(row,i){
    const title=esc(row.title);
    return '<article class="sr-card"><button class="sr-thumb" data-sr-preview="'+i+'" aria-label="放大查看 '+title+'">'+
      '<img width="1600" height="800" loading="lazy" decoding="async" src="'+path(row)+'.png" alt="'+title+'"></button>'+
      '<div class="sr-info"><div class="sr-meta"><span class="sr-kind sr-'+row.kind+'">'+glyph(label[row.kind])+types[row.kind]+'</span>'+
      '<time title="北京时间">'+date(row.created)+'</time></div>'+
      '<h2>'+title+(row.imagePage?' <small>第 '+(row.imagePage+1)+' 张</small>':'')+'</h2>'+
      '<a class="sr-url" title="'+url(row)+'" href="'+url(row)+'"'+ext+'>'+url(row).slice(8)+icon('arrow-up-right')+'</a>'+
      '<div class="sr-numbers">'+metric(row)+(single?'':'<button data-sr-one="'+i+'">'+glyph('chart-no-axes-column')+'查看趋势</button>')+'</div></div>'+actions(row,i)+'</article>';
  }
  function preview(i){
    const row=items[i];
    show('<div class="sr-detail"><div class="drawer-head"><h2 id="dialogtitle">'+esc(row.title)+'</h2>'+closeBtn+'</div>'+
      '<img src="'+path(row)+'.png" alt="'+esc(row.title)+'">'+
      '<div class="sr-meta"><time>'+date(row.created)+' · 北京时间</time>'+metric(row)+'</div>'+
      '<a class="sr-url" href="'+url(row)+'"'+ext+'>'+url(row)+icon('arrow-up-right')+'</a>'+
      actions(row,i)+'</div>');
  }
  function drawTraffic(box,traffic){
    const {points,start,end}=traffic;
    if(!points.length){
      box.innerHTML='<p class="sr-no-days">'+(traffic.since?'所选日期暂无统计数据':'暂无可展示的分享记录')+'</p>';
      return;
    }
    const dayMs=86400000,first=Date.parse(start),days=1+(Date.parse(end)-first)/dayMs;
    const offset=days-points.length;
    const dateAt=i=>new Date(first+i*dayMs).toISOString().slice(0,10);
    const format=day=>day.slice(start.slice(0,4)===end.slice(0,4)?5:0).replaceAll('-','.');
    let peak=1;
    for(const p of points)peak=Math.max(peak,p.visits);
    const power=10**Math.floor(Math.log10(peak/4));
    const step=Math.max(1,Math.ceil([1,2,2.5,5,10].find(n=>n*power>=peak/4)*power));
    const high=Math.ceil(peak/step)*step;
    let active=days-1,pointer=false;
    box.innerHTML='<div class="sr-chart" tabindex="0" role="slider" aria-label="每日访问和扫码次数，左右键切换日期" aria-valuemin="1" aria-valuemax="'+days+'"></div>';
    const chart=box.firstElementChild;
    let lastWidth=0,left,dx;
    function focus(i,show){
      active=Math.max(0,Math.min(days-1,i));
      const day=dateAt(active),point=points[active-offset];
      const label=point?'访问 '+count(point.visits)+' 次，扫码 '+count(point.scans)+' 次':'暂无统计';
      chart.setAttribute('aria-valuenow',String(active+1));
      chart.setAttribute('aria-valuetext',day+'，'+label);
      const tip=chart.querySelector('.sr-tooltip'),line=chart.querySelector('.sr-guide');
      if(!tip)return;
      tip.hidden=line.hidden=!show;
      if(!show)return;
      tip.innerHTML='<strong>'+day+'</strong><span>'+label+'</span>';
      const x=left+(active+.5)*dx;
      line.style.left=x+'px';
      tip.style.left=Math.max(0,Math.min(lastWidth-tip.offsetWidth,x+tip.offsetWidth+12>lastWidth?x-tip.offsetWidth-10:x+10))+'px';
    }
    function draw(){
      const width=chart.clientWidth;
      if(!width||width===lastWidth)return;
      lastWidth=width;
      const top=14,bottom=158,height=184,right=width-12;
      left=Math.max(28,count(high).length*8+13);
      dx=(right-left)/days;
      const x=i=>left+(i+.5)*dx,y=n=>bottom-(bottom-top)*n/high;
      const bar=Math.min(44,dx*.52),radius=days<=12?4:days<=40?2.8:1.8;
      let svg='<svg width="100%" height="'+height+'" viewBox="0 0 '+width+' '+height+'" aria-hidden="true">';
      if(offset)svg+='<rect x="'+left+'" y="'+top+'" width="'+(dx*offset)+'" height="'+(bottom-top)+'" class="sr-gap"/>';
      for(let n=0;n<=high;n+=step){
        svg+='<path class="sr-gridline" d="M'+left+' '+y(n)+'H'+right+'" '+(n?'stroke-dasharray="3 4"':'')+'/>'+
          '<text x="'+(left-9)+'" y="'+(y(n)+4)+'" text-anchor="end">'+count(n)+'</text>';
      }
      if(offset*dx>90)svg+='<text x="'+(left+offset*dx/2)+'" y="82" text-anchor="middle">暂无日统计</text>';
      const intervals=Math.min(days-1,Math.max(1,Math.floor((right-left)/(format(start).length>5?106:67))));
      for(let k=0;k<=intervals;k++){
        const i=Math.round((days-1)*k/(intervals||1)),label=format(dateAt(i));
        const margin=label.length*3.4;
        const cx=Math.max(left+margin,Math.min(right-margin,x(i)));
        svg+='<text text-anchor="middle" x="'+cx+'" y="179">'+label+'</text>';
      }
      let line='',dots='',connected=false;
      points.forEach((p,j)=>{
        const cx=x(j+offset),cy=y(p.visits);
        if(p.visits)svg+='<rect class="sr-visit-bar" x="'+(cx-bar/2)+'" y="'+cy+'" width="'+bar+
          '" height="'+(bottom-cy)+'" rx="'+Math.min(4,bar*.18)+'"/>';
        if(p.scans==null){connected=false;return;}
        const sy=y(p.scans);
        line+=(connected?'L':'M')+cx+' '+sy;connected=true;
        if(days<=40||p.scans||!j||j===points.length-1)dots+='<circle class="sr-scan-dot" cx="'+cx+'" cy="'+sy+'" r="'+radius+'"/>';
      });
      if(line)svg+='<path class="sr-scan-line" d="'+line+'"/>'+dots;
      chart.innerHTML=svg+'</svg><i class="sr-guide" hidden></i><div class="sr-tooltip" hidden></div>';
      focus(active,false);
    }
    const move=e=>{
      pointer=true;
      focus(Math.floor((e.clientX-chart.getBoundingClientRect().left-left)/dx),true);
    };
    chart.onpointerdown=chart.onpointermove=move;
    chart.onpointerleave=e=>{if(e.pointerType!=='touch'){pointer=false;focus(active,false);}};
    chart.onfocus=()=>{if(!pointer)focus(active,true);};
    chart.onblur=()=>focus(active,false);
    chart.onkeydown=e=>{
      const next={ArrowLeft:active-1,ArrowRight:active+1,ArrowDown:active-1,ArrowUp:active+1,Home:0,End:days-1};
      if(Object.hasOwn(next,e.key)){e.preventDefault();focus(next[e.key],true);}
      if(e.key==='Escape')focus(active,false);
    };
    draw();
    resize=new ResizeObserver(draw);
    resize.observe(chart);
  }
  function trendControls(){
    $('#results').insertAdjacentHTML('beforebegin','<section class="sr-trend" aria-label="访问和扫码趋势">'+
      '<div class="sr-trend-top"><h2>访问与扫码趋势</h2><div class="sr-range" role="group" aria-label="统计周期">'+
      Object.entries({7:'近 7 天',30:'近 30 天',90:'近 90 天',custom:'自定义'}).map(([k,v])=>
        '<button type="button" data-sr-period="'+k+'">'+v+'</button>').join('')+'</div></div>'+
      '<form class="sr-custom sr-dates" hidden><label>访问日期<input type="date" name="start" aria-label="统计开始日期" required></label>'+
      '<span>至</span><input type="date" name="end" aria-label="统计结束日期" required><button class="category" type="submit">应用</button></form>'+
      '<div class="sr-scope" hidden></div><div class="sr-chart-body"><p class="sr-no-days">正在读取统计…</p></div></section>');
    const form=$('.sr-custom');
    form.oninput=()=>form.elements.end.setCustomValidity('');
    form.onsubmit=e=>{
      e.preventDefault();
      const {start,end}=form.elements;
      if(start.value>end.value){
        end.setCustomValidity('统计结束日期不能早于开始日期');end.reportValidity();return;
      }
      Object.assign(range,{period:'custom',start:start.value,end:end.value});
      current=1;load();
    };
  }
  function periodButtons(value){
    for(const b of $$('[data-sr-period]'))b.setAttribute('aria-pressed',String(value===b.dataset.srPeriod));
  }
  function trend(traffic){
    resize?.disconnect();
    const {start,end,period,since}=traffic;
    periodButtons(period);
    const form=$('.sr-custom');
    form.hidden=period!=='custom';
    for(const k of ['start','end']){
      form.elements[k].max=traffic.today;
      form.elements[k].value=traffic[k];
    }
    form.elements.end.setCustomValidity('');
    const scope=$('.sr-scope');
    scope.hidden=!single;
    scope.innerHTML=single?'<span>单条分享 · '+esc(single.title)+' · '+esc(single.id)+'</span><button data-sr-back>返回全部分享</button>':'';
    const body=$('.sr-chart-body');
    const dates=start===end?start:start+' 至 '+end;
    const hint=since&&start<since?'<span>'+since+' 起有统计</span>':'';
    body.innerHTML='<div class="sr-legend"><span class="sr-bar-label">访问次数 <b>'+count(traffic.visits)+'</b></span>'+
      '<span class="sr-line-label">扫码次数 <b>'+count(traffic.scans)+'</b></span><small>'+dates+'（北京时间）'+hint+'</small></div>'+
      '<div class="sr-plot"></div>';
    drawTraffic(body.querySelector('.sr-plot'),traffic);
  }
  function sortControls(data){
    const dir=order.dir==='desc';
    const choices={visits:'区间访问次数',scans:'区间扫码次数',totalVisits:'累计访问次数',totalScans:'累计扫码次数',created:'分享时间'};
    return '<div class="sr-list-head"><h2>分享列表 <small>'+count(data.total)+' 条</small></h2><div class="sr-sort">'+
      '<label>排序<select aria-label="分享排序依据">'+Object.entries(choices).map(([k,v])=>'<option value="'+k+'" '+
        (k===order.sort?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
      '<button class="category" data-sr-dir title="切换排序方向">'+icon(dir?'arrow-down-narrow-wide':'arrow-up-narrow-wide')+
        (dir?'降序':'升序')+'</button></div></div>';
  }
  function controls(){
    $('#toolbar').innerHTML='<div class="sr-filters" role="group" aria-label="分享类型">'+
      Object.entries(types).map(([k,t])=>'<button data-sr-type="'+k+'" class="category">'+t+'</button>').join('')+'</div>'+
      '<div class="sr-dates"><label>分享日期<input type="date" aria-label="开始日期" value="'+filters.from+'" data-sr-date="from"></label>'+
      '<span>至</span><input type="date" aria-label="结束日期" value="'+filters.to+'" data-sr-date="to">'+
      '<button data-sr-reset>重置</button><button class="iconbtn" data-sr-refresh title="刷新统计" aria-label="刷新统计">'+glyph('refresh')+'</button></div>';
    for(const input of $$('#toolbar [data-sr-date]'))input.onchange=()=>{
      filters[input.dataset.srDate]=input.value;
      single=null;current=1;load();
    };
  }
  function summary(data){
    const n=k=>data?count(data[k]):'—';
    $('#sr-summary').innerHTML='<span>分享记录 <b>'+n('total')+'</b></span><span>累计访问 <b>'+n('visits')+
      '</b></span><span>累计扫码 <b>'+n('scans')+'</b></span><small>'+(db.local?'本机 · 全部记录':'仅当前浏览器')+'</small>';
  }
  function page(data){
    current=data.page;items=data.items;
    summary(data);trend(data.traffic);
    const filtered=filters.type!=='all'||filters.from||filters.to||st.query;
    const empty=filtered?'<h2>没有符合条件的分享</h2><p>请调整分享类型、日期或搜索词。</p><button data-sr-reset class="primary">清空筛选</button>':
      '<h2>还没有分享记录</h2><p>在模型对比、走势图或降价排行中生成分享图片，之后可以在这里再次使用。</p>'+
      '<button class="primary" data-nav="models">去模型对比</button>';
    const note='访问包含扫码打开。区间按访问日期统计，分享日期按首次生成时间筛选。「—」表示没有可用统计或旧图无法识别扫码来源。'+
      (data.local?'':'清除本站 Cookie 或更换浏览器后，原链接仍然有效，但此处不再显示之前的记录。');
    $('#results').innerHTML=sortControls(data)+'<p class="sr-note">'+note+'</p>'+
      (items.length?'<div class="sr-grid">'+items.map(card).join('')+'</div>':'<div class="empty">'+icon('history')+empty+'</div>')+
      (data.pages>1?'<nav class="sr-pager" aria-label="分享记录分页"><button class="category" data-sr-page="-1" '+
      (current===1?'disabled':'')+'>上一页</button><span>'+current+' / '+data.pages+'</span>'+
      '<button class="category" data-sr-page="1" '+(current===data.pages?'disabled':'')+'>下一页</button></nav>':'');
    $('.sr-sort select').onchange=e=>{order.sort=e.target.value;order.dir='desc';current=1;load();};
    updateMonth();
  }
  async function load(){
    clearTimeout(delay);pending?.abort();
    const controller=pending=new AbortController(),results=$('#results');
    for(const b of $$('[data-sr-type]')){
      const active=b.dataset.srType===filters.type;
      b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));
    }
    if(filters.to&&filters.from>filters.to){
      resize?.disconnect();$('.sr-chart-body').replaceChildren();
      summary(null);results.removeAttribute('aria-busy');
      results.innerHTML='<div class="empty" role="alert">开始日期不能晚于结束日期。<button class="category" data-sr-reset>重置</button></div>';return;
    }
    const params=new URLSearchParams({page:current,period:range.period,...order});
    if(range.period==='custom'){params.set('start',range.start);params.set('end',range.end);}
    if(single)params.set('id',single.id);
    if(filters.type!=='all')params.set('type',filters.type);
    if(filters.from)params.set('from',filters.from);
    if(filters.to)params.set('to',filters.to);
    if(st.query)params.set('q',st.query);
    results.setAttribute('aria-busy','true');
    try{
      const response=await fetch('/api/share-records?'+params,{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!controller.signal.aborted&&st.view==='shares')page(data);
    }catch{
      if(!controller.signal.aborted&&st.view==='shares'){
        resize?.disconnect();$('.sr-chart-body').replaceChildren();
        summary(null);results.innerHTML='<div class="empty">暂时无法读取分享记录。<button class="category" data-sr-refresh>重试</button></div>';
      }
    }finally{if(pending===controller)results.removeAttribute('aria-busy');}
  }
  function render(){
    const active=st.view==='shares';
    document.body.classList.toggle('sr-view',active);
    clearTimeout(delay);pending?.abort();
    if(!active){
      if($('#sr-summary')){
        resize?.disconnect();$('.sr-trend').remove();single=null;
        $('#sr-summary').remove();$('#results').removeAttribute('aria-busy');
        $('#query').setAttribute('aria-label','搜索模型或厂商');
      }
      return false;
    }
    $('#companies').hidden=true;
    $('#query').placeholder='搜索分享标题或短码';
    $('#query').setAttribute('aria-label',$('#query').placeholder);
    if(!$('#sr-summary')){
      $('.intro').insertAdjacentHTML('beforeend','<div id="sr-summary" aria-live="polite"></div>');
      summary(null);controls();trendControls();
      $('#results').innerHTML='<div class="empty">正在读取分享记录…</div>';
      $('#nav [aria-current="page"]')?.scrollIntoView({inline:'nearest',block:'nearest'});
    }
    if(lastQuery!==st.query){
      single=null;current=1;lastQuery=st.query;delay=setTimeout(load,220);
    }else load();
    return true;
  }
  function click(b){
    if(st.view!=='shares')return false;
    const d=b.dataset;
    if(d.srPreview!=null)preview(+d.srPreview);
    else if(d.srCopy!=null){
      const link=url(items[+d.srCopy]);
      Promise.resolve().then(()=>navigator.clipboard.writeText(link)).then(()=>{
        const original=b.innerHTML;
        b.disabled=true;b.innerHTML=icon('check')+'已复制';
        setTimeout(()=>{b.disabled=false;b.innerHTML=original;},1800);
      },()=>{
        show('<div class="drawer-head"><h2 id="dialogtitle">复制分享链接</h2>'+closeBtn+'</div>'+
          '<input class="mc-fallback" aria-label="分享链接" readonly value="'+link+'">');
        $('.mc-fallback').select();
      });
    }else if(d.srType){single=null;filters.type=d.srType;current=1;load();}
    else if(d.srPeriod){
      const form=$('.sr-custom');
      form.hidden=d.srPeriod!=='custom';
      periodButtons(d.srPeriod);
      if(!form.hidden){form.elements.start.focus({preventScroll:true});return true;}
      range.period=d.srPeriod;current=1;load();
    }else if(d.srDir!=null){order.dir=order.dir==='desc'?'asc':'desc';current=1;load();}
    else if(d.srOne!=null){
      single={...items[+d.srOne],page:current};current=1;load();
      $('.sr-trend').scrollIntoView({block:'start'});
    }else if(d.srBack!=null){current=single?.page||1;single=null;load();}
    else if(d.srRefresh!=null)load();
    else if(d.srReset!=null){
      Object.assign(filters,{type:'all',from:'',to:''});current=1;single=null;
      range.period='7';order.sort='visits';order.dir='desc';
      st.query=lastQuery=$('#query').value='';$('#clear').hidden=true;$('kbd').hidden=false;
      controls();load();
    }else if(d.srPage){current+=Number(d.srPage);load();toTop();}
    else return false;
    return true;
  }
  return {render,click};
})();
