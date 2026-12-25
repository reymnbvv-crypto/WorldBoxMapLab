'use strict';
// 分區只使用原始陸塊，不讀取生成後的河道、可通行區或遊戲地格。
MapLab.divisions=(()=>{
  const version=1,limit=16;
  function checkCount(size,count){
    if(!Number.isInteger(count)||count<1||count>Math.min(size,limit))
      throw Error('分區數量超出範圍。每塊陸地最多可分 '+Math.min(size,limit)+' 區。');
  }
  function rulesFor(data,rules){
    const {sizes,start,cells,labels}=data;
    if(!Array.isArray(rules)||rules.length>=sizes.length)throw Error('陸塊分區清單無效。');
    const custom=new Map();
    for(const rule of rules){
      const {key,count}=rule||{},k=labels[key];
      if(!Number.isInteger(key)||!k||cells[start[k]]!==key||custom.has(key)||
         Object.keys(rule).length!==2)throw Error('分區指定的陸塊不存在、重複或格式錯誤。');
      checkCount(sizes[k],count);
      custom.set(key,count);
    }
    return custom;
  }

  // 先從明顯的腹地開始。若還需要更多區，在離現有中心較遠、較寬闊的陸地補點。
  // 每次只更新有變短的四向陸路。即使是單格蛇形陸地，距離也不會因 16 位元溢位。
  function expand(d,k,sites,count,dist,queue){
    const {labels,room,w,cells,start,natural}=d;
    const lo=start[k],hi=start[k+1],radius=room[sites[0]];
    for(let j=lo;j<hi;j++)dist[cells[j]]=0;
    let tail=0,step=0,basin;
    function visit(i){
      if(labels[i]===k&&natural[i]===basin&&(!dist[i]||dist[i]>step)){
        dist[i]=step;queue[tail++]=i;
      }
    }
    for(const i of sites){dist[i]=1;queue[tail++]=i;}
    while(sites.length<count){
      for(let j=0;j<tail;j++){
        const i=queue[j],x=i%w;
        basin=natural[i];
        step=dist[i]+1;
        if(x)visit(i-1);
        if(x+1<w)visit(i+1);
        visit(i-w);visit(i+w);
      }
      let best=-1,score=-1;
      for(let j=lo;j<hi;j++){
        const i=cells[j],v=(dist[i]-1)*(radius+Math.min(2*radius,room[i]*4));
        if(v>score){score=v;best=i;}
      }
      sites.push(best);dist[best]=1;queue[0]=best;tail=1;
    }
  }

  // 在各自然分區內依累積路程向外生長。每走一步最多增加 16，以環狀佇列處理。
  // 進入同一格的代價相同，最先抵達的父格已有最小距離，故每格只入列一次。
  function grow(d,k,sites,next){
    const {labels,zones,room,w,cells,start,natural}=d;
    const slots=17,front=new Int32Array(slots).fill(-1),back=new Int32Array(slots);
    let left=0,time=0;
    function enqueue(i,t,zone){
      const b=t%slots;
      if(front[b]<0)front[b]=i;else next[back[b]]=i;
      back[b]=i;next[i]=-1;zones[i]=zone;left++;
    }
    function visit(i,zone){
      if(labels[i]===k&&!zones[i]&&natural[i]===natural[sites[zone-1]])
        enqueue(i,time+4+Math.round(12/room[i]),zone);
    }
    for(let j=start[k];j<start[k+1];j++)zones[cells[j]]=0;
    // 先保留所有種子，即使相鄰，也保證每區至少一格。
    for(let j=0;j<sites.length;j++)enqueue(sites[j],0,j+1);
    while(left){
      const b=time%slots,i=front[b];
      if(i<0){time++;continue;}
      front[b]=next[i];left--;
      const x=i%w,zone=zones[i];
      if(x)visit(i-1,zone);
      if(x+1<w)visit(i+1,zone);
      visit(i-w,zone);visit(i+w,zone);
    }
  }

  // 將補點後偏向邊緣的中心拉回所屬區域。幾何重心可能落海，中心一定選在本區陸格。
  function relax(d,k,sites){
    const {zones,w,cells,start,room}=d,m=sites.length;
    const points=Array.from({length:m},()=>({n:0,x:0,y:0,depth:0,score:Infinity}));
    for(let j=start[k];j<start[k+1];j++){
      const i=cells[j],p=points[zones[i]-1];
      p.n++;p.x+=i%w;p.y+=Math.floor(i/w);
      p.depth=Math.max(p.depth,room[i]);
    }
    for(const p of points){p.x/=p.n;p.y/=p.n;}
    for(let j=start[k];j<start[k+1];j++){
      const i=cells[j],p=points[zones[i]-1];
      const distance=(i%w-p.x)**2+(Math.floor(i/w)-p.y)**2+(p.depth-room[i])**2*.5;
      if(distance<p.score){p.score=distance;p.center=i;}
    }
    if(points.every((p,j)=>p.center===sites[j]))return false;
    for(let j=0;j<m;j++)sites[j]=points[j].center;
    return true;
  }

  function build(source,seed,rules=[]){
    return allocate(MapLab.landmasses.analyse(source),seed,rules);
  }
  // 只有輪廓完全相同時才沿用既有骨架。另建區號與統計，避免改寫前一版地圖。
  function allocate(physical,seed,rules,prior){
    if(typeof seed!=='string'||!seed.trim()||seed.length>64)throw Error('分區需要有效的世界種子。');
    const data={...physical};
    const {w,h,sizes,order,start,cells,labels,describe}=data;
    const custom=rulesFor(data,rules);
    const zones=data.zones=(prior?.zones||data.natural).slice(),cache=new Map();
    // 只在使用者查看時建立區域統計。極端碎島圖用緊密陣列儲存區數與補點位置。
    const amounts=prior?prior.amounts.slice():new Uint8Array(sizes.length).fill(1);
    let totalZones=prior?.totalZones??order.length,centers=prior?.centers?.slice(),dist,queue;
    if(!prior)for(const k of order){
      if(sizes[k]<32)break;
      amounts[k]=describe(k).cores.length;
      totalZones+=amounts[k]-1;
    }
    function assign(k,count){
      cache.delete(k);
      if(count===amounts[k])return;
      const m=describe(k),auto=m.cores.length;
      if(count===auto||count===1){
        for(let j=start[k];j<start[k+1];j++){
          const i=cells[j];
          zones[i]=count===1?1:data.natural[i];
        }
      }else{
        const sites=m.cores.slice(0,count).map(c=>c.center);
        dist??=new Int32Array(w*h);
        if(count<auto)MapLab.landmasses.flood(data,k,sites,zones,dist);
        else{
          queue??=new Int32Array(sizes[order[0]]);
          centers??=new Int32Array(cells.length);
          expand(data,k,sites,count,dist,queue);
          grow(data,k,sites,dist);
          for(let pass=0;pass<2&&relax(data,k,sites);pass++)grow(data,k,sites,dist);
          centers.set(sites,start[k]);
        }
      }
      totalZones+=count-amounts[k];
      amounts[k]=count;
    }
    // 新增或移除指定區數時，只重劃變更的陸塊。各分區的種子由新世界種子另行推導。
    if(prior)for(const key of prior.custom.keys())if(!custom.has(key)){
      const k=labels[key];
      assign(k,describe(k).cores.length);
    }
    for(const [key,count] of custom)assign(labels[key],count);

    function region(m,index,center,size){
      const id=m.key+'-'+(index+1);
      const stream=part=>MapLab.core.seed({seed},'division/'+version+'/'+id+'/'+part);
      const seeds={ridge:stream('ridge'),river:stream('river'),climate:stream('climate'),plant:stream('plant')};
      return {id,center,size,seeds,neighbors:[]};
    }
    function get(k){
      if(cache.has(k))return cache.get(k);
      const m=describe(k),auto=m.cores.length,count=amounts[k];
      const regions=Array.from({length:count},(_,j)=>
        region(m,j,count>auto?centers[start[k]+j]:m.cores[j].center,count===1?m.size:0));
      if(count>1){
        const borders=new Uint32Array(count*count);
        for(let j=start[k];j<start[k+1];j++){
          const i=cells[j],a=zones[i]-1;
          regions[a].size++;
          if(i%w&&labels[i-1]===k)borders[a*count+zones[i-1]-1]++;
          if(labels[i-w]===k)borders[a*count+zones[i-w]-1]++;
        }
        for(let a=0;a<count;a++)for(let b=0;b<count;b++)if(a!==b){
          const length=borders[a*count+b]+borders[b*count+a];
          if(length)regions[a].neighbors.push({id:regions[b].id,length});
        }
      }
      const result={...m,auto,count,custom:custom.has(m.key),max:Math.min(limit,m.size),regions};
      if(m.size>=32)cache.set(k,result);
      return result;
    }
    function set(k,count){
      const {size,key,cores}=describe(k);
      if(count!==null)checkCount(size,count);
      assign(k,count??cores.length);
      if(count===null)custom.delete(key);else custom.set(key,count);
      return get(k);
    }
    function overrides(){
      return Array.from(custom,([key,count])=>({key,count})).sort((a,b)=>a.key-b.key);
    }
    return {...data,get,set,overrides,
      rebuild:(nextSeed,nextRules)=>allocate(physical,nextSeed,nextRules,{zones,amounts,centers,totalZones,custom}),
      get totalZones(){return totalZones;}};
  }
  return {version,build};
})();
