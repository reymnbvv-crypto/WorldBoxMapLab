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
    const plan=b.contour?.plan,regional=plan&&new Uint32Array(plan.sizes.length);
    if(plan&&(e.transition||e.mode==='ratio'))for(const k of plan.order)regional[k]=seedB^b.contour.seed(k,'climate',0);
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
        if(plan&&plan.labels[i]!==plan.labels[y*w+x])continue;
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
      if(e.transition){
        const key=(plan?regional[plan.labels[i]]:seedB)+71*k;
        a+=e.transition*.00062*(noise(key,x*scale,y*scale)+.38*noise(key+1,x*scale*3.2,y*scale*3.2));
      }
      return a;
    }
    const remaining=[],byMass=plan&&e.mode==='ratio';
    for(const i of soil){
      if(lock[i])counts[field[i]]++;
      else if(!byMass)remaining.push(i);
    }
    let goals=null;
    if(e.mode==='ratio'){
      // Prefer each patch over its strongest alternative. Bucket rankings keep large maps linear per species.
      const best=new Float32Array(types.length).fill(-Infinity),second=best.slice(),preferred=new Uint8Array(types.length);
      const links=new Int32Array(types.length),head=new Int32Array(32768).fill(-1);
      function allocate(target,fixed){
        if(!remaining.length)return;
        const quota=fixed?shares(remaining.length,target.map((n,k)=>Math.max(0,n-fixed[k]))):target.slice();
        const order=active.filter(k=>quota[k]).sort((a,b)=>quota[a]-quota[b]||a-b);
        if(order.length===1){
          for(const i of remaining)field[i]=order[0];
          counts[order[0]]+=remaining.length;
          return;
        }
        for(const i of remaining)for(const k of order){
          const value=affinity(i,k);
          if(value>best[i]){second[i]=best[i];best[i]=value;preferred[i]=k;}
          else if(value>second[i])second[i]=value;
        }
        for(const k of order){
          // 小島只造訪有值的桶，避免每一塊都掃過 32,768 個位置。
          const sparse=remaining.length<512?[]:null;
          for(const i of remaining)if(field[i]===255){
            const diff=preferred[i]===k?best[i]-second[i]:affinity(i,k)-best[i];
            const slot=clamp(Math.round(16384+diff*5100),0,32767);
            if(sparse&&head[slot]===-1)sparse.push(slot);
            links[i]=head[slot];head[slot]=i;
          }
          if(sparse)sparse.sort((a,b)=>a-b);
          for(let j=(sparse||head).length-1;j>=0&&quota[k];j--){
            for(let i=head[sparse?sparse[j]:j];i!==-1&&quota[k];i=links[i]){
              field[i]=k;counts[k]++;quota[k]--;
            }
          }
          if(sparse)for(const k of sparse)head[k]=-1;
          else head.fill(-1);
        }
      }
      let excess=false;
      if(!byMass){
        goals=shares(soil.length,e.weights);
        allocate(goals,counts);
        excess=goals.some((n,k)=>counts[k]!==n);
      }else{
        // 只共用相同土壤格數的目標值。核心、缺額及候選排名都在各陸塊內結算。
        const {start,cells,order}=plan,targets=new Map(),fixed=rows.map(()=>0);
        // 當某群系的期望格數不足一格，不能讓每座小島都把尾數給同一種群系。
        // 累積權重的取整起點由該陸塊種子決定。各類誤差不滿一格，總數仍等於土格數。
        const units=active.flatMap(k=>Array(e.weights[k]).fill(k)),weight=units.length;
        const smallest=Math.min(...active.map(k=>e.weights[k]));
        function fractional(total,offset){
          let acc=weight-1-offset,used=0;
          return e.weights.map(n=>{
            acc+=total*n;
            const next=Math.floor(acc/weight),cells=next-used;
            used=next;return cells;
          });
        }
        goals=rows.map(()=>0);
        for(const label of order){
          remaining.length=0;fixed.fill(0);
          let total=0;
          for(let j=start[label];j<start[label+1];j++){
            const i=cells[j];
            if(types[i]!==4&&types[i]!==5)continue;
            total++;
            if(lock[i])fixed[field[i]]++;
            else remaining.push(i);
          }
          if(!total)continue;
          const offset=Math.floor(regional[label]*weight/4294967296);
          if(total===1){
            const single=units[offset];
            goals[single]++;
            if(remaining.length){field[remaining[0]]=single;counts[single]++;}
            else if(!fixed[single])excess=true;
            continue;
          }
          let target;
          if(total*smallest<weight)target=fractional(total,offset);
          else{
            if(!targets.has(total))targets.set(total,shares(total,e.weights));
            target=targets.get(total);
          }
          for(let k=0;k<rows.length;k++){
            goals[k]+=target[k];
            if(fixed[k]>target[k])excess=true;
          }
          allocate(target,total===remaining.length?null:fixed);
        }
      }
      if(excess)warnings.push('已保留指定核心。部分群系超過配額，餘額按其他群系缺額分配。');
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
          const neighbors=around.slice();
          for(const j of [i-w-1,i+w-1,i-w+1,i+w+1]){
            if(Math.abs(j%w-i%w)===1&&(!plan||plan.labels[j]===plan.labels[i]))neighbors.push(old[j]);
          }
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
