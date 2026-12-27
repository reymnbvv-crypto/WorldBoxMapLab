'use strict';
MapLab.ecology=(()=>{
  const {seed,random,noise,clamp}=MapLab.core;
  const {rows,codes}=MapLab.biomes;
  const assets=new Map();
  for(let k=0;k<rows.length;k++)for(let j=0;j<2;j++)assets.set(codes[k][j],rows[k][5+j]);
  // 土壤與植被數都可能因重算而改變。以原始陸地面積分配上限，不能因
  // 另一塊的候選數增減或全圖剛跨過 18 萬株，就重新抽取這一塊的植被。
  function thin(b,plants,count,local){
    const {cells,start,total,sizes}=b.contour.plan;
    if(total<=180000)return count;
    const priority=new Float32Array(plants.length),candidates=[];
    for(let k=1;k<sizes.length;k++){
      const lo=start[k],hi=start[k+1];
      const cap=Math.floor(hi*180000/total)-Math.floor(lo*180000/total);
      candidates.length=0;
      for(let j=lo;j<hi;j++){
        const i=cells[j];
        if(plants[i])candidates.push(i);
      }
      if(candidates.length<=cap)continue;
      for(const i of candidates)priority[i]=noise(local[i]+31,i%b.w,Math.floor(i/b.w));
      candidates.sort((a,d)=>priority[a]-priority[d]||a-d);
      for(let j=cap;j<candidates.length;j++)plants[candidates[j]]=0;
      count-=candidates.length-cap;
    }
    return count;
  }
  function populate(c,b,v,climate,area){
    const {w,h,s}=b,{temperature,humidity}=climate,{field}=area,{types,protect}=v;
    const e=c.environment,k=seed(c,'plant'),rand=random(k);
    const regional=b.contour&&e.vegetation&&MapLab.climate.contourSeeds(b,'plant',k);
    const patches=regional&&MapLab.climate.contourField(b,regional,16/s);
    const ice=new Set(),plants=new Uint8Array(types.length),missing=new Map();
    let count=0;
    for(let i=0;i<types.length;i++){
      if(e.snow&&types[i]>=7&&temperature[i]<e.snow*.0048)ice.add(i);
      if(!e.vegetation||field[i]===255||protect[i])continue;
      const row=rows[field[i]],high=types[i]===5;
      if(!row[high?6:5]){
        const code=codes[field[i]][+high];
        missing.set(code,(missing.get(code)||0)+1);continue;
      }
      const x=i%w,y=Math.floor(i/w);
      const patch=clamp(.67+(patches?patches[i]:noise(k,x*16/s,y*16/s))*.65,.1,1.3);
      const chance=.0036*e.vegetation*patch*(high?1.4:.83)*(.36+humidity[i])*(field[i]===3?.5:1);
      const draw=regional?(noise(regional.local[i]+13,x,y)+1)*.5:rand();
      if(draw<chance){plants[i]=1;count++;}
    }
    // Keep object JSON below the existing 64 MiB decompression budget without favouring a map edge.
    if(b.contour&&count){
      const before=count;
      count=thin(b,plants,count,regional.local);
      if(count<before)area.warnings.push('依原始陸塊面積分配植被上限，保留 '+count+' 株。');
    }else if(count>180000){
      let left=180000,remaining=count;
      for(let i=0;i<plants.length;i++)if(plants[i]){
        if(rand()*remaining<left)left--;else plants[i]=0;
        remaining--;
      }
      count=180000;area.warnings.push('大圖植被已等機率抽樣至 180,000 筆。');
    }
    return {ice,plants,count,missing};
  }
  function build(c,b,v,baseCodes,name,previous,classification){
    const climate=previous||MapLab.climate.soil(c,b,v);
    const distribution=classification||MapLab.biomes.classify(c,b,v,climate);
    // 植被超額是本次計算的警告，不應留在可重用的群系配額內。
    const area=b.contour?{...distribution,warnings:distribution.warnings.slice()}:distribution;
    const vegetation=populate(c,b,v,climate,area);
    const tiles=new Uint16Array(v.types.length),ids=new Map();
    // 固定對照表讓其他陸塊與海格保有相同的數值索引。草原已列在基本地格內。
    if(b.contour)for(const code of [...baseCodes,...codes.flat()])if(!ids.has(code))ids.set(code,ids.size);
    for(let i=0;i<tiles.length;i++){
      const type=v.types[i],k=area.field[i];
      const code=type===4||type===5?codes[k]?.[type-4]:baseCodes[type];
      if(!code)throw Error('未知地格 ('+i%b.w+', '+Math.floor(i/b.w)+')。請檢查群系設定或改用草原。');
      if(!ids.has(code))ids.set(code,ids.size);
      tiles[i]=ids.get(code);
    }
    const tag={natural:'eco',custom:'zones',ratio:'ratio'}[c.environment.mode]+
      (c.environment.vegetation?'':'-bare')+(c.environment.snow?'':'-warm');
    const data={...MapLab.world.measure(b.w,b.h,[...ids.keys()],tiles),ice:vegetation.ice,
      plants:vegetation.plants,plantCount:vegetation.count,generated:true,version:17,name:name+'-'+tag};
    return {climate,area,vegetation,data,...(b.contour?{distribution}:{})};
  }
  function buildings(target){
    const objects=[];
    for(let i=0;i<target.tiles.length;i++){
      if(!target.plants[i])continue;
      const asset_id=assets.get(target.map[target.tiles[i]]);
      if(!asset_id||target.ice.has(i))throw Error('植被位置無效 ('+i%target.w+', '+Math.floor(i/target.w)+')。');
      objects.push({mainX:i%target.w,mainY:Math.floor(i/target.w),asset_id,frameID:0,health:10,id:objects.length+2});
    }
    if(objects.length!==target.plantCount)throw Error('植被摘要數量與實際物件不符。');
    return objects;
  }
  // 來自六份 v17 樣本的其他完整字串。手動繪製及輸出可使用，生成器與植被配置仍沿用原有清單。
  const sampled=[
    'lava3','pit_close_ocean','pit_deep_ocean',
    'pit_shallow_waters','sand:field','soil_high',
    'soil_high:field','soil_low','soil_low:field',
    'close_ocean:ice','close_ocean:snow_block','close_ocean:snow_sand',
    'deep_ocean:ice','deep_ocean:snow_block','hills:snow_block',
    'hills:snow_hills','lava0','lava1',
    'lava2','mountains:snow_block','mountains:snow_hills',
    'pit_close_ocean:ice','sand:snow_block','sand:snow_sand',
    'shallow_waters:ice','shallow_waters:snow_block','shallow_waters:snow_hills',
    'shallow_waters:snow_sand','soil_high:frozen_low','soil_high:ice',
    'soil_high:mushroom_low','soil_high:permafrost_low','soil_high:snow_block',
    'soil_high:snow_hills','soil_low:frozen_high','soil_low:grass_high',
    'soil_low:ice','soil_low:permafrost_high','soil_low:snow_block',
    'soil_low:snow_hills','soil_low:snow_sand',
  ];
  function validateTiles(target,baseCodes){
    const unknown=new Set(target.map.filter(key=>!assets.has(key)&&!baseCodes.includes(key)&&!sampled.includes(key)));
    if(!unknown.size)return;
    const samples=[];let count=0;
    for(let i=0;i<target.tiles.length;i++)if(unknown.has(target.map[target.tiles[i]])){
      if(samples.length<6)samples.push('('+i%target.w+', '+Math.floor(i/target.w)+')');
      count++;
    }
    if(count)throw Error('共 '+count+' 格未核對地格，位置包括 '+samples.join('、')+'。請在「自然環境」改選已核對群系，或沿用 v0.3 草原地格。');
  }
  const known=new Set([...assets.values()].filter(Boolean));
  // Observed in version 17 resaves. Recognize these variants without planting them.
  known.add('savanna_tree_big_1');
  known.add('swamp_plant_big');
  // Ignore object order and IDs when comparing a generated world with a resave.
  function positions(objects,w,h){
    const cells=new Map();
    for(const p of objects||[]){
      if(!known.has(p?.asset_id))continue;
      const x=p.mainX??0,y=p.mainY??0;
      if(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&x<w&&y>=0&&y<h)cells.set(y*w+x,p.asset_id);
    }
    return cells;
  }
  function compare(a,b){
    const cells=t=>t.plants?positions(buildings(t),t.w,t.h):t.plantPositions||new Map();
    const left=cells(a),right=cells(b);
    let changed=0;
    for(const [i,asset] of left)if(right.get(i)!==asset)changed++;
    for(const i of right.keys())if(!left.has(i))changed++;
    return {before:left.size,after:right.size,changed};
  }
  return {assets,sampled,populate,build,buildings,validateTiles,positions,compare};
})();
