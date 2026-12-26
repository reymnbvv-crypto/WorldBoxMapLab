'use strict';
// 進階重塑在原有調整完成後套用。保護區座標、海岸與內陸種子分開記錄。
MapLab.remodel=(()=>{
  const {core}=MapLab;
  const defaults=(at=-1)=>({at,coast:72,interior:70,coastSeed:0,landSeed:0,keepIslands:true,
    style:'inherit',water:'inherit',limits:true});
  function validate(input,w,h){
    const {guards,reshapes,sea}=input;
    const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
    const exact=(o,keys)=>o&&typeof o==='object'&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
    const fail=()=>{throw Error('地圖調整的重塑範圍、保護區、版本或參數有誤。');};
    const seen=new Set();
    if(!Array.isArray(guards)||guards.length>32||!Array.isArray(reshapes)||reshapes.length>12)fail();
    for(const g of guards){
      if(!exact(g,['x','y','r'])||!int(g.x,w-1)||!int(g.y,h-1)||!int(g.r,Math.max(w,h))||!g.r)fail();
    }
    for(const [j,a] of reshapes.entries()){
      if(!exact(a,Object.keys(defaults()))||!int(a.at+1,w*h)||typeof a.at!=='number'||seen.has(a.at)||
         a.at===-1&&j||!int(a.coast,100)||!int(a.interior,100)||!int(a.coastSeed,0xffffffff)||
         !int(a.landSeed,0xffffffff)||typeof a.keepIslands!=='boolean'||typeof a.limits!=='boolean'||
         !['inherit','A','B','C','D','E'].includes(a.style)||!['inherit','on','off'].includes(a.water))fail();
      seen.add(a.at);
    }
    return {guards:guards.map(g=>({...g})),reshapes:reshapes.map(r=>({...r})),sea:sea===null?null:MapLab.ocean.validate(sea)};
  }
  function mask({w,h},guards){
    const fixed=new Uint8Array(w*h);
    for(const {x,y,r} of guards){
      for(let j=Math.max(0,y-r);j<=Math.min(h-1,y+r);j++){
        const d=Math.floor(Math.sqrt(r*r-(j-y)**2));
        fixed.fill(1,j*w+Math.max(0,x-d),j*w+Math.min(w,x+d+1));
      }
    }
    return fixed;
  }
  // 4D 的結果是這一層的底圖。原有測點、通道與手動島群都是硬限制。
  function coast(b,v,work,forms,scopeMask){
    const {w,h,s}=b,original=v.land,n=original.length;
    const fixed=mask(b,work.guards),protect=v.protect.slice();
    const stats={added:0,removed:0,raised:0,lowered:0,protected:0,changedWater:0};
    for(const i of v.points||[])if(i>=0)protect[i]=1;
    for(let i=0;i<n;i++){
      stats.protected+=fixed[i];
      if(fixed[i]||b.excluded?.[i]===2||b.manualMask?.[i])protect[i]=1;
      if(b.manualMask?.[i])fixed[i]=1;
    }
    // 留出手動島嶼的水道，包含在匯入地圖上新增的群島。
    for(const f of forms)for(const i of f.body){
      fixed[i]=1;
      for(let dy=-w;dy<=w;dy+=w)protect.fill(1,i+dy-1,i+dy+2);
    }
    let land=original;
    const active=[];
    for(const op of work.reshapes){
      if(op.at>=0&&!original[op.at])continue;
      active.push(op);
      if(!op.coast)continue;
      const scope=scopeMask(original,w,h,op.at);
      if(op.at>=0)protect[op.at]=1;
      const next=MapLab.naturalize.reshape({w,h,land,protect,scope,keepIslands:op.keepIslands,
        strength:op.coast,seed:op.coastSeed});
      land=next.land;
    }
    const bareLand=land.slice();
    for(const f of forms)for(const i of f.body)bareLand[i]=0;
    let seaEdit;
    for(let i=0;i<n;i++)if(original[i]!==land[i]){
      if(land[i])stats.added++;else stats.removed++;
    }
    if(stats.added||stats.removed){
      const dist=core.coastDistance(land.map((a,i)=>+(a===original[i])),w,h);
      seaEdit=land.map((t,i)=>+(!t&&dist[i]<=Math.max(6,.093*s)));
    }
    return {land,bareLand,stats,active,fixed,seaEdit};
  }
  function controls(c,plan,v,edit,forms){
    const {sizes,labels,cells}=plan,{fixed,active,land}=edit;
    const len=sizes.length,global=active.find(op=>op.at===-1),chosen=Array(len).fill(global);
    const ridge=new Uint8Array(len),rain=ridge.slice(),river=ridge.slice(),allow=ridge.slice();
    const rim=new Uint8Array(land.length),seeds=Array(len).fill({});
    // 保留分層重抽的獨立種子，重抽植被時不擾動山系、降雨或河道。
    const all=c.workshop.rolls.find(a=>a.at===-1),local=new Map();
    for(const row of c.workshop.rolls)if(row.at>=0&&labels[row.at])local.set(labels[row.at],row);
    for(const a of active)if(a.at>=0&&labels[a.at])chosen[labels[a.at]]=a;
    for(const f of forms)chosen[labels[f.body[0]]]=null;
    for(const i of cells)if(!v.land[i])rim[i]=1;
    for(let k=1;k<len;k++){
      const a=chosen[k];
      if(a){
        const layer={...all,...local.get(k)};
        for(const key of ['ridge','rain','river'])layer[key]=(a.landSeed^layer[key])>>>0;
        seeds[k]=layer;
        ridge[k]=+(a.interior>0);
      }
      // 可分別對不同陸塊啟用河湖。其餘陸塊依原設定或完整連動處理。
      allow[k]=+(a?.water==='on'||a?.water!=='off'&&c.contour.water);
      rain[k]=river[k]=+(!!a||c.workshop.chain);
    }
    const locked=v.protect.slice();
    for(const i of cells){
      const k=labels[i],a=chosen[k];
      if(!allow[k]||fixed[i]||a?.water!=='on'&&!c.contour.release&&v.terrain.locked?.[i])locked[i]=1;
    }
    return {chosen,fixed,locked,allow,seeds,ridge,rain,river,climate:river,plant:river,rim};
  }
  function bounded(c,base,i,next){
    const {alt}=base;
    if(!alt)return base.minZ?core.clamp(next,base.minZ[i],base.maxZ[i]):base.z?base.z[i]:next;
    if(!alt.movable?.[i])return base.z[i];
    const factor=MapLab.elevation.top/c.elevation.config.ceiling;
    const lo=Math.ceil(alt.lower[i]*factor),hi=Math.floor(alt.upper[i]*factor);
    return lo>hi?base.z[i]:core.clamp(next,Math.max(0,lo),Math.min(hi,MapLab.elevation.top));
  }
  // 原高度提供大尺度引導，另按新海陸分區生成完整山系，再按陸塊混合。
  // 每種風格只需建立一次山系場，與畫面上選取了幾個範圍無關。
  function terrain(c,b,v,edit,flags,prior,inland){
    const {w,h,contour:{plan}}=b,{land,fixed,stats}=edit;
    const {chosen,ridge}=flags,{labels}=plan;
    let result=prior;
    const styles=new Set();
    for(let k=1;k<ridge.length;k++)if(ridge[k])styles.add(chosen[k].style);
    for(const style of styles){
      const mix=style==='inherit'?c.contour.mix:[...'ABCDE'].map(id=>id===style?100:0);
      const changed=ridge.map((r,k)=>+(r&&chosen[k].style===style));
      result=MapLab.contourRelief.build({...c,contour:{...c.contour,mix,reliefVersion:2}},
        b,{w,h,land},inland,{...result,changed});
    }
    const {z}=result;
    const transition=fixed.includes(1)?core.coastDistance(fixed.map(t=>1-t),w,h):null;
    for(const i of plan.cells){
      const a=chosen[labels[i]];
      if(!a||!v.land[i])continue;
      const weight=a.interior*.01*(transition?core.clamp(transition[i]/Math.max(3,b.s*.018)):1);
      let value=Math.round(v.z[i]+(z[i]-v.z[i])*weight);
      if(a.limits&&(c.elevation||c.terrain?.layers.z||c.terrain?.layers.minZ))
        value=bounded(c,v.terrain,i,value);
      if(fixed[i]||v.protect[i]===1)value=v.z[i];
      z[i]=value;
      if(value>v.z[i])stats.raised++;
      if(value<v.z[i])stats.lowered++;
    }
    return {z,passes:result.passes.filter(i=>!fixed[i]&&z[i]<7100)};
  }
  function altitude(c,v,surface,flags,plan){
    const {alt,z,land}=surface,{labels}=plan;
    if(!alt)return;
    const config=c.elevation.config,step=config.ceiling/MapLab.elevation.top;
    const {types,slope}=MapLab.elevation.classify(surface,z,alt.quality,config);
    for(const i of plan.cells){
      const op=flags.chosen[labels[i]];
      if(!op||flags.fixed[i]||!v.land[i])continue;
      if(z[i]!==v.z[i])alt.heights[i]=z[i]*step;
      if(op.interior&&(!op.limits||alt.movable?.[i])){
        alt.types[i]=types[i];alt.slope[i]=slope[i];
      }
    }
  }
  return {defaults,validate,mask,coast,controls,terrain,altitude};
})();
