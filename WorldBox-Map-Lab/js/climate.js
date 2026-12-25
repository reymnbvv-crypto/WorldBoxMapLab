'use strict';
MapLab.climate=(()=>{
  const {seed,noise,clamp}=MapLab.core;
  // Normalized latitudes increase northward. A regional map can show
  // just a slice of a hemisphere, with no equator in the visible crop.
  function latitude(c){
    const rand=MapLab.core.random(seed(c,'latitude'));
    let id=c.latitude;
    if(id==='auto'){
      const world=rand()<.52-.39*clamp((c.land-53)/37);
      id=world?'world':['north','south','north','south','tropic','polar'][Math.floor(6*rand())];
    }
    const [name,from,to]=({world:['完整世界',-1,1],tropic:['熱帶',-.26,.31],
      north:['北半球溫帶',.18,.86],south:['南半球溫帶',-.86,-.18],polar:['北方寒帶',.6,1]})[id];
    const bias=id==='world'||c.latitude!=='auto'?0:(rand()-.5)*.14;
    return {name,from:clamp(from+bias,-1,1),to:clamp(to+bias,-1,1)};
  }
  // Sweep one front at a time. Each cell receives moist air from its three upwind neighbours.
  function precipitation(b,land,z,variation,e){
    const {w,h,s}=b,alongX=e.wind==='W'||e.wind==='E',reverse=e.wind==='E'||e.wind==='N';
    const cross=alongX?h:w,steps=alongX?w:h,stride=alongX?1:w;
    const rain=new Float32Array(w*h);
    let front=new Float32Array(cross).fill(1),next=new Float32Array(cross);
    for(let step=0;step<steps;step++){
      const pos=reverse?steps-step-1:step;
      for(let j=0;j<cross;j++){
        const i=alongX?j*w+pos:pos*w+j;
        const incoming=.7*front[j]+.15*(front[j-1]??front[j])+.15*(front[j+1]??front[j]);
        if(!land[i]){
          next[j]=incoming+(1-incoming)*Math.min(.8,28/s);
          continue;
        }
        const prev=step?z[i+(reverse?stride:-stride)]:b.atlas||b.stages?.terrain?z[i]:0;
        const rise=Math.max(0,z[i]-prev)/10000;
        const lift=e.shadow/100*rise*3.5;
        const baseline=1.05/s*clamp(.54+.52*variation[i],.42,1.8);
        const loss=incoming*(1-Math.exp(-baseline-lift));
        next[j]=incoming-loss;
        // Relative effective rain for drainage. Limit isolated spikes on very steep slopes.
        rain[i]=Math.max(.008,e.rainfall/100*(.12+incoming*(.52+.52*variation[i])+Math.min(3.5,loss*s*.29)));
      }
      [front,next]=[next,front];
    }
    return rain;
  }
  // Propagate a river bonus only through connected, passable banks. Never feed this back into Q.
  function banks(b,v){
    const {w,h,s}=b,{wet,z,types}=v,n=w*h,reach=Math.max(4,Math.round(s*.042));
    const moisture=new Float32Array(n),queue=new Int32Array(n),level=new Uint16Array(n),dist=new Uint16Array(n);
    let tail=0;
    for(let i=0;i<n;i++)if(wet[i]){
      queue[tail++]=i;level[i]=z[i];dist[i]=1;
    }
    for(let p=0;p<tail;p++){
      const i=queue[p];
      if(dist[i]>reach)continue;
      for(const j of [i-1,i+1,i-w,i+w]){
        if(dist[j]||!(types[j]>=3&&types[j]<=6)||Math.abs(j%w-i%w)>1)continue;
        const rise=Math.max(0,z[j]-level[i])/10000;
        if(rise>.135)continue;
        dist[j]=dist[i]+1;level[j]=level[i];
        moisture[j]=(1-dist[i]/(reach+1))**1.45*Math.exp(-rise*14);
        queue[tail++]=j;
      }
    }
    return moisture;
  }
  // 同一陸塊共用大尺度擾動。分區種子只推導一次，避免對每格建立分區物件。
  function contourSeeds(b,part,salt){
    const {plan,seed}=b.contour,{cells,start,zones,sizes}=plan;
    const mass=new Uint32Array(sizes.length),local=new Uint32Array(b.w*b.h);
    const keys=[];
    for(let k=1;k<sizes.length;k++){
      mass[k]=seed(k,part,0)^salt;
      let last=0;
      for(let j=start[k];j<start[k+1];j++){
        const i=cells[j];
        while(last<zones[i]){
          last++;
          keys[last]=mass[k]+Math.imul(seed(k,part,last),0x9e3779b9);
        }
        local[i]=keys[zones[i]];
      }
    }
    return {mass,local};
  }
  function contourField(b,{mass,local},scale,offset=0){
    const {labels,cells}=b.contour.plan,w=b.w;
    let field=new Float32Array(labels.length),next=new Float32Array(labels.length);
    for(const i of cells){
      const x=i%w*scale,y=Math.floor(i/w)*scale;
      field[i]=.7*noise(mass[labels[i]]+offset,x,y)+.7*noise(local[i]+offset,1.45*x,1.45*y);
    }
    // 只平滑擾動，保留高度、降雨、河岸造成的真實梯度。區界可過渡，海峽不可跨越。
    for(let pass=0;pass<4;pass++){
      for(const i of cells){
        const k=labels[i],x=i%w;
        let sum=2*field[i],weight=2;
        if(x&&labels[i-1]===k){sum+=field[i-1];weight++;}
        if(x+1<w&&labels[i+1]===k){sum+=field[i+1];weight++;}
        if(labels[i-w]===k){sum+=field[i-w];weight++;}
        if(labels[i+w]===k){sum+=field[i+w];weight++;}
        next[i]=sum/weight;
      }
      [field,next]=[next,field];
    }
    return field;
  }
  function soil(c,b,v){
    const {w,h,s}=b,e=c.environment,{rain,z,types}=v;
    const temperature=new Float32Array(w*h),humidity=new Float32Array(w*h),bank=banks(b,v);
    const k=seed(c,'climate'),rainMean=new Float32Array(w*h),frame=b.stages?.latitude&&latitude(c);
    const regional=b.contour&&contourSeeds(b,'climate',k);
    const heat=regional&&contourField(b,regional,5/s),moisture=regional&&contourField(b,regional,5/s,1);
    // Smooth small-scale runoff variability, without averaging across a ridge or water body.
    for(let pass=0;pass<3;pass++){
      const src=pass===0?rain:pass===1?rainMean:humidity,dst=pass===1?humidity:rainMean;
      for(let i=0;i<w*h;i++)if(types[i]>=3){
        let sum=src[i]*2,weight=2;
        for(const j of [i-1,i+1,i-w,i+w])if(types[j]>=3&&Math.abs(z[i]-z[j])<700&&Math.abs(i%w-j%w)<2){
          sum+=src[j];weight++;
        }
        dst[i]=sum/weight;
      }
    }
    for(let i=0;i<w*h;i++){
      const y=Math.floor(i/w),x=i%w,tile=(y+.5)/h;
      const lat=Math.abs(frame?frame.from+(frame.to-frame.from)*tile:tile*2-1);
      const a=x*5/s,d=y*5/s;
      const t=clamp(1.02-.86*lat**1.55-.63*z[i]/10000+(e.heat-50)*.012+.068*(heat?heat[i]:noise(k,a,d)));
      temperature[i]=t;
      humidity[i]=types[i]<=2?1:clamp(.145+.70*rainMean[i]/(rainMean[i]+.94)-.105*t+
        .13*(moisture?moisture[i]:noise(k+1,a,d))+.39*bank[i]);
    }
    return {temperature,humidity,bank};
  }
  return {precipitation,banks,soil,latitude,contourSeeds,contourField};
})();
