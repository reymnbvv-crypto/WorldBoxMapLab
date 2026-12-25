'use strict';
// Observations use the raster after clipping; no external shortcut, corner
// reference or implicit connection between different seas touching a border.
MapLab.geography=(()=>{
  const {groups,distance,clamp}=MapLab.core;
  function perimeter(b,fn){
    const {w,h}=b;
    for(let x=0;x<w;x++){fn(x);fn((h-1)*w+x);}
    for(let y=1;y<h-1;y++){fn(y*w);fn(y*w+w-1);}
  }
  function oceans(b,land,water,connected){
    const {labels,sizes}=connected,ids=new Set();
    perimeter(b,i=>{if(!land[i]&&water[i])ids.add(labels[i]);});
    const sea=water.map((a,i)=>+(a&&ids.has(labels[i])));
    return {sea,count:ids.size,total:[...ids].reduce((n,k)=>n+sizes[k],0)};
  }
  // Check the rasterized banks of an existing cross-section. A slanting
  // strip can stop one cell short of a headland. Only close that seam, never
  // widen the whole strip or search the basin for another outlet to block.
  function bankGaps(b,f,closed,land){
    const {w}=b,half=f.W*.5;
    const across=i=>(Math.floor(i/w)-f.y)*f.u-(i%w-f.x)*f.v;
    // Even a small, diagonally touching headland can bound four-way water.
    // The full trial flood below rejects a detached island with a bypass.
    const dry=i=>!!land[i];
    const near=i=>[i-w,i+w,i-1,i+1].filter(j=>j>=0&&j<land.length&&Math.abs(i%w-j%w)<=1);
    const gaps=new Set(),banks=new Set();
    for(const i of f.plug){
      const side=Math.sign(across(i));
      if(dry(i)||near(i).some(dry))banks.add(side);
      for(const j of near(i))if(closed[j]&&Math.abs(across(j))>=half&&near(j).some(dry))gaps.add(j);
    }
    return [...gaps].filter(i=>!banks.has(Math.sign(across(i))))
      .sort((a,d)=>Math.abs(across(a))-Math.abs(across(d))||a-d);
  }
  function partition(b,closed,inside){
    const g=groups(closed,b.w,b.h),id=g.labels[inside],open=new Set();
    perimeter(b,i=>{if(closed[i])open.add(g.labels[i]);});
    return {g,id,open};
  }
  function seaCheck(c,b,v,masses,outer){
    const {w,h,basinSea:plan}=b,{inside,shared}=plan;
    let gates=plan.gates;
    const water=v.land.map(x=>1-x),closed=water.slice();
    for(const f of gates)for(const i of f.plug)closed[i]=0;
    let {g,id,open}=partition(b,closed,inside);
    const minimum=Math.max(24,Math.ceil(plan.scale**2*.44));
    // Leave the layout planner and all earlier versions untouched. Recheck
    // both sides on the analysis copy and keep the gate's own reopening.
    if(outer&&b.stages?.closure&&id&&open.has(id)){
      repair:for(const f of gates){
        if(g.labels[f.outside]!==id)continue;
        for(const i of bankGaps(b,f,closed,v.land)){
          if(i===inside||g.labels[i]!==id||gates.some(a=>a.outside===i))continue;
          closed[i]=0;
          const trial=partition(b,closed,inside);
          if(trial.id&&!trial.open.has(trial.id)&&trial.g.sizes[trial.id]>=minimum&&
              trial.open.has(trial.g.labels[f.outside])){
            ({g,id,open}=trial);
            gates=gates.map(a=>a===f?{...a,plug:[...a.plug,i],gap:i}:a);
            break repair;
          }
          closed[i]=1;
        }
      }
    }
    if(outer)for(let i=0;i<closed.length;i++)if(closed[i]&&open.has(g.labels[i]))outer[i]=1;
    const enclosed=!!id&&!open.has(id),area=enclosed?g.sizes[id]:0;
    const exits=gates.map((f,j)=>{
      const path=closed.slice();
      for(const i of f.plug)path[i]=water[i];
      const out=g.labels[f.outside];
      const valid=enclosed&&out!==id&&open.has(out)&&!!MapLab.routes.path(path,w,inside,f.outside);
      if(!outer)return {valid};
      const width=valid?MapLab.routes.width(path,w,inside,f.outside):0;
      // A bypass around the far side of an island is not another exit.
      const sealed=water.slice();
      for(const i of f.plug)sealed[i]=0;
      const alt=valid&&gates.length>1?gates.some((x,k)=>k!==j&&open.has(g.labels[x.outside])&&
        MapLab.routes.path(sealed,w,inside,x.outside)):false;
      return {i:f.at(0,0),outside:f.outside,angle:f.angle,width,valid,alternate:!!alt,
        ...(f.gap==null?{}:{gap:f.gap})};
    });
    const neighbors=new Set(),isles=new Set(),coasts=new Set();
    if(enclosed)for(let i=0;i<w*h;i++)if(g.labels[i]===id){
      for(const q of [i-w,i+w,i-1,i+1])if(v.land[q]&&Math.abs(q%w-i%w)<=1){
        const k=masses.labels[q];
        if(masses.sizes[k]>=masses.total*.1){
          neighbors.add(k);
          if(v.walk?.[q])coasts.add(q);
        }else isles.add(k);
      }
    }
    const outlets=exits.filter(t=>t.valid).length,mouth=outlets>0;
    const observed=neighbors.size>=2;
    const matched=neighbors.size>0&&(c.seaLayout==='auto'||(c.seaLayout==='shared'?observed:neighbors.size===1));
    if(!outer)return {valid:mouth&&area>=minimum&&matched,outlets};
    const shoreRoads=groups(v.walk,w,h),coastal=Array.from(coasts);
    const cover=new Map();
    for(const i of coastal)cover.set(shoreRoads.labels[i],(cover.get(shoreRoads.labels[i])||0)+1);
    let max=0;
    for(const value of cover.values())max=Math.max(value,max);
    return {area,minimum,enclosed,mouth,valid:mouth&&area>=minimum&&matched,matched,exits,outlets,
      shores:neighbors.size,shared:observed,planned:shared,innerIslands:isles.size,
      coastalReach:coastal.length?max/coastal.length:null};
  }
  function borders(c,b,v,g,t,errors){
    const {edge,length,sides}=MapLab.atlas;
    t.edges=b.edges.map((rule,d)=>{
      const n=length(b,d),target=Math.max(4,Math.round(Math.min(n,b.s)*.095));
      let total=0,run=0,max=0,sea=0,water=0,last=-1;
      for(let k=0;k<n;k++){
        const i=edge(b,d,k),id=g.labels[i],major=id&&g.sizes[id]>=g.total*.1;
        total+=v.land[i];
        run=major?(last===id?run+1:1):0;last=id;
        sea=v.land[i]?0:sea+1;water=Math.max(sea,water);max=Math.max(max,run);
      }
      if(c.boundary==='custom'){
        if(rule==='sea'&&total)errors.push(sides[d]+'側未完整保留海岸外水域');
        if((rule==='land'||rule==='mixed')&&max<target)errors.push(sides[d]+'側主要大陸接壤不足 '+target+' 格');
        if(rule==='mixed'&&water<target)errors.push(sides[d]+'側缺少連續 '+target+' 格海面');
      }
      return {rule,total,max,water,target};
    });
    if(c.boundary==='extend'&&!t.edges.some(x=>x.max>=x.target))errors.push('主要大陸未形成寬廣邊界，請調整陸地率或種子');
    if(c.boundary==='ocean'&&t.edges.some(x=>x.total))errors.push('未保留四面環海');
  }
  function inspect(c,b,v,t){
    const {w,h,s}=b,g=groups(v.land,w,h),errors=t.violations=[];
    borders(c,b,v,g,t,errors);
    const outer=new Uint8Array(w*h);
    const sea=t.inland=b.inner?seaCheck(c,b,v,g,outer):null;
    if(!sea){
      const raw=groups(v.land.map(x=>1-x),w,h),open=new Set();
      perimeter(b,i=>{if(!v.land[i])open.add(raw.labels[i]);});
      for(let i=0;i<outer.length;i++)if(!v.land[i]&&open.has(raw.labels[i]))outer[i]=1;
    }
    if(sea&&(b.main===3||c.style.sea||c.seaLayout!=='auto')){
      if(!sea.enclosed||sea.area<sea.minimum)errors.push('封口後未能辨識足夠大的內海');
      else if(!sea.mouth)errors.push('內海缺少通往圖內外海的出口');
      if(!sea.matched)errors.push('環海主要大陸數不符指定內海構圖');
    }
    if(sea&&['split','water'].includes(c.lock)&&sea.exits[0].width<c.channel)
      errors.push('指定內海出口寬度不足 '+c.channel+' 格');
    if(['split','water'].includes(c.lock)&&!v.protect.includes(2))errors.push('找不到可開挖的航道');
    if(c.lock==='land'&&!v.protect.includes(1))errors.push('找不到可保留的陸橋');
    if(b.stages?.islands>=2)MapLab.insular.inspect(c,b,v,t,g,outer);
    // Track offshore land separately from broken slivers or small pieces at the crop.
    const edgeIds=new Set(),real=new Set(),manmade=new Set();
    perimeter(b,i=>edgeIds.add(g.labels[i]));
    let islandSoil=0;
    for(let i=0;i<w*h;i++)if(v.land[i]&&g.sizes[g.labels[i]]<g.total*.1){
      const id=g.labels[i];
      if(b.islet[i]||b.bigMask?.[i]||b.manualMask?.[i])manmade.add(id);
      if(edgeIds.has(id))continue;
      if(outer[i-1]||outer[i+1]||outer[i-w]||outer[i+w])real.add(id);
      if(v.types[i]===4||v.types[i]===5)islandSoil++;
    }
    t.shards=g.sizes.filter((n,k)=>n>0&&n<Math.max(5,s*.036)&&!manmade.has(k)).length;
    t.islandSoil=islandSoil;t.offshore=real.size;t.placed=manmade.size;
    t.offshoreMax=0;
    for(const id of real)t.offshoreMax=Math.max(t.offshoreMax,g.sizes[id]);
    // A narrow promontory and two large lobes joined by a thread have different costs.
    const width=Math.max(3,Math.round(s*.027)),room=distance(v.land,w,h,false);
    const cores=groups(room.map(x=>+(x>=width)),w,h);
    const mass=new Map();
    for(let i=0;i<w*h;i++){
      const k=cores.labels[i],id=g.labels[i];
      if(!k||cores.sizes[k]<.12*g.total)continue;
      if(!mass.has(id))mass.set(id,new Set());
      mass.get(id).add(k);
    }
    t.neck=[...mass.values()].some(part=>part.size>1);
    let capes=0;
    for(const p of b.plans)for(const f of p.limbs){
      let root=null,last=null;
      for(let n=0;n<=14;n++){
        const [x,y]=f.line(n/14).map(Math.round);
        if(x<0||x>=w||y<0||y>=h)break;
        const i=y*w+x,id=g.labels[i];
        if(!id||g.sizes[id]<g.total*.1)break;
        if(!root)root={x,y,id};
        if(root.id!==id)break;
        if(room[i]<=f.radius*1.15&&v.walk[i])last={x,y};
      }
      if(root&&last&&Math.hypot(last.x-root.x,last.y-root.y)>Math.max(.076*s,f.radius*1.35))capes++;
    }
    t.capes=capes;
  }
  // Compare proposals before detailing. No river, walking or width tests
  // here. The final check still measures each variant on the finished map.
  function outletQuality(b,seaLayout='shared'){
    const {w,h,outline:land}=b,masses=groups(land,w,h);
    const {valid,outlets}=seaCheck({seaLayout},b,{land},masses,null);
    return 4*Number(valid)+outlets+Number(masses.counts[1]===b.regions.length);
  }
  return {inspect,oceans,outletQuality};
})();
