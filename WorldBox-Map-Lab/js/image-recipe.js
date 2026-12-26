'use strict';
// 只保存可重建匯入畫面的參數。檔案與解碼後的影像都不寫入世界設定。
MapLab.imageRecipe=(()=>{
  const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
  const exact=(o,keys)=>object(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
  const int=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
  const byte=n=>int(n,0,255);
  const same=(a,b)=>!!a&&!!b&&a.w===b.w&&a.h===b.h&&a.size===b.size&&a.crc===b.crc;
  function selection(s,{w,h}){
    if(s===null)return true;
    const rect=r=>exact(r,['x','y','w','h'])&&int(r.x,0,w-1)&&int(r.y,0,h-1)&&int(r.w,1,w-r.x)&&int(r.h,1,h-r.y);
    return exact(s,['map','key','areas'])&&rect(s.map)&&rect(s.key)&&object(s.areas)&&
      Object.keys(s.areas).every(k=>['land','water','all'].includes(k)&&rect(s.areas[k]))&&
      Object.values(s.areas).some(r=>['x','y','w','h'].every(k=>r[k]===s.key[k]));
  }
  function draft(kind,d){
    if(!['gray','bands'].includes(kind)||!exact(d,['config','mask','depth','limits','draft','match'])||
       d.config?.kind!==kind||!['auto','coast','legend'].includes(d.depth)||
       !['all','existing',kind==='gray'?'threshold':'legend'].includes(d.mask))return false;
    const config=MapLab.elevation.settings(d.config);
    for(const limits of [d.limits,d.draft])MapLab.heightPlan.configure({elevation:{config}},limits);
    const m=d.match;
    return kind==='gray'?m===null:exact(m,['metric','tolerance','tolerances'])&&
      ['rgb','oklab'].includes(m.metric)&&byte(m.tolerance)&&Array.isArray(m.tolerances)&&
      m.tolerances.length===config.palette.length&&m.tolerances.every(t=>t===null||byte(t));
  }
  function validate(r,width,height){
    const keys=['version','source','width','height','build','lock','fit','pad','zoom','dx','dy','preview',
      'mode','target','color','threshold','tolerance','denoise','gap','holes','area','islands',
      'selection','graySea','unknown','drafts'];
    if(r&&Object.hasOwn(r,'ocean')){
      keys.push('ocean');
      MapLab.ocean.validate(r.ocean);
    }
    if(!exact(r,keys)||r.version!==1||r.width!==width||r.height!==height||
       !exact(r.source,['w','h','size','crc'])||!int(r.source.w,1,8192)||!int(r.source.h,1,8192)||
       r.source.w*r.source.h>16777216||!int(r.source.size,1,24*1024*1024)||!int(r.source.crc,0,0xffffffff)||
       !selection(r.selection,r.source))throw Error('圖片匯入設定的版本、尺寸或裁切範圍無效。');
    const heights=['gray','bands'].includes(r.build);
    if(!heights&&!['faithful','contour'].includes(r.build)||typeof r.lock!=='boolean'||
       !['fit','crop','stretch'].includes(r.fit)||!['sea','extend'].includes(r.pad)||!int(r.zoom,25,400)||
       ![r.dx,r.dy].every(v=>Number.isFinite(v)&&Math.abs(v)<200000)||
       !['source','overlay','land','confidence'].includes(r.preview)&&!(heights&&['evidence','quality'].includes(r.preview))&&
         !(r.ocean&&r.preview==='ocean')||
       !['color','alpha','line'].includes(r.mode)||!['dark','light','land','sea'].includes(r.target)||
       typeof r.color!=='string'||!/^#[0-9a-f]{6}$/i.test(r.color)||!byte(r.threshold)||!byte(r.tolerance)||
       !int(r.denoise,0,3)||![0,1,2,3,6].includes(r.gap)||!['all','small','keep'].includes(r.holes)||
       !int(r.area,1,100)||!['faithful','preserve','simplify'].includes(r.islands)||
       !byte(r.graySea)||!['review','estimate'].includes(r.unknown)||!object(r.drafts)||
       heights&&!Object.hasOwn(r.drafts,r.build)||!Object.entries(r.drafts).every(([k,d])=>draft(k,d)))
      throw Error('圖片匯入設定的取景、辨識或高度參數無效。');
    return structuredClone(r);
  }
  return {validate,same};
})();
