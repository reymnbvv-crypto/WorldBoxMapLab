'use strict';
// 圖片與隨機世界共用。每次重抽從原始海陸開始，河湖生成後的水面不參與。
MapLab.naturalize=(()=>{
  const {clamp,groups,coastDistance,noise,random,seed}=MapLab.core;

  // 只容許沿既有海岸進退。八鄰環中海、陸各有一段，且兩者都有
  // 上下左右的鄰格，翻轉中心格前後，兩側的四向連通關係都不變。
  function simple(a,i,w){
    const sum=a[i-1]+a[i+1]+a[i-w]+a[i+w];
    if(!sum||sum===4)return false;
    let turns=0;
    if(a[i-w]!==a[i-w+1])turns++;
    if(a[i-w+1]!==a[i+1])turns++;
    if(a[i+1]!==a[i+w+1])turns++;
    if(a[i+w+1]!==a[i+w])turns++;
    if(a[i+w]!==a[i+w-1])turns++;
    if(a[i+w-1]!==a[i-1])turns++;
    if(a[i-1]!==a[i-w-1])turns++;
    if(a[i-w-1]!==a[i-w])turns++;
    return turns===2;
  }
  // i 是斷面第一格，d 沿斷面，step 沿通道。兩頭還能往前走才算通道，
  // 避免把單格鋸齒都誤當成地峽或海峽。
  function crossing(a,i,d,step,span=1){
    const v=a[i];
    if(a[i-d]===v)return 0;
    let width=0,left=false,right=false;
    while(width<3&&a[i+width*d]===v){
      const j=i+width*d;
      left||=a[j-step]===v&&a[j-step*span]===v;
      right||=a[j+step]===v&&a[j+step*span]===v;
      width++;
    }
    return left&&right&&a[i+width*d]!==v?width:0;
  }
  // 鎖定三格以內的通道及兩岸。更寬的通道在每次收窄時也重查。
  function reserve(a,i,d,step,blocked){
    const width=crossing(a,i,d,step,2);
    if(width)for(let j=-1;j<=width;j++)blocked[i+j*d]=1;
  }
  // 封閉水域原樣保留。保留島嶼時連同外圈一格都鎖定，避免長出新岬角。
  function locks({w,h,land,protect,scope,keepIslands=true},water){
    const sea=groups(water,w,h),edge=new Uint8Array(sea.sizes.length);
    for(let x=0;x<w;x++)edge[sea.labels[x]]=edge[sea.labels[land.length-1-x]]=1;
    for(let y=0;y<h;y++)edge[sea.labels[y*w]]=edge[sea.labels[y*w+w-1]]=1;
    const dry=keepIslands&&groups(land,w,h),blocked=new Uint8Array(land.length);
    for(let i=0;i<land.length;i++){
      const x=i%w;
      if(x<3||x>=w-3||i<3*w||i>=land.length-3*w||(scope&&!scope[i]))blocked[i]=1;
      if(protect?.[i]||(land[i]?dry&&dry.sizes[dry.labels[i]]<Math.max(32,dry.total*.1):!edge[sea.labels[i]])){
        blocked[i]=1;
        if(x)blocked[i-1]=1;
        if(x<w-1)blocked[i+1]=1;
        if(i>=w)blocked[i-w]=1;
        if(i<land.length-w)blocked[i+w]=1;
      }
    }
    for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
      const i=y*w+x;
      if(x<w-3)reserve(land,i,1,w,blocked);
      if(y<h-3)reserve(land,i,w,1,blocked);
    }
    return blocked;
  }
  function coast({w,h,land,seed:draw=0,strength},water,blocked,result){
    const s=Math.min(w,h),k=seed({seed:draw},'shoreline');
    const span=clamp(s*.034,5,24),power=strength/100,amplitude=span*power;
    // 有號距離平滑原始鋸齒。沿海分段改變擾動幅度，大片灣岬和小岬角用不同尺度。
    const d=coastDistance(land,w,h),sea=coastDistance(water,w,h);
    for(let i=0;i<d.length;i++)d[i]=land[i]?d[i]-.5:.5-sea[i];
    // 逐漸收斂到受保護或未選取的岸段，避免在界線上留下斷崖。
    const space=coastDistance(blocked.map(v=>1-v),w,h);
    const bands=Array.from({length:Math.ceil(amplitude+2)},()=>[]);
    for(let i=0;i<land.length;i++){
      const gap=Math.abs(d[i]);
      if(blocked[i]||gap>=amplitude+2)continue;
      const blur=(d[i-1]+d[i+1]+d[i-w]+d[i+w]+d[i-2]+d[i+2]+d[i-2*w]+d[i+2*w]+
        d[i-1-w]+d[i+1-w]+d[i-1+w]+d[i+1+w])/12;
      const x=(i%w)/span,y=Math.floor(i/w)/span;
      // 扭曲採樣方向，避免沿格線形成平行的突起。
      const u=x+.64*noise(k,x*.72,y*.72),v=y+.64*noise(k+1,x*.72,y*.72);
      const envelope=.83+.34*noise(k+2,x*.24,y*.24);
      const push=.82*noise(k+3,u*.83,v*.83)+.41*noise(k+4,u*1.75,v*1.75)+
        .19*noise(k+5,u*4,v*4)+.075*noise(k+6,x*8,y*8);
      const score=d[i]+clamp(space[i]/(.7*span))*(
        Math.min(1,8*power)*(blur-d[i])+amplitude*clamp(push*envelope,-1,1));
      if(land[i]!==+(score>0))bands[Math.floor(gap)].push(i);
    }
    // 由岸向兩側逐層改動，第一輪未連到岸的斜角可在第二輪補齊。
    const a=result.land;
    for(const cells of bands)for(let pass=0;pass<2;pass++){
      for(const i of cells){
        if(a[i]!==land[i]||!simple(a,i,w))continue;
        if(crossing(a,i,1,w)||crossing(a,i,-1,w)||crossing(a,i,w,1)||crossing(a,i,-w,1))continue;
        a[i]^=1;
        if(a[i])result.added++;else result.removed++;
      }
    }
  }
  // 沿海選址，沿外伸岬角方向或沿岸排列。獨立於海岸種子，換伴島不改大陸。
  function companions({w,h,land:original,shelf,shelfSeed=0},blocked,result){
    const {land,heights}=result,s=Math.min(w,h),level=shelf/100;
    const key=seed({seed:shelfSeed},'shore-islets');
    // 只有少量陸地或海面時，伴島不可占滿剩餘空間。
    const area=land.reduce((a,v)=>a+v,0),limit=Math.floor(Math.min(area,land.length-area)*.1);
    if(limit<6)return;
    const offshore=coastDistance(land.map(v=>1-v),w,h);
    const scale=clamp(s*.014,2.7,11),step=Math.max(2,Math.floor(s/160));
    const sites=[],used=[];
    for(let y=4;y<h-4;y+=step)for(let x=4;x<w-4;x+=step){
      const i=y*w+x,d=offshore[i];
      // 各候選點分別取樣。新增局部保護範圍，不改變遠方候選的排序和輪廓。
      if(blocked[i]||d<scale*2.4||d>scale*5.2||(1+noise(key+17,x,y))*.5>.24)continue;
      const dx=offshore[i+2]-offshore[i-2],dy=offshore[i+2*w]-offshore[i-2*w];
      if(dx*dx+dy*dy<8)continue;
      const angle=Math.atan2(dy,dx);
      const rank=.5*noise(key+31,x,y)+.4*noise(key+11,x/(scale*9),y/(scale*9))-.12*Math.abs(d/scale-3.3);
      sites.push({x,y,angle,rank});
    }
    sites.sort((a,b)=>b.rank-a.rank);
    const target=Math.ceil(level*Math.sqrt(w*h)/(scale*12));
    // 長窄選取範圍可能處處放不下島，限制完整輪廓試算次數。
    for(const site of sites.slice(0,Math.max(128,target*24))){
      if(used.length>=target||result.isletCells+6>limit)break;
      if(used.some(p=>Math.hypot(p.x-site.x,p.y-site.y)<scale*9))continue;
      const rand=random(key+Math.imul(site.y*w+site.x,0x9e3779b9));
      let {x,y,angle}=site,minor=scale*(.75+.48*rand());
      if(rand()<.5)angle+=Math.PI*(rand()<.5?-.48:.48);
      const count=1+Math.floor(rand()*3.8),bend=(rand()-.5)*.8;
      for(let j=0;j<count&&minor>=1.4;j++){
        const major=minor*(1.23+.77*rand()),co=Math.cos(angle),si=Math.sin(angle);
        const f={x,y,i:y*w+x,major,minor,co,si,key:Math.floor(rand()*4294967296),
          target:Math.round(Math.PI*major*minor)};
        const island=MapLab.insular.shape({w,h,s},null,f);
        if(!island||result.isletCells+island.body.length>limit||island.body.some(i=>original[i]||blocked[i]||offshore[i]<3.5))break;
        // 依島心向外逐格長出。第一格建立新島，其餘格不可切斷或封閉水域。
        let size=0;
        for(const i of island.body){
          if(size&&!simple(land,i,w))break;
          land[i]=1;size++;
        }
        if(size!==island.body.length){
          for(let n=0;n<size;n++)land[island.body[n]]=0;
          break;
        }
        for(const i of island.body){
          const dx=i%w-x,dy=Math.floor(i/w)-y;
          const u=(dx*co+dy*si)/major,v=(dy*co-dx*si)/minor;
          const ridge=clamp(1-Math.hypot(u,v-island.bow*(u*u-.25)-.13*Math.sin(u*4+island.phase)));
          heights[i]=.06+ridge*(.32+.17*noise(f.key+3,u*3,v*2));
          for(let t=-2;t<=2;t++)blocked.fill(1,i+t*w-2,i+t*w+3);
        }
        if(!j)used.push(site);
        result.islets++;result.isletCells+=size;
        const reach=major*(2.2+rand());
        x+=Math.round(co*reach);y+=Math.round(si*reach);angle+=bend;
        minor*=.51+.32*rand();
        if(x<3||y<3||x>=w-3||y>=h-3)break;
      }
    }
  }
  function run(options){
    const {w,h,land,scope,protect,strength=0,shelf=0}=options,n=w*h;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||land?.length!==n||
      scope&&scope.length!==n||protect&&protect.length!==n)throw Error('海岸自然化的海陸、範圍或保護圖層尺寸不符。');
    if(![strength,shelf].every(t=>Number.isFinite(t)&&t>=0&&t<=100))throw Error('海岸強度和伴島密度須在 0 至 100 之間。');
    const result={land:new Uint8Array(land),heights:new Float32Array(n),added:0,removed:0,islets:0,isletCells:0};
    if(!strength&&!shelf||!land.includes(0)||!land.includes(1))return result;
    const water=land.map(v=>1-v),blocked=locks(options,water);
    if(strength)coast(options,water,blocked,result);
    if(shelf)companions(options,blocked,result);
    return result;
  }
  return {run};
})();
