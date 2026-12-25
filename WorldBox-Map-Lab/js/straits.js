'use strict';
// Sea basins and crossings are planned in actual map coordinates. All final
// connectivity checks operate on the cropped four-neighbour raster.
MapLab.straits=(()=>{
  const {clamp,noise,seed,random,groups,coastDistance,distance}=MapLab.core;
  const point=(b,x,y)=>clamp(Math.round(y),0,b.h-1)*b.w+clamp(Math.round(x),0,b.w-1);
  const xy=(b,i)=>[i%b.w,Math.floor(i/b.w)];
  const valid=(b,x,y)=>x>=0&&x<b.w&&y>=0&&y<b.h;
  const margin=(b,x,y)=>Math.min(x,y,b.w-1-x,b.h-1-y);
  function frame(b,x,y,angle){
    const u=Math.cos(angle),v=Math.sin(angle);
    // z follows the watercourse, t runs from shore to shore.
    return {x,y,u,v,angle,at:(t,z)=>point(b,x+z*u-t*v,y+z*v+t*u),
      pos:(t,z)=>[x+z*u-t*v,y+z*v+t*u]};
  }
  function square(b,i,width,fn){
    const half=Math.floor(width/2),[x,y]=xy(b,i);
    const x0=clamp(x-half,0,b.w-width),y0=clamp(y-half,0,b.h-width);
    for(let v=y0;v<y0+width;v++)for(let u=x0;u<x0+width;u++)fn(v*b.w+u);
  }
  // Join successive square footprints even on diagonal or very tight bends.
  function sweep(b,at,from,to,width,fn){
    let prev=-1;
    for(let a=from;a<=to+.01;a+=.5){
      const i=at(a);
      if(i===prev)continue;
      if(prev>=0&&i%b.w!==prev%b.w&&Math.floor(i/b.w)!==Math.floor(prev/b.w)){
        square(b,Math.floor(i/b.w)*b.w+prev%b.w,width,fn);
      }
      square(b,i,width,fn);prev=i;
    }
  }
  function shoreSite(c,b,draft,shared,rng){
    const {w,h,s,owner,regions}=b,j=c.focus-1,r=regions[j],room=coastDistance(draft,w,h);
    let best=-Infinity,i0=point(b,r.x,r.y),other=-1;
    for(let i=0;i<draft.length;i++)if(owner[i]===j){
      const x=i%w,y=Math.floor(i/w),edge=margin(b,x,y);
      let neighbour=-1;
      if(shared){
        for(const t of [i-1,i+1,i-w,i+w])if(owner[t]!==undefined&&owner[t]!==j&&Math.abs(t%w-x)<=1)neighbour=owner[t];
        if(neighbour===-1)continue;
      }
      let score=Math.min(room[i],edge*.97)-.18*Math.hypot(x-r.x,y-r.y);
      if(shared){
        const q=regions[neighbour],d=Math.hypot(r.x-q.x,r.y-q.y)||1;
        let cover=0;
        for(const sign of [1,-1])for(const depth of [.08,.14,.2,.28]){
          const idx=point(b,x+sign*depth*s*(r.x-q.x)/d,y+sign*depth*s*(r.y-q.y)/d);
          cover+=Math.min(1,room[idx]/(.08*s));
        }
        score=cover*s*.058+Math.min(edge,s*.35)*.67-.1*Math.hypot(x-r.x,y-r.y);
      }
      if(score>best){best=score;i0=i;other=neighbour;}
    }
    const [x,y]=xy(b,i0),q=regions[other],size=Math.sqrt(r.area*Math.min(.75,c.land/100));
    const angle=q?Math.atan2(q.y-r.y,q.x-r.x)+Math.PI/2+(rng()-.5)*.54:r.angle+(rng()-.5)*1.85;
    const scale=Math.max(7,Math.min(s*.33,size*(.205+.12*rng()+.052*c.depth/100)*(q?1.14:1),
      Math.sqrt(w*h*(100-c.land)*.00105),margin(b,x,y)*.84,q?Infinity:room[i0]*.90));
    return {x,y,angle,scale,other,shared:!!q};
  }
  function basins(c,b,site,rng){
    const {x,y,angle,scale:L}=site,main=frame(b,x,y,angle);
    const key=seed(c,'seaform'),count=1+Math.floor(rng()*2.72);
    const wide=L*(.34+.32*rng()),bend=(rng()-.5)*.64,skew=rng()-.5;
    const inlet=b.stages?.composition&&!b.keepBowl?MapLab.landforms.inlet(c,site,wide):null;
    const bowls=[{a:0,d:0,length:L*(count===1?.99:.76),width:wide}];
    const sign=rng()<.5?1:-1;
    for(let k=1;k<count;k++){
      const m=k===1?sign:-sign;
      bowls.push({a:m*L*(.52+.42*rng()),d:wide*(rng()-.5)*1.62,
        length:L*(.34+.29*rng()),width:wide*(.49+.5*rng())});
    }
    const {w,h,s}=b,mask=new Uint8Array(w*h),rim=Math.max(4,Math.min(s*.081,L*(.21+.23*rng())));
    const pen=(rng()-.5)*L,from=rng()<.5?1:-1,cut=rng()*c.arms/100;
    for(let i=0;i<mask.length;i++){
      const X=i%w,Y=Math.floor(i/w),dx=X-x,dy=Y-y;
      if(Math.abs(dx)>2.1*L||Math.abs(dy)>2.1*L)continue;
      const edge=margin(b,X,Y);
      if(edge<1.6*rim+2&&edge<rim*(1+.32*noise(key+14,X*8/L,Y*8/L)+.18*noise(key+15,X*20/L,Y*20/L))+2)continue;
      const t=(dx*main.u+dy*main.v)/L,z=(dy*main.u-dx*main.v)/wide;
      const u=t+.124*noise(key,t*3.7,z*1.52),v=z+bend*Math.sin(3.7*t)+skew*t+
        .23*noise(key+1,t*4,z*1.9)+.086*noise(key+2,t*9,z*4.5);
      let score=Infinity;
      for(const f of bowls)score=Math.min(score,Math.hypot((u*L-f.a)/f.length,(v*wide-f.d)/f.width));
      if(inlet)score=Math.min(score,inlet(u,v));
      score+=.13*noise(key+3,t*5,z*2.4)+.067*noise(key+4,t*12,z*6)+.045*noise(key+5,t*28,z*12);
      // A lopsided promontory between the bowls can leave a narrow internal passage.
      score+=clamp((from*v+.28)*1.5)*cut*1.75*clamp(1-Math.abs(u-pen/L+.14*v)/.29);
      mask[i]=+(score<1);
    }
    const center=point(b,x,y);mask[center]=1;
    const g=groups(mask,w,h),id=g.labels[center];
    for(let i=0;i<mask.length;i++)mask[i]=+(g.labels[i]===id);
    const away=coastDistance(mask.map(a=>1-a),w,h),room=coastDistance(mask,w,h);
    let inside=center;
    for(let i=0;i<mask.length;i++){
      if(room[i]>room[inside])inside=i;
      if(mask[i])b.fixed[i]=2;
      else if(away[i]<rim*(1+.34*noise(key+8,i%w*5/L,Math.floor(i/w)*5/L)+.14*noise(key+9,i%w*14/L,Math.floor(i/w)*14/L)))
        b.fixed[i]=1;
    }
    return {mask,away,rim,inside,bowls:count,arm:!!inlet};
  }
  // Search around the actual deep-water point, salients included. Keep one
  // approach per bearing. The two cuts must leave a hinterland on each arc
  // of the rim, but need not sit opposite one another or at either tip.
  function approaches(c,b,site,bowl,parent,rad,width){
    const {w,regions}=b,{mask,inside,rim,away}=bowl,[x,y]=xy(b,inside);
    const L=site.scale,key=seed(c,'side-bays'),candidates=[];
    const direction=i=>Math.atan2(regions[i].y-y,regions[i].x-x);
    const first=direction(c.focus-1),second=direction(site.other);
    const between=a=>Math.cos(a-(first+second)*.5)>Math.cos((first-second)*.5);
    const n=96,rng=random(key),phase=rng(),exposure=.08+.78*rng();
    for(let k=0;k<n;k++){
      const a=2*Math.PI*(k+phase)/n,f=frame(b,x,y,a);
      let bank=0,reach=0;
      for(let d=1;d<=2.9*L&&valid(b,...f.pos(0,d));d++){
        const i=f.at(0,d);
        if(mask[i]){bank=d;reach=0;}
        else if(!reach&&away[i]>=rim*1.45)reach=d;
      }
      if(!reach||reach-bank>2.35*rim)continue;
      // The approach from the outer sea can turn around a headland. Find
      // it separately from the short cut through the enclosing shore.
      const [px,py]=xy(b,f.at(0,reach));
      let best=null;
      for(let turn=-5;turn<=5;turn++){
        const outward=frame(b,px,py,a+turn*.35);
        for(let r=0;r<=L*1.12&&valid(b,...outward.pos(0,r));r++){
          const i=outward.at(0,r);
          if(away[i]<rim*1.23)break;
          if(parent[i]<0)continue;
          const [X,Y]=xy(b,i);
          const cost=r*(.53+.006*turn*turn)+1.65*Math.max(0,width-rad[i])+1.4*Math.max(0,width-margin(b,X,Y));
          if(!best||cost<best.cost)best={i,d:reach,a,cost,bank,r,outward,turn};
          if(rad[i]>=width)break;
        }
      }
      if(!best)continue;
      const [X,Y]=f.pos(0,best.bank+rim*.5);
      best.x=X;best.y=Y;
      // A cut through the middle of an adjoining continent often detaches
      // a small sliver of rim. Favour gaps and short low divides instead.
      best.cost+=(reach-bank)*.44+exposure*reach+.45*L*noise(key+1,(X-x)*2.7/L,(Y-y)*2.7/L)+
        .19*L*Math.max(0,Math.max(Math.cos(a-first),Math.cos(a-second))-.79);
      best.side=between(a);
      candidates.push(best);
    }
    let score=Infinity,pair=null;
    for(const u of candidates)for(const v of candidates){
      if(!u.side||v.side||Math.cos(u.a-v.a)>.37)continue;
      const gap=Math.hypot(u.x-v.x,u.y-v.y);
      if(gap<Math.max(width*3,rim*1.8)||Math.hypot(u.i%w-v.i%w,Math.floor(u.i/w)-Math.floor(v.i/w))<width*3)continue;
      const value=u.cost+v.cost+Math.max(0,.82*L-gap)*.6;
      if(value<score){pair=u.cost<v.cost?[u,v]:[v,u];score=value;}
    }
    return pair;
  }
  // Choose an actual path to an outer coast. Prefer sheltered breaches in the rim.
  function exits(c,b,draft,site,bowl,rng,lateral){
    const {w,h,s,fixed,excluded}=b,{inside,rim,mask,away}=bowl;
    const [x,y]=xy(b,inside),L=site.scale;
    const outside=draft.map((a,i)=>+(!a&&!fixed[i]));
    const ocean=groups(outside,w,h),open=new Set();
    for(let i=0;i<w*h;i++)if(outside[i]&&margin(b,i%w,Math.floor(i/w))===0)open.add(ocean.labels[i]);
    const rad=coastDistance(outside,w,h),k=seed(c,'mouths');
    // Trace a witness through the original sea. A later area adjustment or
    // shoal may move its banks but must never dam the entire exit.
    const parent=new Int32Array(w*h).fill(-1),q=new Int32Array(w*h);
    let tail=0;
    for(let i=0;i<w*h;i++)if(outside[i]&&margin(b,i%w,Math.floor(i/w))===0){
      parent[i]=i;q[tail++]=i;
    }
    for(let t=0;t<tail;t++){
      const i=q[t];
      for(const j of [i+1,i-1,i+w,i-w])if(outside[j]&&parent[j]===-1&&Math.abs(j%w-i%w)<2){
        parent[j]=i;q[tail++]=j;
      }
    }
    const preferred=site.shared?site.angle:site.angle+rng()*Math.PI*2;
    const result=[];
    const width=Math.max(2,Math.round(Math.min(s*(.011+.028*rng()),L*.22)));
    const pair=site.shared&&lateral&&approaches(c,b,site,bowl,parent,rad,width);
    for(let j=0;j<(site.shared?2:1);j++){
      let best=Infinity,path=pair?pair[j]:null;
      const target=preferred+j*Math.PI,delta=j?result[0]?.angle:0;
      if(!path)for(let i=0;i<outside.length;i++){
        if(!outside[i]||!open.has(ocean.labels[i])||away[i]<rim*1.4)continue;
        const dx=i%w-x,dy=Math.floor(i/w)-y,d=Math.hypot(dx,dy),a=Math.atan2(dy,dx);
        if(j&&Math.cos(a-delta)>-.43)continue;
        const diff=1-Math.cos(a-target);
        const D=site.shared?.94:.65;
        const cost=diff*L*D+(away[i]-.11*d)*.63+.13*d+Math.max(0,width-rad[i])*1.8+
          Math.max(0,width-margin(b,x+dx,y+dy))*1.3+.15*L*noise(k,dx/L*3,dy/L*3)
          -(site.shared&&excluded[i]===1?.56*L:0);
        if(cost<best){best=cost;path={a,d,i};}
      }
      if(!path){
        // A very high land fraction can leave no adjacent open water.
        const f=frame(b,x,y,target);
        let d=1;while(valid(b,...f.pos(0,d)))d++;
        path={a:target,d:d-1};
      }
      const axis=frame(b,x,y,path.a),end=Math.max(1,Math.round(path.d)),bend=(rng()-.5)*Math.min(.63*rim,8);
      const extra=Math.max(0,end-1.2*L);
      const offset=z=>Math.sin(Math.PI*z/end)*(bend+Math.min(.085*extra,.082*s)*
        (Math.sin(8*z/end+site.angle)+.44*noise(k+4,z/end*7,j)));
      const length=end+(path.r||0);
      // Ease into the outer bay, pinning both ends of the bend. Keep the
      // same centreline for carving, navigation protection and island masks.
      const offshore=r=>Math.sin(Math.PI*r/path.r)*Math.min(path.r*.125,rim*.37)*
        (noise(k+12,3*r/path.r,j)-.2*path.turn);
      const line=z=>z>end&&path.r?path.outward.at(offshore(z-end),z-end):axis.at(offset(z),z);
      let bank=0,last=0;
      for(let z=0;z<end;z++)if(mask[line(z)])bank=z;
      for(let z=bank;z<end&&fixed[line(z)];z++)last=z;
      let mid=clamp(Math.round((bank+Math.max(last,bank+rim*.75))*.5),1,end);
      const section=z=>frame(b,...xy(b,line(z)),path.a+Math.atan((offset(z+1)-offset(z-1))*.5));
      const W=Math.max(2,Math.round(width*(j?.66+.7*rng():1)));
      let span=Math.ceil(Math.max(W*.9+3,rim*.73));
      // The protected centre follows the bend, while the two banks flare independently.
      for(let z=bank;z<=end;z++){
        const flare=Math.pow(Math.min(1,Math.abs(z-mid)/rim),1.25);
        for(const side of [-1,1]){
          const wid=W*.44+flare*rim*(.29+.23*noise(k+side,z/rim*2.7,2)+.17*noise(k+side+10,z/rim*.83,2));
          for(let a=0;a<wid;a+=.5)fixed[axis.at(offset(z)+a*side,z)]=2;
        }
      }
      if(path.r)for(let r=1;r<=path.r;r++){
        const flare=Math.round((.18+.26*r/path.r)*rim);
        for(const sign of [-1,1]){
          const breadth=flare*(1+.45*noise(k+15+sign,r/rim*2,j));
          for(let t=0;t<breadth;t+=.5){
            const i=path.outward.at(offshore(r)+t*sign,r);
            if(away[i]>rim)fixed[i]=2;
          }
        }
      }
      sweep(b,line,0,length,W,i=>fixed[i]=2);
      if(path.i!=null){
        const next=path.i;
        square(b,next,W,i=>{if(fixed[i]!==1)fixed[i]=2;});
        for(let i=next;i>=0;i=parent[i]){
          square(b,i,Math.min(W,Math.max(2,Math.round(rad[i]))),t=>{if(!fixed[t])fixed[t]=2;});
          if(i===parent[i])break;
        }
      }
      // Search the finished banks. A centreline grazing a side cove can
      // otherwise put one end of a nominal cross-section in open water.
      let bestBank=Infinity,chosen=mid,reach=span;
      for(let z=Math.max(1,bank-2);z<Math.min(end,mid+rim);z++){
        const cut=section(z),banks=[];
        for(const sign of [-1,1]){
          for(let d=1;d<=span*1.65;d++){
            if(fixed[cut.at(d*sign,0)]===1&&fixed[cut.at((d+1)*sign,0)]===1){
              banks.push(d);break;
            }
          }
        }
        if(banks.length!==2)continue;
        const cost=Math.abs(z-mid)*.64+banks[0]+banks[1];
        if(cost<bestBank){bestBank=cost;chosen=z;reach=Math.max(span,...banks)+1;}
      }
      mid=chosen;span=reach;
      const f=section(mid),plug=new Set();
      sweep(b,t=>f.at(t,0),-span,span,2,i=>plug.add(i));
      result.push({...f,mid,span,W,line,end:length,plug:[...plug],inside,outside:line(length),
        points:[f.at(-span,0),f.at(span,0),inside,line(length)]});
    }
    for(let i=0;i<w*h;i++)if(excluded[i]===2&&fixed[i]===1)fixed[i]=2;
    return result;
  }
  function sea(c,b,draft,lateral){
    const rng=random(seed(c,'inland'));
    const auto=b.regions.length>1&&rng()<.52;
    const shared=b.regions.length>1&&(c.seaLayout==='shared'||(c.seaLayout==='auto'&&(c.lock==='split'||auto)));
    const site=shoreSite(c,b,draft,shared,rng),bowl=basins(c,b,site,rng);
    const gates=exits(c,b,draft,site,bowl,rng,lateral);
    b.basinSea={...site,gates,inside:bowl.inside,mask:bowl.mask,bowls:bowl.bowls};
    if(b.stages?.composition)b.basinSea.arm=bowl.arm;
  }
  function crossing(c,b,land){
    const {w,h,s,owner}=b,r=b.regions[c.focus-1],rng=random(seed(c,'crossing'));
    const dry=distance(land,w,h,true),wet=distance(land.map(t=>1-t),w,h,true);
    let centre=point(b,r.x,r.y),best=-Infinity;
    for(let i=0;i<land.length;i++)if(owner[i]===c.focus-1&&land[i]){
      const d=Math.hypot(i%w-r.x,Math.floor(i/w)-r.y),score=dry[i]-.37*d;
      if(score>best){best=score;centre=i;}
    }
    const [X,Y]=xy(b,centre);
    let chosen=null;
    best=-Infinity;
    for(let k=0;k<38;k++){
      const drift=k?(rng()-.5)*r.a*.88:0;
      const x=Math.round(X+drift*r.cos),y=Math.round(Y+drift*r.sin);
      if(!valid(b,x,y)||dry[y*w+x]<3)continue;
      const a=r.angle+Math.PI/2+(k?(rng()-.5)*1.95:0);
      const f=frame(b,x,y,a);
      const reach=(sign,water)=>{
        let max=0,d=1,far=0;
        for(;valid(b,...f.pos(water?0:sign*d,water?sign*d:0));d++){
          const i=water?f.at(0,sign*d):f.at(sign*d,0);
          if(!land[i]){
            if(!water)break;
            if(!far)far=d;
            if(wet[i]>=Math.max(3,c.channel*.7)||d>far+s*.1)break;
          }else if(far)break;
          max=d;
        }
        return {dist:far||max,end:Math.max(1,far&&wet[f.at(0,sign*d)]?d:max),far};
      };
      const lo=reach(-1,true),hi=reach(1,true),left=reach(-1,false),right=reach(1,false);
      if(Math.min(lo.dist,hi.dist,left.dist,right.dist)<2)continue;
      const A=Math.min(Math.round(r.a*.51),Math.floor(.77*Math.min(left.dist,right.dist)));
      const diff=Math.abs(lo.dist-hi.dist),width=lo.dist+hi.dist;
      const through=c.lock==='split'||c.lock==='water';
      const score=(Number(!!lo.far)+Number(!!hi.far))*s*(through?.065:.58)+Math.min(A,s*.2)*.81-
        (through?.93*Math.abs(drift)-dry[y*w+x]:0)-
        .28*Math.abs(drift)-width*.32-diff*.14+(c.bay==='double'?.83*dry[y*w+x]:0);
      if(score<=best)continue;
      best=score;chosen={...f,lo,hi,A};
    }
    if(!chosen){
      const f=frame(b,X,Y,r.angle+Math.PI/2);
      function side(d){
        let t=1;
        while(valid(b,...f.pos(0,d*t))&&land[f.at(0,d*t)])t++;
        return {dist:t,end:t,far:valid(b,...f.pos(0,d*t))?t:0};
      }
      chosen={...f,lo:side(-1),hi:side(1),A:Math.max(2,Math.floor(r.a*.33))};
    }
    const {lo,hi,at,A}=chosen;
    return {...chosen,inner:false,span:A,points:[at(-A,0),at(A,0),at(0,hi.end),at(0,-lo.end)]};
  }
  function prepare(c,b,shore){
    if(b.inner){
      const f=b.basinSea.gates[0];
      const points=f.points.slice();
      // Anchor the road on actual opposite banks, even at an oblique mouth.
      for(const sign of [-1,1]){
        for(let d=1;d<=f.span+4;d++)if(shore[f.at(sign*d,0)]){
          points[sign===1?1:0]=f.at(sign*(d+2),0);break;
        }
      }
      b.gate={...f,inner:true,points};
    }else b.gate=crossing(c,b,shore);
  }
  function notch(c,b,g,land,cut){
    const k=seed(c,'bay'),offset=z=>{
      const d=z>0?g.hi.dist:g.lo.dist;
      return Math.sin(Math.PI*clamp(z/d,-1,1))*Math.min(d,g.span)*(.12*noise(k+9,z/d*3,5)+.076);
    };
    for(const sign of [-1,1]){
      const {dist,end}=sign>0?g.hi:g.lo;
      const gap=cut?0:Math.max(1,Math.round((1-c.depth/100)*dist));
      for(let z=gap+.5;z<=end;z+=.5){
        const t=clamp((z-gap)/(dist-gap||1)),a=offset(z*sign);
        for(const side of [-1,1]){
          const r=Math.min(g.span*.74,(.2+.08*noise(k+side,z*8/dist,sign))*dist)*t**.71;
          for(let d=0;d<=r;d+=.5)land[g.at(a+side*d,sign*z)]=0;
        }
      }
    }
    return z=>g.at(offset(z),z);
  }
  // Compare the entire swept footprint, including its elbows. Discharge is
  // accumulated upstream runoff. Use a fixed reference scale so display
  // density and pen width can never move the road or the watershed.
  function alignment(c,b,g,size,reference){
    const standard=MapLab.hydro.threshold({density:55},b),width=c.bridge;
    const seen=new Uint8Array(reference.land.length),key=seed(c,'causeway');
    const choices=g.inner?[0,.08,-.08]:[0,.095,-.095,.19,-.19,.29,-.29];
    let cost=Infinity,best,stamp=0;
    for(const left of choices)for(const right of choices){
      const line=t=>{
        const u=t/size,bias=t<0?left:right;
        return g.at(t,size*Math.sin(Math.PI*Math.abs(u))*(bias+.039*noise(key,u*5,2)));
      };
      let total=size*width*(.022+.11*(Math.abs(left)+Math.abs(right))+.08*Math.abs(left+right));
      stamp++;
      if(c.adjust?.bridgeLine===stamp)return {line,index:stamp};
      sweep(b,line,-size,size,width,i=>{
        if(seen[i]===stamp)return;
        seen[i]=stamp;
        if(b.excluded[i]===2)total+=1e5;
        if(!reference.land[i]){total+=g.inner?.58:3;return;}
        const flow=reference.q[i]/standard;
        total+=.027+.16*clamp((reference.z[i]-4650)/2400);
        if(flow>.35)total+=.42*Math.log1p(flow)+.21*flow;
      });
      if(total<cost){cost=total;best={line,index:stamp};}
    }
    return best;
  }
  function bridge(c,b,g,land,protect,reference){
    const width=c.bridge,k=seed(c,'causeway');
    const runoff=MapLab.hydro.threshold({density:55},b)*.6;
    const size=g.inner?Math.max(g.span,width,Math.ceil(g.W*.7)+3):g.A;
    let cost=Infinity,selected;
    let index=0;
    if(b.stages.drainage>=3)({line:selected,index}=alignment(c,b,g,size,reference));
    else for(const bias of [0,.09,-.09,.18,-.18]){
      const line=t=>g.at(t,size*Math.sin(Math.PI*t/size)*(.053*noise(k,t*5/size,2)+bias));
      let total=size*Math.abs(bias);
      for(let t=-size;t<=size;t++){
        const i=line(t);
        if(!reference.land[i])total+=.35;
        if(reference.q[i]>runoff)total+=Math.log1p(reference.q[i]);
      }
      if(total<cost){cost=total;selected=line;}
    }
    sweep(b,selected,-size,size,width,i=>{land[i]=1;protect[i]=1;});
    // Keep the selected A and B footprints connected to the crossing.
    if(g.inner)for(const end of g.points.slice(0,2)){
      const [x,y]=xy(b,end),side=(y-g.y)*g.u-(x-g.x)*g.v>0?1:-1;
      const [X,Y]=xy(b,selected(side*size)),n=Math.max(1,Math.ceil(Math.hypot(X-x,Y-y)));
      sweep(b,t=>point(b,x+(X-x)*t/n,y+(Y-y)*t/n),0,n,width,i=>{land[i]=1;protect[i]=1;});
    }
    return index;
  }
  function variant(c,b,shore,id,reference){
    const land=shore.slice(),protect=new Uint8Array(shore.length),g=b.gate,cut=id==='channel';
    const water=i=>{land[i]=0;protect[i]=2;};
    if(g.inner){
      for(const [j,f] of b.basinSea.gates.entries()){
        if(j===0&&id==='bridge')continue;
        const width=j===0&&cut?Math.max(f.W,c.channel):f.W;
        sweep(b,f.line,0,f.end,width,water);
      }
    }else{
      const deliberate=c.bay==='double'||cut&&(c.lock==='water'||c.lock==='split');
      const possible=g.hi.far&&g.lo.far;
      if(deliberate||cut&&possible){
        const line=notch(c,b,g,land,cut);
        if(cut){
          sweep(b,line,-g.lo.end,g.hi.end,c.channel,water);
          if(c.lock==='split'){
            const [a,d]=g.points;
            // In a deeply lobed coast the first bay may still be enclosed.
            // Extend through the same core until both banks really separate.
            if(MapLab.routes.path(land,b.w,a,d)){
              for(const sign of [-1,1]){
                const from=sign>0?g.hi.end:g.lo.end;
                let end=from;
                while(valid(b,...g.pos(0,sign*end))&&b.owner[g.at(0,sign*end)]===c.focus-1)end++;
                sweep(b,z=>g.at(0,z*sign),from,end,c.channel,water);
                if(!MapLab.routes.path(land,b.w,a,d))break;
              }
            }
          }
        }
      }
    }
    const bridgeLine=id==='bridge'?bridge(c,b,g,land,protect,reference):0;
    // Sea-only boundary conditions override attempted land corrections.
    for(let i=0;i<land.length;i++)if(b.excluded[i]===2){
      land[i]=0;if(protect[i]===1)protect[i]=0;
    }
    return {id,land,protect,bridgeLine,points:g.points,vertical:Math.abs(g.u)>.707};
  }
  function section(b,v){
    const f=b.gate,ground=!!v.walk[f.at(0,0)];
    let len=+!!(ground?v.walk:v.water)[f.at(0,0)];
    for(const d of [-1,1]){
      let last=f.at(0,0);
      for(let j=.5;j<=b.s;j+=.5){
        const t=ground?0:d*j,z=ground?d*j:0;
        if(!valid(b,...f.pos(t,z)))break;
        const i=f.at(t,z);
        if(!(ground?v.walk:v.water)[i])break;
        if(last!==i)len++;
        last=i;
      }
    }
    v.crossLand=ground;v.cross=len;
  }
  return {sea,prepare,variant,section};
})();
