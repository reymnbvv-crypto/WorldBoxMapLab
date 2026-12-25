'use strict';
MapLab.biomes=(()=>{
  const {clamp,seed,random,noise}=MapLab.core;
  // IDs correspond to the 46 high/low combinations observed in v17. Climate optima are design parameters.
  // [id, heat, moisture, typical elevation, default weight, low-soil plant, high-soil plant]
  const rows=[
    ['grass',.57,.43,.20,32,'green_herb','tree_green_1'],
    ['savanna',.82,.34,.19,12,'savanna_plant','savanna_tree_1'],
    ['jungle',.88,.74,.24,11,'jungle_plant','jungle_tree'],
    ['desert',.83,.105,.18,10,'desert_plant','desert_tree'],
    ['lemon',.75,.52,.2,0],
    ['permafrost',.10,.40,.32,9,'snow_plant','pine_tree'],
    ['swamp',.64,.84,.12,5,'swamp_plant','swamp_tree'],
    ['crystal',.26,.50,.36,0,null,'crystal_tree'],
    ['enchanted',.55,.68,.25,0,'flower','enchanted_tree'],
    ['corrupted',.37,.31,.22,0,null,'corrupted_plant'],
    ['infernal',.93,.12,.34,0,'flame_flower','infernal_tree'],
    ['candy',.59,.61,.18,0,'candy_plant','candy_tree'],
    ['mushroom',.47,.78,.17,0,'mushroom_tree','mushroom_tree'],
    ['wasteland',.45,.08,.26,0,'wasteland_flower','wasteland_tree'],
    ['birch',.32,.49,.27,9,'birch_plant','birch_tree'],
    ['maple',.46,.65,.25,7,'maple_plant','maple_tree'],
    ['rocklands',.37,.21,.39,5],
    ['garlic',.61,.54,.23,0,'garlic_plant','garlic_tree'],
    ['flower',.67,.60,.16,0,'flower_tree_3','flower_tree_2'],
    ['celestial',.47,.58,.32,0,'celestial_plant','celestial_tree_small'],
    ['clover',.48,.53,.16,0,'clover_tree','clover_plant'],
    ['singularity',.31,.28,.30,0],
    ['paradox',.74,.44,.29,0]
  ];
  const codes=rows.map(([key])=>['soil_low:'+key+'_low','soil_high:'+key+'_high']);
  const biomeId=Object.fromEntries(rows.map(([id],k)=>[id,k]));
  const defaults={wind:'W',shadow:68,rainfall:100,heat:50,transition:52,vegetation:42,snow:32,
    mode:'natural',weights:rows.map(r=>r[4]),zones:[],climateSeed:0,biomeSeed:0,plantSeed:0};
  const version='0.5.0';
  const revisions={climate:1,biome:1,plant:1};
  function validate(e,w,h){
    const fail=msg=>{throw Error(msg);};
    const valid=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
    if(!e||!['W','E','N','S'].includes(e.wind)||!['natural','ratio','custom'].includes(e.mode))fail('氣候或群系模式無效。');
    for(const key of ['shadow','heat','transition','vegetation','snow','rainfall','climateSeed','biomeSeed','plantSeed']){
      if(!valid(e[key],key==='rainfall'?10:0,key==='rainfall'?200:key.endsWith('Seed')?9999999:100))fail('環境參數超出範圍（'+key+'）。');
    }
    if(!Array.isArray(e.weights)||e.weights.length!==rows.length||!e.weights.every(n=>valid(n,0,100))||!e.weights.some(n=>n>0))fail('請至少啟用一種群系，權重須為 0 到 100 的整數。');
    if(!Array.isArray(e.zones)||e.zones.length>64)fail('群系核心最多 64 個。');
    const zones=e.zones.map(({x,y,r,id})=>{
      if(!valid(x,0,w-1)||!valid(y,0,h-1)||!valid(r,1,256)||!valid(id,0,rows.length-1))fail('群系核心超出地圖或資料無效，請調整尺寸或移除核心。');
      return {x,y,r,id};
    });
    return {...Object.fromEntries(Object.keys(defaults).map(k=>[k,e[k]])),weights:e.weights.slice(),zones};
  }
  function shares(n,weights){
    const total=weights.reduce((a,b)=>a+b,0),ideal=weights.map(w=>w*n/total),quota=ideal.map(Math.floor);
    const order=weights.map((_,k)=>k).sort((a,b)=>(ideal[b]-quota[b])-(ideal[a]-quota[a])||a-b);
    const left=n-quota.reduce((a,b)=>a+b,0);
    for(let j=0;j<left;j++)quota[order[j]]++;
    return quota;
  }
  function classify(c,b,v,climate){
    const e=c.environment,{w,h,s}=b,{types,z}=v,{temperature,humidity,bank}=climate;
    const seedB=seed(c,'biome'),rand=random(seedB);
    const active=rows.map((_,k)=>k).filter(k=>e.weights[k]>0);
    const field=new Uint8Array(w*h).fill(255),lock=new Uint8Array(w*h),soil=[];
    for(let i=0;i<types.length;i++)if(types[i]===4||types[i]===5)soil.push(i);
    const counts=rows.map(()=>0),warnings=[];
    const zones=e.mode==='natural'?[]:e.zones;
    const bias=new Float32Array(types.length),hint=new Uint8Array(types.length).fill(255);
    for(const {x,y,r,id} of zones){
      let hits=0;
      for(let Y=Math.max(0,y-2*r);Y<=Math.min(h-1,y+2*r);Y++)for(let X=Math.max(0,x-2*r);X<=Math.min(w-1,x+2*r);X++){
        const i=Y*w+X;
        if(types[i]!==4&&types[i]!==5)continue;
        const d=Math.hypot(x-X,y-Y)/r;
        if(d<=1){lock[i]=1;field[i]=id;hits++;}
        else if(d<2&&!lock[i]){hint[i]=id;bias[i]=.52*(2-d)**2;}
      }
      if(!hits)warnings.push('核心 ('+x+', '+y+') 未覆蓋可用土壤。');
    }
    if(!soil.length)warnings.push('本圖沒有可用土壤。');
    const anchors=rows.map(()=>[rand()*w,rand()*h]);
    const scale=1/(.12*s);
    function affinity(i,k){
      const r=rows[k],x=i%w,y=Math.floor(i/w),[cx,cy]=anchors[k];
      const dt=temperature[i]-r[1],dm=humidity[i]-r[2],dz=z[i]*.0001-r[3];
      let a=-1.65*dt*dt-(k===5?.16:1)*dm*dm-.47*dz*dz;
      if(k===6)a+=.095*bank[i]-.088*clamp((z[i]-1150)/1200)-.052*(1-bank[i]);
      if(!r[4])a+=.23-1.6*(((cx-x)/w)**2+((cy-y)/h)**2);
      if(hint[i]===k)a+=bias[i];
      // Bounded perturbation: an uncontested core cannot flip even at maximum transition strength.
      if(e.transition)a+=e.transition*.00062*(noise(seedB+71*k,x*scale,y*scale)+
        .38*noise(seedB+71*k+1,x*scale*3.2,y*scale*3.2));
      return a;
    }
    const remaining=[];
    for(const i of soil){
      if(lock[i])counts[field[i]]++;
      else remaining.push(i);
    }
    let goals=null;
    if(e.mode==='ratio'){
      goals=shares(soil.length,e.weights);
      const deficits=goals.map((n,k)=>Math.max(0,n-counts[k]));
      const quota=remaining.length?shares(remaining.length,deficits):deficits.map(()=>0);
      const order=active.filter(k=>quota[k]).sort((a,b)=>quota[a]-quota[b]||a-b);
      // Prefer each patch over its strongest alternative. Bucket rankings keep large maps linear per species.
      const best=new Float32Array(types.length).fill(-Infinity),second=best.slice(),preferred=new Uint8Array(types.length);
      for(const i of remaining)for(const k of order){
        const value=affinity(i,k);
        if(value>best[i]){second[i]=best[i];best[i]=value;preferred[i]=k;}
        else if(value>second[i])second[i]=value;
      }
      const links=new Int32Array(types.length),head=new Int32Array(32768);
      for(const k of order){
        head.fill(-1);
        for(const i of remaining)if(field[i]===255){
          const diff=preferred[i]===k?best[i]-second[i]:affinity(i,k)-best[i];
          const slot=clamp(Math.round(16384+diff*5100),0,32767);
          links[i]=head[slot];head[slot]=i;
        }
        for(let j=head.length-1;j>=0&&quota[k];j--)for(let i=head[j];i!==-1&&quota[k];i=links[i]){
          field[i]=k;counts[k]++;quota[k]--;
        }
      }
      if(goals.some((n,k)=>counts[k]!==n))warnings.push('已保留指定核心。部分群系超過配額，餘額按其他群系缺額分配。');
    }else{
      for(const i of remaining){
        let best=-Infinity,id=active[0];
        for(const k of active){
          const value=affinity(i,k);
          if(value>best){best=value;id=k;}
        }
        if(e.mode==='custom'&&hint[i]!==255&&affinity(i,hint[i])>best)id=hint[i];
        field[i]=id;counts[id]++;
      }
      // Remove isolated specks, keeping locked cores, banks and coastlines intact.
      if(e.transition){
        const old=field.slice();
        for(const i of remaining){
          const k=old[i];
          if(bank[i]>.35)continue;
          const left=i%w>0,right=(i+1)%w>0;
          const around=[left?old[i-1]:255,right?old[i+1]:255,old[i-w]??255,old[i+w]??255];
          if(around.includes(k))continue;
          const neighbors=[...around,...(left?[old[i-w-1],old[i+w-1]]:[]),...(right?[old[i-w+1],old[i+w+1]]:[])];
          let other=k,votes=1;
          for(const t of around)if(t!==255){
            const total=neighbors.filter(j=>j===t).length;
            if(total>votes){votes=total;other=t;}
          }
          if(other===k)continue;
          field[i]=other;counts[k]--;counts[other]++;
        }
      }
    }
    return {field,lock,counts,goals,total:soil.length,warnings};
  }
  return {rows,codes,biomeId,defaults,version,revisions,validate,shares,classify};
})();
