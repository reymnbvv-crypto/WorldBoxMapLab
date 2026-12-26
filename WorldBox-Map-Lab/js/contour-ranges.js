'use strict';
// 2H。只讀取原始骨架，按陸塊分開追蹤。藍線與山帶間的空地各自有機會造山。
MapLab.contourRanges=(()=>{
  const {random,noise,clamp}=MapLab.core;

  // 第一次從主軸往藍色分支走，記錄前一格。第二次從所有骨架及已有山脊
  // 往外走，估計每格能容納的獨立山系大小。兩次共用同一組暫存陣列。
  function flood(m,branches){
    const {k,w,plan:{lines,labels,cells,start},queue,marks,ridge}=m;
    const axis=m.plan.axes.get(k);
    let tail=0;
    for(let j=start[k];j<start[k+1];j++){
      const i=cells[j],source=branches?lines[i]===2||i===axis.from||i===axis.to:lines[i]||ridge[i]>.2;
      marks[i]=source?(branches?-1:1):0;
      if(source)queue[tail++]=i;
    }
    const roots=tail;
    function visit(i,value){
      if(labels[i]!==k||marks[i]||branches&&!lines[i])return;
      queue[tail++]=i;marks[i]=value;
    }
    for(let j=0;j<tail;j++){
      const i=queue[j],x=i%w,value=branches?i+1:marks[i]+1;
      if(x)visit(i-1,value);
      if(x+1<w)visit(i+1,value);
      visit(i-w,value);visit(i+w,value);
    }
    return {roots,tail};
  }

  // 從遠端往主軸回溯，共用路段只走一次。環由兩側分別進入，不遞迴。
  function branches(m,segment){
    const {marks,queue,plan:{room}}=m,{roots,tail}=flood(m,true),path=[];
    for(let j=tail-1;j>=roots;j--){
      let i=queue[j];
      if(marks[i]<1)continue;
      path.length=0;
      while(marks[i]>0){
        const next=marks[i]-1;
        marks[i]=-1;
        if(room[i]>=4)path.push(i);
        else if(path.length){
          arm(m,segment,path);
          path.length=0;
        }
        i=next;
      }
      arm(m,segment,path);
    }
  }

  function arm(m,segment,path){
    const {w,plan:{room},A,B,C,D,E,scale,key,spread}=m;
    const end=path.length-1;
    if(end<12)return;
    let sum=0,peak=0;
    for(const i of path){sum+=room[i];peak=Math.max(peak,room[i]);}
    const width=Math.min(scale,sum/path.length);
    if(peak<6||end<1.35*width)return;
    const id=key^Math.imul(path[0]+1,0x6d2b79f5),rng=random(id);
    // 短岬和窄枝多為平地。寬長的半島仍可整段留低，重算才更換選擇。
    const chance=(.46*A+.56*B+.76*C+.82*D+.65*E)*
      (.42+.58*clamp((end/width-1.3)/2.3))*clamp((width-3)/5);
    // 未選為高山的分支，也可形成和緩的丘陵。讓其餘分支完全保留低地。
    const roll=rng(),gentle=roll>=chance;
    if(gentle&&roll>=chance+(1-chance)*.52)return;
    const side=rng()<.5?1:-1,mode=rng();
    const pair=mode<.23&&width>=10,center=mode>.73+.17*D;
    const offset=pair ? .42 : center ? .04 : .29+.28*rng()+.1*D;
    const strength=(.85*A+.91*B+1.06*C+1.02*D+E)*(1+(rng()-.5)*(.19+.34*spread));
    const samples=Math.ceil(end/Math.max(2,Math.round(width*.26)));
    for(let chain=0;chain<(pair?2:1);chain++){
      const partial=chain||rng()<.36;
      const cut=partial ? .22+.28*rng() : 0;
      const from=rng()<.5?cut:0,to=1-(cut-from);
      const sign=chain?-side:side,phase=rng()*8;
      let last;
      for(let j=0;j<=samples;j++){
        const t=j/samples,p=Math.round(t*end),i=path[p],r=Math.min(scale,room[i]);
        // 跨數格取切線，抑制四向骨架逐格轉彎造成的鋸齒。
        const d=Math.max(3,Math.round(r*.6));
        const a=path[Math.max(0,p-d)],b=path[Math.min(end,p+d)];
        const angle=Math.atan2(Math.floor(b/w)-Math.floor(a/w),b%w-a%w);
        const bend=.17*noise(id+1,p/width,phase)+.066*noise(id+2,3*p/width,phase);
        const shift=sign*r*(offset+bend);
        const taper=clamp(Math.min(t-from,to-t)*end/Math.max(4,width*.66));
        const power=(gentle ? .27 : 1)*strength*taper*clamp((r-3)/5)*(.99+.25*noise(id+3,p/width*2,phase)+.14*noise(id+4,j,phase));
        const node={x:i%w-Math.sin(angle)*shift,y:Math.floor(i/w)+Math.cos(angle)*shift,
          z:power*(chain ? .88 : 1),r:Math.max(1.7,r*(pair ? .185 : .245)*(.87+.26*rng()))};
        if(last&&(last.z||node.z))segment(m,last,node,width);
        last=node;
      }
    }
  }

  // 在未被骨架、既有山麓或平原核心占用的空間選點。每個取樣區只保留
  // 一個候選，依可用半徑及隨機權重排序，最後用實際間距避開相鄰山群。
  function independent(m,segment){
    const {w,scale,k,marks,inland,plain,plan:{cells,start,room},A,B,C,D,E,key}=m;
    const area=start[k+1]-start[k];
    if(area<640)return;
    flood(m,false);
    const rng=random(key+7218),step=Math.max(10,Math.round(scale*.5)),cols=Math.ceil(w/step);
    const sites=new Map();
    for(let j=start[k];j<start[k+1];j++){
      const i=cells[j],size=Math.min(scale*.73,room[i],(marks[i]-1)*.67);
      if(size<6||plain[i]>.58)continue;
      const x=i%w,y=Math.floor(i/w),slot=Math.floor(y/step)*cols+Math.floor(x/step);
      const coast=clamp(1.6-inland[i]/(.58*scale));
      const score=size*(1-.72*plain[i])*(1+coast*(D+.48*A+.21*C))*(.74+.26*rng());
      if(!sites.has(slot)||score>sites.get(slot).score)sites.set(slot,{x,y,size,score,i});
    }
    const limit=Math.min(28,Math.floor((.45+.55*rng()+area/Math.max(1250,9*scale*scale))*
      (.68*A+1.08*B+C+1.32*D+1.23*E)));
    const taken=[];
    // 對各區抽一次籤。若只排序每格加亂數後的最大值，大片腹地幾乎每次
    // 都會排在半島之前。以適合度平方加權，讓較小的空地也有合理機會。
    const candidates=Array.from(sites.values());
    for(const p of candidates)p.priority=-Math.log(1-rng())/(p.score*p.score);
    for(const site of candidates.sort((a,b)=>a.priority-b.priority)){
      if(taken.length>=limit)break;
      const {x,y,size,i}=site;
      if(taken.some(p=>Math.hypot(x-p.x,y-p.y)<1.72*(size+p.size)))continue;
      taken.push(site);
      // 距岸梯度的垂線近似海岸走向。貼框、全陸或腹地較深時容許自由轉向。
      const hStep=Math.floor(size*.63);
      const dx=inland[i+hStep]-inland[i-hStep],dy=inland[i+hStep*w]-inland[i-hStep*w];
      const along=inland[i]<1.3*size+scale*.26&&Math.hypot(dx,dy)>hStep&&rng()<.55+.44*D;
      const angle=along?Math.atan2(dx,-dy)+.55*(rng()-.5):Math.PI*rng();
      const compact=!along&&rng()<.32+.26*E;
      const length=size*(compact ? .65 : .98+.48*rng());
      const power=(.93*A+.92*B+1.05*C+1.08*D+E)*(.89+.31*rng());
      const radius=Math.max(1.9,size*(compact ? .4 : .24+.085*rng()));
      const bend=(rng()-.5)*.59,phase=rng()*8;
      const count=Math.max(7,Math.ceil(length/5));
      let last;
      for(let j=0;j<=count;j++){
        const t=2*j/count-1,u=t*length;
        const v=size*(bend*t*t+.15*Math.sin(4*t+phase)+.06*noise(key,j,phase));
        const node={x:x+u*Math.cos(angle)-v*Math.sin(angle),y:y+u*Math.sin(angle)+v*Math.cos(angle),
          r:radius*(.8+.4*rng()),z:power*clamp((1-Math.abs(t))*2.5)*(.79+.39*rng())};
        if(last)segment(m,last,node,size);
        last=node;
      }
    }
  }

  function add(m,segment){
    // 標記陣列以格號取用，佇列最多只需容納最大的一塊。局部重算不沿用舊標記。
    m.marks??=new Int32Array(m.w*m.h);
    m.queue??=new Int32Array(m.plan.sizes[m.plan.order[0]]);
    m.key=m.seed(m.k,'ridge');
    branches(m,segment);
    independent(m,segment);
  }
  return {add};
})();
