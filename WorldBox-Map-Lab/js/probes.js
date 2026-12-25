'use strict';
// Measurement only. Never edit the crossing, the coastline or the passability grids.
MapLab.probes=(()=>{
  const {groups}=MapLab.core;
  const distance2=(i,j,w)=>(i%w-j%w)**2+(Math.floor(i/w)-Math.floor(j/w))**2;
  // A generic crossing can point off a clipped coast. Pick the same sea cells
  // for every variant, independently of a free/land lock. Explicit channels,
  // mouths and paired bays must still be measured at their designed ends.
  function water(c,b,maps,points){
    const {w,h,gate:f}=b;
    if(f.inner||c.bay!=='none'||c.lock==='water'||c.lock==='split')return;
    const common=i=>maps.every(m=>!m.land[i]);
    const along=i=>(i%w-f.x)*f.u+(Math.floor(i/w)-f.y)*f.v;
    let seas;
    for(const j of [2,3]){
      const origin=points[j],other=points[5-j],sign=j===2?1:-1;
      if(common(origin)&&origin!==other)continue;
      // If one variant covered a real bay, do not snap through land to a
      // different body of water. Never use a newly drawn river as a bay.
      if(!maps[0].land[origin]&&!seas)seas=groups(maps[0].land.map(t=>1-t),w,h).labels;
      const id=seas?.[origin];
      let best=Infinity;
      for(let i=0;i<w*h;i++){
        if(i===other||!common(i)||(id&&seas[i]!==id))continue;
        const cost=distance2(i,origin,w)+(sign*along(i)>0?0:w*w+h*h);
        if(cost<best){best=cost;points[j]=i;}
      }
    }
  }
  function ship(c,b,maps,points,v,t){
    const [,,a,d]=points,f=b.gate;
    const generic=!f.inner&&c.bay==='none'&&(c.lock==='free'||c.lock==='land');
    const missing=m=>m.land[a]||m.land[d]||a===d;
    const unavailable=generic&&maps.some(missing);
    if(unavailable||missing(v)){
      t.ship={steps:null,width:0,cells:[],invalid:!unavailable,unavailable,diagonal:false};
    }else if(generic){
      const along=i=>(i%b.w-f.x)*f.u+(Math.floor(i/b.w)-f.y)*f.v;
      // Keep a short local route visible without crediting it as a crossing.
      t.ship.local=along(a)<=0||along(d)>=0||distance2(a,d,b.w)<(.08*b.s)**2;
    }
    t.ship.relocated=a!==f.points[2]||d!==f.points[3];
  }
  // The neighbourhood is a four-connected patch on the original plain.
  // Secondary walking probes may also lie in hills. Never jump over water.
  function patch(b,base,p){
    const {w,s}=b,r=Math.max(3,Math.min(12,Math.round(s*.025)));
    const cells=[p.i],seen=new Set(cells);
    for(let k=0;k<cells.length;k++){
      const i=cells[k];
      for(const j of [i-1,i+1,i-w,i+w]){
        if(seen.has(j)||!base.walk[j]||Math.abs(i%w-j%w)>1||distance2(j,p.i,w)>r*r)continue;
        if(p.area&&base.types[j]!==4&&base.types[j]!==5)continue;
        cells.push(j);seen.add(j);
      }
    }
    return cells;
  }
  // A replacement must represent a strict majority of the original patch
  // on every map where the point was lost. On the others it must preserve
  // the original walking component. Do not use route success to break ties.
  function stabilize(b,list,common){
    const {centers}=common,used=new Set(centers.map(p=>p.i));
    let labels;
    for(const p of centers){
      if(list.every(v=>v.walk[p.i]))continue;
      const cells=patch(b,list[0],p);
      labels??=list.map(v=>groups(v.walk,b.w,b.h).labels);
      const ids=labels.map(g=>{
        if(g[p.i])return g[p.i];
        const counts=new Map();
        for(const i of cells)if(g[i]){
          const n=(counts.get(g[i])||0)+1;
          if(n>cells.length/2)return g[i];
          counts.set(g[i],n);
        }
        return 0;
      });
      if(ids.includes(0))continue;
      const choices=cells.filter(i=>!used.has(i)&&labels.every((g,j)=>g[i]===ids[j]));
      choices.sort((a,d)=>distance2(a,p.i,b.w)-distance2(d,p.i,b.w)||a-d);
      if(choices.length){
        p.origin=p.i;p.i=choices[0];used.add(p.i);
      }
    }
    common.comparable=common.pairs.map(([a,d])=>list.every(v=>v.walk[centers[a].i]&&v.walk[centers[d].i]));
  }
  return {water,ship,stabilize};
})();
