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
  let current=1,items=[],lastQuery='',pending,delay;
  const path=row=>(row.id.length===16?'/s/':'/share/')+row.id;
  const url=row=>modelCards.site+path(row);
  const ext=' target="_blank" rel="noopener noreferrer"';
  function actions(row,i){
    return '<div class="sr-actions"><button type="button" data-sr-copy="'+i+'">'+icon('copy')+'复制链接</button>'+
      '<a href="'+path(row)+'.png" download="ModelLog-'+row.id+'.png">'+glyph('download')+'下载图片</a>'+
      '<a href="'+esc(modelShare.intent(row.title,url(row)))+'"'+ext+'><svg aria-hidden="true" class="sr-x"><use href="#i-social-x"/></svg>分享到 X</a></div>';
  }
  function metric(row){
    return '<div class="sr-counts"><span>'+glyph('eye')+'访问 <b>'+count(row.visits)+'</b></span>'+
      '<span'+(row.scans==null?' title="旧图未标记扫码来源"':'')+'>'+glyph('qr')+'扫码 <b>'+count(row.scans)+'</b></span></div>';
  }
  function card(row,i){
    const title=esc(row.title);
    return '<article class="sr-card"><button class="sr-thumb" data-sr-preview="'+i+'" aria-label="放大查看 '+title+'">'+
      '<img width="1600" height="800" loading="lazy" decoding="async" src="'+path(row)+'.png" alt="'+title+'"></button>'+
      '<div class="sr-info"><div class="sr-meta"><span class="sr-kind sr-'+row.kind+'">'+glyph(label[row.kind])+types[row.kind]+'</span>'+
      '<time title="北京时间">'+date(row.created)+'</time></div>'+
      '<h2>'+title+(row.imagePage?' <small>第 '+(row.imagePage+1)+' 张</small>':'')+'</h2>'+
      '<a class="sr-url" title="'+url(row)+'" href="'+url(row)+'"'+ext+'>'+url(row).slice(8)+icon('arrow-up-right')+'</a>'+
      metric(row)+'</div>'+actions(row,i)+'</article>';
  }
  function preview(i){
    const row=items[i];
    show('<div class="sr-detail"><div class="drawer-head"><h2 id="dialogtitle">'+esc(row.title)+'</h2>'+closeBtn+'</div>'+
      '<img src="'+path(row)+'.png" alt="'+esc(row.title)+'">'+
      '<div class="sr-meta"><time>'+date(row.created)+' · 北京时间</time>'+metric(row)+'</div>'+
      '<a class="sr-url" href="'+url(row)+'"'+ext+'>'+url(row)+icon('arrow-up-right')+'</a>'+
      actions(row,i)+'</div>');
  }
  function controls(){
    $('#toolbar').innerHTML='<div class="sr-filters" role="group" aria-label="分享类型">'+
      Object.entries(types).map(([k,t])=>'<button data-sr-type="'+k+'" class="category">'+t+'</button>').join('')+'</div>'+
      '<div class="sr-dates"><label>分享日期<input type="date" aria-label="开始日期" value="'+filters.from+'" data-sr-date="from"></label>'+
      '<span>至</span><input type="date" aria-label="结束日期" value="'+filters.to+'" data-sr-date="to">'+
      '<button data-sr-reset>重置</button><button class="iconbtn" data-sr-refresh title="刷新统计" aria-label="刷新统计">'+glyph('refresh')+'</button></div>';
    for(const input of $$('#toolbar [data-sr-date]'))input.onchange=()=>{
      filters[input.dataset.srDate]=input.value;
      current=1;load();
    };
  }
  function summary(data){
    const n=k=>data?count(data[k]):'—';
    $('#sr-summary').innerHTML='<span>分享记录 <b>'+n('total')+'</b></span><span>访问次数 <b>'+n('visits')+
      '</b></span><span>扫码次数 <b>'+n('scans')+'</b></span><small>'+(db.local?'本机 · 全部记录':'仅当前浏览器')+'</small>';
  }
  function page(data){
    current=data.page;items=data.items;
    summary(data);
    const filtered=filters.type!=='all'||filters.from||filters.to||st.query;
    const empty=filtered?'<h2>没有符合条件的分享</h2><p>请调整分享类型、日期或搜索词。</p><button data-sr-reset class="primary">清空筛选</button>':
      '<h2>还没有分享记录</h2><p>在模型对比、走势图或降价排行中生成分享图片，之后可以在这里再次使用。</p>'+
      '<button class="primary" data-nav="models">去模型对比</button>';
    const note='按首次生成时间排列（北京时间）。访问包含扫码打开，统计从功能上线后开始。旧图无法区分扫码来源，显示「—」。'+
      (data.local?'':'清除本站 Cookie 或更换浏览器后，原链接仍然有效，但此处不再显示之前的记录。');
    $('#results').innerHTML='<p class="sr-note">'+note+'</p>'+
      (items.length?'<div class="sr-grid">'+items.map(card).join('')+'</div>':'<div class="empty">'+icon('history')+empty+'</div>')+
      (data.pages>1?'<nav class="sr-pager" aria-label="分享记录分页"><button class="category" data-sr-page="-1" '+
      (current===1?'disabled':'')+'>上一页</button><span>'+current+' / '+data.pages+'</span>'+
      '<button class="category" data-sr-page="1" '+(current===data.pages?'disabled':'')+'>下一页</button></nav>':'');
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
      summary(null);results.removeAttribute('aria-busy');
      results.innerHTML='<div class="empty" role="alert">开始日期不能晚于结束日期。<button class="category" data-sr-reset>重置</button></div>';return;
    }
    const params=new URLSearchParams({page:current});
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
      summary(null);controls();
      $('#results').innerHTML='<div class="empty">正在读取分享记录…</div>';
      $('#nav [aria-current="page"]')?.scrollIntoView({inline:'nearest',block:'nearest'});
    }
    if(lastQuery!==st.query){
      current=1;lastQuery=st.query;delay=setTimeout(load,220);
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
    }else if(d.srType){filters.type=d.srType;current=1;load();}
    else if(d.srRefresh!=null)load();
    else if(d.srReset!=null){
      Object.assign(filters,{type:'all',from:'',to:''});current=1;
      st.query=lastQuery=$('#query').value='';$('#clear').hidden=true;$('kbd').hidden=false;
      controls();load();
    }else if(d.srPage){current+=Number(d.srPage);load();toTop();}
    else return false;
    return true;
  }
  return {render,click};
})();
