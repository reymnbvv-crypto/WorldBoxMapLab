'use strict';
// Saved groups use southwest tile coordinates. No map-dependent fitting:
// moving a group translates it exactly, even after another group is removed.
MapLab.islands=(()=>{
  const {clamp,random,noise,groups:components,coastDistance}=MapLab.core;
  // name, number of principal islands, number of companions, density, curvature
  const patterns={
    single:['單一島嶼',1,0,50,0], main:['主島型',1,8,60,0], arc:['弧形島鏈',4,7,52,68],
    linear:['線形島鏈',5,5,45,0], multi:['多主島型',4,9,58,25],
    fragment:['破碎大陸型',6,10,92,20], dense:['密集群島型',7,18,96,20],
    scatter:['散布型',4,7,12,30], random:['自然隨機',4,8,50,50]
  };
  const shapes={natural:'自然',round:'圓潤',long:'狹長',bent:'曲折',rugged:'不規則'};
  const terrains={natural:'自然生成',plain:'平原',hills:'丘陵',mountain:'多山',plateau:'高原'};
  const title=g=>patterns[g.type][0];
  const limit=32,maxRadius=({w,h})=>Math.min(128,Math.floor(Math.min(w,h)/3));
  const degrees=Math.PI/180,turn=Math.PI*2,golden=2.399963229728653;
  function defaults(type,seed){
    const [,count,companions,density,bend]=patterns[type];
    return {type,count,companions,density,bend,seed,angle:-1,shape:'natural',terrain:'natural',
      rough:type==='fragment'?86:55,variation:60,scatter:42,locked:false,gap:1,
      companionSeed:(seed+0x4c4b40)>>>0,area:0};
  }
  function validate(groups,w,h){
    if(!Array.isArray(groups)||groups.length>limit||groups.includes(undefined))throw Error('每張地圖最多新增 '+limit+' 組島嶼。');
    const integer=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
    let total=0,budget=0;
    return groups.map(item=>{
      if(!item||Array.isArray(item)||typeof item.type!=='string'||!Object.hasOwn(patterns,item.type)||!integer(item.seed,0,4294967295))
        throw Error('島嶼類型或種子無效。');
      const g={...defaults(item.type,item.seed),x:item.x,y:item.y,r:item.r};
      for(const key of Object.keys(item)){
        if(!Object.hasOwn(g,key))throw Error('島嶼設定含未知欄位。');
        g[key]=item[key];
      }
      const max=maxRadius({w,h});
      if(!integer(g.x,0,w-1)||!integer(g.y,0,h-1))throw Error('請在地圖內指定中心座標。');
      if(!integer(g.r,2,max))throw Error('島嶼半徑須為 2 至 '+max+' 格。');
      if(g.area!==0&&(g.type!=='single'||!integer(g.area,10,Math.floor(max*max*1.1))))
        throw Error('單島的目標面積須為 10 至 '+Math.floor(max*max*1.1)+' 格。');
      if(!integer(g.count,1,g.type==='single'?1:10)||!integer(g.companions,0,24))
        throw Error('主島須為 1 至 10 座，伴島須為 0 至 24 座。');
      if(typeof g.shape!=='string'||!Object.hasOwn(shapes,g.shape)||typeof g.terrain!=='string'||!Object.hasOwn(terrains,g.terrain)||
        !integer(g.angle,-1,359)||!integer(g.gap,1,5)||typeof g.locked!=='boolean'||!integer(g.companionSeed,0,4294967295)||
        !['density','bend','rough','variation','scatter'].every(k=>integer(g[k],0,100)))
        throw Error('島嶼形狀、地勢、種子或排列設定超出範圍。');
      total+=g.count+g.companions;
      budget+=g.area||g.count*g.r*g.r;
      if(total>128||budget>w*h)throw Error('島嶼數量或規模過大，請減少主島或伴島。每張地圖最多新增 128 座。');
      return g;
    });
  }

  // Coordinates along and across the island follow the strike of the chain.
  // The same curving axis drives the coast, foothills and a broken ridge.
  function outline(g,key,r,angle,main,type){
    const rand=random(key),rough=g.rough/100,shape=g.shape;
    const slender=type==='arc'||type==='linear';
    const ratio={natural:slender?.42+.22*rand():.54+.31*rand(),round:.88+.1*rand(),
      long:.29+.13*rand(),bent:.46+.11*rand(),rugged:.56+.22*rand()}[shape];
    const a=g.area&&main?Math.sqrt(g.area/(Math.PI*ratio)):r,b=Math.max(1.15,a*ratio);
    const co=Math.cos(angle),si=Math.sin(angle),phase=turn*rand();
    const turnSide=rand()<.5?-1:1;
    const bend=turnSide*(shape==='bent'?.84:shape==='round'?.05:.12+.32*rand());
    const kink=shape==='bent'?.34:shape==='round'?.03:.125;
    const broad=shape==='round'?.45:shape==='rugged'?1.4:1;
    const edge=broad*(.08+rough*.27),skew=(rand()-.5)*.45*broad;
    const size=Math.ceil(a*1.85)+2,side=2*size+1,n=side*side,center=n>>1;
    const mask=new Uint8Array(n),scores=g.area&&main?new Float32Array(n):null;
    function axis(u){return bend*(u*u-.18)+kink*Math.sin(4.2*u+phase);}
    for(let y=-size,i=0;y<=size;y++)for(let x=-size;x<=size;x++,i++){
      const u=(x*co+y*si)/a,v=(y*co-x*si)/b;
      const cross=(v-axis(u))/clamp(1+u*skew+.14*broad*Math.sin(6*u+phase),.52,1.5);
      const d=Math.hypot(u,cross);
      if(d>1.7&&!scores)continue;
      const s=d+edge*(noise(key,u*2.6,v*1.9)+.52*noise(key+1,u*6,v*4)+.27*noise(key+2,u*13,v*10));
      if(scores)scores[i]=s;
      mask[i]=+(s<=1);
    }
    mask[center]=1;
    // With an explicit area, grow the lowest-scored frontier until the exact
    // target is met. Always grow from a neighbour, including at thin capes.
    if(scores){
      const order=Array.from(scores.keys()).sort((i,j)=>scores[i]-scores[j]);
      mask.fill(0);mask[center]=1;
      let remaining=g.area-1;
      const queue=[];
      for(const i of order){
        if(!remaining)break;
        if(mask[i])continue;
        if(mask[i-1]||mask[i+1]||mask[i-side]||mask[i+side]){
          queue.push(i);
          while(queue.length&&remaining){
            const j=queue.pop();if(mask[j])continue;
            mask[j]=1;remaining--;
            for(const k of [j-1,j+1,j-side,j+side])if(!mask[k]&&scores[k]<=scores[i])queue.push(k);
          }
        }
      }
      if(remaining)throw Error('指定的島嶼面積過大。');
    }
    const {labels}=components(mask,side,side);
    for(let i=0;i<n;i++)mask[i]=+(labels[i]===labels[center]);
    const distance=coastDistance(mask,side,side),body=[],heights=[];
    const terrain=g.terrain==='natural'?['plain','hills','mountain','mountain','plateau'][Math.floor(rand()*5)]:g.terrain;
    const offset=turnSide*(.09+.22*rand());
    for(let i=0;i<n;i++)if(mask[i]){
      const x=i%side-size,y=Math.floor(i/side)-size;
      const u=(x*co+y*si)/a,v=(y*co-x*si)/b;
      const ridge=clamp(1-Math.abs(v-axis(u)-offset-.11*noise(key+4,u*4,0))/.59);
      const range=clamp((1.18-Math.abs(u))*2.4)*ridge**1.35;
      const inland=clamp(distance[i]/Math.max(2,b*.7)),foothill=clamp(distance[i]/Math.min(5,Math.max(2,b*.54)));
      const ground=.075+.13*inland+.05*noise(key+5,u*3,v*3)+.024*noise(key+6,u*8,v*6);
      const mountains=range*(.78+.26*noise(key+7,u*5,v*3));
      const z=terrain==='mountain'?ground+mountains:terrain==='plateau'?ground+.47*clamp(2*inland-.35):
        terrain==='hills'?ground*1.18+.32*mountains:ground*.75;
      body.push({x,y});heights.push(clamp(foothill*z,.018,1));
    }
    return {body,heights,a,b,co,si};
  }

  // 破碎大陸先生成一整塊起伏的陸地，再以錯開的分界切出水道。
  // 不同島嶼因此保留同一山系和相呼應的對岸。格數太少時改採分島排列。
  function fragments(g,angle){
    if(g.count<2||g.r<5)return;
    const radius=g.r*Math.sqrt(g.count)*(1.25-g.density*.002);
    const rock=outline(g,g.seed,radius,angle,true,g.type);
    const {body,heights}=rock,half=Math.ceil(radius*1.85)+2,w=half*2+1;
    const indices=body.map(p=>(p.y+half)*w+p.x+half);
    const owner=new Uint8Array(w*w);
    for(const i of indices)owner[i]=1;
    const inland=coastDistance(owner,w,w);
    const centers=[{x:0,y:0}],distance=new Float32Array(body.length).fill(Infinity);
    const scale=g.r*.004*g.scatter;
    function warp(k,x,y){
      return scale*(noise(k,x,y)+.48*noise(k+1,3*x,3*y)+.24*noise(k+2,7*x,7*y));
    }
    const warped=body.map(({x,y})=>({x:x+warp(g.seed+4,x/g.r,y/g.r),y:y+warp(g.seed+9,x/g.r,y/g.r)}));
    for(let j=1;j<=g.count;j++){
      const site=centers[j-1];
      let next=-1,best=0;
      for(let k=0;k<body.length;k++){
        const i=indices[k],p=warped[k],d=Math.hypot(p.x-site.x,p.y-site.y);
        if(d<distance[k]){distance[k]=d;owner[i]=j;}
        const weight=Math.min(distance[k],inland[i]*2.1)*(1+.004*g.variation*noise(g.seed+j,p.x/g.r,p.y/g.r));
        if(weight>best){next=k;best=weight;}
      }
      if(j===g.count)break;
      if(next<0||best<g.gap+1)return;
      centers.push(body[next]);
    }
    const mask=new Uint8Array(owner.length),gap=g.gap+Math.round((100-g.density)*g.r*.009);
    // Expand accepted coasts by a square moat before assigning the next bank.
    const reserved=new Uint8Array(owner.length);
    for(let j=1;j<=g.count;j++){
      for(const i of indices)if(owner[i]===j&&!reserved[i])mask[i]=1;
      for(const i of indices)if(owner[i]===j&&mask[i]){
        const x=i%w,y=Math.floor(i/w);
        for(let v=Math.max(0,y-gap);v<=Math.min(w-1,y+gap);v++)
          reserved.fill(1,v*w+Math.max(0,x-gap),v*w+Math.min(w,x+gap+1));
      }
    }
    const {labels}=components(mask,w,w),coast=coastDistance(mask,w,w);
    const parts=centers.map(({x,y},j)=>{
      const at=(y+half)*w+x+half;
      if(!labels[at]||owner[at]!==j+1)return;
      const cells=[],z=[];
      for(let k=0;k<body.length;k++)if(labels[indices[k]]===labels[at]){
        cells.push({x:body[k].x-x,y:body[k].y-y});
        z.push(Math.max(.018,heights[k]*Math.min(1,coast[indices[k]]/3)));
      }
      if(cells.length<5)return;
      return {x,y,body:cells,heights:z,a:g.r,b:g.r*.72,co:rock.co,si:rock.si};
    });
    if(parts.every(Boolean))return parts;
  }

  function build({w,h},input){
    const groups=validate(input,w,h),reserved=new Uint8Array(w*h),forms=[];
    for(const [group,g] of groups.entries()){
      const rng=random(g.seed),aux=random(g.companionSeed);
      const type=g.type==='random'?Object.keys(patterns)[1+Math.floor(rng()*7)]:g.type;
      const bearing=rng()*turn,angle=g.angle===-1?bearing:g.angle*degrees,co=Math.cos(angle),si=Math.sin(angle);
      const directionSign=rng()<.5?-1:1,line=type==='arc'||type==='linear',swing=type==='linear'?0:g.bend*.01*directionSign;
      const density=g.density/100,scatter=g.scatter/100,variation=g.variation/100;
      const spacing=2.84-density*1.09,parents=[];
      // A one-cell moat includes diagonals. Larger user-selected gaps use the
      // same rule. Never cut a shape, flatten a coast or merge two islands.
      function add(shape,x,y,main,index){
        x=Math.round(x);y=Math.round(y);
        const body=[];
        let conflict=false;
        for(const p of shape.body){
          const u=x+p.x,v=y+p.y,i=v*w+u;
          if(u<1||u>=w-1||v<1||v>=h-1)conflict=true;
          else if(reserved[i]===group+1)return false; // try another slot within this group
          else if(reserved[i])conflict=true;
          body.push(i);
        }
        if(conflict)throw Error('第 '+(group+1)+' 組碰到邊界或其他島嶼，請移動中心、縮小半徑或改變方向。');
        for(const i of body){
          const x=i%w,y=Math.floor(i/w);
          for(let v=Math.max(0,y-g.gap);v<=Math.min(h-1,y+g.gap);v++)
            reserved.fill(group+1,w*v+Math.max(0,x-g.gap),w*v+Math.min(w,x+g.gap+1));
        }
        forms.push({x,y,body,heights:shape.heights,group,index,main,locked:g.locked});
        if(main)parents.push({x,y,a:shape.a,b:shape.b,co:shape.co,si:shape.si});
        return true;
      }
      const pieces=type==='fragment'&&fragments(g,angle);
      const turnStep=2.45*swing/Math.max(2,g.count-1);
      for(let j=0;j<g.count;j++){
        if(pieces){
          const part=pieces[j];
          if(!add(part,g.x+part.x,g.y+part.y,true,j))throw Error('破碎群島間距不足，請調整水道寬度。');
          continue;
        }
        const level=j/Math.max(1,g.count-1);
        const scale=type==='main'&&j ? .3+.2*rng() : 1-variation*(.38*level+.32*rng())*+(j>0);
        const radius=Math.max(2,g.r*scale);
        const t=g.count%2===0?(Math.floor(j/2)+.5)*(j%2?1:-1):Math.ceil(j/2)*(j%2?1:-1);
        const direction=angle+turnStep*t+scatter*(rng()-.5)*(line?.72:1.9);
        const shape=outline(g,Math.floor(rng()*4294967296),radius,g.count===1?angle:direction,true,type);
        let u=0,v=0;
        if(line){
          const step=g.r*spacing*(1-.19*variation*level)+g.gap;
          u=(turnStep?Math.sin(turnStep*t)/turnStep:t)*step;
          v=(turnStep?(1-Math.cos(turnStep*t))/turnStep:0)*step;
          if(t){u+=(rng()-.5)*scatter*g.r;v+=(rng()-.5)*scatter*g.r*1.5;}
        }else if(j){
          const phi=j*golden+scatter*(rng()-.5)*(type==='scatter'?6:1.8);
          const radial=(Math.sqrt(j)*g.r*spacing+g.gap)*(type==='scatter'?.94+.58*rng():type==='fragment'?.78:.95);
          u=Math.cos(phi)*radial*1.1;v=Math.sin(phi)*radial*.76+g.r*swing;
        }
        const x=g.x+u*co-v*si,y=g.y+u*si+v*co;
        let placed=add(shape,x,y,true,j);
        // Fit neighbours within the cluster, while anchoring the specified
        // centre and keeping the layout independent of surrounding terrain.
        for(let k=1;!placed&&j&&k<=48;k++){
          const dr=Math.sqrt(k)*(radius*.28+.7),phi=k*golden;
          placed=add(shape,x+dr*Math.cos(phi),y+dr*Math.sin(phi),true,j);
        }
        if(!placed)throw Error('第 '+(group+1)+' 組的主島太密集，請降低密度、縮小水道寬度或減少主島。');
      }
      for(let j=0;j<g.companions;j++){
        const radius=Math.max(1.24,g.r*(.26+variation*(aux()-.52)*.42)*(type==='dense'?.72:1));
        const shape=outline(g,Math.floor(aux()*4294967296),radius,angle+(aux()-.5)*1.5,false,type);
        const first=aux()*turn;
        let placed=false;
        for(let k=0;k<100&&!placed;k++){
          const parent=parents[(j+Math.floor(k/6))%parents.length];
          const phi=first+k*golden,u=Math.cos(phi),v=Math.sin(phi);
          const edge=1/Math.hypot(u/parent.a,v/parent.b);
          const d=edge+radius+g.gap+1+(1-density)*parent.a*aux()+Math.floor(k/10)*(radius+1)*.6;
          placed=add(shape,parent.x+d*(u*parent.co-v*parent.si),parent.y+d*(v*parent.co+u*parent.si),false,g.count+j);
        }
        if(!placed)throw Error('第 '+(group+1)+' 組伴島空間不足，請移動中心、縮小半徑或減少伴島。');
      }
    }
    return forms;
  }
  return {build,validate,patterns,shapes,terrains,defaults,maxRadius,title,limit};
})();
