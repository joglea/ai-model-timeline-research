'use strict';

// Data-only view of the current page. The browser and the public card renderer
// both run these same selectors against a catalog; neither accepts image uploads.
const modelCards=(()=>{
  const site='https://modellog.xai-router.com',handle='@xxxiT_Tixxx';
  const colors=['#315ef4','#008a75','#dd7316','#9053d9','#d2435d'];
  const date=s=>s?.replaceAll('-','.')||'—';
  const pct=n=>n==null?'—':(n<0?'−':'')+(Math.abs(n)>0&&Math.abs(n)<.01?'<0.01':Number(Math.abs(n).toFixed(2)))+'%';
  const money=(n,code,field='daily')=>(n<0?'−':'')+apiCost.formatAmount(Math.abs(n),code,field);
  const unit=rate=>rate.code.endsWith('-fee')?'':modelPrices.unit(rate);
  const price=r=>r?modelPrices.amount(r):'—';
  const currency=()=>priceCurrencies[modelPrices.currency()]||'原币';
  const periods=modelHistory.periods;
  const announced=p=>!!p.rev.kind&&!['directory','capture'].includes(p.rev.kind);
  function usage(){
    const u=apiCost.usage;
    if(!u)throw Error('请先修正调用用量');
    const fmt=n=>n.toLocaleString('en-US');
    return '输入 '+fmt(u.input)+' / 输出 '+fmt(u.output)+' tokens  ·  缓存命中 '+u.hitRate+'%  ·  每天 '+fmt(u.calls)+' 次';
  }
  function comparison(models,q){
    const [key,dir]=String(q.get('order')||'').split(':');
    if(['cost','daily','monthly','input','output','service'].includes(key)&&['1','-1'].includes(dir)){
      models.sort((a,b)=>costPeriods[key]?compareCost(modelPrices.cost(a),modelPrices.cost(b),Number(dir),key):
        compareRate(modelPrices.rates(a)[key],modelPrices.rates(b)[key],Number(dir)));
    }
    const cycle=Object.hasOwn(costPeriods,key)?key:'cost',part=costField[cycle];
    const labels=['发布日期','上下文窗口','最大输出','输入 → 输出','输入 / 输出价',costPeriods[cycle],'开放情况'];
    const items=models.map(m=>{
      const rates=modelPrices.rates(m),fee=modelPrices.cost(m);
      const tokens=r=>r?.code.endsWith('-token')?price(r):'—';
      const field=k=>m.spec?.[k]||m[k]||'—';
      const spec=k=>String(field(k)).replace(/^\d{4,}$/,n=>Number(n).toLocaleString('en-US'));
      const pair=tokens(rates.input)+' / '+tokens(rates.output);
      return {name:m.name,vendor:m.vendor.name,values:[date(m.primary.date),spec('context_len'),spec('max_output'),
        field('input_types')+' → '+field('output_types'),
        pair==='— / —'&&rates.service?price(rates.service)+' / '+unit(rates.service):pair,
        fee.reason?'—':money(fee[part],fee.code,part),
        isOpen(m)?'开放权重':field('openness')]};
    });
    return {kind:'matrix',title:'模型参数对比',sub:currency()+'  ·  文本单价按每百万 tokens  ·  '+usage(),items,labels,size:4,
      note:costPeriods[cycle]+'按所选用量估算  ·  缺缓存价时按普通价  ·  — 表示暂无可比数据'};
  }
  function single(data,q){
    const row=data.catalog.find(r=>r.m.id===q.get('model'));
    const metric=Object.hasOwn(historyMetrics,q.get('metric'))?q.get('metric'):'input';
    const from=periodStart(Object.hasOwn(periods,q.get('period'))?q.get('period'):'all',data.latestDay);
    const picked=row&&chooseSeries(row,metric,q.get('source')||'all',from,q.get('lane'))?.pick;
    const stats=picked&&historyRange(picked.days,metric,from,Number(q.get('tier')||0));
    if(!stats?.points.length)throw Error('当前档位没有可分享的报价');
    const samples=stats.points.map(p=>({day:p.day,value:p.rate.amount,step:announced(p)}));
    return {kind:'chart',title:row.m.name+' · '+historyMetrics[metric]+'走势',size:1,
      sub:row.m.vendor.name+'  ·  '+picked.label+'  ·  每'+unit(stats.rate)+'  ·  '+samples.length+' 条记录',
      note:(stats.events.length?'最近变价记录  '+date(stats.events.at(-1).day)+'  ·  ':'')+'同档历史报价  ·  非连续采样用虚线连接',code:stats.rate.code,
      items:[{name:row.m.name,lines:[{samples}],values:[['首次记录',price(stats.points[0].rate)],['末次记录',price(stats.rate)],['变动',pct(stats.pct)]]}]};
  }
  function trends(models,data){
    const {active,state:s,from,to,interval,selected}=priceTrends.selection(models,data);
    const cumulative=s.mode==='cumulative',mixed=cumulative&&s.by==='all';
    const ratio=s.mode==='drop'||cumulative&&s.by==='ratio';
    const pointValue=p=>s.mode==='savings'?p.savings[s.cycle]:s.mode==='drop'?p.drop:p.price.amount;
    const period=costPeriods[s.cycle];
    const title=cumulative?(mixed?'区间累计对比':cumulativeMetrics[s.by]):
      (s.fees?(s.mode==='savings'?period.slice(0,2)+'节省金额':period):historyMetrics[s.metric])+(s.mode==='drop'?'累计降幅':'走势');
    const items=active.map(r=>{
      const {points,last}=r.range,code=last.price.code;
      const lines=cumulative?(mixed?['spent','amount','ratio']:[s.by]).map(key=>({key,samples:cumulativeCurve(points,key)})):
        [{samples:points.map(p=>({day:p.day,value:pointValue(p),step:!!interval||announced(p)}))}];
      const lastValue=ratio?pct(last.drop):s.fees?money(pointValue(last),code,costField[s.cycle]):price(last.price);
      const values=cumulative?[['总费用',money(last.totals.spent,code)],['节省',money(last.totals.saved,code)],
        ['比例',pct(cumulativeValue(last.totals,'ratio'))]]:[['期末',lastValue]];
      return {name:r.m.name,color:r.color,lines,values,detail:cumulative?last.totals.days+' 天':r.pick.label};
    });
    const code=active[0]?.range.last.price.code;
    return {kind:'chart',title,ratio,mixed,by:s.by,items,code,size:mixed?3:4,from:interval?from:null,to:interval?to:null,
      sub:(s.fees?currency()+'  ·  '+usage():(ratio?'同档基准':(listUnits[selected]||''))+'  ·  '+modelHistory.sources[s.source]),
      note:mixed?'实线  节省金额  ·  虚线  总费用  ·  点线  节省比例（右轴）':
        cumulative?'首发价为基准  ·  按历史价格逐日估算':s.mode==='savings'?'同档首发费用减去当日费用':
        s.fees?'按历史价格及所选用量估算':'同档报价  ·  非连续采样用虚线连接'};
  }
  function ranking(data,q){
    const view=modelRanking.selection(data,q.get('q')||'');
    const {state:s,dates,order,cumulative,entries,fees,latestDay}=view;
    const saving=s.metric==='savings',metric=saving?savingColumns[order]:cumulative?cumulativeColumns[order]:
      (fees?costPeriods[s.cycle]:historyMetrics[s.metric])+'降幅';
    const title=metric+'排行';
    const labels=cumulative?['计入天数','总费用','节省金额','节省比例']:['基准','最近',saving?'费用降幅':'降幅'];
    if(saving)labels.push(savingColumns[s.cycle]);
    const items=entries.map(({m,selected:w,place})=>{
      const t=w.last.totals,code=w.last.price.code,fee=costField[s.cycle];
      const amount=p=>fees?money(modelPrices.price({amount:p.rate.cost[fee],code:p.rate.code}).amount,p.price.code,fee):price(p.price);
      const values=cumulative?[t.days+' 天',money(t.spent,code),money(t.saved,code),pct(cumulativeValue(t,'ratio'))]:
        [amount(w.first),amount(w.last),pct(w.drop)];
      if(saving)values.push(money(w.savings[s.cycle],w.savings.code,fee));
      return {name:m.name,vendor:m.vendor.name+(fees?'':' · 每'+unit(w.last.price)),place,values};
    });
    const vendor=db.vendors.find(v=>String(v.id)===s.vendor)?.name;
    const span=cumulative?date(dates.from)+' – '+date(dates.to):rankingPeriods[s.period]+'  ·  截至 '+date(latestDay);
    const detail=[vendor,s.category,s.full&&cumulative?'完整区间':'',q.get('q')?'已按关键词筛选':'',modelHistory.sources[s.source],
      s.sort==='asc'?'从低到高':'从高到低'].filter(Boolean).join('  ·  ');
    return {kind:'rank',title,items,labels,size:5,span,sub:currency()+'  ·  '+(fees?usage():detail),
      highlight:cumulative?({spent:1,amount:2,ratio:3})[order]:saving&&order!=='drop'?3:2,
      note:fees?detail+'  ·  按历史报价估算':'每个模型取一个可比报价档位'};
  }
  async function build(hash){
    const [view,params]=hash.slice(1).split('?'),q=new URLSearchParams(params);
    const models=[...new Set((q.get('ids')||'').split(','))].map(id=>db.models.find(m=>m.id===id)).filter(Boolean);
    const report=view==='ranking'?ranking(await modelHistory.dataset(),q):view==='prices'?single(await modelHistory.dataset(),q):
      q.has('chart')?trends(models,await modelHistory.dataset()):comparison(models,q);
    if(!report.items.length)throw Error('当前没有可分享的数据，请检查筛选条件、用量和图例');
    report.pages=Math.ceil(report.items.length/report.size);
    report.checked=db.checked;
    report.hash=hash;
    return report;
  }
  function route(report,page){
    if(report.kind!=='rank')return report.hash;
    const q=new URLSearchParams(report.hash.split('?')[1]);
    // One image has five entries, one interactive leaderboard page has fifteen.
    const target=modelRanking.pageForOffset(report.size*page);
    if(target>1)q.set('page',target);
    else q.delete('page');
    return '#ranking'+(q.size?'?'+q:'');
  }
  // Large selections can make the QR modules too small for a shared screenshot.
  const needsLink=report=>report.hash.length>480;
  function drawCode(c,url){
    // Use the same first-party URL for browser downloads and public previews.
    // Hash parameters are URL-encoded ASCII, including non-Latin search terms.
    if(url.length>1250)throw Error('参数太长，请在在线版生成短链接二维码。');
    const code=qrcode(0,url.length>213?'L':'M');
    code.addData(url,'Byte');
    code.make();
    const size=code.getModuleCount();
    const step=Math.floor(260/(size+8));
    if(step<2)throw Error('二维码内容过长，请减少模型数量或缩短搜索词。');
    const left=1422-Math.floor(size*step/2),top=136-Math.floor(size*step/2);
    c.fillStyle='#fff';
    c.beginPath();c.roundRect(1292,6,260,260,15);c.fill();
    c.fillStyle='#09182e';
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      if(code.isDark(y,x))c.fillRect(left+x*step,top+y*step,step,step);
    }
  }
  function draw(canvas,report,page=0,shortKey=''){
    if(!Number.isInteger(page)||page<0||page>=report.pages)throw Error('无效的图片页码');
    const {kind,title,sub,items,labels,size,pages}=report;
    const rows=items.slice(page*size,(page+1)*size);
    canvas.width=1600;canvas.height=800;
    const c=canvas.getContext('2d');
    const ink='#112444',muted='#506584',blue='#2757e9',green='#008567',pale='#eef4ff',line='#dce5f3';
    const font='"Inter","Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';
    function text(s,x,y,max,px=24,bold=false,color=ink,align='left'){
      let t=String(s??'—').replace(/[\r\n]+/g,' ');
      const style=()=>{c.font=(bold?'bold ':'')+px+'px '+font;};
      style();
      while(px>19&&c.measureText(t).width>max){px--;style();}
      if(c.measureText(t).width>max){
        while(t.length&&c.measureText(t+'…').width>max)t=t.slice(0,-1);
        t+='…';
      }
      c.fillStyle=color;c.textBaseline='middle';c.textAlign=align;c.fillText(t,x,y);
    }
    function box(x,y,w,h,color,r=0){
      c.fillStyle=color;
      if(!r){c.fillRect(x,y,w,h);return;}
      c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
    }
    function stroke(x,y,xx,yy,color=line,width=2,dash=[]){
      c.beginPath();c.moveTo(x,y);c.lineTo(xx,yy);c.strokeStyle=color;c.lineWidth=width;c.setLineDash(dash);c.stroke();c.setLineDash([]);
    }
    function dot(x,y,r,color){c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();}
    const bg=c.createLinearGradient(0,0,1530,800);
    bg.addColorStop(0,'#f6f9ff');bg.addColorStop(1,'#e7efff');box(0,0,1600,800,bg);
    for(let j=0;j<9;j++)for(let x=750;x<1285;x+=12){
      const t=(x-750)/535;
      dot(x,140+Math.sin(t*6+j*.14)*(12+24*t)+j*6,1.2+1.2*t,'rgba(69,113,224,'+(.05+.17*t)+')');
    }
    c.save();c.translate(0,10);
    for(let n=2;n>=0;n--){
      const y=34+10*n;c.fillStyle=['#497bff','#2e5cee','#1f41b6'][n];
      c.beginPath();c.moveTo(60,y+10);c.lineTo(81,y);c.lineTo(102,y+10);c.lineTo(81,y+20);c.closePath();c.fill();
    }
    text('ModelLog',115,54,200,33,true);
    stroke(303,42,303,67,'#bbcbe2');
    text({matrix:'模型对比',chart:'历史走势',rank:'降价排行'}[kind],326,55,200,23,true,blue);
    text('数据更新  '+date(report.checked)+(pages>1?'     ·     第 '+(page+1)+' / '+pages+' 张':''),1048,54,540,22,false,muted,'right');
    text('扫码查看详情',1258,54,180,24,true,blue,'right');
    text(title,60,135,report.span?690:1198,50,true);
    if(report.span)text(report.span,1258,135,490,25,true,muted,'right');
    text(sub,63,209,1195,24,false,muted);
    c.restore();
    const target=/^[0-9a-f]{32}$/.test(shortKey)?'share/'+shortKey+'?open=1':route(report,page);
    drawCode(c,site+'/'+target);
    c.save();c.translate(0,52);
    box(47,221,1506,470,'#dbe5f5',25);box(49,223,1502,466,'#ffffff',23);
    if(kind==='matrix'){
      const w=1234/rows.length;
      labels.forEach((label,i)=>{
        if(i%2===0)box(62,318+i*51,1476,51,'#f5f8fe',8);
        text(label,84,343+i*51,205,23,false,muted);
      });
      rows.forEach((row,i)=>{
        const mid=296+w*(i+.5);
        text(row.name,mid,262,w-25,28,true,colors[i],'center');
        text(row.vendor,mid,296,w-18,20,false,muted,'center');
        row.values.forEach((s,j)=>text(s,mid,343+j*51,w-16,24,j===5,j===5?blue:ink,'center'));
      });
    }else if(kind==='rank'){
      const w=900/labels.length,x=i=>1515-(labels.length-1-i)*w;
      box(x(report.highlight)-w+14,239,w+3,431,pale,12);
      text('排名',86,268,86,21,true,muted);text('模型 / 厂商',203,268,385,22,true,muted);
      labels.forEach((label,i)=>text(label,x(i),268,w-18,22,true,i===report.highlight?blue:muted,'right'));
      rows.forEach((row,i)=>{
        const y=334+i*75;
        stroke(76,y-38,1526,y-38);
        const winner=row.place&&row.place<=3;
        box(89,y-23,48,46,winner?blue:'#eff3fa',12);
        text(row.place??'—',113,y,45,23,true,winner?'#fff':muted,'center');
        text(row.name,202,y-12,387,25,true);text(row.vendor,202,y+17,387,19,false,muted);
        row.values.forEach((v,j)=>text(v,x(j),y,w-18,25,j===report.highlight,j===report.highlight?blue:ink,'right'));
      });
    }else{
      const all=rows.flatMap(r=>r.lines),samples=all.flatMap(l=>l.samples);
      const ts=samples.map(s=>Date.parse(s.day));
      const begin=report.from?Date.parse(report.from):Math.min(...ts),end=report.to?Date.parse(report.to):Math.max(...ts);
      const numbers=ls=>ls.flatMap(l=>l.samples.map(p=>p.value));
      const [axis,secondary]=report.mixed?cumulativeAxes(numbers(all.filter(l=>l.key!=='ratio')),numbers(all.filter(l=>l.key==='ratio'))):
        [trendScale(numbers(all))];
      const symbol=report.ratio?'':report.code.startsWith('USD-')?'$':'¥';
      const ticks=axis.ticks.map(n=>symbol+n.toLocaleString('en-US',{maximumSignificantDigits:5})+(report.ratio?'%':''));
      const left=88+Math.min(175,Math.max(...ticks.map(t=>t.length))*13),right=report.mixed?1022:1100,top=265,bottom=609;
      const x=day=>begin===end?(left+right)/2:left+(Date.parse(day)-begin)*(right-left)/(end-begin);
      const y=(n,a=axis)=>bottom-(bottom-top)*(n-a.min)/(a.max-a.min);
      axis.ticks.forEach((n,i)=>{
        const py=y(n);
        stroke(left,py,right,py,n===0?'#b4c5dd':line,1.7,n===0?[]:[5,7]);
        text(ticks[i],left-15,py,left-78,20,false,muted,'right');
        if(secondary)text(secondary.ticks[i]+'%',right+13,py,94,20,false,muted);
      });
      const days=(end-begin)/dayMs,steps=days>4&&days<8?2:Math.min(4,days);
      for(let i=0;i<=steps;i++){
        const d=calendarDay(begin+Math.round(days*i/(steps||1))*dayMs);
        text(date(d),x(d),650,142,20,false,muted,!steps?'center':!i?'left':i===steps?'right':'center');
      }
      stroke(1142,249,1142,660);
      rows.forEach((r,i)=>{
        const color=r.color||colors[i];
        r.lines.forEach(({key,samples:pts})=>{
          if(!pts.length)return;
          const scale=secondary&&key==='ratio'?secondary:axis;
          const dash=report.mixed?(key==='ratio'?[1,8]:key==='spent'?[12,9]:[]):[];
          c.lineJoin='round';c.lineCap='round';c.lineWidth=4.2;c.strokeStyle=color;c.setLineDash(dash);
          c.beginPath();
          pts.forEach((p,k)=>{
            const xx=x(p.day),yy=y(p.value,scale),prev=pts[k-1];
            if(!prev)c.moveTo(xx,yy);
            else if(key)c.lineTo(xx,yy);
            else if(p.step||Date.parse(p.day)-Date.parse(prev.day)===dayMs){
              c.lineTo(xx,y(prev.value));c.lineTo(xx,yy);
            }else{
              c.stroke();stroke(x(prev.day),y(prev.value),xx,yy,color,3,[7,7]);c.beginPath();c.moveTo(xx,yy);
            }
          });
          c.stroke();c.setLineDash([]);
          pts.forEach((p,k)=>{
            if(k===0||k===pts.length-1||p.marker||!key&&pts.length<=14)dot(x(p.day),y(p.value,scale),k===pts.length-1?7:4.5,color);
          });
        });
        const block=408/rows.length,cy=252+block*(i+.5);
        const tall=rows.length<=3&&r.values.length===3;
        const head=cy-(tall?47:rows.length===4?28:24);
        dot(1176,head,7,color);text(r.name,1195,head,330,24,true,color);
        if(tall){
          r.values.forEach(([k,v],j)=>{
            const yy=head+32+j*28;
            text(k+(j===0&&r.detail?' · '+r.detail:''),1170,yy,158,20,false,muted);
            text(v,1520,yy,182,21,true,ink,'right');
          });
        }else{
          const current=r.values.find(([k])=>k===({amount:'节省',ratio:'比例',spent:'总费用'})[report.by])||r.values[0];
          text(r.detail||current[0],1170,head+40,165,19,false,muted);
          text(current[1],1520,head+40,187,25,true,ink,'right');
        }
        if(i)stroke(1170,cy-block/2,1520,cy-block/2);
      });
    }
    c.restore();
    text('modellog.xai-router.com',61,771,344,24,true,blue);
    text(report.note,842,771,854,20,false,muted,'center');
    text('𝕏  '+handle,1537,771,248,24,true,ink,'right');
    return canvas;
  }
  return {build,draw,site,handle,route,needsLink};
})();
