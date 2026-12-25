'use strict';
MapLab.coast=(()=>{
  const {seed,random,noise,clamp,distance,groups}=MapLab.core;
  function layout(c,w,h){
    const rand=random(seed(c,'layout')),split=random(seed(c,'layout')+874),regions=[];
    const count=MapLab.core.regions(c);
    const weights=Array.from({length:count},(_,i)=>!i&&c.distribution==='primary'?1.65+split()*.85:1);
    function divide(x,y,a,b,shares){
      if(shares.length===1){
        const lobes=[];
        for(let j=0;j<8;j++){
          const t=j*2.4+rand(),r=.23+rand()*.45,angle=t+rand()*1.6-.8;
          lobes.push([r*Math.cos(t),r*Math.sin(t),Math.cos(angle),Math.sin(angle),.3+rand()*.38,.15+rand()*.21]);
        }
        regions.push({x:x+a/2,y:y+b/2,a:a/2,b:b/2,angle:(rand()-.5)*1.55,lobes});
        return;
      }
      const sum=t=>t.reduce((a,b)=>a+b,0),k=Math.floor(shares.length/2),first=shares.slice(0,k),other=shares.slice(k);
      const r=sum(first)/sum(shares);
      const flip=split()<.5;
      if(a>b*(.75+.55*split())){
        divide(x+(flip?a*(1-r):0),y,a*r,b,first);
        divide(x+(flip?0:a*r),y,a*(1-r),b,other);
      }else{
        divide(x,y+(flip?b*(1-r):0),a,b*r,first);
        divide(x,y+(flip?0:b*r),a,b*(1-r),other);
      }
    }
    divide(0,0,w,h,weights);
    return regions;
  }
  function quantile(field,target){
    const hist=new Uint32Array(8192);
    const slot=v=>clamp(Math.floor(v*2048)+4096,0,8191);
    for(const v of field)hist[slot(v)]++;
    let k=8191;
    while(k>0&&(target-=hist[k])>0)k--;
    return field.map(v=>slot(v)>=k?1:0);
  }
  function base(c){
    const w=c.width*64,h=c.height*64,n=w*h,s=Math.min(w,h),regions=layout(c,w,h);
    if(MapLab.littoral&&c.version===MapLab.littoral.version)return MapLab.littoral.base(c,regions,quantile);
    const big=new Float32Array(n).fill(-4),mid=big.slice(),k=seed(c,'layout'),f=c.shape/100,m=c.arms/100;
    const plans=c.style?MapLab.styles.regions(c,regions):null;
    const inner=plans&&gate(c,{regions,w,h}).inner;
    for(const [index,r] of regions.entries()){
      const plan=plans?.[index],arms=plan?m*plan.coast:m;
      const size=Math.min(r.a,r.b),freq=1/(size*.72),ca=Math.cos(r.angle),sa=Math.sin(r.angle);
      const [x0,x1,y0,y1]=[Math.max(2,Math.floor(r.x-r.a*1.4)),Math.min(w-2,r.x+r.a*1.4),
        Math.max(2,Math.floor(r.y-r.b*1.4)),Math.min(h-2,r.y+r.b*1.4)];
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const i=y*w+x,X=x*freq,Y=y*freq;
        const u=(x-r.x+f*size*(.31*noise(k,X,Y)+.12*noise(k+1,X*2.5,Y*2.5)))/r.a;
        const v=(y-r.y+f*size*(.31*noise(k+2,X,Y)+.12*noise(k+3,X*2.5,Y*2.5)))/r.b;
        // Use the same warped separators on both sides of a region boundary.
        const sx=x+f*s*.057*noise(k+11,x*6/s,y*6/s),sy=y+f*s*.057*noise(k+12,x*6/s,y*6/s);
        const border=Math.min(r.a-Math.abs(sx-r.x),r.b-Math.abs(sy-r.y),Math.min(x,y,w-1-x,h-1-y))/size;
        const limit=border*6-.79;
        let val=1-Math.sqrt(((u*ca+v*sa)/.87)**2+((v*ca-u*sa)/.71)**2);
        const core=val;
        big[i]=Math.max(big[i],Math.min(limit,val));
        for(const [a,b,dx,dy,p,q] of r.lobes){
          const A=u-a,B=v-b;
          val=Math.max(val,.52*(1-Math.sqrt(((A*dx+B*dy)/p)**2+((B*dx-A*dy)/q)**2))-(1-arms)*.48);
        }
        if(plan)val=MapLab.styles.coastValue(plan,u,v,val,core,m);
        val+=arms*(.24*noise(k+4,X*2,Y*2)+.14*noise(k+5,X*4,Y*4)+.075*noise(k+6,X*8,Y*8));
        // Reserve an irregular belt of land behind the inland sea before allocating the remaining area.
        if(inner&&index===c.focus-1){
          const ax=(x-r.x)/r.a,ay=(y-r.y)/r.b;
          const side=plan.side*(plan.vertical?ax:ay),along=plan.vertical?ay:ax;
          const hull=Math.hypot(along/.76,(side-.28)/.54);
          val=Math.max(val,.93-hull*.8+.075*noise(k+13,X*4,Y*4)+.03*noise(k+14,X*8,Y*8));
        }
        if(plan&&(plan.d>.3||(c.style.basin&&index===c.focus-1))){
          const ax=(x-r.x)/r.a,ay=(y-r.y)/r.b;
          const side=plan.side*(plan.vertical?ax:ay),along=plan.flip*(plan.vertical?ay:ax);
          // Prevent a coastal inlet from taking the place of the inland drainage basin.
          const pocket=Math.hypot((along+.39)/.32,(side+.14)/.42);
          val=Math.max(val,.56-.48*pocket+.038*noise(k+15,X*6,Y*6));
        }
        mid[i]=Math.max(mid[i],Math.min(limit,val));
      }
    }
    // Budget for bays plus typical inland water loss. River settings never move this coastline.
    const target=n*c.land/100,b={w,h,s,regions,plans};
    const allowed=variant(c,b,new Uint8Array(n).fill(1),'natural').land;
    const budget=target*1.055;
    let extra=0;
    for(let pass=0;pass<3;pass++){
      const trial=quantile(mid,budget+extra);
      extra=0;
      for(let i=0;i<n;i++)extra+=trial[i]&&!allowed[i]?1:0;
    }
    const skeleton=Uint8Array.from(quantile(big,budget+extra)),outline=Uint8Array.from(quantile(mid,budget+extra));
    if(plans)for(let i=0;i<n;i++){
      if(i%w<2||i%w>=w-2||i<2*w||i>=n-2*w||mid[i]===-4)skeleton[i]=outline[i]=0;
    }
    return {...b,skeleton,outline};
  }
  function detail(c,b,uniform=false){
    if(b.modern)return MapLab.littoral.detail(c,b,uniform);
    const {outline,w,h,s}=b,mask=outline.slice(),amplitude=c.detail/100*Math.max(4,s*.046),k=seed(c,'coast');
    if(!amplitude)return mask;
    const inside=distance(outline,w,h),outside=distance(outline.map(v=>1-v),w,h);
    const band=2*amplitude+1;
    for(let i=0;i<mask.length;i++){
      const d=inside[i]-outside[i]+(outline[i]?-.5:.5);
      if(Math.abs(d)>band)continue;
      const x=i%w,y=Math.floor(i/w);
      if(x<2||y<2||x>=w-2||y>=h-2)continue;
      const X=x/(s*.034),Y=y/(s*.034);
      const n=.68*noise(k,X,Y)+.33*noise(k+1,X*2.4,Y*2.4)+.21*noise(k+2,X*5,Y*5);
      const a=uniform?1:.8+.55*noise(k+3,X/5,Y/5);
      mask[i]=+(d+amplitude*n*a*(1-Math.abs(d)/band)**2>=0);
    }
    const g=groups(mask,w,h);
    for(let i=0;i<mask.length;i++)if(mask[i]&&g.sizes[g.labels[i]]<Math.max(3,mask.length/60000))mask[i]=0;
    return mask;
  }
  // Use local axes along and across the selected core. All alternatives share the same endpoints.
  function gate(c,b){
    if(b.atlas)return b.gate;
    const {x,y,a,b:half}=b.regions[c.focus-1],vertical=half>a;
    const length=Math.max(a,half),span=Math.min(a,half),cx=Math.round(x),cy=Math.round(y);
    const inner=!!c.style&&(c.style.sea||c.bay==='inner'||MapLab.styles.lead(c.style)===3);
    const orientation=inner&&b.plans?b.plans[c.focus-1].side:1;
    const at=(t,z)=>(cy+(vertical?t:z*orientation))*b.w+cx+(vertical?z*orientation:t);
    const A=Math.floor((inner?.59:.42)*length),B=Math.floor((inner?.77:.6)*span),lake=c.bay==='inner'||inner;
    const north=lake?Math.floor(span*.36):B,south=-B;
    const points=[at(-A,0),at(A,0),at(0,north),at(0,south)];
    return {at,A,B,span,lake,points,north,south,vertical,inner,length};
  }
  function variant(c,b,shore,id,reference){
    if(b.atlas)return MapLab.straits.variant(c,b,shore,id,reference);
    if(b.modern)return MapLab.littoral.variant(c,b,shore,id,reference);
    const land=shore.slice(),protect=new Uint8Array(shore.length),g=gate(c,b);
    const {at,A,B,span,lake,north,south,points}=g;
    if(g.inner){
      MapLab.styles.inland(c,b,land,protect,id,g);
      return {id,land,protect,points,vertical:g.vertical};
    }
    const k=seed(c,'layout')+125,cut=id==='channel',join=id==='bridge';
    const gap=Math.floor((100-c.depth)*.0055*span),lo=-Math.floor(c.bridge/2),hi=lo+c.bridge-1;
    // Both bays have their own taper. Channel and bridge widths are in actual tiles.
    if(c.bay!=='none'||cut){
      for(let z=-Math.floor(span*.99);z<=Math.floor(span*.99);z++){
        const side=z>=0?north:-south,u=Math.abs(z)/side;
        const bend=Math.round(.074*span*(noise(k,z/span*5,1))*Math.sin(Math.PI*Math.min(1,u)));
        const tip=join?Math.max(gap,z>=0?hi+1:-lo+1):gap;
        const radius=Math.max(0,(Math.abs(z)-tip)/side);
        const size=lake&&z>=0?span*.19*Math.sqrt(Math.max(0,1-((z-north)/(.19*span))**2)):
          span*radius*(.155+.115*noise(k,0,z/span*8));
        if(lake&&z>north+span*.19)continue;
        const taper=Math.floor(size)+(Math.abs(z)>=tip?1:0);
        const left=-Math.floor(c.channel/2),right=left+c.channel-1;
        const start=Math.min(bend-taper,cut?left:bend-taper),end=Math.max(bend+taper,cut?right:bend+taper);
        for(let t=start;t<=end;t++){
          if((taper>0&&Math.abs(t-bend)<=taper)||(cut&&t>=left&&t<=right)){
            const i=at(t,z);land[i]=0;
            if(cut&&z>=south&&z<=north&&t>=left&&t<=right)protect[i]=2;
          }
        }
      }
    }
    if(join){
      for(let t=-A;t<=A;t++){
        const flare=Math.floor(Math.min(span*.11,(t/A)**2*span*.22));
        for(let z=lo-flare;z<=hi+flare;z++){
          const i=at(t,z);land[i]=1;
          if(z>=lo&&z<=hi)protect[i]=1;
        }
      }
    }
    return {id,land,protect,points,vertical:g.vertical};
  }
  return {base,detail,gate,variant};
})();
