'use strict';
// 原圖輪廓的高程。每座島各自建立地形場，區域只決定造山位置與尺度，
// 場的延伸不以區界截斷。原始陸地、區號、圖框及鎖定狀態都維持原狀。
MapLab.contourRelief=(()=>{
  const {clamp,random,noise}=MapLab.core;
  const smooth=t=>{t=clamp(t);return t*t*(3-2*t);};

  // 兩個主脊節點之間的山峰、窄脊與寬山麓。分岔處取最大值，
  // 防止多支山脈交會時堆疊成高原。取樣座標在整塊陸地上連續扭曲。
  function segment(m,p,q,local=0){
    const {w,h,labels,k,ridge,crests,dx,dy}=m;
    const vx=q.x-p.x,vy=q.y-p.y,length=vx*vx+vy*vy||1;
    // 新版的小型山帶用當地寬度計算扭曲與海岸降高，避免大陸尺度壓平半島。
    const distortion=local?Math.min(1,local/m.scale):1;
    const shore=Math.max(3,(.16+.18*m.D)*(local||m.scale));
    const extent=2.4*Math.max(p.r,q.r)+m.warp*distortion;
    const x0=Math.max(0,Math.floor(Math.min(p.x,q.x)-extent));
    const x1=Math.min(w-1,Math.ceil(Math.max(p.x,q.x)+extent));
    const y0=Math.max(0,Math.floor(Math.min(p.y,q.y)-extent));
    const y1=Math.min(h-1,Math.ceil(Math.max(p.y,q.y)+extent));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const i=y*w+x;
      if(labels[i]!==k)continue;
      const a=x+dx[i]*distortion-p.x,b=y+dy[i]*distortion-p.y;
      const t=clamp((vx*a+vy*b)/length),r=p.r+(q.r-p.r)*t;
      const u=a-t*vx,v=b-t*vy,d=Math.sqrt(u*u+v*v)/r;
      if(d>=2.4)continue;
      const power=p.z+(q.z-p.z)*t,crest=clamp(1-d/.67),foot=clamp(1-d/2.4);
      let value=power*(.46*crest+.54*foot*foot);
      if(m.varied)value*=clamp((m.inland[i]-1)/shore);
      if(value>ridge[i]){
        ridge[i]=value;
        // 峰頂比兩翼窄。大型陸塊可有寬廣山麓，仍保留可辨識的細脊。
        crests[i]=Math.round(255*clamp(1-d/Math.min(.42,3.4/r)));
      }
    }
  }

  // 末端逐漸降低並分出小支脈。
  function spur(m,rng,p,angle,len,height){
    const u=Math.cos(angle),v=Math.sin(angle),bend=rng()*.43-.215;
    let a={...p,r:p.r*.65,z:height};
    for(let j=1;j<=4;j++){
      const t=j/4,bow=(bend*Math.sin(t*Math.PI)+.06*(rng()-.5))*len;
      const b={x:p.x+u*t*len-v*bow,y:p.y+v*t*len+u*bow,
        r:a.r*(.8+.25*rng()),z:height*(1-t*t)*(.74+.55*rng())};
      segment(m,a,b);a=b;
    }
  }

  // 直接沿四向主軸行走，從彎道前後的樣點取切線。主脊偏向其中一側，
  // 讓主體的另一側有餘地形成山前平原。細橋不因為有骨架就成為高牆。
  function backbone(m,axis){
    const {w,k,plan:{room,lines},scale,seed,A,B,C,D,E,spread}=m;
    const key=seed(k,'ridge'),rng=random(key),path=new Int32Array(axis.length);
    let i=axis.from,prev=-1;
    for(let j=0;j<path.length;j++){
      path[j]=i;
      if(i===axis.to)break;
      const x=i%w;
      const next=x&&i-1!==prev&&(lines[i-1]===2||i-1===axis.to)?i-1:
        x<w-1&&i+1!==prev&&(lines[i+1]===2||i+1===axis.to)?i+1:
        i-w!==prev&&(lines[i-w]===2||i-w===axis.to)?i-w:i+w;
      prev=i;i=next;
    }
    const stride=Math.max(3,Math.round(scale*.23));
    const side=rng()>.5?1:-1,lean=.53*A+.16*B+.36*C+.28*D+.09*E;
    const strength=(.72*A+.91*B+1.07*C+.96*D+1.04*E)*(1+(rng()-.5)*spread*.44);
    let last;
    for(let j=0;j<path.length;j+=stride){
      const i=path[j],a=path[Math.max(0,j-stride)],b=path[Math.min(path.length-1,j+stride)];
      const angle=Math.atan2(Math.floor(b/w)-Math.floor(a/w),b%w-a%w);
      const t=j/scale,r=Math.min(room[i],scale);
      let offset=side*r*(lean+(.23+.18*E)*noise(key+42,t,2)+.11*noise(key+45,t*3,1));
      const end=clamp(Math.min(j,path.length-1-j)/(.54*scale));
      let power=(.96+.31*noise(key+38,t*1.7,1)+.21*noise(key+41,t*4,3))*strength;
      if(m.varied){
        // 大尺度彎曲及山勢較低的空段，讓同一條主軸能產生不同的山前平原。
        offset+=r*(.25+.2*spread)*noise(key+49,t*.63,0);
        power*=clamp(1.1+.74*noise(key+51,t*.79,0),.22,1.08);
      }
      const p={x:i%w-Math.sin(angle)*offset,y:Math.floor(i/w)+Math.cos(angle)*offset,
        r:Math.max(1.7,(.18*r+.052*scale)*(.86+.28*rng())),
        z:power*end*clamp((r-2)/Math.max(6,scale*.32))};
      if(last&&(last.z||p.z))segment(m,last,p);
      if(p.z>.3&&rng()<.5+.26*E)spur(m,rng,p,angle+(rng()<.5?1:-1)*(.8+rng()*1.45),
        r*(.38+.54*rng()),p.z*(.54+.39*rng()));
      last=p;
    }
  }

  // 區域的長軸由當地陸格的二階矩決定。彎曲山帶與相鄰主脊相接，
  // 在腹地留出平原和逐漸展寬的谷口。中心一定在所屬陸地上。
  function region(m,zone,site,moment){
    const {w,h,k,seed,plain,plateau,labels,dx,dy,spread,A,B,C,D,E}=m;
    const key=seed(k,'ridge',zone),rng=random(key),rand=()=>rng()*2-1;
    const x=site.center%w,y=Math.floor(site.center/w),{xx,xy,yy}=moment;
    const scale=Math.min(m.plan.room[site.center],Math.sqrt(site.size)*.46);
    if(scale<4)return;
    const angle=.5*Math.atan2(2*xy,xx-yy)+(rng()<.5?Math.PI:0)+rand()*(.12+.48*spread+.29*B+.74*E);
    const side=rng()>.5?1:-1,ux=Math.cos(angle),uy=Math.sin(angle),vx=-uy*side,vy=ux*side;
    const phase=rng()*Math.PI*2,offset=.11*rand(),bend=.18*rand();
    const size=scale>90?90+6*Math.sqrt(scale-90):scale;
    const radius=size*(.138+.041*rng()),mass=(1+.42*spread*rand())*(.93-.05*A+.16*C+.09*D+.11*E);
    const width=.73*A+.31*B+.45*C+.34*D+.25*E;
    const reach=scale*2.1;
    for(let v=Math.max(0,Math.floor(y-reach));v<=Math.min(h-1,y+reach);v++)
      for(let u=Math.max(0,Math.floor(x-reach));u<=Math.min(w-1,x+reach);u++){
        const i=v*w+u;
        if(labels[i]!==k)continue;
        const a=(u+dx[i]-x)/scale,b=(v+dy[i]-y)/scale;
        const l=a*ux+b*uy,t=a*vx+b*vy;
        const valley=offset+bend*l+.08*Math.sin(5*l+phase)+.032*Math.sin(13*l);
        const across=t-valley;
        const d=Math.sqrt((l+.34*C)**2+(across/width)**2);
        const center=smooth((1.38-d)*1.13);
        const fan=smooth(1.1-Math.abs(across)/(.22+(.16+.54*C)*clamp(l)))*smooth((l+.4)*3)*smooth(1.8-l);
        const hollow=Math.max(center,fan)*(.98-.25*E-.18*D);
        plain[i]=Math.max(plain[i],hollow);
        const outer=smooth(1.88-l*l*.69-t*t);
        const flank=.25*B+C+.41*D+.55*E;
        plateau[i]=Math.max(plateau[i],outer*flank*smooth(across*1.8+.07-.63*l*C));
      }
    // 中原型退至外圍，歐洲型多向分支，東亞型將次脊折向盆地後方，
    // 地中海型沿岸後方形成彎弧，自然型則允許較強的傾斜與起伏。
    const steps=14+Math.round((scale-size)/10);
    for(const sign of [1,-1]){
      const power=mass*(sign>0?1:.68*A+.92*B+.85*C+.95*D+.72*E);
      const length=(sign>0?1.21:.85)*(1+rand()*(.13+.23*spread));
      const tilt=rand()*(.22+.49*B+.58*E);
      const twist=sign<0?-.95*C+rand()*(.22+.74*B+1.42*E):0;
      const orientation=angle+twist*side;
      const arc=.68*A+.4*B+.56*C+.49*D+.35*E+rand()*(.05+.2*spread);
      const bias=sign<0?-.58*C+rand()*(.2+.38*B+.3*E):-.1*C;
      let previous;
      for(let j=0;j<=steps;j++){
        const t=j/steps,l=(2*t-1)*length;
        const a=bias+l*Math.cos(twist)+.09*Math.sin(t*9+phase)+14/steps*.058*rand();
        const b=l*Math.sin(twist)+sign*(arc+.13*Math.sin(t*8+phase)+tilt*l-.42*D*l*l)
          +(.1+.14*E)*noise(key,t*6,sign)+14/steps*.082*rand();
        const node={x:x+scale*(ux*a+vx*b),y:y+scale*(uy*a+vy*b),
          r:Math.max(1.7,radius*(1+.19*rand())),z:power*(.98+.25*rand())*clamp(Math.min(t,1-t)*4)};
        if(previous)segment(m,previous,node);
        if(j>=2&&j<=steps-2&&j%3===2)spur(m,rng,node,orientation+side*sign*(.75+1.52*rng()),
          size*(.36+.49*rng()),node.z*(.64+.07*B+.25*rng()));
        previous=node;
      }
    }
  }

  function form(m,z,inland){
    const {w,h,k,seed,plan,scale,plain,plateau,ridge,crests,dx,dy,warp,A,B,D,E,amp}=m;
    const {cells,start,zones}=plan,info=plan.get(k),id=seed(k,'ridge');
    const moments=info.regions.map(()=>({xx:0,xy:0,yy:0}));
    for(let j=start[k];j<start[k+1];j++){
      const i=cells[j],x=i%w,y=Math.floor(i/w),a=zones[i]-1;
      const center=info.regions[a].center,p=moments[a],u=x-center%w,v=y-Math.floor(center/w);
      p.xx+=u*u;p.xy+=u*v;p.yy+=v*v;
      const xx=x/scale,yy=y/scale;
      dx[i]=warp*(.69*noise(id+1,xx*3,yy*3)+.31*noise(id+2,xx*9,yy*9));
      dy[i]=warp*(.69*noise(id+3,xx*3,yy*3)+.31*noise(id+4,xx*9,yy*9));
    }
    backbone(m,info.axis);
    info.regions.forEach((site,j)=>region(m,j+1,site,moments[j]));
    if(m.varied&&amp)MapLab.contourRanges.add(m,segment);
    for(let j=start[k];j<start[k+1];j++){
      const i=cells[j],u=i%w,v=Math.floor(i/w),x=(u+dx[i])/scale,y=(v+dy[i])/scale;
      const broad=noise(id+7,x*1.4,y*1.4),mid=noise(id+8,x*3.3,y*3.3),small=noise(id+9,x*8,y*8);
      const rough=noise(id+14,x*18,y*18),beach=noise(id+12,x*2.8,y*2.8);
      const d=inland[i],rise=1-Math.exp(-d/(2+.16*scale));
      const ramp=clamp((d-1)/Math.max(3,(.16+.18*D)*scale));
      const coastal=685+530*beach+312*small;
      const floor=coastal+rise*(1000+350*broad+175*mid);
      const folds=(.95-Math.abs(mid))*(.6+.45*small+.2*rough);
      const hills=890+1030*broad+570*mid+250*small+110*rough+(570*B+840*E+450*D)*folds;
      // 貼邊陸地沒有境外排水口。輕微抬高靠框的上游，減少沿框匯成筆直長河。
      const edge=Math.min(u,v,w-1-u,h-1-v);
      const border=d>=1e5?0:(1440+600*small+260*rough)*ramp*clamp(1-edge/Math.max(4,scale*(.24+.08*mid)))**2;
      const base=floor+amp*rise*((hills+plateau[i]*1770)*(1-.8*plain[i])-440*A-300*D*(1-ramp)+border);
      const detail=scale>56&&ridge[i]>.03?noise(id+16,x*scale*.15,y*scale*.15)*clamp((scale-56)/100):0;
      const power=ridge[i]*(.99+.18*mid+.15*small+.105*rough+.13*detail);
      const elevation=base+amp*9900*(m.varied?1:ramp)*(1-.94*plain[i])*power;
      // 高處逐漸飽和。峰頂以外的高原、山壁最高可到 10300，保留坡度給排水。
      const head=2000+6340*crests[i]/255*clamp(1+1.25*detail);
      z[i]=Math.round(elevation<=8300?Math.max(120,elevation):8300+head*(1-Math.exp((8300-elevation)/head)));
    }
  }

  // 搜尋真有山地阻隔的截面。兩側均須有低於山地的進出口，
  // 通道橫向兩端仍有高地。只降低中央鞍部，從不架橋或跨海。
  function saddles(m,z,passes,count){
    const {w,h,k,labels,scale,seed,plan:{cells,start}}=m;
    const rand=random(seed(k,'ridge')+86),range=Math.max(4,Math.ceil(scale*.32));
    const width=Math.max(1,Math.round(scale*.038));
    const span=width+Math.max(2,Math.round(scale*.065));
    const begin=passes.length;
    function reachable(i,step){
      const limit=step===1?w-1-i%w:step===-1?i%w:range;
      for(let d=1;d<=Math.min(limit,range);d++){
        const j=i+d*step;
        if(labels[j]!==k)return 0;
        if(z[j]<=6500)return d;
      }
      return 0;
    }
    for(let n=0;n<count;n++){
      let best=0,choice;
      next:for(let j=start[k];j<start[k+1];j++){
        const i=cells[j];
        if(z[i]<=7600)continue;
        const x=i%w,y=Math.floor(i/w);
        for(let a=begin;a<passes.length;a++){
          const t=passes[a];
          if((x-t%w)**2+(y-Math.floor(t/w))**2<(scale*.48)**2)continue next;
        }
        const rank=.26+.74*rand();
        direction:for(const step of [1,w]){
          const cross=step===1?w:1;
          if(step===1?y<span||y+span>=h:x<span||x+span>=w)continue;
          for(let v=span;v>0;v--)if(z[i-v*cross]<=7100||z[i+v*cross]<=7100)continue direction;
          const left=reachable(i,-step),right=reachable(i,step);
          if(!left||!right)continue;
          // 同樣可通過時，優先開在連續山系的中段，避免全落在支脈尾端。
          const limit=step===1?Math.min(y,h-1-y):Math.min(x,w-1-x);
          let length=span;
          while(length<Math.min(limit,scale*.24)&&z[i-(length+1)*cross]>7100&&z[i+(length+1)*cross]>7100)length++;
          const score=rank*length*(.76+Math.min(1,(z[i]-7100)/3700))/(1+Math.abs(left-right)+.1*Math.abs(left+right-.19*scale));
          if(score>best){best=score;choice={i,left,right,step,cross};}
        }
      }
      if(!choice)break;
      const {i,left,right,step,cross}=choice;
      const lo=z[i-left*step],hi=z[i+right*step],top=Math.min(6500,Math.max(5620,lo+150,hi+150));
      for(let t=1-left;t<right;t++){
        const a=t<0?-t/left:t/right,mid=i+t*step;
        const grade=Math.round(top+((t<0?lo:hi)-top)*a*a),bend=.38*Math.sin(a*Math.PI)*Math.sign(t);
        z[mid]=grade;
        for(const sign of [-1,1])for(let v=1;v<=width;v++){
          const j=mid+sign*v*cross;
          if(labels[j]!==k)break;
          z[j]=Math.min(z[j],grade+Math.round(2900*(v/width/(1+bend*sign))**2));
        }
      }
      passes.push(i);
    }
  }

  function build(c,b,source,inland,prior){
    const {w,h}=source,{plan,seed}=b.contour,{mix:weights,relief,passes:count,spread}=c.contour;
    const {labels,order,sizes,start,cells}=plan;
    const total=weights.reduce((sum,v)=>sum+v,0);
    const [A,B,C,D,E]=weights.map(v=>v/total);
    const z=prior?prior.z.slice():new Uint16Array(w*h);
    const passes=prior?prior.passes.filter(i=>!prior.changed[labels[i]]):[];
    const m={w,h,seed,plan,labels,A,B,C,D,E,inland,varied:c.contour.reliefVersion===2,spread:spread/100,amp:relief/68};
    const field=()=>new Float32Array(w*h);
    for(const k of order){
      if(prior&&!prior.changed[k])continue;
      const n=sizes[k],radius=n>=256?plan.get(k).cores[0].radius:0;
      // 不足以形成一條山帶的小島或細線只做低地起伏，避免被山牆封住。
      if(n<256||radius<4){
        const rand=random(seed(k,'ridge'));
        for(let j=start[k];j<start[k+1];j++){
          const i=cells[j],a=rand();
          z[i]=Math.round(995+610*a+Math.min(8,inland[i]-1)*260*m.amp);
        }
        continue;
      }
      // 全海、微型島嶼或只重算小島時，無須配置整張圖的山系暫存空間。
      if(!m.dx)Object.assign(m,{dx:field(),dy:field(),ridge:field(),plain:field(),plateau:field(),crests:new Uint8Array(w*h)});
      m.k=k;
      m.scale=clamp(.78*radius+.08*Math.sqrt(n),9,180);
      m.warp=.095*m.scale;
      form(m,z,inland);
      if(count&&n>=512&&relief)saddles(m,z,passes,count);
    }
    // 恢復從頭生成時按陸塊面積排列的順序，同一陸塊內依舊按開口次序。
    if(prior)passes.sort((i,j)=>plan.rank[labels[i]]-plan.rank[labels[j]]);
    return {z,passes};
  }
  return {build};
})();
