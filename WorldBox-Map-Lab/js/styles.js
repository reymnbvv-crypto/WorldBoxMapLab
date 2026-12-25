'use strict';
// Layout rules live here. User settings and seeds are never mutated by a local bias.
MapLab.styles=(()=>{
  const {clamp,seed,random,noise}=MapLab.core;
  const version='0.6.0',ids=['A','B','C','D','E'],labels=['中原','歐洲','東亞','地中海','自然'];
  const weights=[[25,35,10,15,15],[25,20,20,20,15],[25,25,10,20,20],[25,10,35,15,15],[10,10,10,10,60]];
  const axes=['風格符合','陸路交通','水路交通','戰略隘口','地理自然'];
  const defaults={mix:[0,0,100,0,0],main:'auto',spread:45,weights:null,sea:false,plain:false,basin:false};
  const lead=s=>s.main==='auto'?s.mix.indexOf(Math.max(...s.mix)):ids.indexOf(s.main);
  function validate(s){
    const val=x=>Number.isInteger(x)&&x>=0&&x<=100;
    const vector=a=>Array.isArray(a)&&a.length===5&&a.every(val);
    if(!s||!vector(s.mix)||!s.mix.some(Boolean))throw Error('請為至少一種地理風格設定正權重。');
    if(![...ids,'auto'].includes(s.main)||!val(s.spread)||!(s.weights===null||vector(s.weights))||
       ['sea','plain','basin'].some(k=>typeof s[k]!=='boolean'))throw Error('主構圖、大陸差異、必要條件或評分權重無效。');
    return {mix:s.mix.slice(),main:s.main,spread:s.spread,weights:s.weights?.slice()||null,sea:s.sea,plain:s.plain,basin:s.basin};
  }
  function factors(s){
    const total=s.mix.reduce((a,b)=>a+b,0)||1;
    return s.mix.map(x=>x/total);
  }
  function priorities(s){
    const f=factors(s);
    return s.weights||axes.map((_,k)=>Math.round(f.reduce((sum,x,i)=>sum+x*weights[i][k],0)));
  }
  function regions(c,areas){
    const s=c.style,main=lead(s),mix=factors(s);
    const key=seed(c,'profile');
    return areas.map((r,j)=>{
      const rand=random(key+7919*j),spread=s.spread/100;
      const drift=()=>spread*(rand()*2-1);
      const f=mix.map((a,i)=>a*(1+drift()*.72));
      const sum=f.reduce((a,b)=>a+b,0);
      const [a,b,d,m,e]=f.map((v,i)=>.53*v/sum+.47*+(main===i));
      // One global layout, four bounded regional offsets. Independent of detail, rainfall and scoring.
      const coast=clamp((.39*a+1.4*b+.82*d+1.04*m+1.2*e)*(1+drift()*.45),.24,1.75);
      const mountain=clamp((.83*a+.91*b+1.08*d+.97*m+1.06*e)*(1+drift()*.38),.55,1.5);
      const plain=clamp(.85*a+.1*b+.54*d+.21*m+.22*e+drift()*.3);
      const runoff=clamp((.72*a+.88*b+1.22*d+.92*m+e)*(1+drift()*.43),.45,1.65);
      const sign=()=>rand()<.5?-1:1;
      return {a,b,d,m,e,coast,mountain,plain,runoff,flip:sign(),side:sign(),phase:rand()*6.283,
        bends:3+Math.floor(3*rand()),vertical:r.b>r.a,main};
    });
  }
  function coastValue(p,u,v,base,core,arms){
    const x=p.vertical?v:u,y=p.vertical?u:v;
    const angle=Math.atan2(y,x),r=Math.hypot(x,y);
    const sweep=Math.sin(angle*p.bends+p.phase+.65*Math.sin(3*angle));
    const bay=Math.cos((p.bends+2)*angle-p.phase+2*r);
    const coast=arms*(.31*p.b*(sweep+.61*bay)+.14*p.e*bay+.11*p.m*sweep);
    const broad=1-Math.hypot(x/.99,y/.91);
    const wedge=1-Math.hypot(x/.97,y/(.79+.14*p.flip*x));
    return base*.44+core*.08+.48*(broad*(p.a+p.m)+wedge*p.d+core*(p.b+p.e))+coast;
  }
  // Work in local long/short axes. The basin, outlet and pass move with the land core.
  function sculpt(c,b,model){
    const {w,h,regions,plans}=b,{ridge,floor}=model,k=seed(c,'ridge');
    const runoff=new Float32Array(w*h).fill(1),basins=[];
    for(const [j,r] of regions.entries()){
      const p=plans[j],C=c.style.basin&&j===c.focus-1?1:p.d;
      const L=Math.max(r.a,r.b),S=Math.min(r.a,r.b),amp=c.relief/75;
      const axes=(x,y)=>p.vertical?[r.x+y*S*p.side,r.y+x*L*p.flip]:[r.x+x*L*p.flip,r.y+y*S*p.side];
      const phase=p.phase+noise(k,j+.4,2)*.8;
      const valley=x=>-.14+.095*Math.sin(6*x+phase)+.041*Math.cos(13*x-phase);
      const spine=y=>-.125+.069*Math.sin(y*7+phase)+.024*Math.sin(y*18);
      if(C>.3){
        const [x,y]=axes(-.39,valley(-.39));
        basins.push({i:Math.round(y)*w+Math.round(x),x,y,radius:Math.max(3,S*.17),region:j});
      }
      for(let y=Math.max(0,Math.ceil(r.y-r.b));y<Math.min(h,r.y+r.b);y++){
        for(let x=Math.max(0,Math.ceil(r.x-r.a));x<Math.min(w,r.x+r.a);x++){
          const i=y*w+x,u=(x-r.x)/r.a,v=(y-r.y)/r.b;
          const l=(p.vertical?v:u)*p.flip,t=(p.vertical?u:v)*p.side;
          const R=Math.hypot(l,t),n=noise(k+8,x*6/S,y*6/S);
          const rim=clamp(1-Math.abs(R-.68-.087*n)/.16);
          const flat=clamp((.82-R)*2.5);
          const cut=Math.abs(t-valley(l)),trough=clamp(1-cut/.18);
          const divide=clamp(1-Math.abs(l-spine(t)-.04*n)/.155);
          const neck=c.passes?clamp(Math.abs(t-.29-.06*Math.cos(phase))*10,.08,1):1;
          const basin=clamp(1-Math.hypot((l+.39)/.28,(t-valley(-.39))/.32));
          const plateau=clamp((-l-.28)*3.1)*(1-basin);
          const east=clamp((l+.03)*5);
          runoff[i]=p.runoff*(1+C*.32*trough);
          let z=floor[i]*(1-.32*p.plain*flat)+.022*p.b*n;
          z+=C*(.29*plateau*amp-.04*basin+.044*(.65-l));
          z+=p.a*flat*(.099-.06*l);
          const target=.126-.134*l+.009*n;
          z+=(target-z)*C*trough*trough;
          floor[i]=clamp(z,.018,.88);
          const retained=(1-p.a*.86*flat)*(1-C*(.55+.37*east))*(1-.64*p.m*flat);
          const arc=clamp((.5-l)*2.8)*clamp(Math.abs(t+.28+Math.sin(phase)*.16)*5);
          const edge=rim**1.6*(p.a*1.06*arc+C*.65*plateau+p.m*.56)*(.93+.4*n+.19*Math.sin(l*13+t*7));
          const wall=divide**1.45*neck*clamp((.88-Math.abs(t))*6)*C*(.99+.2*n);
          ridge[i]=Math.max(ridge[i]*retained,amp*edge,amp*wall)*p.mountain*(1-.99*C*trough**2);
        }
      }
    }
    return {...model,runoff,basins};
  }
  // A distinct inland sea in the focus region. Leave room for the three existing alternatives.
  function inland(c,b,land,protect,id,g){
    const {at,span,north,south,A,length}=g;
    const p=b.plans[c.focus-1],k=seed(c,'layout')+511;
    const bridge=id==='bridge',open=id==='channel'||(!bridge&&(p.main===3||c.style.sea));
    const radius=length*(.38+.16*p.m+.06*c.depth/100);
    const wide=span*(.24+.036*c.depth/100);
    const lo=-Math.floor(c.channel/2),hi=lo+c.channel-1;
    const rand=random(k+51),islets=[];
    if(wide>=14&&c.arms>0){
      const a=(rand()-.5)*1.2,side=rand()<.5?-1:1;
      for(let i=0;i<1+Math.floor(c.arms/30);i++){
        islets.push([side*(.28+.105*i),a*.45+.11*i, (.55+rand()*.65)*wide*.14]);
      }
    }
    for(let z=-Math.floor(span*.99);z<=Math.floor(span*.82);z++){
      const mid=.083*span*Math.sin(5*z/span+p.phase);
      const taper=clamp((-z/span-.12)*1.35);
      const edge=span*(.06+.27*taper)*(.8+.25*noise(k,z/span*6,5));
      for(let t=-Math.floor(length*.83);t<=Math.floor(length*.83);t++){
        const i=at(t,z),u=t/radius,v=(z-north)/wide;
        const bend=.16*Math.sin(4*u+p.phase)+.14*noise(k+1,u*4,v*2);
        const sea=Math.hypot(u+.08*Math.sin(v*4),v+bend)<1+.19*noise(k,u*4,v*3)+.09*noise(k+2,u*10,v*9)+.045*noise(k+5,u*23,v*13);
        const outer=z<-span*(.4-.003*c.depth)&&Math.abs(t-mid)<edge;
        const main=id==='channel'&&z>=south&&z<=north&&t>=lo&&t<=hi;
        const join=id==='channel'&&z>=south&&z<=north&&t>=Math.min(lo,mid)&&t<=Math.max(hi,mid);
        const inlet=open&&z<=north&&Math.abs(t-mid)<Math.max(1.5,edge);
        if(sea&&!main&&!join&&!inlet&&Math.abs(t)>hi+3&&islets.some(([a,d,r])=>
          Math.hypot((u-a)*radius,(v-d)*wide*1.4)<r*(1+.36*noise(k+4,u*24,v*18))))continue;
        if(sea||outer||main||join||inlet){
          land[i]=0;
          if(main)protect[i]=2;
        }
      }
    }
    if(bridge){
      const bottom=-Math.floor(c.bridge/2);
      for(let t=-A;t<=A;t++)for(let z=bottom;z<bottom+c.bridge;z++){
        land[at(t,z)]=1;protect[at(t,z)]=1;
      }
    }
  }
  return {version,ids,labels,axes,defaults,lead,validate,priorities,factors,regions,coastValue,sculpt,inland};
})();
