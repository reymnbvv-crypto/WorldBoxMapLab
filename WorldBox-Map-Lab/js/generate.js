'use strict';
MapLab.generate=(()=>{
  const {core,coast,relief,hydro,routes,world}=MapLab;
  const previous=MapLab.biomes?{...core.defaults,version:MapLab.biomes.version,environment:MapLab.biomes.defaults}:core.defaults;
  const regional=c=>MapLab.atlas?.supports(c.version);
  const modern=c=>regional(c)||(MapLab.littoral&&c.version===MapLab.littoral.version);
  const defaults=MapLab.styles?{...previous,version:MapLab.atlas?.version||MapLab.littoral?.version||MapLab.styles.version,
    style:MapLab.styles.defaults,bay:'none',...(MapLab.atlas?.defaults||{}),...(MapLab.insular?.defaults||{})}:previous;
  // 構圖先在編輯器解算成海陸。重播只讀這次結果，參數另存供下次調整，
  // 不能把隨機世界的必要條件混入地形來源或再次執行構圖。
  function reconstruction(r,width,height){
    if(r?.version!==1||!['faithful','guided','free'].includes(r.mode)||
        !['image','drawing','random'].includes(r.source)||
        !Number.isInteger(r.keep)||r.keep<0||r.keep>255||
        ((r.height!==undefined||r.fixed!==undefined)&&(typeof r.height!=='string'||typeof r.fixed!=='string'))||
        r.controls?.version!=='0.6.11'||r.controls.width!==width||r.controls.height!==height||
        ['terrain','rebuild','adjust','workshop'].some(k=>Object.hasOwn(r.controls,k)))
      throw Error('世界重建模式、來源或尺寸無效。');
    const {version,mode,keep,source}=r;
    return {version,mode,keep,source,controls:settings(r.controls),
      ...(r.height!==undefined?{height:r.height,fixed:r.fixed}:{})};
  }
  // Keep source snapshots independent of the random layout form and its defaults.
  function sourceSettings(input){
    const {version,seed,width,height,rainSeed,density,riverWidth,terrain}=input;
    if(version!=='0.6.11')throw Error('外部地形設定須搭配 v0.6.11 地形版本。');
    if(input.adjust!==undefined||(input.lock??'free')!=='free'||input.strict||
      input.style?.sea||input.style?.plain||input.style?.basin||
      (input.boundary??'auto')!=='auto'||(input.islandCount??-1)!==-1)
      throw Error('外部地形僅支援原貌，無法套用局部調整或構圖必要條件。');
    const common={seed,width,height,rainSeed,density,riverWidth};
    core.config({...core.defaults,...common});
    if(terrain?.w!==width*64||terrain?.h!==height*64)throw Error('外部地形尺寸與世界設定不符。');
    const {latitude}=MapLab.insular.settings({latitude:input.latitude});
    const environment=MapLab.biomes.validate(input.environment,terrain.w,terrain.h);
    const hasElevation=input.elevation!==undefined;
    if(hasElevation){
      const flow=input.hydrology;
      if(input.contour!==undefined||!Array.isArray(input.divisions)||
         !terrain.layers||['z','minZ','maxZ','depth','river','biome'].some(k=>Object.hasOwn(terrain.layers,k)))
        throw Error('高度還原需要原始海陸與分區，不能同時指定其他高程或輪廓山系。');
      if(!flow||Object.keys(flow).length!==2||typeof flow.water!=='boolean'||
         !Number.isInteger(flow.lakes)||flow.lakes<0||flow.lakes>100)
        throw Error('高度圖的河湖設定不完整或超出範圍。');
    }else if(input.hydrology!==undefined||input.heightPlan!==undefined)throw Error('河湖或重算設定缺少高度來源。');
    return {version,...common,latitude,environment,terrain,
      ...(input.rebuild!==undefined?{rebuild:reconstruction(input.rebuild,width,height)}:{}),
      ...(input.ocean!==undefined?{ocean:MapLab.ocean.validate(input.ocean)}:{}),
      ...(input.imageImport!==undefined?{imageImport:MapLab.imageRecipe.validate(input.imageImport,width,height)}:{}),
      ...(hasElevation?{elevation:structuredClone(input.elevation),hydrology:{...input.hydrology}}:{}),
      ...(input.heightPlan!==undefined?{heightPlan:MapLab.heightPlan.validate(input)}:{}),
      ...(input.contour!==undefined?{contour:MapLab.contour.validate(input)}:{}),
      ...(input.divisions!==undefined?{divisions:input.divisions}:{})};
  }
  function settings(input){
    if(input.terrain!==undefined)return sourceSettings(input);
    if(input.rebuild!==undefined)throw Error('世界重建缺少海陸來源。');
    if(input.ocean!==undefined)throw Error('匯入水深設定缺少圖片來源。');
    if(input.elevation!==undefined||input.hydrology!==undefined||input.heightPlan!==undefined)throw Error('高度還原缺少原始海陸。');
    if(input.contour!==undefined)throw Error('輪廓生成需要原始地形。');
    if(input.divisions!==undefined)throw Error('陸塊分區只適用於外部地形。');
    const latest=MapLab.styles&&(modern(input)||input.version===MapLab.styles.version);
    if(input.adjust!==undefined&&input.version!=='0.6.11')throw Error('此版本無法重現局部重算設定。');
    if(!latest&&(!MapLab.biomes||input.version!==MapLab.biomes.version))return core.config(input);
    const c=core.config({...input,version:core.version},regional(input));
    const environment=MapLab.biomes.validate(input.environment,c.width*64,c.height*64);
    const result={...c,version:input.version,environment,...(latest?{style:MapLab.styles.validate(input.style)}:{}),
      ...(regional(input)?MapLab.atlas.settings(input):{})};
    if(input.adjust!==undefined)result.adjust=MapLab.adjust.validate(result,input.adjust);
    return result;
  }
  const stages=c=>c.workshop?{...stages({...c,workshop:undefined}),workshop:c.workshop.version,
    ...(c.workshop.sea||c.workshop.reshapes?.some?.(row=>row?.coast)?{ocean:1}:{})}:
    c.terrain?{...(c.rebuild!==undefined?{rebuild:1}:{}),...(c.ocean?{ocean:1}:{}),terrain:MapLab.terrain.version,rain:core.revisions.rain,latitude:1,...MapLab.biomes.revisions,
    ...(c.elevation!==undefined?{elevation:c.elevation?.config?.ramps?MapLab.elevation.rampVersion:MapLab.elevation.version,altitudeFlow:1}:{}),
    ...(c.elevation?.config?.landform!==undefined?{landform:MapLab.heightLandform.version}:{}),
    ...(c.heightPlan!==undefined?{heightPlan:MapLab.heightPlan.version}:{}),
    ...(c.contour!==undefined?MapLab.contour.stages(c.contour):{}),
    ...(c.divisions!==undefined?{divisions:MapLab.divisions.version}:{})}:
    c.environment?{...core.revisions,...MapLab.biomes.revisions,...(c.adjust?{adjust:1}:{}),...(c.style?{profile:1,regions:1,scoring:1}:{}),
    ...(regional(c)?MapLab.atlas.stages(c.version):modern(c)?{shoreline:1,ridges:1,drainage:1,form:1}:{})}:core.revisions;
  const worldName=(c,id)=>'WB-'+c.width+'x'+c.height+'-'+core.seed(c,'layout').toString(36)+'-'+
    (c.style?(c.style.mix.filter(Boolean).length>1?'mix':'')+MapLab.styles.ids[MapLab.styles.lead(c.style)]+'-':'')+id+(regional(c)?'-r'+c.version.slice(2).replace('.',''):modern(c)?'-r65':'');
  const names={natural:'原始地形',bridge:'保留陸橋',channel:'開通海峽'};
  const codes=['deep_ocean','close_ocean','shallow_waters','sand','soil_low:grass_low','soil_high:grass_high','hills','mountains','summit'];
  function encodeTiles(w,h,types,name){
    const ids=new Map(),tiles=new Uint16Array(types.length);
    for(let i=0;i<types.length;i++){
      const t=codes[types[i]];
      if(!ids.has(t))ids.set(t,ids.size);
      tiles[i]=ids.get(t);
    }
    return {...world.measure(w,h,[...ids.keys()],tiles),ice:new Set(),generated:true,version:17,name};
  }
  function mapTiles(c,b,protect,{land,z,depth,alt},inland,wet){
    const {w,h,s}=b;
    const bands=b.modern?MapLab.littoral.bands(c,b,land,inland,z):null;
    const offshore=bands||depth?null:core.distance(land.map(t=>1-t),w,h);
    const types=new Uint8Array(land.length),before=types.slice(),walk=types.slice(),water=types.slice();
    for(let i=0;i<land.length;i++){
      const e=z[i];
      const sand=bands?bands[i]===3:inland[i]<=Math.max(1,s*.005)&&e<900;
      let type;
      if(land[i])type=alt?alt.types[i]:e>10300?8:e>7100?7:e>4650?6:sand?3:e>2440?5:4;
      else if(depth)type=depth[i]>2000?0:depth[i]>200?1:2;
      else type=bands?bands[i]:offshore[i]>s*.044?0:offshore[i]>s*.016?1:2;
      types[i]=wet[i]?2:type;
      before[i]=+(type>=3&&type<7);
      walk[i]=+(before[i]&&!wet[i]);water[i]=+(types[i]<=2);
      if((protect[i]===1&&!walk[i])||(protect[i]===2&&!water[i]))throw Error('通道保護失敗。');
    }
    return {types,before,walk,water};
  }
  function constraints(c,v,t){
    const reasons=[];
    if(c.strict&&t.counts[1]!==c.count)reasons.push('要求 '+c.count+' 塊主要大陸，實際 '+t.counts[1]+' 塊');
    if(c.lock==='land'&&(v.id!=='bridge'||t.road.width<c.bridge))reasons.push('未保留指定陸橋');
    if(['split','water'].includes(c.lock)&&(v.id!=='channel'||t.ship.width<c.channel))reasons.push('未保留指定海峽');
    if(c.lock==='split'&&!t.separated)reasons.push('兩端仍有陸地相連，或端點落在水中');
    return reasons;
  }
  function candidate(c,b,shore,model,rain,id,reference){
    const v=coast.variant(c,b,b.originalShore||shore,id,reference),{land}=v,{w,h}=b;
    // Run crossings on the original shore so a new island never changes
    // the bridge footprint or gets erased by a variant's bay carving.
    if(b.manual)for(const f of b.manual){
      MapLab.adjust.check(b,f.body,land,v.protect);
      for(const i of f.body)land[i]=1;
    }
    const {z,inland}=relief.heights(b,model,v);
    return populate(c,b,v,{surface:{w,h,land,z},inland},rain,model);
  }
  // Both sources enter here at the pre-drainage surface. Only a procedural
  // model may erode the height field or rely on generated region plans.
  function populate(c,b,v,{surface,inland},rain,model){
    const {w,h,land,z,locked}=surface;
    if(c.environment)rain=MapLab.climate.precipitation(b,land,z,rain,c.environment);
    const flow=b.modern?MapLab.drainage.route(c,b,v,z,rain,model.runoff):hydro.drain(land,w,h,z,rain,model?.runoff,!!c.terrain);
    const lakeDepth=b.atlas?MapLab.drainage.lakeDepth(b,z,flow,c.adjust?.riverSeed):440;
    const threshold=hydro.threshold(c,b)*(b.atlas?MapLab.drainage.riverScale(b,z,flow,lakeDepth):1);
    const {water:wet,suppressed,omitted}=hydro.rivers(b,locked?{land,protect:locked}:v,z,flow,threshold,c.riverWidth,lakeDepth);
    if(b.atlas)flow.omitted=omitted;
    if(b.modern)for(const i of flow.sequence)if(wet[i]&&flow.filled[i]-z[i]>lakeDepth)wet[i]=2;
    const {types,before,walk,water}=mapTiles(c,b,v.protect,surface,inland,wet);
    const result={...v,terrain:surface,types,before,walk,water,z,q:Float32Array.from(flow.q),wet,suppressed,threshold,rain,lakeDepth};
    if(c.style)result.drain=MapLab.strategy.drainage(b,result,flow,wet,model);
    if(b.modern)result.form=MapLab.morphology.measure(b,result,flow);
    return result;
  }
  function external(c,cache){
    const resolved=MapLab.terrain.resolve(c.terrain),{w,h,land}=resolved.surface;
    if(c.rebuild?.height!==undefined){
      if(!c.contour)throw Error('固定高程需要輪廓山系。');
      const {z,locked}=MapLab.terrain.unpack({version:1,w,h,layers:{
        land:c.terrain.layers.land,z:c.rebuild.height,locked:c.rebuild.fixed}});
      resolved.reference={z,locked};
    }
    if(c.elevation!==undefined)resolved.surface=MapLab.elevation.reference(c.elevation,resolved.surface);
    const old=((c.contour&&!cache?.c.elevation)||(c.elevation&&cache?.c.elevation))&&cache?.c.terrain;
    const same=old&&old.w===w&&old.h===h&&old.layers.land===c.terrain.layers.land;
    const divisions=same?cache.divisions.rebuild(c.seed,c.divisions):MapLab.divisions.build(resolved.surface,c.seed,c.divisions);
    if(c.divisions!==undefined)c.divisions=divisions.overrides();
    // Copy only validated keys. Encoded strings are immutable, the input object isn't.
    c.terrain={...c.terrain,layers:{...c.terrain.layers}};
    const b={w,h,s:Math.min(w,h),stages:stages(c)};
    const v={id:'natural',land,protect:new Uint8Array(w*h)};
    const map=c.elevation?heights(c,b,v,resolved,divisions,same?cache:null):
      c.contour?interior(c,b,v,resolved,divisions,same?cache:null):
      populate(c,b,v,resolved,hydro.rainfall(c,b));
    const pick=measure(c,b,map,null);
    if(b.contour)pick.survey=MapLab.contourSurvey.build(b,pick);
    return {c,b,shore:land,list:[pick],pick,divisions};
  }
  function heights(c,b,v,{surface,inland},plan,cache){
    const model=MapLab.heightPlan.model(c),limits=c.heightPlan?.limits;
    const work=b.contour=MapLab.contour.runtime(model,plan);
    const keys=work.keys=MapLab.contour.keys(model);
    // 同一輪廓的兩張圖也可能有完全不同的高程。先驗證來源，快取只沿用相同標尺和取樣。
    const prior=cache?.b.contour,old=cache?.c;
    keys.height=JSON.stringify([c.elevation.config,limits,keys.relief]);
    const same=prior&&prior.keys.height===keys.height&&old.elevation.values===c.elevation.values&&
      old.elevation.positions===c.elevation.positions&&
      old.elevation.quality===c.elevation.quality&&old.terrain.layers.locked===c.terrain.layers.locked&&
      old.terrain.layers.confidence===c.terrain.layers.confidence;
    const map=work.height=same?prior.height:limits?MapLab.heightRelief.build(model,b,surface,inland):
      {surface:MapLab.elevation.label(surface,c.elevation.config),passes:[]};
    const locked=c.hydrology.water?map.surface.locked||v.protect:map.surface.land;
    const reuse=same&&prior.keys.flow===keys.flow;
    const flow=work.flow=reuse?prior.flow:MapLab.contourFlow.build(model,b,map.surface,locked);
    const passes=map.passes.filter(i=>!flow.wet[i]);
    return finish(c,b,v,map.surface,inland,flow,passes,cache,reuse);
  }
  function interior(c,b,v,{surface,inland,reference},plan,cache){
    const work=b.contour=MapLab.contour.runtime(c,plan);
    const prior=cache?.b.contour,keys=work.keys=MapLab.contour.keys(c);
    const same=prior&&prior.keys.relief===keys.relief&&c.rebuild?.height===cache.c.rebuild?.height&&
      c.rebuild?.fixed===cache.c.rebuild?.fixed;
    const partial=!same&&prior?.keys.globalRelief===keys.globalRelief?
      {...prior.relief,changed:MapLab.contour.reliefChanges(plan,cache.c,c)}:null;
    const relief=work.relief=same?prior.relief:MapLab.contourRelief.build(c,b,surface,inland,partial);
    const fresh={...surface,z:relief.z};
    if(reference){
      fresh.z=relief.z.slice();
      for(let i=0;i<fresh.z.length;i++)if(reference.locked[i])fresh.z[i]=reference.z[i];
    }
    const locked=!c.contour.water?surface.land:c.contour.release||!surface.locked?v.protect:surface.locked;
    const sameFlow=same&&prior.keys.flow===keys.flow&&c.terrain.layers.locked===cache.c.terrain.layers.locked;
    const flow=work.flow=sameFlow?prior.flow:MapLab.contourFlow.build(c,b,fresh,locked);
    const reuse=sameFlow&&c.terrain.layers.depth===cache.c.terrain.layers.depth;
    return finish(c,b,v,fresh,inland,flow,relief.passes,cache,reuse);
  }
  function finish(c,b,v,surface,inland,flow,passes,cache,reuse){
    const work=b.contour,{keys}=work,prior=cache?.b.contour;
    if(reuse){
      work.traffic=cache.pick.t;
      if(prior.keys.climate===keys.climate){
        work.climate=cache.pick.climate;
        if(prior.keys.biomes===keys.biomes)work.distribution=cache.pick.distribution;
      }
    }
    const tiles=work.tiles=reuse?prior.tiles:mapTiles(c,b,v.protect,surface,inland,flow.wet);
    return {...v,terrain:surface,z:surface.z,...tiles,...flow,passes};
  }
  function measure(c,b,v,points,maps){
    const {land,types,before,walk,water,wet,q,id}=v,{w,h}=b;
    const t=b.contour?.traffic||routes.diagnose(w,h,land,walk,water,points,b.atlas||c.terrain?b:null);
    const name=worldName(c,c.contour?'contour':c.terrain?'terrain':id);
    // Automatic latitude uses the real source area, never the random layout slider.
    const climate=c.terrain?{...c,land:100*t.landTotal/land.length}:c;
    const env=v.rebuilt|| (c.environment?MapLab.ecology.build(climate,b,v,codes,name,b.contour?.climate,b.contour?.distribution):{data:encodeTiles(w,h,types,name)});
    if(v.rebuilt)delete v.rebuilt;
    const ratio=1-env.data.water/types.length;
    if(c.terrain)return {...v,t,ratio,...env,reasons:[],score:null};
    const [a,d]=points;
    if(b.stages?.traffic>=3)MapLab.probes.ship(c,b,maps,points,v,t);
    if(b.atlas)MapLab.geography.inspect(c,b,v,t);
    const pre=routes.path(before,w,a,d);
    const cut=!t.road.cells.length&&pre&&!(b.stages?.traffic>=3&&t.road.invalid)?routes.firstCut(before,wet,q,w,a,d):-1;
    const reasons=constraints(c,v,t);
    if(b.atlas)reasons.push(...t.violations);
    const delta=Math.abs(t.counts[1]-c.count);
    const score=routes.score(t,c.mode)-delta*14-Math.abs(ratio*100-c.land)*.45;
    return {...v,points,t,cut,pre,score,reasons,...env,ratio};
  }
  function sharedPoints(c,b,maps){
    if(b.atlas){
      const f=b.gate,points=f.points.slice(),w=b.w;
      // Select common anchors once, before measuring any variant. A river
      // must never cause a silent move to the opposite bank in just one map.
      const stable=b.stages.traffic>=3;
      if(stable)MapLab.probes.water(c,b,maps,points);
      for(let j=0;j<(stable?2:4);j++){
        const i=points[j],ground=j<2;
        if(maps.every(m=>ground?m.walk[i]:!m.land[i]))continue;
        if(!ground&&(f.inner||c.bay!=='none'||c.lock!=='free'))continue;
        const side=j===0?-1:1;
        let best=Infinity;
        for(let a=0;a<w*b.h;a++){
          if(ground){
            if(maps[1].protect[a]!==1||!maps.every(m=>m.walk[a]))continue;
            const across=(Math.floor(a/w)-f.y)*f.u-(a%w-f.x)*f.v;
            if(side*across<2)continue;
          }else if(!maps.every(m=>!m.land[a])||a===points[5-j])continue;
          const cost=(a%w-i%w)**2+(Math.floor(a/w)-Math.floor(i/w))**2;
          if(cost<best){best=cost;points[j]=a;}
        }
      }
      return points;
    }
    const {points,A,B,at,inner,span}=coast.gate(c,b);
    if(c.style&&!inner&&c.bay==='none'&&c.lock==='free'){
      // A map without carved bays needs open-water probes beyond the uncut coast.
      for(const [j,sign] of [[2,1],[3,-1]]){
        search:for(let z=B;z<span;z++)for(let step=0;step<=A;step++){
          const t=Math.ceil(step/2)*(step%2?1:-1),i=at(t,z*sign);
          if(b.modern&&maps[2].protect[i]!==2)continue;
          if(maps.every(m=>m.land[i]===0)){points[j]=i;break search;}
        }
      }
    }
    // Choose fixed dry test cells in the bridge footprint, close to each plain's centre.
    for(const j of [0,1]){
      const sign=j?1:-1;
      search:for(let d=0;d<A*.46;d++)for(let z=0;z<c.bridge;z++){
        const i=at(sign*(A-d),Math.ceil(z/2)*(z%2?-1:1));
        if(maps.every(m=>m.walk[i])){points[j]=i;break search;}
      }
    }
    return points;
  }
  function run(input,cache){
    // 既有演算法先重建底圖。調整結果不可混入下次使用的地形與水文快取。
    const c=settings(input);
    const ready=input.workshop?.sea&&MapLab.waterMap.reuse(input,c,cache);
    if(ready)return MapLab.waterMap.apply(ready,codes);
    const raw=baseWorld(c,cache?.c.workshop?cache.base:cache?.beforeOcean||cache);
    if(input.workshop===undefined)return c.ocean?MapLab.waterMap.apply(raw,codes):raw;
    const result=MapLab.workshop.build(raw,input.workshop,{measure,scoreWorld,codes});
    if(raw.b.w*raw.b.h<=262144)result.base=raw;
    return MapLab.waterMap.apply(result,codes);
  }
  function baseWorld(c,cache){
    // An imported surface has no procedural layout, shared gate or variants.
    // Neither source may reuse another source's cached world.
    if(c.terrain)return external(c,cache);
    if(cache?.c.terrain)cache=null;
    // Reranking must not redraw a single tile or change the user's selection.
    if(c.style&&cache?.c.style){
      const terrain=({mode,style,...rest})=>JSON.stringify([rest,{...style,weights:null}]);
      if(terrain(c)===terrain(cache.c))return {...cache,c,...MapLab.strategy.rank(c,cache.list)};
    }
    // Changes below the water balance reuse all three drainage and traffic solutions.
    if(c.environment&&cache?.c.environment){
      const upstream=({environment:e,latitude,...base})=>JSON.stringify([base,e.wind,e.rainfall,e.shadow]);
      if(upstream(c)===upstream(cache.c)){
        const old=cache.c.environment,keep=c.latitude===cache.c.latitude&&c.environment.heat===old.heat&&c.environment.climateSeed===old.climateSeed;
        const list=cache.list.map(v=>({...v,...MapLab.ecology.build(c,cache.b,v,codes,
          worldName(c,v.id),keep?v.climate:null)}));
        return {...cache,c,list,pick:list.find(v=>v.id===cache.pick.id)};
      }
    }
    const key=JSON.stringify([c.version,c.seed,c.width,c.height,c.count,c.land,c.distribution,c.shape,c.arms,c.lock==='split',c.bay,c.depth,c.focus,
      c.adjust?.shelfSeed||0,c.adjust?.islands||[],c.style&&[{...c.style,weights:null},c.channel],regional(c)&&[{...MapLab.atlas.settings(c),latitude:undefined},c.lock]]);
    const same=cache&&cache.key===key;
    const base=same?cache.b:regional(c)?MapLab.atlas.base(c):coast.base(c);
    const reuse=same&&cache.c.detail===c.detail&&cache.c.coastSeed===c.coastSeed;
    // A coast reroll gets fresh mouths and islands without mutating the cached world.
    const b=base.atlas&&!reuse?MapLab.atlas.finish(c,base):base;
    const shore=reuse?cache.shore:b.atlas?b.shore:coast.detail(c,b);
    const model=same&&(reuse||!b.big)&&['relief','passes','ridgeSeed'].every(k=>c[k]===cache.c[k])?cache.model:relief.model(c,b);
    const rain=same&&cache.c.rainSeed===c.rainSeed?cache.rain:hydro.rainfall(c,b);
    const maps=[];
    for(const id of Object.keys(names))maps.push(candidate(c,b,shore,model,rain,id,maps[0]));
    return scoreWorld({key,c,b,shore,model,rain},maps);
  }
  function scoreWorld({key,c,b,shore,model,rain},maps){
    const points=sharedPoints(c,b,maps);
    const list=maps.map(v=>measure(c,b,v,points,maps));
    const [natural,bridge,channel]=list;
    const {at,A,B}=b.atlas?b.gate:coast.gate(c,b);
    function middleBlock(cells,blocked){
      const k=Math.floor(cells.length/2);
      for(let d=0;d<=k;d++)for(const i of [cells[k-d],cells[k+d]])if(i!=null&&blocked(i))return i;
    }
    for(const v of list){
      let edits=0;
      for(let i=0;i<v.types.length;i++)edits+=+(natural.types[i]!==v.types[i]);
      v.edits=edits;v.score-=15*edits/v.types.length;
      const [a,d]=v.points;
      v.landBlock=v.cut>=0?v.cut:middleBlock(bridge.t.road.cells,i=>!v.walk[i]);
      v.shipBlock=middleBlock(channel.t.ship.cells,i=>!v.water[i]);
      if(b.stages?.traffic>=3){
        if(v.t.road.invalid)v.landBlock=undefined;
        if(v.t.ship.invalid||v.t.ship.unavailable||v.t.ship.local)v.shipBlock=undefined;
      }
      if(b.atlas){
        MapLab.straits.section(b,v);
        v.pairValid=!!(v.land[a]&&v.land[d]);
        continue;
      }
      const ground=!!v.walk[at(0,0)],limit=ground?B:A;
      v.cross=0;v.crossLand=ground;
      for(const sign of [-1,1])for(let z=sign<0?0:1;z<=limit;z++){
        const i=ground?at(0,z*sign):at(z*sign,0);
        if(ground?!v.walk[i]:!v.water[i])break;
        v.cross++;
      }
      v.pairValid=!!(v.land[a]&&v.land[d]);
    }
    if(c.style){
      MapLab.strategy.analyse(c,b,list);
      return {key,c,b,shore,model,rain,...MapLab.strategy.rank(c,list)};
    }
    const eligible=list.filter(v=>!v.reasons.length);
    const ranked=[...eligible].sort((a,b)=>b.score-a.score);
    const requested={land:bridge,water:channel,split:channel}[c.lock]||natural;
    const pick=c.mode==='natural'||(c.bay==='none'&&c.lock==='free'&&c.mode==='balance'&&!natural.reasons.length)?requested:(ranked[0]||requested);
    return {key,c,b,shore,model,rain,list,pick};
  }
  function snapshot(result,selected){
    const c=result.c.terrain?structuredClone(result.c):result.c;
    // Pre-division settings round-trip unchanged until a user assigns a count.
    if(c.terrain){
      const rules=(result.sourcePlan||result.divisions).overrides();
      if((c.contour||c.elevation)&&JSON.stringify(c.divisions)!==JSON.stringify(rules))throw Error('請先套用分區並生成地形，再儲存設定。');
      if(rules.length||c.divisions!==undefined)c.divisions=rules;
    }
    return {settings:c,stages:stages(c),variant:selected.id};
  }
  function restore(json,cache){
    if(!json?.settings||!json.stages||!Object.hasOwn(names,json.variant))throw Error('設定檔缺少方案或階段版本。');
    const expected=stages(json.settings),hasTerrain=json.settings.terrain!==undefined;
    if(hasTerrain!==Object.hasOwn(json.stages,'terrain')||
      Object.hasOwn(expected,'workshop')!==Object.hasOwn(json.stages,'workshop')||
      ['elevation','altitudeFlow','landform','heightPlan','ocean'].some(k=>Object.hasOwn(expected,k)!==Object.hasOwn(json.stages,k))||
      Object.keys(MapLab.contour.revisions).some(k=>Object.hasOwn(expected,k)!==Object.hasOwn(json.stages,k))||
      Object.hasOwn(expected,'divisions')!==Object.hasOwn(json.stages,'divisions')||
      (hasTerrain&&(json.variant!=='natural'||Object.keys(json.stages).length!==Object.keys(expected).length))||
      !Object.entries(expected).every(([k,v])=>json.stages[k]===v))
      throw Error('設定檔缺少方案或階段版本不相容。');
    const result=run(json.settings,cache);
    return {result,selected:result.list.find(v=>v.id===json.variant)};
  }
  return {names,codes,defaults,encodeTiles,run,snapshot,restore,baseSettings:settings};
})();
