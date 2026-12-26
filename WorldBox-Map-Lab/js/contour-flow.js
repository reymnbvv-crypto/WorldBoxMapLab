'use strict';
// 圖片輪廓的降雨、排水與可見河湖。原圖和高度皆唯讀。
MapLab.contourFlow=(()=>{
  const {clamp,noise}=MapLab.core;
  const riverKey=(c,seed,k)=>seed(k,'river')^Math.imul(c.rainSeed||0,2654435761);
  function weather(c,b,{land,z}){
    const {w,h,s,contour:{plan,seed}}=b,{labels,zones,start,cells,sizes}=plan;
    const {wind,shadow,rainfall}=c.environment,{mix,spread}=c.contour;
    const runoff=mix.reduce((a,v,i)=>a+v*[.86,.96,1.14,.78,1][i],0)/mix.reduce((a,v)=>a+v,0);
    const rain=new Float32Array(w*h),resistance=new Float32Array(w*h);
    const local=new Uint32Array(17),scale=Math.max(4,.024*s);
    // 同陸塊共用大尺度雨帶和谷地阻力。分區只調節局地降水，不阻擋水流。
    for(let k=1;k<sizes.length;k++){
      const key=riverKey(c,seed,k),rainSeed=b.rainSeed||seed,cloud=riverKey(c,rainSeed,k);
      let known=0;
      for(let j=start[k];j<start[k+1];j++){
        const i=cells[j],zone=zones[i],x=i%w/scale,y=Math.floor(i/w)/scale;
        if(!(known&(1<<zone))){
          local[zone]=sizes[k]<32?cloud:rainSeed(k,'river',zone);
          known|=1<<zone;
        }
        rain[i]=1+.49*noise(cloud,x*.13,y*.13)+.19*noise(cloud+1,x*.36,y*.36)+
          .34*spread/100*noise(local[zone],x*.23,y*.23);
        const u=x+.61*noise(key+2,x*.55,y*.56),v=y+.61*noise(key+3,x*.55,y*.56);
        const edge=Math.min(i%w,w-1-i%w,Math.floor(i/w),h-1-Math.floor(i/w));
        resistance[i]=Math.exp(1.63*noise(key+4,u,v)+.78*noise(key+5,x*2.2,y*2.2)+
          1.18*noise(key+6,u*.46,v*.46)+1.7*clamp(1-edge/scale));
      }
    }
    const horizontal=wind==='W'||wind==='E',reverse=wind==='E'||wind==='N';
    const steps=horizontal?w:h,cross=horizontal?h:w,across=horizontal?w:1;
    const stride=(reverse?-1:1)*(horizontal?1:w);
    let front=new Float32Array(cross),next=front.slice();
    for(let d=0;d<steps;d++){
      const pos=(reverse?steps-1-d:d)*(horizontal?1:w);
      for(let t=0;t<cross;t++){
        const i=pos+t*across;
        if(!land[i])continue;
        // 海面重置水氣。圖框外無假想海平面，隔海或只在對角接觸的島不共享雨影。
        const k=labels[i],p=i-stride;
        let incoming=1,rise=d?z[i]:0;
        if(d&&labels[p]===k){
          rise=Math.max(0,z[i]-z[p]);
          const left=t&&labels[p-across]===k?front[t-1]:front[t];
          const right=t+1<cross&&labels[p+across]===k?front[t+1]:front[t];
          incoming=.70*front[t]+.15*(left+right);
        }
        const variation=rain[i],lift=rise*shadow*.0000026;
        const loss=incoming*(1-Math.exp(-1.05/s*(.52+.51*variation)-lift));
        next[t]=incoming-loss+(1-incoming)*.56/s;
        rain[i]=rainfall*.01*runoff*(.15+incoming*(.32+.65*variation)+Math.min(2.8,loss*s*.26));
      }
      [front,next]=[next,front];
    }
    return {rain,resistance};
  }

  // 移除中心格後，周圍一圈的陸地若無法四向繞行，就保留這格。
  // 可涵蓋直線和轉角的單格地峽，並保留最細的半島尖端。
  function protect({w,h,land},locked){
    const dry=locked.slice();
    for(let i=0;i<land.length;i++)if(land[i]){
      const x=i%w,l=x&&land[i-1],r=x+1<w?land[i+1]:0;
      const u=i>=w?land[i-w]:0,d=i+w<w*h?land[i+w]:0;
      const degree=l+r+u+d;
      const links=(l&&u&&land[i-w-1])+(l&&d&&land[i+w-1])+
        (r&&u&&land[i-w+1])+(r&&d&&land[i+w+1]);
      if(degree<2||links<degree-1)dry[i]=1;
    }
    return dry;
  }

  // 填窪後，同水位區域若只依四向步數排序，河流會變成水平或垂直的長直線。
  // 從水位較低的鄰格與出口開始，依谷底阻力排同高格。進入每格的成本固定，
  // 以 1 至 16 的整數表示，因此環形佇列只需 17 個桶，每格也只需入列一次。
  function flats({w,land,z},{sequence,down,filled},resistance,dry,next){
    const head=new Int32Array(17).fill(-1),tail=new Int32Array(17);
    let time=0,count=0,level;
    function enqueue(i,t){
      const slot=t%17;
      if(head[slot]<0)head[slot]=i;else next[tail[slot]]=i;
      tail[slot]=i;next[i]=-2;count++;
    }
    function visit(i){
      if(next[i]!==-1||!land[i]||filled[i]!==level)return;
      const cost=4*Math.sqrt(resistance[i])/(1+Math.min(1.5,(level-z[i])/540));
      enqueue(i,time+(dry[i]?16:clamp(Math.ceil(cost),1,15)));
    }
    for(let p=0;p<sequence.length;){
      level=filled[sequence[p]];
      time=0;
      let end=p;
      while(end<sequence.length&&filled[sequence[end]]===level){
        const i=sequence[end++],x=i%w;
        if(down[i]===-1||x&&filled[i-1]<level||x+1<w&&filled[i+1]<level||
           filled[i-w]<level||filled[i+w]<level)enqueue(i,0);
      }
      while(count){
        const slot=time%17,i=head[slot];
        if(i<0){time++;continue;}
        head[slot]=next[i];count--;sequence[p++]=i;
        if(i%w)visit(i-1);
        if(i%w+1<w)visit(i+1);
        visit(i-w);visit(i+w);
      }
      if(p!==end)throw Error('輪廓內平地找不到出口。');
    }
  }

  function route(b,surface,rain,resistance,dry){
    const {w,h,contour:{plan:{labels,total}}}=b,{z,land}=surface;
    // 沿用四向優先洪泛的溢流水位與下游優先順序。全陸圖才允許流出圖框。
    // 捨棄舊流向和流量，逐格重新選路，禁止跨越對角相鄰的另一陸塊。
    const flow=MapLab.hydro.drain(land,w,h,z,rain,null,total<w*h);
    const {down,q,sequence,filled}=flow;
    const dist=new Float32Array(w*h),run=new Uint8Array(w*h);
    const elbows=new Int32Array(w*h).fill(-1),blocked=dry.slice();
    const dirs=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
    flats(surface,flow,resistance,dry,elbows);
    elbows.fill(-1);
    q.set(rain);
    for(const i of sequence){
      if(down[i]===-1){dist[i]=1;continue;}
      const x=i%w,level=filled[i];
      let best=-Infinity,chosen=-1,corner=-1,skip=1,cost=1;
      for(let d=0;d<8;d++){
        const j=i+dirs[d];
        if(!dist[j]||labels[j]!==labels[i]||Math.abs(j%w-x)>1)continue;
        let elbow=-1;
        if(d>=4){
          if(j%w===x||Math.abs(Math.floor(i/w)-Math.floor(j/w))!==1)continue;
          const dx=j%w-x,a=i+dx,t=j-dx;
          const okA=land[a]&&filled[a]<=level,okT=land[t]&&filled[t]<=level;
          if(!okA&&!okT)continue;
          elbow=okA&&(!okT||dry[a]<dry[t]||dry[a]===dry[t]&&z[a]<z[t])?a:t;
        }
        const omit=blocked[j]||elbow>=0&&dry[elbow]?1:0;
        if(omit>skip)continue;
        const step=d<4?1:Math.SQRT2,slope=(level-filled[j])/step;
        // 低地優先沿阻力較低的谷線匯流，陡坡優先順勢而下。
        const straight=down[j]>=0&&j-i===down[j]-j;
        const turn=straight?1+Math.min(1.6,(run[j]/5)**2):1;
        const travel=dist[j]+step*(.12+.48*(resistance[i]+resistance[j]))*turn;
        const value=slope>0?slope/(.64+resistance[j]*190/(240+slope))/turn:-travel;
        if(omit===skip&&value<=best)continue;
        best=value;chosen=j;corner=elbow;cost=slope>0?1:travel;skip=omit;
      }
      if(chosen<0)throw Error('輪廓內排水找不到下游。');
      down[i]=chosen;dist[i]=cost;elbows[i]=corner;
      run[i]=down[chosen]>=0&&chosen-i===down[chosen]-chosen?Math.min(255,run[chosen]+1):1;
      if(skip)blocked[i]=1;
    }
    MapLab.hydro.accumulate(sequence,down,q);
    // 重用連續直線長度的空間。只要能區分幾格內的短河即可。
    const reach=run;
    for(const i of sequence)reach[i]=down[i]<0?1:Math.min(255,reach[down[i]]+1);
    return {...flow,blocked,elbows,reach};
  }

  // 河寬 1 至 5 格。由中心向外依序畫，避開鎖定格之後仍須四向接回同一條河。
  const brush=[[],[]];
  for(let width=2;width<=5;width++){
    const lo=-Math.floor((width-1)/2),hi=lo+width-1;
    const points=brush[width]=[];
    for(let y=lo;y<=hi;y++)for(let x=lo;x<=hi;x++)if(x||y)points.push([x,y]);
    points.sort(([x,y],[u,v])=>Math.abs(x)+Math.abs(y)-Math.abs(u)-Math.abs(v));
  }

  // 依各陸塊的積水深度與集水量分別限制湖泊和河道，不讓整片盆地淹沒。
  // 成河門檻只在顯示階段生效，先保留主幹與出口，再畫河寬。
  function paint(c,b,{z},dry,{down,filled,q,elbows,blocked,reach}){
    const {w,h,s,contour:{seed,plan:{sizes,cells,start,labels}}}=b;
    const {water,lakes}=c.contour;
    const threshold=water?MapLab.hydro.threshold(c,b):Infinity;
    const lakeDepth=water&&lakes?Math.round(860-7.4*lakes):Infinity;
    const wet=new Uint8Array(w*h),minimum=clamp(Math.round(s/88),3,6);
    let suppressed=0;
    if(!water)return {wet,suppressed,threshold,lakeDepth};
    const rivers=new Uint32Array(128),pools=new Uint32Array(521);
    for(let k=1;k<sizes.length;k++){
      const size=sizes[k];
      if(size<16)continue;
      const lo=start[k],hi=start[k+1],key=riverKey(c,seed,k);
      const storage=.92+.08*noise(key+7,0,0),lakeCap=Math.floor(size*.00038*lakes*storage);
      const budget=Math.floor(size*(.016+.00047*c.density));
      // 同一個盆地依溢流水位取同一蓄水差，避免水面逐格起伏。
      // 重抽河湖能改變庫容和可見湖岸，原始地勢與排水水位不動。
      function depth(i){
        const d=filled[i]-z[i];
        return d<=lakeDepth?d:d-Math.round((60+.75*(100-lakes))*(1+noise(key+8,filled[i],0)));
      }
      rivers.fill(0);pools.fill(0);
      let volume=0,area=0;
      for(let p=lo;p<hi;p++){
        const i=cells[p],d=depth(i);
        if(!dry[i]&&d>lakeDepth){pools[d>>5]++;area++;}
        if(q[i]<threshold)continue;
        if(blocked[i]){suppressed++;continue;}
        const cost=elbows[i]<0?1:2;
        rivers[Math.min(127,Math.floor(8*Math.log2(q[i]/threshold)))]+=cost;
        volume+=cost;
      }
      let depthCut=lakeDepth,cut=threshold;
      for(let j=0;area>lakeCap&&j<pools.length;j++){
        area-=pools[j];depthCut=(j+1)*32-1;
      }
      for(let j=0;volume>budget&&j<rivers.length;j++){
        volume-=rivers[j];cut=threshold*2**((j+1)/8);
      }
      // 單獨一兩格的短河不畫。從達標河段接回海岸，並記錄實際用掉的面積。
      let left=budget+Math.floor(.005*size*(c.riverWidth-1));
      const wide=[];
      for(let p=lo;p<hi;p++){
        const i=cells[p];
        if(!dry[i]&&depth(i)>depthCut)wet[i]=2;
        if(blocked[i]||q[i]<cut||reach[i]<minimum)continue;
        // 沿著下游畫到出口或既有主幹。每個河心只處理一次。
        for(let j=i;j>=0&&!blocked[j];j=down[j]){
          blocked[j]=1;
          if(!wet[j]){wet[j]=1;left--;}
          const e=elbows[j];
          if(e>=0&&!wet[e]){wet[e]=1;left--;}
          if(c.riverWidth>1&&q[j]>=cut*2**1.5)wide.push(j);
        }
      }
      // 優先加寬大流量河段，避免只畫到陸塊的一側。
      wide.sort((a,b)=>q[b]-q[a]);
      for(const i of wide){
        const width=Math.min(c.riverWidth,1+Math.floor(Math.log2(q[i]/cut)/1.5));
        for(const [x,y] of brush[width]){
          if(left<=0)break;
          const j=i+y*w+x;
          if(i%w+x<0||i%w+x>=w||labels[j]!==k||dry[j]||wet[j]||z[j]>z[i]+480)continue;
          if((x&&wet[j-Math.sign(x)])||(y&&wet[j-w*Math.sign(y)])){
            wet[j]=1;left--;
          }
        }
        if(left<=0)break;
      }
    }
    return {wet,suppressed,threshold,lakeDepth};
  }

  function build(c,b,surface,locked,control){
    const {rain,resistance}=weather(c,b,surface);
    // 單獨重抽河湖時可更換流向阻力，同時保留原本的降雨。
    if(control)control(rain);
    const dry=protect(surface,locked);
    const flow=route(b,surface,rain,resistance,dry);
    const {down,filled,sequence,q}=flow;
    return {rain,down,filled,sequence,q:Float32Array.from(q),...paint(c,b,surface,dry,flow)};
  }
  return {build};
})();
