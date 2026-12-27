'use strict';
// 輪廓生成只改內部地形。原圖、原始參數和每次重算的種子都能從設定重建。
MapLab.contour=(()=>{
  const {core}=MapLab;
  const version=1,parts=['ridge','river','climate','plant'];
  const revisions={contour:version,contourRelief:2,contourFlow:1,contourLife:1,contourSurvey:1};
  const stages=f=>({...revisions,contourRelief:f?.reliefVersion??1});
  const zero=()=>Object.fromEntries(parts.map(k=>[k,0]));
  const valid=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
  const exact=(o,fields)=>o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k));
  const completeLock=c=>c.terrain.layers.locked!==undefined&&c.terrain.layers.locked===c.terrain.layers.land;
  const supports=c=>!!c?.terrain?.layers&&c.elevation===undefined&&c.terrain.layers.z===undefined&&c.terrain.layers.minZ===undefined;
  const baseline=({seed,latitude,density,riverWidth,environment})=>
    ({seed,latitude,density,riverWidth,environment:structuredClone(environment)});

  // v0.10.0 的設定沒有 reliefVersion。切回舊山系時連同舊格式一起還原。
  function withRelief(f,revision){
    const {reliefVersion,...rest}=f;
    if(revision===1)return rest;
    if(revision===2)return {...rest,reliefVersion:2};
    throw Error('不支援此山系版本。');
  }
  function start(c,revision=revisions.contourRelief){
    if(!supports(c))throw Error('此來源已指定高度或高度區間，不能覆寫成輪廓地形。');
    if(c.contour!==undefined)throw Error('此世界已啟用輪廓生成。');
    return {...c,divisions:c.divisions||[],contour:withRelief({
      mix:MapLab.styles.defaults.mix.slice(),spread:45,relief:68,passes:2,lakes:40,
      water:!completeLock(c),release:false,salts:zero(),local:[],origin:baseline(c)
    },revision)};
  }
  function stop(c){
    const {contour,...original}=c;
    if(original.rebuild?.height!==undefined){
      const {height,fixed,...rebuild}=original.rebuild;
      original.rebuild=rebuild;
    }
    return {...original,...baseline(contour.origin)};
  }

  function validate(c){
    const f=c.contour;
    if(!supports(c)||!Array.isArray(c.divisions))throw Error('輪廓生成需要原始海陸與分區設定，不能取代指定高程。');
    const fields=['mix','spread','relief','passes','lakes','water','release','salts','local','origin'];
    if(f?.reliefVersion===2)fields.push('reliefVersion');
    if(!exact(f,fields)||
       !Array.isArray(f.mix)||f.mix.length!==5||!f.mix.every(x=>valid(x,100))||!f.mix.some(Boolean)||
       !['spread','relief','lakes'].every(k=>valid(f[k],100))||!valid(f.passes,5)||
       typeof f.water!=='boolean'||typeof f.release!=='boolean')
      throw Error('輪廓生成設定無效。請檢查風格權重、山勢、山口和河湖。');
    if(f.release!==(f.water&&completeLock(c)))throw Error('河湖設定與原始陸地鎖定不符。');
    const rolls=validateRolls(c,f);
    const o=f.origin;
    if(!exact(o,['seed','latitude','density','riverWidth','environment']))throw Error('缺少原始圖片世界的生成參數。');
    core.config({...core.defaults,seed:o.seed,density:o.density,riverWidth:o.riverWidth});
    const {latitude}=MapLab.insular.settings({latitude:o.latitude});
    const environment=MapLab.biomes.validate(o.environment,c.terrain.w,c.terrain.h);
    return {...f,mix:f.mix.slice(),...rolls,origin:{...o,latitude,environment}};
  }
  // 高度圖與輪廓圖共用相同陸塊識別碼和四組重算次數。
  function validateRolls(c,f){
    const salts=o=>parts.every(k=>valid(o[k],0xffffffff));
    if(!exact(f.salts,parts)||!salts(f.salts)||!Array.isArray(f.local)||
       f.local.length>Math.ceil(c.terrain.w*c.terrain.h/2))throw Error('重算種子格式無效。');
    const used=new Set(),local=[];
    for(const entry of f.local){
      if(!exact(entry,['key',...parts])||!salts(entry)||!valid(entry.key,c.terrain.w*c.terrain.h-1)||
         used.has(entry.key)||!parts.some(k=>entry[k]))throw Error('指定陸塊的重算設定無效或重複。');
      used.add(entry.key);local.push({...entry});
    }
    local.sort((a,b)=>a.key-b.key);
    return {salts:{...f.salts},local};
  }

  // 新設定與舊設定不共用可修改的種子。局部重算只更換一塊陸地的一組偏移值。
  const emptyRolls=()=>({salts:zero(),local:[]});
  function advance(c,record,layer,key,allowRidge=true){
    if(!record||layer!=='all'&&!parts.includes(layer))throw Error('請先選擇可重算的輪廓或高度圖層。');
    if(!allowRidge&&layer==='ridge')throw Error('沒有可變高度，請先設定允許起伏的範圍。');
    const f=structuredClone(record);
    let selected=f.salts;
    if(key!==undefined){
      if(!valid(key,c.terrain.w*c.terrain.h-1))throw Error('陸塊識別碼不符。');
      selected=f.local.find(item=>item.key===key);
      if(!selected){
        selected={key,...zero()};f.local.push(selected);
        f.local.sort((a,b)=>a.key-b.key);
      }
    }
    for(const part of layer==='all'?parts:[layer]){
      if(part!=='ridge'||allowRidge)selected[part]=(selected[part]+1)>>>0;
    }
    if(key!==undefined&&!parts.some(part=>selected[part]))f.local=f.local.filter(item=>item!==selected);
    return f;
  }
  function clear(record,key){
    if(key===undefined)return emptyRolls();
    return {salts:{...record.salts},local:record.local.filter(item=>item.key!==key).map(item=>({...item}))};
  }
  function roll(c,layer,key){
    return {...c,contour:advance(c,c.contour,layer,key)};
  }
  function reset(c,key){
    return {...c,contour:{...c.contour,...clear(c.contour,key)}};
  }
  function runtime(c,plan){
    const {salts,local}=c.contour;
    const edits=new Map(),base={};
    for(const item of local){
      const k=plan.labels[item.key];
      if(!k||plan.cells[plan.start[k]]!==item.key)throw Error('重算設定找不到對應的陸塊首格。');
      edits.set(k,item);
    }
    for(const part of parts)base[part]=core.seed(c,'contour/'+version+'/'+part);
    // 同一陸塊跨區共用的訊號取 zone 0。細部取 2A 的分區子種子，與其他陸塊的區數無關。
    function seed(k,part,zone=0){
      const key=plan.cells[plan.start[k]];
      const origin=zone&&plan.sizes[k]>=32?plan.get(k).regions[zone-1].seeds[part]:
        base[part]^Math.imul(key+1,0x85ebca6b)^Math.imul(zone,0x27d4eb2d);
      const offset=edits.get(k)?.[part]||0;
      let value=origin+Math.imul(salts[part],0x9e3779b9)+Math.imul(offset,0x165667b1);
      value=Math.imul(value^(value>>>16),0x7feb352d);
      value=Math.imul(value^(value>>>15),0x846ca68b);
      return (value^(value>>>16))>>>0;
    }
    return {plan,seed};
  }
  // 保留上游資料。切換緯度、植被或群系無須再求高度與流域。
  function keys(c){
    const f=c.contour,e=c.environment;
    const rolls=part=>[f.salts[part],f.local.filter(row=>row[part]).map(row=>[row.key,row[part]])];
    const globalRelief=JSON.stringify([c.seed,f.reliefVersion??1,f.mix,f.spread,f.relief,f.passes,f.salts.ridge]);
    const relief=JSON.stringify([globalRelief,c.divisions,rolls('ridge')[1]]);
    const flow=JSON.stringify([f.water,f.release,f.lakes,c.density,c.riverWidth,c.rainSeed,
      e.rainfall,e.wind,e.shadow,rolls('river')]);
    const climate=JSON.stringify([c.latitude,e.heat,e.climateSeed,rolls('climate')]);
    const biomes=JSON.stringify([e.mode,e.transition,e.weights,e.zones,e.biomeSeed]);
    return {globalRelief,relief,flow,climate,biomes};
  }
  // 同一張圖、同一組全圖參數下，只有區數和局部山脈種子會改動個別陸塊的高度。
  function reliefChanges(plan,old,c){
    const changed=new Uint8Array(plan.sizes.length);
    function compare(a,b,field){
      const last=new Map(a.map(row=>[row.key,row[field]]));
      for(const row of b){
        if((last.get(row.key)||0)!==row[field])changed[plan.labels[row.key]]=1;
        last.delete(row.key);
      }
      for(const [key,value] of last)if(value)changed[plan.labels[key]]=1;
    }
    compare(old.divisions,c.divisions,'count');
    compare(old.contour.local,c.contour.local,'ridge');
    return changed;
  }
  return {version,revisions,stages,parts,completeLock,supports,withRelief,start,stop,validate,runtime,roll,reset,keys,reliefChanges,
    emptyRolls,validateRolls,advance,clear};
})();
