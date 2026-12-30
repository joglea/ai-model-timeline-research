'use strict';
const badge = {语言:'lang',多模态:'multi',图像:'image',视频:'video',音频:'audio'};
function isOpen(m){
 return m.spec?.openness==='开放权重'||m.events.some(e=>e.kind==='开放权重');
}
function prepareModels(db){
  const byVendor=Object.fromEntries(db.vendors.map(v=>[v.id,v]));
  for(const m of db.models){
    m.primary=m.events.find(e=>e.is_primary);
    m.vendor=byVendor[m.vendor_id];
    m.search=[m.name,m.api_id,m.vendor.name,m.vendor.aliases,m.category,m.spec?.license,m.spec?.input_types,m.spec?.output_types,isOpen(m)?'开放权重':'',m.name.replace(/Claude (Opus|Sonnet|Haiku) ([0-9.]+)/,'Claude $2 $1')].join(' ').toLowerCase().replace(/[\s._-]/g,'');
  }
  return byVendor;
}
