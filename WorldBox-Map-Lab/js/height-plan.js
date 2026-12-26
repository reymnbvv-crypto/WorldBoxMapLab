'use strict';
// 原始海陸、色帶和標尺由 elevation 保存。重抽只記錄各層的次數，不改世界種子或來源。
MapLab.heightPlan=(()=>{
  const {contour}=MapLab,version=1;
  const defaults=config=>({unit:config.unit==='m'?'m':'percent',error:0,fill:'natural',low:false,
    strength:72,scale:50,smooth:35,continuity:65,passes:2});
  const exact=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k));
  const used=o=>contour.parts.some(k=>o[k]);
  function checkLimits(config,f){
    if(f===null)return null;
    if(!config||!exact(f,Object.keys(defaults(config)))||
       !['m','percent'].includes(f.unit)||f.unit==='m'&&config.unit!=='m'||
       !Number.isFinite(f.error)||f.error<0||f.error>(f.unit==='m'?65535:100))
      throw Error('高度容許誤差請填 0～100% 或 0～65,535 公尺。相對高度只支援百分比。');
    if(!['nearest','natural','free'].includes(f.fill)||typeof f.low!=='boolean'||
       !['strength','scale','smooth','continuity','passes'].every(k=>Number.isInteger(f[k])&&
         f[k]>=0&&f[k]<=(k==='passes'?5:100)))throw Error('高度約束的補值、起伏或山口設定無效。');
    return {...f};
  }
  function validate(c){
    const p=c.heightPlan;
    if(!c.elevation||!exact(p,['version','limits','salts','local'])||p.version!==version)
      throw Error('高度重算需要有效的來源、設定與版本。');
    const limits=checkLimits(c.elevation.config,p.limits),rolls=contour.validateRolls(c,p);
    if(!limits&&(rolls.salts.ridge||rolls.local.some(o=>o.ridge)))
      throw Error('忠實高度不能指定山脈重算次數。');
    return {version,limits,...rolls};
  }
  // 忠實高度沒有重算紀錄時使用原設定格式，舊檔載入、回存都不會憑空增加欄位。
  function apply(c,limits,{salts,local}){
    if(!c.elevation)throw Error('請先匯入灰階或分層設色高度圖。');
    if(!limits&&!local.length&&!used(salts)){
      const {heightPlan,...base}=c;
      return base;
    }
    return {...c,heightPlan:{version,limits,salts,local}};
  }
  function configure(c,limits){
    const next=checkLimits(c.elevation?.config,limits);
    let {salts,local}=c.heightPlan||contour.emptyRolls();
    if(!next&&c.heightPlan?.limits){
      salts={...salts,ridge:0};
      local=local.map(row=>({...row,ridge:0})).filter(used);
    }
    return apply(c,next,{salts,local});
  }
  function roll(c,part,key,allowRidge=true){
    const record=c.heightPlan||contour.emptyRolls();
    const rolls=contour.advance(c,record,part,key,allowRidge&&!!record.limits?.strength);
    return apply(c,record.limits??null,rolls);
  }
  function reset(c,key){
    const record=c.heightPlan||contour.emptyRolls();
    return apply(c,record.limits??null,contour.clear(record,key));
  }
  function model(c){
    const {salts,local}=c.heightPlan||contour.emptyRolls();
    // 2H 提供山系走向。山口要在來源上下限內另選，不能先由輪廓模型直接開挖。
    return {...c,contour:{...c.hydrology,mix:[0,0,0,0,100],spread:45,reliefVersion:2,
      relief:68,passes:0,salts,local}};
  }
  return {version,defaults,validate,configure,roll,reset,model};
})();
