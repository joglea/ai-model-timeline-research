'use strict';

const modelShare=(()=>{
  const glyph='<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V3m-5 5 5-5 5 5M5 12H3v8h18v-8h-2"/></svg>';
  const button=(small=false)=>'<button type="button" data-share class="category share-open" title="生成分享图片" aria-label="分享图片">'+glyph+(small?'':'<span>分享图片</span>')+'</button>';
  const website=modelCards.site;
  function route(){
    const raw=st.view==='models'?modelCompare.hash():location.hash;
    const [view,query]=raw.slice(1).split('?'),q=new URLSearchParams(query);
    if(modelPrices.currency())q.set('currency',modelPrices.currency());
    if((view==='ranking'||view==='prices')&&st.query)q.set('q',st.query);
    // Capture the actual dates shown in the applied range, including preset ranges.
    if(q.get('mode')==='cumulative'||q.get('metric')==='cumulative'){
      const range=$('.tc-dates');
      if(range){
        q.set('from',range.elements.from.value);
        q.set('to',range.elements.to.value);
        q.delete('period');
      }
    }
    if(view==='prices'){
      const {id,metric,lane,tier}=modelHistory.current();
      q.set('model',id);q.set('metric',metric);q.set('lane',lane);q.set('tier',tier);
    }
    return '#'+view+(q.size?'?'+q:'');
  }
  function intent(title,url){
    const q=new URLSearchParams({text:title+' · ModelLog\n'+modelCards.handle,url});
    return 'https://x.com/intent/tweet?'+q;
  }
  async function publish(hash,page){
    const response=await fetch('/api/share',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({hash,page}),signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw Error('暂时无法生成公开图文链接，请下载图片或稍后重试。');
    const {url}=await response.json();
    const prefix=website+'/share/';
    if(!url?.startsWith(prefix)||!/^[0-9a-f]{32}$/.test(url.slice(prefix.length)))throw Error('图文链接生成失败。');
    return url;
  }
  async function open(){
    if(document.querySelector('.tc-dates input[type=date]:invalid')||
      $$('.tc-dates input').some(i=>i.value!==i.defaultValue))return notify('请先应用有效的日期范围');
    if($('#fee-panel:not([hidden])')&&!apiCost.usage)return notify('请先修正调用用量');
    const hash=route(),start=st.view==='ranking'?modelRanking.offset:0;
    const online=!snapshot&&(location.origin===website||['localhost','127.0.0.1'].includes(location.hostname));
    const query=new URLSearchParams(hash.split('?')[1]);
    show('<div class="share-dialog"><div class="drawer-head"><h2 id="dialogtitle">分享图片</h2>'+closeBtn+'</div>'+
      '<div class="share-preview" aria-busy="true">正在生成分享图…</div><div class="share-pages"></div>'+
      '<div class="share-tools" hidden><button data-export="x" class="share-x"><svg aria-hidden="true"><use href="#i-social-x"/></svg>分享到 X</button>'+
      '<button class="category" data-export="download">下载 PNG</button><button class="category" data-export="image">复制图片</button>'+
      '<button class="category" data-export="link">'+(online?'复制图文链接':'复制页面链接')+'</button>'+
      '<button class="category" data-export="native" hidden>系统分享</button></div>'+
      '<p class="share-status" role="status"></p><p class="share-help"></p></div>');
    const dialog=$('.share-dialog'),preview=dialog.querySelector('.share-preview'),tools=dialog.querySelector('.share-tools');
    const status=msg=>{dialog.querySelector('.share-status').textContent=msg;};
    let report;
    try{
      [report]=await Promise.all([modelCards.build(hash),document.fonts.ready]);
      if(!dialog.isConnected)return;
    }catch(e){
      preview.textContent=e.message;preview.removeAttribute('aria-busy');return;
    }
    const help=dialog.querySelector('.share-help');
    const shared=['当前选择',query.has('in')&&'用量',query.has('q')&&'搜索词'].filter(Boolean);
    help.textContent='扫码直接打开交互页面，二维码包含'+shared.join('、')+'。'+(online?
      '分享到 X 或复制图文链接时会生成 90 天有效的公开预览。请在 X 确认发布。':
      '离线版可下载或复制图片。分享到 X 时会附上在线页面链接，可在发帖窗口粘贴图片。');
    const canvas=document.createElement('canvas'),pages=dialog.querySelector('.share-pages');
    let page=Math.min(report.pages-1,Math.floor(start/report.size)),file,url,busy=false,shortKey='';
    const native=dialog.querySelector('[data-export=native]');
    const setBusy=on=>{
      busy=on;
      for(const b of dialog.querySelectorAll('[data-export],[data-turn]'))b.disabled=on||b.dataset.turn==='-1'&&page===0||b.dataset.turn==='1'&&page===report.pages-1;
    };
    async function paint(){
      status('');setBusy(true);file=null;
      try{
        modelCards.draw(canvas,report,page,shortKey);
        canvas.setAttribute('aria-label',report.title+' · 第 '+(page+1)+' 张');
        preview.replaceChildren(canvas);preview.removeAttribute('aria-busy');
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!blob)throw Error('图片生成失败，请重试。');
        file=new File([blob],'ModelLog-'+report.title.replace(/[^a-z0-9一-龥.-]/gi,'-')+'-'+(page+1)+'.png',{type:'image/png'});
        native.hidden=!navigator.canShare?.({files:[file]});
        pages.innerHTML='<span>'+esc(report.title)+' · 1600 × 800</span>'+(report.pages>1?
          '<button data-turn="-1" aria-label="上一张">'+icon('arrow-left')+'</button><b>'+(page+1)+' / '+report.pages+'</b>'+
          '<button data-turn="1" aria-label="下一张">'+icon('arrow-right')+'</button>':'');
        tools.hidden=false;
      }catch(e){
        preview.removeAttribute('aria-busy');preview.textContent=e.message;
        tools.hidden=true;
      }
      finally{setBusy(false);}
    }
    function download(){
      const a=document.createElement('a'),href=URL.createObjectURL(file);
      a.href=href;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(href),60000);
    }
    dialog.addEventListener('click',async e=>{
      const b=e.target.closest('button');
      if(!b||busy||!file)return;
      if(b.dataset.turn){
        const next=page+Number(b.dataset.turn),target=modelCards.route(report,next);
        url=null;
        if(shortKey&&target!==modelCards.route(report,page)){
          setBusy(true);status('正在更新短链接…');
          try{
            url=await publish(target,next);shortKey=url.slice(-32);
          }catch(e){status(e.message);return;}
          finally{setBusy(false);}
        }
        page=next;await paint();return;
      }
      const action=b.dataset.export;
      if(!action)return;
      let popup;
      setBusy(true);status('');
      try{
        if(action==='download'){download();status('已请求下载 PNG 图片。');return;}
        if(action==='native'){await navigator.share({files:[file],title:report.title});return;}
        if(action==='image'){
          await navigator.clipboard.write([new ClipboardItem({'image/png':file})]);
          status('图片已复制，可以直接粘贴到帖子中。');return;
        }
        if(action==='x'){
          popup=window.open('about:blank','_blank');
          if(popup){popup.opener=null;popup.document.body.textContent='正在准备 ModelLog 分享图片…';}
        }
        if(!url){
          if(online)status('正在生成公开图文链接…');
          const target=modelCards.route(report,page);
          url=online?await publish(target,page):website+'/'+target;
        }
        if(action==='link'){
          await navigator.clipboard.writeText(url);status('链接已复制。');
        }else{
          const href=intent(report.title,url);
          if(popup&&!popup.closed){
            popup.location.replace(href);popup=null;status('已打开 X，请在发帖窗口确认发布。');
          }else{
            status('浏览器阻止了新窗口。');
            const a=document.createElement('a');
            a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='继续前往 X';
            dialog.querySelector('.share-status').append(a);
          }
        }
      }catch(e){
        popup?.close();
        if(e.name==='AbortError')return;
        if(action==='image'){download();status('当前浏览器无法复制图片，已改为下载 PNG。');}
        else if(action==='link'&&url)status('请手动复制链接 '+url);
        else status(e.name==='TimeoutError'?'生成链接超时，请重试。':e.message||'分享失败，请下载图片后重试。');
      }finally{setBusy(false);}
    });
    if(online&&modelCards.needsLink(report)){
      preview.removeAttribute('aria-busy');
      preview.innerHTML='<button type="button" class="primary">生成短链接二维码</button>';
      help.textContent='所选参数较多。点击后会将'+shared.join('、')+'和预览图保存到本站，扫码链接有效期为 90 天。';
      const make=preview.querySelector('button');
      make.onclick=async()=>{
        make.disabled=true;status('正在生成短链接…');
        try{
          url=await publish(modelCards.route(report,page),page);
          shortKey=url.slice(-32);
          await paint();
        }catch(e){make.disabled=false;status(e.message);}
      };
    }else await paint();
  }
  return {button,open,intent,route};
})();
