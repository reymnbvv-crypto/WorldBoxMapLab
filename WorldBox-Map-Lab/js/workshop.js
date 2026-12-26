'use strict';
// 編輯層只記錄參數。每次以未加工的底圖重播，避免重抽讓岸線持續漂移。
MapLab.workshop=(()=>{
  const {core,islands,contour}=MapLab;
  const layers=['ridge','rain','river','climate','plant'];
  const defaults=()=>({version:1,linked:false,groups:[],coasts:[],rolls:[]});
  // 只另存可調整的底圖參數。大型海陸、高度取樣與匯入設定共用同一份資料。
  function compact(input){
    const {workshop,terrain,elevation,imageImport,...rest}=input;
    return elevation?{...rest,elevation:{config:elevation.config}}:rest;
  }
  function initial(c,origin=c.workshop?.origin||compact(c)){
    if(!origin||typeof origin!=='object'||origin.version!==c.version||origin.width!==c.width||
      origin.height!==c.height||!!origin.elevation!==!!c.elevation||
      ['terrain','imageImport','workshop'].some(key=>Object.hasOwn(origin,key)))
      throw Error('初始地圖的版本、尺寸或來源不符。');
    return {...origin,...(c.terrain?{terrain:c.terrain}:{}),...(c.imageImport?{imageImport:c.imageImport}:{}),
      ...(c.elevation?{elevation:{...c.elevation,config:origin.elevation.config}}:{})};
  }
  function validate(c,input){
    const w=c.width*64,h=c.height*64;
    if(input?.version===2){
      const {guards,reshapes,sea,chain=false,...base}=input;
      if(typeof chain!=='boolean')throw Error('重塑環境連動設定無效。');
      const first=validate(c,{...base,version:1});
      const next=MapLab.remodel.validate({guards,reshapes,sea},w,h);
      return {...first,version:2,chain,...next};
    }
    const int=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
    const seed=n=>int(n,0,0xffffffff);
    const fail=()=>{throw Error('地圖調整的版本、範圍或參數無效。');};
    if(c.version!=='0.6.11'||input?.version!==1||typeof input.linked!=='boolean'||
      Object.keys(input).some(k=>k!=='origin'&&!Object.hasOwn(defaults(),k)))fail();
    function rows(list,max,check){
      const seen=new Set();
      if(!Array.isArray(list)||list.length>max)fail();
      return list.map(row=>{
        const at=row?.at;
        if(!int(at,-1,w*h-1)||seen.has(at)||!check(row))fail();
        seen.add(at);
        return {...row};
      });
    }
    const coasts=rows(input.coasts,12,v=>Object.keys(v).length===6&&
      int(v.strength,0,100)&&int(v.shelf,0,100)&&seed(v.seed)&&seed(v.shelfSeed)&&typeof v.keepIslands==='boolean');
    if(coasts.slice(1).some(v=>v.at<0))fail();
    const rolls=rows(input.rolls,1024,v=>Object.keys(v).every(k=>k==='at'||layers.includes(k)&&seed(v[k])));
    const origin=compact(MapLab.generate.baseSettings(initial(c,input.origin)));
    return {version:1,origin,linked:input.linked,groups:islands.validate(input.groups,w,h),coasts,rolls};
  }

  function scopeMask(land,w,h,at){
    if(at===-1)return;
    const {labels}=core.groups(land,w,h),k=labels[at];
    if(!k)return null;
    // 只延伸到該陸塊較近的海面。不可讓另一岸成為本次改動的一部分。
    const near=core.coastDistance(labels.map(t=>+(t!==k)),w,h);
    const other=core.coastDistance(labels.map(t=>+(!t||t===k)),w,h);
    return land.map((t,i)=>+(near[i]<other[i]&&near[i]<Math.max(w,h)*.16+6));
  }
  function check(b,v,forms){
    const {w}=b;
    for(const f of forms)for(const i of f.body){
      if(v.protect[i]||b.excluded?.[i]===2||v.points?.includes(i)||b.gate?.points.includes(i))
        throw Error('第 '+(f.group+1)+' 組島嶼碰到保護通道、海域邊界或測點，請移動位置。');
      for(let d=-w;d<=w;d+=w)if(v.land[i+d]||v.land[i+d-1]||v.land[i+d+1])
        throw Error('第 '+(f.group+1)+' 組島嶼碰到既有陸地，請切換位置、縮小或重抽。');
    }
  }
  function preview(r,groups){
    const forms=islands.build(r.b,groups);
    for(const v of r.list){
      check(r.b,{...v,land:v.bareLand||v.land},forms);
      // 自然化退縮的岸線在下一次套用時會從底圖開始重建，需同時檢查底圖。
      if(v.sourceLand&&v.sourceLand!==v.bareLand)check(r.b,{...v,land:v.sourceLand},forms);
    }
    return forms;
  }
  function coast(b,v,work,forms){
    const {w,h}=b,n=w*h,protect=v.protect.slice();
    const stats={added:0,removed:0,islets:0,isletCells:0};
    let land=v.land;
    const elevations=new Float32Array(n);
    for(const i of v.points||[])if(i>=0)protect[i]=1;
    for(let i=0;i<n;i++)
      if(v.wet[i]||b.manualMask?.[i]||b.bigMask?.[i]||b.excluded?.[i]===2)protect[i]=1;
    // 先保留手動島嶼和周圍一圈水，再產生自動伴島。
    for(const f of forms)for(const i of f.body){
      for(let d=-w;d<=w;d+=w)protect.fill(1,i+d-1,i+d+2);
    }
    for(const op of work.coasts){
      const scope=scopeMask(v.land,w,h,op.at);
      if(scope===null)continue;
      if(op.at>=0)protect[op.at]=1;
      const next=MapLab.naturalize.run({...op,w,h,land,scope,protect});
      land=next.land;
      for(let i=0;i<n;i++)if(next.heights[i]){elevations[i]=next.heights[i];protect[i]=1;}
      for(const key of Object.keys(stats))stats[key]+=next[key];
    }
    if(work.coasts.length>1){
      // 全圖自然化後加上個別微調時，統計最終進退，排除相互抵銷的部分。
      stats.added=stats.removed=0;
      for(let i=0;i<n;i++)if(v.land[i]!==land[i]&&!elevations[i]){
        if(land[i])stats.added++;else stats.removed++;
      }
    }
    check(b,{...v,land},forms);
    const bareLand=land;
    land=land.slice();
    for(const f of forms)for(let j=0;j<f.body.length;j++){
      const i=f.body[j];
      land[i]=1;elevations[i]=f.heights[j];
    }
    return {bareLand,land,elevations,stats};
  }
  // 分區設定仍以來源陸塊的首格為準。海岸移動時依重疊區找回原識別碼。
  function remap(source,plan){
    const keys=new Int32Array(plan.sizes.length).fill(-1);
    const target=new Map();
    for(const i of plan.cells){
      const k=plan.labels[i],p=source.labels[i];
      if(keys[k]===-1&&p){
        const key=source.cells[source.start[p]];
        keys[k]=key;target.set(key,k);
      }
    }
    for(const {key,count} of source.overrides()){
      const k=target.get(key);
      if(k)plan.set(k,Math.min(plan.sizes[k],count));
    }
    plan.sourceKey=k=>keys[k];
    plan.sourceSize=k=>source.sizes[source.labels[keys[k]]]||0;
    plan.setSource=(k,count)=>source.set(source.labels[keys[k]],count);
  }
  function model(c){
    const current=c.contour||c.hydrology;
    return {...c,contour:{mix:c.style?.mix||[0,0,0,0,100],spread:c.style?.spread??45,
      relief:c.relief??68,passes:c.passes??2,reliefVersion:2,water:!c.terrain?.layers.locked,
      lakes:40,...current,...contour.emptyRolls()}};
  }
  function controls(c,b,plan,v,land,forms){
    const {linked,rolls}=c.workshop,len=plan.sizes.length;
    const own=new Map(),all=rolls.find(a=>a.at===-1);
    const manual=new Set(forms.map(f=>plan.labels[f.body[0]]));
    for(const row of rolls)if(row.at>=0&&plan.labels[row.at])own.set(plan.labels[row.at],row);
    const seeds=Array(len).fill(all||{}),fresh=new Uint8Array(len).fill(1);
    for(const k of manual)seeds[k]={};
    for(const [k,row] of own)seeds[k]={...seeds[k],...row};
    const ridge=new Uint8Array(len),rim=new Uint8Array(land.length);
    const rain=ridge.slice(),river=ridge.slice(),climate=ridge.slice(),plant=ridge.slice();
    // 既有大陸只更新進退的海岸和相鄰一格。新島則從頭建水系和生態。
    for(const i of plan.cells){
      if(v.land[i])fresh[plan.labels[i]]=0;
      else rim[i]=1;
    }
    if(c.workshop.coasts.length)for(let i=0;i<land.length;i++)if(land[i]!==v.land[i]){
      for(const j of [i-b.w,i+b.w,i-1,i+1])if(land[j]&&Math.abs(i%b.w-j%b.w)<=1)rim[j]=1;
    }
    for(let k=1;k<len;k++){
      const a=seeds[k];
      ridge[k]=+(!!a.ridge&&(!c.terrain||!!c.contour||manual.has(k)||plan.sourceKey?.(k)===-1));
      rain[k]=+(linked||!!(ridge[k]||fresh[k]||a.rain));
      river[k]=+(rain[k]||!!a.river);
      climate[k]=+(river[k]||!!a.climate);
      plant[k]=+(climate[k]||!!a.plant);
    }
    return {seeds,ridge,rain,river,climate,plant,rim};
  }
  function environment(c,b,map,v,codes,flags){
    const {labels}=b.contour.plan;
    const climate=MapLab.climate.soil(c,b,map);
    for(let i=0;i<labels.length;i++)if(map.land[i]&&(flags.fixed?.[i]||!flags.rim[i]&&!flags.climate[labels[i]])){
      for(const key of ['bank','temperature','humidity'])climate[key][i]=v.climate[key][i];
    }
    const area=MapLab.biomes.classify(c,b,map,climate);
    area.counts.fill(0);
    for(let i=0;i<labels.length;i++){
      if(map.land[i]&&(flags.fixed?.[i]||!flags.rim[i]&&!flags.climate[labels[i]])){
        area.field[i]=v.area.field[i];area.lock[i]=v.area.lock[i];
      }
      if(area.field[i]!==255)area.counts[area.field[i]]++;
    }
    const env=MapLab.ecology.build(c,b,map,codes,v.data.name.replace(/-(eco|zones|ratio)(-bare)?(-warm)?$/,''),climate,area);
    const {data,vegetation}=env;
    let fixed=0,changed=0;
    for(let i=0;i<labels.length;i++)if(map.land[i]){
      if(flags.fixed?.[i]||!flags.rim[i]&&!flags.plant[labels[i]]){
        data.plants[i]=v.data.plants[i];
        fixed+=data.plants[i];
      }else changed+=data.plants[i];
    }
    if(fixed+changed>180000){
      let left=180000-fixed,remaining=changed;
      for(let i=0;i<labels.length;i++)if(data.plants[i]&&!flags.fixed?.[i]&&(flags.rim[i]||flags.plant[labels[i]])){
        if(left>0&&(left>=remaining||(core.noise(128,i,0)+1)*.5*remaining<left)){left--;}else data.plants[i]=0;
        remaining--;
      }
      changed=180000-fixed;
      env.area.warnings.push('保留未調整區域的植被，已限制新植被數量。');
    }
    data.plantCount=vegetation.count=fixed+changed;
    return env;
  }
  function surfaceOf(c,b,v,coast,flags){
    const {w,h,s,contour:{plan}}=b,{land,elevations}=coast;
    const {labels}=plan,base=v.terrain,alt=base.alt;
    const inland=core.coastDistance(land,w,h),original=v.z.slice();
    for(let i=0;i<land.length;i++){
      if(!land[i])original[i]=0;
      else if(!v.land[i])original[i]=elevations?.[i]?Math.round(elevations[i]*11800):
        Math.round(270+Math.min(1,inland[i]/(.11*s))*2270);
    }
    // 只在可變的陸塊使用輪廓山系。原圖標尺與高度約束仍由既有高度模式負責。
    const prior={z:original,passes:(v.passes||[]).filter(i=>land[i]),changed:flags.ridge};
    const relief=flags.chosen?MapLab.remodel.terrain(c,b,v,coast,flags,prior,inland):
      flags.ridge.includes(1)?MapLab.contourRelief.build(c,b,{w,h,land},inland,prior):prior;
    const {z}=relief;
    for(let i=0;i<land.length;i++)if(v.protect[i]===1)z[i]=v.z[i];
    const surface={...base,land,z};
    if(base.depth)surface.depth=base.depth.slice();
    if(alt){
      const copy=surface.alt={...alt};
      for(const key of ['heights','values','quality','positions','types','slope','reference','lower','upper','movable']){
        if(alt[key])copy[key]=alt[key].slice();
      }
      for(let i=0;i<land.length;i++)if(v.land[i]!==land[i]){
        const value=z[i]*c.elevation.config.ceiling/MapLab.elevation.top;
        copy.heights[i]=value;
        copy.quality[i]=copy.values[i]=copy.slope[i]=0;
        if(copy.positions)copy.positions[i]=0;
        if(copy.reference){
          copy.reference[i]=copy.lower[i]=copy.upper[i]=value;
          copy.movable[i]=0;
        }
      }
    }
    if(flags.chosen)MapLab.remodel.altitude(c,v,surface,flags,plan);
    return {surface,inland,passes:relief.passes.filter(i=>land[i])};
  }
  function tiles(b,v,surface,inland,wet,flags){
    const {land,z,depth,alt}=surface,{w,h,s}=b;
    const {labels}=b.contour.plan;
    const types=v.types.slice(),before=v.before.slice(),water=v.water.slice(),walk=v.walk.slice();
    const offshore=core.coastDistance(land.map(x=>1-x),w,h);
    const oldSea=core.coastDistance(v.land.map(x=>1-x),w,h);
    for(let i=0;i<land.length;i++){
      const k=labels[i];
      if(flags.fixed?.[i])continue;
      if(!land[i]){
        // 已校準的水深只在岸線真的改變且靠近新海岸時更新。
        if(!v.land[i]&&(flags.chosen||offshore[i]===oldSea[i]||Math.min(offshore[i],oldSea[i])>s*.048))continue;
        const type=offshore[i]<=s*.016?2:offshore[i]<=s*.044?1:0;
        types[i]=type;water[i]=1;before[i]=walk[i]=0;
        if(depth)depth[i]=[3200,800,90][type];
        if(alt){alt.heights[i]=-depth[i];alt.quality[i]=alt.values[i]=0;}
        continue;
      }
      if(depth)depth[i]=0;
      if(!flags.river[k]&&!flags.rim[i])continue;
      const e=z[i];
      let type;
      if(v.protect[i]===1)type=v.types[i];
      else if(v.land[i]&&alt)type=alt.types[i];
      else if(v.land[i]&&!flags.ridge[k]&&!v.wet[i]&&!flags.rim[i])type=v.types[i];
      else type=e>10300?8:e>7100?7:e>4650?6:inland[i]<=Math.max(1,s*.005)&&e<1050?3:e>2440?5:4;
      if(alt)alt.types[i]=type;
      types[i]=wet[i]?2:type;
      before[i]=+(type>=3&&type<7);
      walk[i]=+(before[i]&&!wet[i]);water[i]=+!!wet[i];
    }
    return {types,before,walk,water};
  }
  function rebuild(raw,c,v,forms,codes,advanced){
    const {w,h,s}=raw.b,edit=advanced?MapLab.remodel.coast(raw.b,v,c.workshop,forms,scopeMask):
      coast(raw.b,v,c.workshop,forms);
    const {land,bareLand,stats}=edit;
    const plan=MapLab.divisions.build({w,h,land},c.seed);
    if(raw.divisions)remap(raw.sourcePlan||raw.divisions,plan);
    const m=model(c);
    const flags=advanced?MapLab.remodel.controls(m,plan,v,edit,forms):controls(c,raw.b,plan,v,land,forms);
    if(advanced&&flags.allow.includes(1))m.contour.water=true;
    const runtime=contour.runtime(m,plan),seed=runtime.seed;
    runtime.seed=(k,part,zone)=>seed(k,part,zone)^Math.imul(flags.seeds[k]?.[part]||0,0x9e3779b9);
    const rainSeed=(k,_,zone)=>seed(k,'river',zone)^Math.imul(flags.seeds[k]?.rain||0,0x9e3779b9);
    const b={w,h,s,stages:raw.b.stages,contour:runtime,rainSeed};
    const {surface,inland,passes}=surfaceOf(m,b,v,edit,flags);
    const {z}=surface;
    const locked=flags.locked||v.protect.slice();
    if(!advanced&&!m.contour.release&&surface.locked)for(let i=0;i<locked.length;i++)if(surface.locked[i])locked[i]=1;
    // 河道的阻力與雨帶使用不同種子。局部重算不把其他陸塊的降雨帶進這一步。
    const {labels}=plan;
    const linked=advanced?c.workshop.chain:c.workshop.linked;
    const flow=MapLab.contourFlow.build(m,b,surface,locked,rain=>{
      if(!linked){
        for(const i of plan.cells)if(v.land[i]&&(flags.fixed?.[i]||!flags.rain[labels[i]]))rain[i]=v.rain[i];
        return;
      }
      const variation=MapLab.hydro.rainfall(c,b);
      for(const i of plan.cells){
        const salt=flags.seeds[labels[i]].rain;
        if(salt){
          const x=i%w*7/s,y=Math.floor(i/w)*7/s;
          variation[i]=1+.7*core.noise(salt,x,y)+.27*core.noise(salt+1,x*2,y*2);
        }
      }
      rain.set(MapLab.climate.precipitation(b,land,z,variation,c.environment));
      if(advanced)for(const i of plan.cells)if(flags.fixed[i])rain[i]=v.rain[i];
    });
    for(const i of plan.cells){
      if(flags.fixed?.[i]||!flags.river[labels[i]]){
        flow.wet[i]=v.wet[i];flow.q[i]=v.q[i];
      }else if(advanced&&!flags.allow[labels[i]])flow.wet[i]=0;
      if(advanced&&flow.wet[i]!==v.wet[i])stats.changedWater++;
    }
    const data=tiles(b,v,surface,inland,flow.wet,flags);
    const map={...v,...data,...flow,land,bareLand,sourceLand:v.sourceLand||v.land,z,
      terrain:surface,passes:passes.filter(i=>!flow.wet[i])};
    if(advanced){
      map.remodelStats=stats;map.seaEdit=edit.seaEdit;map.fixed=edit.fixed;
      map.remodelLand=v.land;
      if(c.ocean&&c.workshop.guards.length)map.fixedDepth=MapLab.waterMap.field(c,v,c.ocean);
    }else map.coastStats=stats;
    const envSettings=c.terrain?{...c,land:100*(advanced?plan.total:v.t.landTotal)/land.length}:c;
    map.rebuilt=environment(envSettings,b,map,v,codes,flags);
    if(!c.terrain){
      if(flags.river.includes(1)){
        map.drain=MapLab.strategy.drainage(raw.b,map,flow,flow.wet,raw.model);
        map.form=MapLab.morphology.measure(raw.b,map,flow);
      }
      delete map.sequence;delete map.down;delete map.filled;
    }
    return {map,plan};
  }
  function stage(raw,c,forms,{measure,scoreWorld,codes},advanced){
    const b={...raw.b,stages:{...raw.b.stages,workshop:c.workshop.version}};
    if(!c.terrain){
      const maps=raw.list.map(v=>rebuild(raw,c,v,forms,codes,advanced).map);
      const manualMask=b.manualMask?.slice()||new Uint8Array(b.w*b.h);
      for(const f of forms)for(const i of f.body)manualMask[i]=1;
      b.manualMask=manualMask;
      return {...scoreWorld({...raw,b,c,shore:maps[0].land},maps),forms};
    }
    const {map,plan}=rebuild(raw,c,raw.pick,forms,codes,advanced);
    // 測點和統計只看套用後的地格。原始底圖的交通與生態快取不再有效。
    if(b.contour)b.contour={plan};
    const pick=measure(c,b,map,null);
    if(b.contour)pick.survey=MapLab.contourSurvey.build(b,pick);
    return {c,b,shore:map.land,pick,list:[pick],forms,divisions:plan,sourcePlan:raw.sourcePlan||raw.divisions};
  }
  function build(raw,input,helpers){
    const workshop=validate(raw.c,input),c={...raw.c,workshop};
    const forms=islands.build(raw.b,workshop.groups);
    if(workshop.version===1)return stage(raw,c,forms,helpers,false);
    // 沒有第一階段的編輯時直接沿用底圖，單獨重抽海底不應重建任何陸地圖層。
    const edited=forms.length||workshop.coasts.length||workshop.rolls.length;
    const first=edited?stage(raw,c,forms,helpers,false):{...raw,c,forms,b:{...raw.b,stages:{...raw.b.stages,workshop:2}}};
    if(workshop.reshapes.length)return stage(first,c,forms,helpers,true);
    if(!workshop.guards.length)return first;
    const fixed=MapLab.remodel.mask(raw.b,workshop.guards);
    const list=first.list.map(v=>({...v,fixed,fixedDepth:c.ocean&&MapLab.waterMap.field(c,v,c.ocean)}));
    return {...first,list,pick:list[first.list.indexOf(first.pick)]};
  }
  return {defaults,layers,validate,preview,build,compact,initial};
})();
