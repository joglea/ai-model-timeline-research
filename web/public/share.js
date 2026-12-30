'use strict';

const modelShare=(()=>{
  const glyph='<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V3m-5 5 5-5 5 5M5 12H3v8h18v-8h-2"/></svg>';
  const button=(small=false)=>'<button type="button" data-share class="category share-open" title="生成分享图片和永久短链接，所选配置将公开保存" aria-label="分享图片">'+glyph+(small?'':'<span>分享图片</span>')+'</button>';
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
  function selection(){
    if(document.querySelector('.tc-dates input[type=date]:invalid')||
      $$('.tc-dates input').some(i=>i.value!==i.defaultValue))throw Error('请先应用有效的日期范围');
    if($('#fee-panel:not([hidden])')&&!apiCost.usage)throw Error('请先修正调用用量');
    return route();
  }
  async function publish(hash,page){
    const response=await fetch('/api/share',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({hash,page}),signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw Error(response.status===400?'当前条件没有可分享的数据，请检查筛选、日期和用量。':
      response.status===429?'暂时无法生成新分享，请稍后再试。':'永久短链接生成失败，请重试。');
    const {url}=await response.json();
    if(typeof url!=='string'||url!==modelCards.shortUrl(url.slice(-16)))throw Error('永久短链接无效。');
    return url;
  }
  const failure=e=>e.name==='TimeoutError'?'生成分享超时，请重试。':
    e.name==='TypeError'?'暂时无法连接分享服务，请检查网络后重试。':e.message;
  async function copy(){
    let url;
    try{
      const hash=selection();
      notify('正在生成永久短链接…');
      url=await publish(hash,0);
      await navigator.clipboard.writeText(url);
      notify('永久短链接已复制');
    }catch(e){
      if(!url)return notify(failure(e));
      show('<div class="drawer-head"><h2 id="dialogtitle">复制永久短链接</h2>'+closeBtn+'</div>'+
        '<input class="mc-fallback" aria-label="永久短链接" readonly value="'+esc(url)+'">');
      $('.mc-fallback').select();
    }
  }
  async function open(){
    let hash;
    try{hash=selection();}catch(e){return notify(e.message);}
    const heading='<div class="drawer-head"><h2 id="dialogtitle">分享图片</h2>'+closeBtn+'</div>';
    if(snapshot||!(location.origin===website||['localhost','127.0.0.1'].includes(location.hostname))){
      show('<div class="share-dialog">'+heading+'<p>永久短链接和二维码需要联网生成。打开官网后会恢复当前选择，再点「分享图片」即可保存。</p>'+
        '<a class="primary share-continue" rel="noopener noreferrer" target="_blank" href="'+esc(website+'/'+hash)+'">在官网继续分享</a></div>');
      return;
    }
    const start=st.view==='ranking'?modelRanking.offset:0;
    const q=new URLSearchParams(hash.split('?')[1]);
    const shared=['所选模型和筛选条件',q.has('in')&&'用量',q.has('q')&&'搜索词'].filter(Boolean);
    show('<div class="share-dialog">'+heading+
      '<div class="share-preview" aria-busy="true">正在生成分享图片和永久短链接…</div><div class="share-pages"></div>'+
      '<div class="share-address" hidden><a target="_blank" rel="noopener noreferrer"></a><button class="category" data-export="link">复制短链接</button></div>'+
      '<div class="share-tools" hidden><button data-export="x" class="share-x"><svg aria-hidden="true"><use href="#i-social-x"/></svg>分享到 X</button>'+
      '<button class="category" data-export="download">下载 PNG</button><button class="category" data-export="image">复制图片</button>'+
      '<button class="category" data-export="native" hidden>系统分享</button></div>'+
      '<p class="share-status" role="status"></p><p class="share-help">'+shared.join('、')+
      '及图片将永久保存在本站。任何拿到链接或二维码的人都可以查看。扫码打开最新数据，图片保留分享时的内容。</p></div>');
    const dialog=$('.share-dialog'),preview=dialog.querySelector('.share-preview'),tools=dialog.querySelector('.share-tools');
    const pages=dialog.querySelector('.share-pages'),address=dialog.querySelector('.share-address'),link=address.querySelector('a');
    const status=msg=>{dialog.querySelector('.share-status').textContent=msg;};
    const native=dialog.querySelector('[data-export=native]');
    let report,page=0,file,url,busy=false;
    const setBusy=on=>{
      busy=on;
      for(const b of dialog.querySelectorAll('[data-export],[data-turn]'))b.disabled=on||b.dataset.turn==='-1'&&page===0||b.dataset.turn==='1'&&page===report.pages-1;
    };
    async function paint(next){
      setBusy(true);
      status(file?'正在生成分享图…':'');
      preview.setAttribute('aria-busy','true');
      try{
        if(!report)report=await modelCards.build(hash);
        if(!dialog.isConnected)return;
        const index=next??Math.min(report.pages-1,Math.floor(start/report.size));
        const saved=await publish(modelCards.route(report,index),index);
        if(!dialog.isConnected)return;
        // Use the stored image for every export so the pixels and QR always match the link.
        const imagePath=saved.slice(website.length)+'.png';
        const result=await fetch(imagePath,{signal:AbortSignal.timeout(30000)});
        if(!result.ok||result.headers.get('content-type')!=='image/png')throw Error('分享图加载失败，请重试。');
        const blob=await result.blob();
        const img=new Image();
        img.alt=report.title+' · 第 '+(index+1)+' 张';
        img.src=URL.createObjectURL(blob);
        try{await img.decode();}finally{URL.revokeObjectURL(img.src);}
        if(!dialog.isConnected)return;
        page=index;url=saved;
        file=new File([blob],'ModelLog-'+report.title.replace(/[^a-z0-9一-龥.-]/gi,'-')+'-'+(page+1)+'.png',{type:'image/png'});
        preview.replaceChildren(img);
        link.href=url;link.textContent=url;
        address.hidden=tools.hidden=false;
        native.hidden=!navigator.canShare?.({files:[file]});
        pages.innerHTML='<span>'+esc(report.title)+' · 1600 × 800</span><button class="sr-jump" data-nav="shares">分享记录</button>'+(report.pages>1?
          '<button data-turn="-1" aria-label="上一张">'+icon('arrow-left')+'</button><b>'+(page+1)+' / '+report.pages+'</b>'+
          '<button data-turn="1" aria-label="下一张">'+icon('arrow-right')+'</button>':'');
        status('');
      }catch(e){
        if(!file)preview.innerHTML='<button type="button" class="category" data-retry>重新生成</button>';
        status(failure(e));
      }finally{preview.removeAttribute('aria-busy');setBusy(false);}
    }
    function download(){
      const a=document.createElement('a'),href=URL.createObjectURL(file);
      a.href=href;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(href),60000);
    }
    dialog.addEventListener('click',async e=>{
      const b=e.target.closest('button');
      if(!b||busy)return;
      if(b.hasAttribute('data-retry'))return paint();
      if(!file)return;
      if(b.dataset.turn)return paint(page+Number(b.dataset.turn));
      const action=b.dataset.export;
      if(!action)return;
      setBusy(true);status('');
      try{
        if(action==='download'){download();status('已请求下载 PNG 图片。');}
        if(action==='native')await navigator.share({files:[file],title:report.title});
        if(action==='image'){
          await navigator.clipboard.write([new ClipboardItem({'image/png':file})]);
          status('图片已复制，可以直接粘贴到帖子中。');
        }
        if(action==='link'){
          await navigator.clipboard.writeText(url);status('永久短链接已复制。');
        }
        if(action==='x'){
          const href=intent(report.title,url);
          const popup=window.open('about:blank','_blank');
          if(popup){
            popup.opener=null;popup.location.replace(href);status('已打开 X，请在发帖窗口确认发布。');
          }else{
            status('浏览器阻止了新窗口。');
            const a=document.createElement('a');
            a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='继续前往 X';
            dialog.querySelector('.share-status').append(a);
          }
        }
      }catch(e){
        if(e.name==='AbortError')return;
        if(action==='image'){download();status('当前浏览器无法复制图片，已改为下载 PNG。');}
        else if(action==='link')status('请手动复制链接 '+url);
        else status('分享失败，请下载图片后重试。');
      }finally{setBusy(false);}
    });
    await paint();
  }
  return {button,open,intent,route,copy};
})();
