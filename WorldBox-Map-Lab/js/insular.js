'use strict';
// Large offshore islands are budgeted against individual mainlands.
// Small headland chains are still handled by archipelago.js.
MapLab.insular=(()=>{
  const {clamp,seed,random,noise,groups,coastDistance}=MapLab.core;
  const defaults={islandCount:-1,islandScale:'mixed',islandRange:'mixed',islandPlain:true,latitude:'auto'};
  const bands={compact:[.01,.015],regular:[.015,.03],large:[.03,.05],giant:[.06,.08]};
  const ranges={near:[.055,.15],offshore:[.15,.4],far:[.4,1],remote:[1,1.6]};
  function settings(input){
    const {islandCount,islandScale,islandRange,islandPlain,latitude}={...defaults,...input};
    if(!Number.isInteger(islandCount)||islandCount< -1||islandCount>4||
      !(islandScale==='mixed'||Object.hasOwn(bands,islandScale))||
      !(islandRange==='mixed'||Object.hasOwn(ranges,islandRange))||typeof islandPlain!=='boolean'||
      !['auto','world','tropic','north','south','polar'].includes(latitude))
      throw Error('大型島嶼數量、規模、離岸傾向、腹地或緯度範圍無效。');
    return {islandCount,islandScale,islandRange,islandPlain,latitude};
  }
  function intentions(c,b){
    const rng=random(seed(c,'offshore-plan')),draw=random(seed(c,'shelf-plan'));
    const chance=[.37,.69,.64,.46,.71][b.main]*clamp((90-c.land)/25);
    const count=c.islandCount<0?(draw()<chance?1+Number(draw()<.16):0):c.islandCount;
    return Array.from({length:count},(_,j)=>{
      const u=rng(),v=rng();
      const size=c.islandScale!=='mixed'?c.islandScale:!j&&u<.015?'giant':u<.135?'large':u<.29?'compact':'regular';
      const distance=c.islandRange!=='mixed'?c.islandRange:v<.16?'near':v<.72?'offshore':v<.94?'far':'remote';
      const [lo,hi]=bands[size],[a,d]=ranges[distance];
      const mode=size==='regular' ? .02:(lo+hi)/2;
      const ratio=mode+(rng()-.5)*.68*(hi-lo)*rng();
      return {size,distance,ratio:clamp(ratio,lo*1.04,hi*.96),gap:a+(d-a)*rng(),aspect:1.24+1.49*rng()};
    });
  }
  // Keep the mainland identity and a shore bearing while expanding over
  // real water. Rivers and inland-lake shortcuts cannot select a parent.
  function origins(b,land,g){
    const {w,h}=b,n=w*h,source=new Int32Array(n).fill(-1),queue=new Int32Array(n);
    let end=0;
    for(let i=0;i<n;i++)if(land[i]&&g.sizes[g.labels[i]]>=.1*g.total){
      source[i]=i;
      if(!land[i-w]||!land[i+w]||!land[i-1]||!land[i+1])queue[end++]=i;
    }
    for(let k=0;k<end;k++){
      const i=queue[k];
      for(const j of [i-w,i+w,i-1,i+1]){
        if(source[j]!==-1||land[j]||Math.abs(i%w-j%w)>1)continue;
        source[j]=source[i];queue[end++]=j;
      }
    }
    return source;
  }
  function proposals(b,ctx,plan,key){
    const {w,h,s}=b,{sea,g,source,room,coast,used}=ctx,rand=random(key),sites=[];
    const step=Math.max(2,Math.round(Math.sqrt(w*h/4300)));
    const offset=Math.floor(rand()*step),direction=rand()<.36?0:Math.PI/2;
    for(let y=2+offset;y<h-2;y+=step)for(let x=2+offset;x<w-2;x+=step){
      const i=y*w+x,root=source[i];
      if(!sea[i]||room[i]<4||root<0)continue;
      const id=g.labels[root],parent=g.sizes[id];
      // The reserve is removed from the host itself. Several sisters share
      // one denominator; limit the total charge against any one mainland.
      if((used[id]||0)/parent+plan.ratio>.19)continue;
      const target=Math.round((parent-(used[id]||0))*plan.ratio/(1+plan.ratio));
      if(target<12||target>g.total*.085)continue;
      const minor=Math.sqrt(target/(Math.PI*plan.aspect)),major=minor*plan.aspect;
      const margin=Math.min(x,y,w-1-x,h-1-y);
      if(margin<minor+1||room[i]<minor+2)continue;
      const angle=Math.atan2(y-Math.floor(root/w),x-root%w)+direction+(rand()-.5)*1.32;
      const co=Math.cos(angle),si=Math.sin(angle);
      const dx=Math.hypot(co*major,si*minor),dy=Math.hypot(si*major,co*minor);
      if(x<dx+1||x>w-2-dx||y<dy+1||y>h-2-dy)continue;
      const normal=direction?minor:major;
      const want=normal+Math.max(3,2*major*plan.gap);
      const fit=Math.abs(coast[i]-want)/want;
      const rating=fit+.26*rand()+.18*(1-parent/g.max)+.28*clamp((normal*1.32+3-room[i])/minor);
      sites.push({x,y,i,id,major,minor,co,si,angle,rating,target,key});
    }
    sites.sort((a,b)=>a.rating-b.rating);
    return sites;
  }
  function shape(b,ctx,f){
    const {w,h,s}=b,{x,y,major,minor,co,si,key,target}=f;
    const dx=Math.ceil(major*1.52),cells=[],rand=random(key+17);
    const skew=rand()*.47-.235,bow=rand()*.74-.37,phase=rand()*Math.PI*2;
    const gap=Math.max(3,Math.min(.025*s,minor*.42));
    // Score a crooked local axis. Cut at a quantile so size and complexity
    // remain independent. Don't trim an island to fit against the frame.
    for(let Y=y-dx;Y<=y+dx;Y++)for(let X=x-dx;X<=x+dx;X++){
      const u=((X-x)*co+(Y-y)*si)/major;
      if(Math.abs(u)>1.4)continue;
      const v=((Y-y)*co-(X-x)*si)/minor;
      if(Math.abs(v)>1.8)continue;
      const cross=v-bow*(u*u-.25)-.13*Math.sin(u*4+phase);
      const score=Math.hypot(u,cross/(1+u*skew+.12*Math.sin(7*u+phase)))+
        .21*noise(key,u*2.6,v*1.7)+.114*noise(key+1,u*5.5,v*4)+.063*noise(key+2,u*14,v*9);
      if(score<1.3)cells.push({i:X+w*Y,score,X,Y});
    }
    if(cells.length<target)return;
    cells.sort((a,d)=>a.score-d.score);
    const taken=new Set();
    for(let k=0;k<target;k++){
      const {i,X,Y}=cells[k];
      if(X<2||Y<2||X>=w-2||Y>=h-2||ctx&&(!ctx.sea[i]||ctx.room[i]<gap))return;
      taken.add(i);
    }
    const body=[f.i];if(!taken.delete(f.i))return;
    for(let k=0;k<body.length;k++){
      const i=body[k];
      for(const j of [i-w,i+w,i-1,i+1])if(taken.delete(j))body.push(j);
    }
    if(body.length<target*.984)return;
    let nearest=Infinity;
    if(ctx)for(const i of body)nearest=Math.min(nearest,ctx.coast[i]);
    return {body,nearest,phase,bow};
  }
  // Legacy v0.6.10 only. Removing a boundary tile is safe only when its dry neighbours are
  // still four-connected around it. Preserve capes, gates and edge rules.
  function peel(b,land,ctx,id,amount,key){
    const {w,h}=b,{g,inland,reserved}=ctx;
    const pool=[],rim=Math.max(3,Math.round(b.s*.02));
    for(let i=0;i<land.length;i++)if(land[i]&&g.labels[i]===id&&inland[i]<=rim&&!reserved[i]&&!b.fixed[i]){
      const x=i%w,y=Math.floor(i/w);
      if(x<rim||y<rim||x>=w-rim||y>=h-rim)continue;
      if(Math.max(inland[i-rim],inland[i+rim],inland[i-w*rim],inland[i+w*rim])<rim)continue;
      pool.push({i,rank:inland[i]+.65*noise(key,x*9/b.s,y*9/b.s)});
    }
    pool.sort((a,d)=>a.rank-d.rank);
    const ring=[-1,-1-w,-w,1-w,1,1+w,w,w-1],removed=[];
    for(const {i} of pool){
      if(removed.length>=amount)break;
      if(land[i-1]&&land[i+1]&&land[i-w]&&land[i+w])continue;
      let starts=0;
      for(let a=0;a<8;a++)if(land[i+ring[a]]&&!land[i+ring[(a+7)%8]])starts++;
      if(starts!==1)continue;
      land[i]=0;removed.push(i);
    }
    if(removed.length===amount)return true;
    for(const i of removed)land[i]=1;
    return false;
  }
  function place(c,b,land){
    const plans=intentions(c,b),{w,h}=b;
    b.big=[];b.bigMask=null;
    if(!plans.length)return;
    const key=seed(c,'offshore-shape')+seed(c,'coast');
    const natural=MapLab.straits.variant(c,b,land,'natural').land;
    const channel=MapLab.straits.variant(c,b,land,'channel');
    // When a channel is mandatory, size against the separated landmasses.
    // The three previews must still use the very same island footprint.
    const base=['water','split'].includes(c.lock)?channel.land:natural;
    const g=groups(base,w,h),inland=coastDistance(base,w,h);
    const ocean=base.map(x=>1-x);
    if(b.inner)for(const f of b.basinSea.gates)for(const i of f.plug)ocean[i]=0;
    const {sea}=MapLab.geography.oceans(b,base,ocean,groups(ocean,w,h));
    const source=origins(b,base,g),safe=new Uint8Array(base.length).fill(1);
    for(let i=0;i<land.length;i++){
      if(natural[i]!==land[i]||channel.protect[i]||channel.land[i]!==natural[i]||b.fixed[i]||b.basinSea?.mask[i])safe[i]=0;
    }
    for(const i of b.gate.points)safe[i]=0;
    const reserved=coastDistance(safe,w,h).map(x=>+(x<=Math.max(3,c.channel*.6)));
    const coast=coastDistance(land.map(x=>1-x),w,h);
    // A central point is often exactly where a cut will go. Choose an
    // interior tile shared with the largest surviving part of this host.
    const cut=base===channel.land?g:groups(channel.land,w,h),anchors=[];
    for(let i=0;i<base.length;i++)if(base[i]&&channel.land[i]&&natural[i]){
      const id=g.labels[i];
      const prev=anchors[id],mass=cut.sizes[cut.labels[i]],old=cut.sizes[cut.labels[prev]];
      if(prev==null||mass>old||mass===old&&inland[i]>inland[prev])anchors[id]=i;
    }
    for(const i of anchors)if(i!=null)reserved[i]=1;
    const ctx={g,sea,inland,source,coast,reserved,used:[]};
    const mask=b.bigMask=new Uint8Array(land.length);
    for(const [j,plan] of plans.entries()){
      ctx.room=coastDistance(sea.map((x,i)=>+(x&&!land[i]&&!reserved[i])),w,h);
      const sites=proposals(b,ctx,plan,key+j*7919);
      let best=null;
      for(const [index,f] of sites.slice(0,128).entries()){
        if(best&&(index>=48||f.rating>=best.cost))break;
        if(anchors[f.id]==null)continue;
        const form=shape(b,ctx,f);
        if(!form)continue;
        const cost=f.rating+Math.abs(form.nearest-1-2*f.major*plan.gap)/(2*f.major);
        if(!best||cost<best.cost)best={f,form,cost};
        if(best.cost<.22)break;
      }
      if(!best)continue;
      const {f,form}=best,{body,phase,bow}=form;
      if(b.stages.islands===2&&!peel(b,land,ctx,f.id,body.length,key+j))continue;
      const id=b.big.length+1;
      for(const i of body){mask[i]=id;land[i]=1;}
      ctx.used[f.id]=(ctx.used[f.id]||0)+body.length;
      b.big.push({...f,...plan,phase,bow,anchor:anchors[f.id],area:body.length});
    }
    return {g,reserved,used:ctx.used};
  }
  // Offset a broken spine to one side. The other flank can sustain a
  // continuous lowland. Heights are still routed through normal drainage.
  function elevation(c,b,model,islands=b.big,mask=b.bigMask){
    if(!islands?.length)return;
    const {floor,ridge,crest,runoff,grade}=model,k=seed(c,'ridge');
    for(let i=0;i<mask.length;i++)if(mask[i]){
      const f=islands[mask[i]-1],dx=i%b.w-f.x,dy=Math.floor(i/b.w)-f.y;
      const u=(dx*f.co+dy*f.si)/f.major,v=(dy*f.co-dx*f.si)/f.minor;
      const bend=f.bow*(u*u-.25)+.13*Math.sin(4*u+f.phase);
      const shift=Math.sin(f.phase)>0?1:-1;
      const axis=bend+shift*(c.islandPlain ? .39:.16)+.13*noise(k,u*4,2);
      const a=clamp(1-Math.abs(v-axis)/(c.islandPlain ? .43:.7));
      const p=clamp(1.6-1.9*Math.abs(u))*(.78+.33*noise(k+9,u*5,v*4));
      const lift=c.relief/75*clamp(f.minor/13,.18,1.15)*(c.islandPlain ? .83:1.23);
      ridge[i]=lift*a**1.45*p;crest[i]=lift*clamp(2*a-1)*p;
      grade[i]=2;runoff[i]=c.islandPlain ? .7:1;
      floor[i]=.118+.05*noise(k+31,u*3,v*2)+.03*noise(k+32,u*7,v*6)+.04*a;
    }
  }
  function inspect(c,b,v,t,g,outer){
    t.big=[];
    if(b.big.length){
      const {w,h,bigMask:mask}=b;
      const soil=groups(mask.map((x,i)=>+(x&&(v.types[i]===4||v.types[i]===5))),w,h);
      const walk=groups(mask.map((x,i)=>+(x&&v.walk[i])),w,h);
      const ports=new Set(),gap=new Uint16Array(mask.length),queue=new Int32Array(mask.length);
      let n=0;
      for(let i=0;i<mask.length;i++){
        if(mask[i]&&v.walk[i]&&(outer[i-1]||outer[i+1]||outer[i-w]||outer[i+w]))ports.add(walk.labels[i]);
        if(v.land[i]&&g.sizes[g.labels[i]]>=g.total*.1){gap[i]=1;queue[n++]=i;}
      }
      for(let j=0;j<n;j++){
        const i=queue[j];
        for(const a of [i-1,i+1,i-w,i+w])if(gap[a]===0&&!v.land[a]&&Math.abs(i%w-a%w)<=1){
          gap[a]=gap[i]+1;queue[n++]=a;
        }
      }
      const reports=b.big.map(f=>{
        const id=g.labels[f.i],host=g.labels[f.anchor],parent=g.sizes[host],area=g.sizes[id];
        const [lo,hi]=bands[f.size],ratio=parent?area/parent:0;
        const intact=!!id&&host!==id&&parent>=g.total*.1&&area===f.area&&area<g.total*.1;
        return {i:f.i,anchor:f.anchor,area,parent,ratio,size:f.size,intact,range:ratio>=lo&&ratio<=hi,
          soil:0,patch:0,port:false,sea:false,gap:Infinity};
      });
      for(let i=0;i<mask.length;i++)if(mask[i]){
        const p=reports[mask[i]-1];
        if(soil.labels[i]){
          p.soil++;
          const a=soil.sizes[soil.labels[i]];
          if(a>p.patch){p.patch=a;p.port=ports.has(walk.labels[i]);}
        }
        for(const j of [i-1,i+1,i-w,i+w]){
          if(outer[j])p.sea=true;
          if(!v.land[j]&&gap[j])p.gap=Math.min(p.gap,gap[j]-1);
        }
      }
      t.big=reports;
    }
    const valid=t.big.filter(p=>p.intact&&p.sea&&(p.range||c.islandScale==='mixed')).length;
    if(c.islandCount>0&&valid<c.islandCount)
      t.violations.push('符合指定規模且面向外海的大島 '+valid+' / '+c.islandCount+' 座，請減少數量、規模或陸地率');
  }
  return {defaults,bands,settings,intentions,place,shape,elevation,inspect};
})();
