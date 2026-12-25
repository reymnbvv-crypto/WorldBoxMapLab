'use strict';
// Optional edits on top of an unmodified v0.6.11 world. The base generator
// keeps its own seeds, target land budget and historic snapshots.
MapLab.adjust=(()=>{
  const {random}=MapLab.core;
  const limit=32;
  const maxRadius=b=>Math.min(128,Math.floor(Math.min(b.w,b.h)/4));
  const integer=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
  function validate(c,a){
    const w=c.width*64,h=c.height*64;
    const inner=c.bay==='inner'||c.style.sea||MapLab.styles.lead(c.style)===3;
    if(!a||!integer(a.riverSeed,0,9999999)||!integer(a.shelfSeed,0,9999999)||
      !integer(a.bridgeLine,0,inner?9:49)||!Array.isArray(a.islands)||a.islands.length>limit)
      throw Error('局部重算的版本、種子或島嶼清單無效。');
    const islands=a.islands.map(p=>{
      if(!p||!integer(p.x,0,w-1)||!integer(p.y,0,h-1)||!integer(p.r,4,maxRadius({w,h}))||!integer(p.seed,0,4294967295))
        throw Error('新增島嶼的中心、大小或種子超出範圍。');
      return {x:p.x,y:p.y,r:p.r,seed:p.seed};
    });
    return {riverSeed:a.riverSeed,shelfSeed:a.shelfSeed,bridgeLine:a.bridgeLine,islands};
  }
  function anchored(result){
    return {shelfSeed:0,riverSeed:0,islands:[],...result.c.adjust,bridgeLine:result.list[1].bridgeLine};
  }
  function add(result,point){
    const adjust=anchored(result);
    return {...result.c,adjust:{...adjust,islands:[...adjust.islands,point]}};
  }
  function reroll(result,part,seed){
    const c=result.c,e=c.environment;
    if(part==='coast')return {...c,coastSeed:seed,...(c.adjust?{adjust:{...c.adjust,bridgeLine:0}}:{})};
    if(part==='ridge')return {...c,ridgeSeed:seed,adjust:anchored(result)};
    if(part==='shelf'||part==='river')return {...c,adjust:{...anchored(result),[part+'Seed']:seed}};
    if(part==='climate')return {...c,environment:{...e,climateSeed:seed,biomeSeed:seed}};
    if(part==='plant')return {...c,environment:{...e,plantSeed:seed}};
    throw Error('未知的重算類別。');
  }
  // Keep the same outline at the same point regardless of the surrounding
  // coast. Reject conflicts instead of clipping or silently moving the island.
  function shape(b,{x,y,r,seed}){
    const rand=random(seed),angle=rand()*Math.PI,minor=r/(1.12+.63*rand());
    const f={x,y,i:y*b.w+x,major:r,minor,co:Math.cos(angle),si:Math.sin(angle),
      target:Math.round(Math.PI*r*minor),key:seed};
    // A noisy contour can disconnect a cape. Retry deterministically
    // without moving the requested center or shrinking the island.
    for(let trial=0;trial<5;trial++){
      f.key=seed+trial*7919;
      const island=MapLab.insular.shape(b,null,f);
      if(island)return {...f,...island};
    }
    throw Error('無法形成完整島嶼，請遠離邊界、縮小島嶼或重抽輪廓。');
  }
  function check(b,body,land,protect){
    const w=b.w;
    for(const i of body){
      if(protect?.[i]||b.excluded[i]===2||b.gate.points.includes(i))
        throw Error('位置碰到保護通道、測點或海域邊界，請移動中心或縮小島嶼。');
      for(let d=-w;d<=w;d+=w)if(land[i+d]||land[i+d-1]||land[i+d+1])
        throw Error('島嶼太靠近現有陸地，請改點海面或縮小島嶼。');
    }
  }
  function place(c,b){
    if(c.adjust.shelfSeed){
      // Restore the mainland AFTER its original budget settlement. Replacing
      // the companion islands must not charge that same coastline twice.
      for(let i=0;i<b.shore.length;i++)if(b.islet[i])b.shore[i]=0;
      MapLab.archipelago.place(c,b,b.shore,c.adjust.shelfSeed);
    }
    if(!c.adjust.islands.length)return;
    b.originalShore=b.shore.slice();
    b.manualMask=new Uint8Array(b.shore.length);
    b.manual=c.adjust.islands.map((p,j)=>{
      const f=shape(b,p);
      check(b,f.body,b.shore);
      for(const i of f.body){b.manualMask[i]=j+1;b.shore[i]=1;}
      return f;
    });
  }
  return {validate,reroll,add,maxRadius,limit,shape,check,place};
})();
