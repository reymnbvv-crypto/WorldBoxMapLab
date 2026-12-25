'use strict';
// 0.6.6. Work in tile units even outside the window. Only the crop is rasterized.
MapLab.atlas=(()=>{
  const {clamp,seed,random,noise,regions,coastDistance,groups}=MapLab.core;
  const version='0.6.11',hasIslands=v=>v===version||v==='0.6.10';
  const supports=v=>hasIslands(v)||v==='0.6.9'||v==='0.6.8'||v==='0.6.7'||v==='0.6.6';
  const defaults={boundary:'auto',edges:['free','free','free','free'],islands:55,seaLayout:'auto'};
  const revisions={layout:2,shoreline:2,ridges:2,drainage:2,form:2,regions:2,traffic:2,scoring:2,islands:1,straits:1};
  const watershed={...revisions,drainage:3,straits:2};
  const probes={...watershed,traffic:3,regions:3,scoring:3,closure:1};
  const mountains={...probes,composition:1,ridges:3,drainage:4};
  const islands={...mountains,islands:2,shoreline:3,latitude:1,scoring:4};
  const stages=v=>v===version?{...islands,islands:3,shoreline:4}:v==='0.6.10'?islands:
    v==='0.6.9'?mountains:v==='0.6.8'?probes:
    v==='0.6.7'?watershed:revisions;
  const sides=['北','東','南','西'];
  function settings(input){
    const {boundary,edges,islands,seaLayout}=input;
    if(!['auto','ocean','extend','custom'].includes(boundary)||!Array.isArray(edges)||edges.length!==4||
      !edges.every(x=>['free','sea','land','mixed'].includes(x))||
      !Number.isInteger(islands)||islands<0||islands>100||!['auto','single','shared'].includes(seaLayout))
      throw Error('地圖邊界、島群密度或內海構圖設定無效。');
    return {boundary,edges:edges.slice(),islands,seaLayout,...(hasIslands(input.version)?MapLab.insular.settings(input):{})};
  }
  function edge(b,d,k,depth=0){
    const {w,h}=b;
    return d===0?k+w*(h-1-depth):d===1?w-1-depth+k*w:d===2?k+w*depth:depth+k*w;
  }
  const length=(b,d)=>d%2?b.h:b.w;
  function margins(c,main,rng){
    if(c.boundary==='custom')return c.edges.slice();
    if(c.boundary==='ocean')return sides.map(()=>'sea');
    const result=sides.map(()=>'free');
    const choose=rng(),d=Math.floor(rng()*4);
    if(c.boundary==='extend'||choose<([.83,.78,.76,.56,.29][main]*clamp(c.land/38))){
      result[d]='land';
      if(c.land>38&&rng()<[.56,.29,.4,.48,.25][main])result[(d+1)%4]='mixed';
    }else if(choose>.9&&c.land<55&&main!==4)result.fill('sea');
    return result;
  }
  // Offset weighted Voronoi cells. The coarse iterations control area, not the final shore.
  function territory(c,b){
    const {w,h,s,edges}=b,n=regions(c),key=seed(c,'spacing'),rand=random(key),area=w*h;
    const shares=Array.from({length:n},(_,j)=>j||c.distribution==='even'?1:1.6+.85*rand());
    const sum=shares.reduce((x,y)=>x+y);
    const sites=[];
    const short=Math.min(w,h),tilt=rand()*Math.PI*2;
    for(let j=0;j<n;j++){
      let x,y,max=-Infinity;
      if(n===1){
        x=w*(.32+.36*rand());y=h*(.32+.36*rand());
      }else if(n===2){
        const u=(w>h*2?Math.sign(Math.cos(tilt))*.8:Math.cos(tilt)),v=(h>w*2?Math.sign(Math.sin(tilt))*.8:Math.sin(tilt));
        x=w*(.5+(j?-.33:.25)*u+(rand()-.5)*.11);
        y=h*(.5+(j?-.33:.25)*v+(rand()-.5)*.11);
      }else{
        for(let k=0;k<(j?40:1);k++){
          const a=w*(.12+.76*rand()),d=h*(.12+.76*rand());
          const distance=Math.min(...sites.map(r=>Math.hypot(a-r.x,d-r.y)));
          if(distance>max){max=distance;x=a;y=d;}
        }
      }
      sites.push({x,y,share:shares[j]/sum,bias:0});
    }
    if(n===1&&edges.includes('land')){
      const a=edges.indexOf('land');
      if(a%2)sites[0].x=w*(a===1?.71:.29);else sites[0].y=h*(a===0?.71:.29);
    }
    const scale=Math.min(short,Math.sqrt(area/n));
    const distort=(x,y,t)=>scale*(.065+.08*c.shape/100)*
      (noise(key+t,x*2/scale,y*2/scale)+.32*noise(key+t+2,x*5/scale,y*5/scale));
    function pick(x,y){
      let best=Infinity,id=0;
      for(let j=0;j<n;j++){
        const r=sites[j],d=(x-r.x)**2+(y-r.y)**2-r.bias;
        if(d<best){best=d;id=j;}
      }
      return id;
    }
    if(n>1){
      const step=Math.max(1,Math.floor(Math.sqrt(area/6000))),samples=[];
      for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
        samples.push([x+distort(x,y,1),y+distort(x,y,2)]);
      }
      for(let p=0;p<18;p++){
        const hits=sites.map(()=>0);
        for(const [x,y] of samples)hits[pick(x,y)]++;
        for(let k=0;k<n;k++){
          const r=sites[k];
          const near=Math.min(...sites.map(q=>q===r?Infinity:Math.hypot(r.x-q.x,r.y-q.y)));
          r.bias+=(r.share-hits[k]/samples.length)*near*Math.max(w,h)*.64;
        }
      }
    }
    const owner=b.owner=new Uint8Array(area),mom=sites.map(()=>({n:0,x:0,y:0,xx:0,xy:0,yy:0}));
    for(let i=0;i<area;i++){
      const x=i%w,y=Math.floor(i/w),j=n===1?0:pick(x+distort(x,y,1),y+distort(x,y,2));
      const m=mom[j];owner[i]=j;m.n++;m.x+=x;m.y+=y;m.xx+=x*x;m.xy+=x*y;m.yy+=y*y;
    }
    b.regions=sites.map(({share,x,y},j)=>{
      const m=mom[j],N=m.n||1,mx=m.x/N,my=m.y/N;
      const a=m.xx/N-mx*mx,d=m.yy/N-my*my,f=2*(m.xy/N-mx*my);
      const gap=Math.hypot(a-d,f),l=Math.sqrt(Math.max(64,(a+d+gap)*1.52)),q=Math.sqrt(Math.max(64,(a+d-gap)*1.52));
      const angle=.5*Math.atan2(f,a-d)+(rand()-.5)*Math.min(1.75,2.3*q/l)+(rand()<.5?0:Math.PI);
      const ratio=clamp(l/q,1,Math.max(1.35+rand()*1.02,l/q*.65));
      const L=Math.sqrt(l*q*ratio),S=l*q/L;
      const pull=n===1?.88:.22+.32*rand();
      const cx=clamp(mx+(x-mx)*pull+S*(rand()-.5)*.3,3,w-4),cy=clamp(my+(y-my)*pull+S*(rand()-.5)*.3,3,h-4);
      return {x:cx,y:cy,a:L,b:S,angle,cos:Math.cos(angle),sin:Math.sin(angle),share,area:m.n};
    });
    // The separator follows the two competing regions. No mandatory ocean at the crop.
    const intact=new Uint8Array(area).fill(1);
    if(n>1)for(let i=0;i<area;i++){
      if((i%w&&owner[i]!==owner[i-1])||(i>=w&&owner[i]!==owner[i-w]))intact[i]=0;
    }
    const distance=coastDistance(intact,w,h),width=s*clamp((93-c.land)/100,0,.65)*.029;
    const excluded=b.excluded=new Uint8Array(area);
    for(let i=0;i<area;i++){
      const x=i%w,y=Math.floor(i/w);
      if(!intact[i]||distance[i]<=width*(1+.56*noise(key+8,x*9/s,y*9/s)+.29*noise(key+9,x*35/s,y*35/s)))excluded[i]=1;
    }
    b.plans=MapLab.styles.regions(c,b.regions);
  }
  function project(r,u,v){
    return [r.x+u*r.a*r.cos-v*r.b*r.sin,r.y+u*r.a*r.sin+v*r.b*r.cos];
  }
  // Branches are independent bowed axes with different root, middle and tip widths.
  function branches(c,b,r,j){
    const p=b.plans[j],rng=random(seed(c,'limbs')+j*937),arms=c.arms/100;
    const list=[],coastSide=p.side,major=p.b>.44;
    const span=Math.sqrt(clamp(c.land/48,.22,1.32)),size=span*r.b;
    const count=major?2+Math.floor(rng()*3):Math.round(.7+2.2*p.e+1.4*rng()+p.d);
    for(let a=0;a<count&&arms;a++){
      const long=major||p.e>.44,sign=major?(a===count-1&&rng()<.5?-1:1)*coastSide:(rng()<.5?1:-1);
      let t=major?((a+.25+.5*rng())/count-.5)*1.55:rng()*1.56-.78;
      if(major&&p.form)t=t*p.form.spacing+p.form.cluster;
      let theta=major?(rng()-.5)*1.05+t*.42:(rng()-.5)*2.65;
      if(major&&p.form)theta=clamp(theta+p.form.slant-.3*t,-1.05,1.05);
      const reach=(major?.73+rng()*.77:long?.45+rng()*.78:.35+rng()*.42)*(.36+.87*arms);
      const radius=size*(major?.14+.12*rng():.16+.19*rng())*(.54+arms*.66);
      const bend=rng()*.39-.195;
      const line=t1=>project(r,span*t+(Math.sin(theta)*t1*reach+bend*Math.sin(Math.PI*t1))*size/r.a,
        span*((major?-.11*coastSide:0)+sign*(.26+Math.cos(theta)*t1*reach)));
      const tip=.26+.64*rng(),bulge=.04+rng()*.35;
      list.push({line,radius:major&&p.form?radius*(1.22-.31*tip):radius,tip,bulge,sign});
    }
    return list;
  }
  function reliefPlan(c,b,r,j){
    const p=b.plans[j],rng=random(seed(c,'interior')+j*347);
    if(p.b>.44){
      // Favor a coast with room for several unequal branches. A clipped
      // hinterland is useful; a cropped-off chain of headlands is not.
      const room=sign=>{
        let total=0;
        for(const u of [-.5,0,.5])for(const t of [.65,1,1.35]){
          const [x,y]=project(r,u,sign*t).map(Math.round);
          if(x>=0&&y>=0&&x<b.w&&y<b.h&&b.owner[y*b.w+x]===j)total++;
        }
        return total;
      };
      if(room(-p.side)>room(p.side)+1)p.side*=-1;
    }
    // Share a global style but give secondary continents their own role.
    const mandatory=c.style.basin&&c.focus===j+1;
    p.basin=mandatory||(p.d>.28&&(j===c.focus-1||rng()<.26));
    p.highland=p.basin?Math.max(.82,p.d):p.d*.2;
    p.valleyX=-.22-.28*rng();p.valleyY=rng()*.43-.215;
    p.valleySlope=(rng()-.5)*.34;
    p.flatX=rng()*.41-.205;p.flatY=rng()*.36-.18;
    p.spurs=1+Math.floor(rng()*3);p.bow=.06+.17*rng();
    // For a basin on a clipped continent, put the headwaters inland.
    const ends=[-1,1].map(sign=>{
      const [x,y]=project(r,sign*.6,0);
      return Math.min(x,y,b.w-1-x,b.h-1-y);
    });
    if(ends[0]<0||ends[1]<0)p.flip=ends[0]>ends[1]?1:-1;
    if(b.stages.composition)MapLab.landforms.plan(c,p,r,j);
    p.limbs=branches(c,b,r,j);
  }
  function stroke(field,b,line,radius,tip,bulge,amount,region){
    const {w,h}=b;
    let [x,y]=line(0);
    for(let k=1;k<=9;k++){
      const t=k/9,[X,Y]=line(t),dx=X-x,dy=Y-y,d=dx*dx+dy*dy||1;
      const R=radius*(1-(1-tip)*t+bulge*Math.sin(2.7*Math.PI*t));
      const left=Math.max(0,Math.floor(Math.min(x,X)-R*2)),right=Math.min(w-1,Math.ceil(Math.max(x,X)+R*2));
      const low=Math.max(0,Math.floor(Math.min(y,Y)-R*2)),high=Math.min(h-1,Math.ceil(Math.max(y,Y)+R*2));
      for(let v=low;v<=high;v++)for(let u=left;u<=right;u++){
        const f=clamp(((u-x)*dx+(v-y)*dy)/d);
        const z=Math.hypot(u-x-f*dx,v-y-f*dy)/Math.max(R,1);
        const i=v*w+u;
        if(region==null||b.owner[i]===region)field[i]=Math.max(field[i],amount-.41*z-.05*t);
      }
      x=X;y=Y;
    }
  }
  function border(c,b,field){
    const {edges,w,h,s,regions,owner,excluded}=b,key=seed(c,'border'),rng=random(key);
    for(let d=0;d<4;d++){
      const type=edges[d],len=length(b,d);
      if(type==='free')continue;
      if(type==='sea'){
        const width=Math.max(1,Math.round(s*Math.min(.035,(99-c.land)*.0016)));
        for(let k=0;k<len;k++)for(let t=0;t<width*3;t++){
          const i=edge(b,d,k,t),shore=width*(1+.43*noise(key+d,k*6/s,3)+.2*noise(key+d,k*23/s,4));
          if(t===0||t<shore*.5)excluded[i]=2;
          else field[i]=Math.min(field[i],(t-shore)/width*.36);
        }
        continue;
      }
      // Find a long uninterrupted portion of one catchment on the chosen side.
      let best=-1,start=0,end=0,first=0;
      for(let k=1;k<=len;k++){
        if(k<len&&owner[edge(b,d,k)]===owner[edge(b,d,k-1)])continue;
        const score=(k-first)*(.84+.22*rng());
        if(score>best){best=score;start=first;end=k;}
        first=k;
      }
      const mid=clamp(Math.round(start+(end-start)*(.32+.36*rng())),2,len-3),idx=edge(b,d,mid);
      const r=regions[owner[idx]],x=idx%w,y=Math.floor(idx/w);
      const R=Math.max(4,Math.min((end-start)*.29,len*(type==='mixed'?.125:.19),r.b*.56)*Math.min(1,Math.sqrt(c.land/40)));
      const bend=R*(rng()-.5)*1.15;
      const line=t=>[r.x+(x-r.x)*t*1.28+(d%2?0:bend*Math.sin(4*t)),
        r.y+(y-r.y)*t*1.28+(d%2?bend*Math.sin(4*t):0)];
      stroke(field,b,line,R,1.16,.15,.9);
      // Guarantee a broad contact rather than one lucky pixel, including
      // at a low land budget. Keep room for the adjacent side's sea rule.
      if(c.boundary==='extend'||c.boundary==='custom'){
        const span=Math.ceil(.063*Math.min(w,h));
        for(let t=0;t<Math.max(3,span*.58);t++)for(let u=-span;u<=span;u++){
          if(mid+u<2||mid+u>=len-2)continue;
          const i=edge(b,d,mid+u,t);
          if(!excluded[i])b.fixed[i]=1;
        }
      }
      if(type==='mixed'){
        const center=Math.floor(len*(mid<len/2?.79:.21)),size=Math.max(3,Math.round(Math.min(len*.1,s*.16)));
        for(let t=0;t<size*1.4;t++)for(let a=-size;a<=size;a++){
          if(Math.hypot(a,t*.92)>size||center+a<0||center+a>=len)continue;
          const i=edge(b,d,center+a,t);
          field[i]=Math.min(field[i],Math.hypot(a,t)/size-.94);
          if(t<size*.35)excluded[i]=2;
        }
      }
    }
  }
  // Separate regional budgets stop a large peninsula on one continent erasing a neighbour.
  function threshold(b,field,target,fixed,debits){
    const {owner,regions,excluded}=b,n=field.length;
    // Preserve order in the low tail. Saturating at a fixed negative value
    // can fill the last inlet on a 95% land map, leaving no drainage outlet.
    const hist=regions.map(()=>new Uint32Array(8192));
    const slot=x=>x< -2?Math.floor(1024/(-1-x)):Math.min(Math.floor(x*1536)+4096,8191);
    const capacity=regions.map(()=>0),must=capacity.slice(),mask=new Uint8Array(n);
    for(let i=0;i<n;i++){
      const j=owner[i];
      if(fixed?.[i]===1){must[j]++;continue;}
      if(excluded[i]||fixed?.[i]===2)continue;
      capacity[j]++;hist[j][slot(field[i])]++;
    }
    const needed=regions.map((r,j)=>clamp(Math.round(target*r.share)-must[j]-(debits?.[j]||0),0,capacity[j]));
    const delta=target-(debits?.reduce((a,v)=>a+v,0)||0)-needed.reduce((a,v,j)=>a+v+must[j],0);
    const pool=capacity.map((v,j)=>delta>0?v-needed[j]:needed[j]),sum=pool.reduce((a,v)=>a+v)||1;
    const cuts=hist.map((a,j)=>{
      let rem=clamp(Math.round(needed[j]+delta*pool[j]/sum),0,capacity[j]),k=8192;
      while(rem>0&&k>0)rem-=a[--k];
      return k;
    });
    for(let i=0;i<n;i++)mask[i]=+(fixed?.[i]===1||(!excluded[i]&&!fixed?.[i]&&slot(field[i])>=cuts[owner[i]]));
    return mask;
  }
  function base(c){
    const w=c.width*64,h=c.height*64,s=Math.min(w,h),n=w*h,main=MapLab.styles.lead(c.style);
    const edges=margins(c,main,random(seed(c,'boundary')));
    const inner=main===3||c.style.sea||c.bay==='inner';
    const b={w,h,s,main,edges,inner,modern:true,atlas:true,stages:stages(c.version),landGoal:c.land,fixed:new Uint8Array(n)};
    territory(c,b);
    const field=new Float32Array(n),body=new Float32Array(n),key=seed(c,'layout66');
    const warp=c.shape/100,arms=c.arms/100;
    for(const [j,r] of b.regions.entries())reliefPlan(c,b,r,j);
    for(let i=0;i<n;i++){
      const j=b.owner[i],r=b.regions[j],p=b.plans[j],k=key+j*147;
      const x=i%w,y=Math.floor(i/w),X=x/r.b,Y=y/r.b;
      const dx=x-r.x,dy=y-r.y;
      const u=(dx*r.cos+dy*r.sin)/r.a,v=(dy*r.cos-dx*r.sin)/r.b;
      const a=u+warp*(.32*noise(k,X*1.58,Y*1.58)+.095*noise(k+1,X*4,Y*4))*r.b/r.a;
      const bend=warp*(p.bow*Math.sin(a*4+p.phase)+.075*Math.sin(a*8+p.phase));
      const d=v+bend+warp*(.29*noise(k+2,X*1.75,Y*1.75)+.098*noise(k+3,X*4.1,Y*4.1));
      const side=d/(1+.21*warp*a*p.flip+.088*Math.cos(a*6+p.phase));
      const q=Math.hypot(a/(.96+.1*p.b),(side+.25*p.side*p.b)/(.83+.09*p.a-.29*p.b));
      body[i]=field[i]=p.form?MapLab.landforms.mass(p,a*p.flip,d*p.side,1-q,warp):1-q;
      if(p.basin){
        const pocket=Math.hypot((u*p.flip-p.valleyX)/.32,(v*p.side-p.valleyY)/.39);
        field[i]=Math.max(field[i],.94-.48*pocket);
      }
    }
    for(const [j,p] of b.plans.entries())for(const f of p.limbs)
      stroke(field,b,f.line,f.radius,f.tip,f.bulge,.34+.24*p.b+.04*p.e+.33*(.7-Math.sqrt(c.land/100))+.17*(arms-.7),j);
    for(let i=0;i<n;i++){
      const j=b.owner[i],p=b.plans[j],k=key+j*147,x=i%w/b.regions[j].b,y=Math.floor(i/w)/b.regions[j].b;
      field[i]+=p.coast*(.28+arms*.72)*(.155*noise(k+4,x*2.6,y*2.6)+.086*noise(k+5,x*5.3,y*5.3)+.037*noise(k+6,x*12,y*12));
    }
    border(c,b,field);
    const budget=Math.round(n*Math.min(.988,c.land*(.01034+.00017*clamp((c.land-68)/25))));
    b.budget=budget;
    // Keep the continuous mainland field for the final per-region budget.
    // Island sites need a provisional coastline, including any inland sea.
    if(b.stages.islands>=3&&MapLab.insular.intentions(c,b).length)b.field=field;
    b.skeleton=threshold(b,body,budget);
    const draft=threshold(b,field,budget,b.fixed);
    const lateral=inner&&b.stages.straits>=2&&b.regions.length>1&&c.seaLayout!=='single';
    const coastRules=lateral||inner&&b.stages.composition?b.fixed.slice():null;
    if(inner){
      MapLab.straits.sea(c,b,draft,lateral);
      const sea=b.basinSea;
      // Link each rim to its hinterland so it doesn't detach as a crescent island.
      if(sea.shared)for(const id of [c.focus-1,sea.other]){
        const r=b.regions[id],dx=sea.x-r.x,dy=sea.y-r.y;
        const bend=.09*Math.sin(b.plans[id].phase);
        const line=t=>[r.x+t*dx-bend*dy*Math.sin(Math.PI*t),r.y+t*dy+bend*dx*Math.sin(Math.PI*t)];
        stroke(field,b,line,Math.min(sea.scale*.66,r.b*.47),1.33,.12,.62);
      }
    }
    for(let i=0;i<n;i++)if(b.excluded[i]===2)b.fixed[i]=2;
    b.outline=inner?threshold(b,field,budget,b.fixed):draft;
    if(inner&&b.basinSea.arm){
      const expected=b.basinSea.shared?2:1,kind=expected===2?'shared':'single';
      const quality=MapLab.geography.outletQuality(b,kind);
      if(quality<4+expected){
        const retry={...b,keepBowl:true,fixed:coastRules.slice()};
        MapLab.straits.sea(c,retry,draft,lateral);
        for(let i=0;i<n;i++)if(b.excluded[i]===2)retry.fixed[i]=2;
        retry.outline=threshold(retry,field,budget,retry.fixed);
        if(MapLab.geography.outletQuality(retry,kind)>quality)return retry;
      }
    }
    if(lateral&&b.basinSea.shared){
      // A side cut can leave only one major shore or merge two passages.
      // Retry on the same basin, terrain field and regional land budget.
      const quality=MapLab.geography.outletQuality(b);
      if(quality<7){
        const retry={...b,fixed:coastRules};
        MapLab.straits.sea(c,retry,draft,false);
        for(let i=0;i<n;i++)if(b.excluded[i]===2)retry.fixed[i]=2;
        retry.outline=threshold(retry,field,budget,retry.fixed);
        if(MapLab.geography.outletQuality(retry)>quality)return retry;
      }
    }
    return b;
  }
  // On a sustained straight section, erode a shallow cove only where
  // several rows of land back the beach. No changes at a protected rim.
  function coves(c,b,mask,k){
    const {w,h,s,fixed}=b,base=mask.slice(),rand=random(k+31);
    const limit=Math.max(11,Math.round(s*(.082-.048*c.detail/100)));
    for(const [step,across,len,rows] of [[1,w,w,h],[w,1,h,w]]){
      for(let j=0;j<rows-1;j++){
        let dir=0,start=0;
        for(let a=0;a<=len;a++){
          const i=j*across+a*step,d=a===len?0:base[i]-base[i+across];
          if(d===dir)continue;
          const n=a-start;
          if(dir&&n>limit){
            const mid=start+Math.round(n*(.35+.3*rand())),row=j+(dir<0?1:0);
            const radius=Math.round(n*(.16+.21*rand())),depth=Math.min(radius*.54,s*.024)*c.detail/100;
            for(let x=-radius;x<=radius;x++){
              const t=(mid+x)*step+row*across;
              const size=Math.round(depth*(1-(x/radius)**2)*(.83+.39*noise(k+33,t%w*.3,Math.floor(t/w)*.3)));
              if(!size||row-dir*(size+3)<0||row-dir*(size+3)>=rows)continue;
              let room=true;
              for(let r=0;r<=size+3;r++)if(!mask[t-dir*r*across]||fixed[t-dir*r*across])room=false;
              if(room)for(let r=0;r<size;r++)mask[t-dir*r*across]=0;
            }
          }
          dir=d;start=a;
        }
      }
    }
  }
  function detail(c,b){
    const {outline,w,h,s,fixed,excluded}=b,mask=outline.slice(),k=seed(c,'coast');
    if(c.detail){
      const inside=coastDistance(outline,w,h),outside=coastDistance(outline.map(x=>1-x),w,h);
      const amp=Math.max(3,s*.05)*c.detail/100;
      for(let i=0;i<mask.length;i++){
        const d=inside[i]-outside[i]+(outline[i]?-.5:.5);
        if(Math.abs(d)>amp*2.3||excluded[i]||fixed[i])continue;
        const x=i%w*12/s,y=Math.floor(i/w)*12/s;
        let rough=clamp(.83+.76*noise(k+8,x*.45,y*.45),.24,1.45);
        if(b.stages.shoreline>=3){
          // Alternate sheltered, gently curving reaches and broken cape tips.
          const exposure=clamp(.49+.93*noise(k+44,x*.25,y*.25));
          rough*=.53+.82*exposure;
        }
        const a=x+.37*noise(k+9,x*2,y*2),q=y+.37*noise(k+10,x*2,y*2);
        const t=noise(k,a,q)+.48*noise(k+1,x*2.6,y*2.6)+.31*noise(k+2,x*6,y*6)+.19*noise(k+3,x*14,y*14);
        mask[i]=+(d+amp*t*rough*(1-Math.abs(d)/(amp*2.3))>0);
      }
      coves(c,b,mask,k);
    }
    const g=groups(mask,w,h);
    for(let i=0;i<mask.length;i++)if(mask[i]&&!fixed[i]&&g.sizes[g.labels[i]]<Math.max(5,mask.length/44000))mask[i]=0;
    return mask;
  }
  function finish(c,base){
    // A reroll always starts with the uncharged draft, even after a cached run.
    const b={...base,outline:base.draft||base.outline},shore=detail(c,b);
    if(b.stages.islands>=3){b.draft=b.outline;b.coastBudget=[];}
    b.shore=shore;
    MapLab.straits.prepare(c,b,shore);
    if(b.stages.islands>=2){
      const plan=MapLab.insular.place(c,b,shore);
      if(b.stages.islands>=3&&b.big.length){
        MapLab.coastBudget.settle(c,b,shore,plan,debits=>{
          const outline=threshold(b,b.field,b.budget,b.fixed,debits);
          return {outline,coast:detail(c,{...b,outline})};
        });
      }
    }
    MapLab.archipelago.place(c,b,shore);
    if(c.adjust)MapLab.adjust.place(c,b);
    return b;
  }
  return {version,supports,hasIslands,defaults,stages,settings,edge,length,sides,project,base,finish};
})();
