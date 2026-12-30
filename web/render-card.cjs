'use strict';

// The request contains a view and page number only. All names, labels, prices and
// points originate from the server's public snapshot, never from a posted bitmap.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const {createCanvas}=require('@napi-rs/canvas');
const modules=['catalog','prices','cost','list','history','trends','ranking','qrcode','share-card'];
const source=modules.map(name=>fs.readFileSync(path.join(__dirname,'public',name+'.js'),'utf8')).join('\n');

async function render(snapshot,hash,page,owner='local'){
  const api=vm.runInNewContext(source+
    '\nprepareModels(db);({modelCards,modelPrices,modelRanking,priceTrends,apiCost})',
    {snapshot,db:snapshot,URLSearchParams,$:()=>null});
  const [view,query]=hash.slice(1).split('?'),q=new URLSearchParams(query);
  api.modelPrices.configure(snapshot.exchange,q.get('currency'));
  if(view==='ranking')api.modelRanking.route(q);
  if(view==='models'&&q.has('chart'))api.priceTrends.restore(q);
  if(q.has('in')&&q.has('out'))api.apiCost.restore({input:q.get('in'),output:q.get('out'),calls:q.get('calls'),hitRate:q.get('hit')});
  const report=await api.modelCards.build(hash);
  const route=api.modelCards.route(report,page);
  // Version 2 adds QR attribution and keeps identical selections independent per owner.
  // Keep the short code independent of PNG encoding, platform fonts and render time.
  report.hash=route;
  const shortKey=createHash('sha256').update(JSON.stringify([2,owner,page,report])).digest('base64url').slice(0,16);
  const canvas=api.modelCards.draw(createCanvas(1600,800),report,page,shortKey);
  return {title:report.title,description:report.sub,shortKey,route,png:canvas.toBuffer('image/png')};
}
module.exports={render};
if(require.main===module){
  const {snapshot,hash,page,owner}=JSON.parse(fs.readFileSync(0,'utf8'));
  render(snapshot,hash,page,owner).then(({title,description,shortKey,route,png})=>{
    process.stdout.write(JSON.stringify({title,description,shortKey,route})+'\n');
    process.stdout.write(png);
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
