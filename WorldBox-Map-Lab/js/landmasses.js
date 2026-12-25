'use strict';
// 只讀河湖生成前的海陸。所有陸塊共用同一套格索引，包含裁切到的邊緣和微小離島。
MapLab.landmasses=(()=>{
  const {core}=MapLab;
  const types=['主要大陸','大型島嶼','一般島嶼','微型島嶼'];
  function analyse({w,h,land}={}){
    const n=w*h;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>23*64||h>23*64||n>299*4096||
        !(land instanceof Uint8Array)||land.length!==n||land.some(v=>v>1))
      throw Error('大陸分析需要有效的海陸地格和尺寸。');
    const {labels,sizes,total,counts}=core.groups(land,w,h);
    const m=sizes.length-1,order=new Int32Array(m),rank=new Int32Array(m+1);
    const start=new Int32Array(m+2),cells=new Int32Array(total);
    for(let k=1;k<=m;k++){
      order[k-1]=k;
      start[k+1]=start[k]+sizes[k];
    }
    // 畫面按面積排列。儲存時用原始陸塊的首格，同面積及跨區重算都不改變識別碼。
    order.sort((a,b)=>sizes[b]-sizes[a]||a-b);
    for(let j=0;j<m;j++)rank[order[j]]=j+1;
    const cursor=start.slice(),edge=new Uint8Array(m+1);
    const room=core.coastDistance(land,w,h);
    for(let i=0;i<n;i++)if(labels[i]){
      const k=labels[i],x=i%w,y=Math.floor(i/w);
      cells[cursor[k]++]=i;
      // 圖框只限制圖內能容納的半徑。圖外不推測為海，不改原高度與排水。
      const clip=Math.min(x+1,w-x,y+1,h-y);
      if(clip===1)edge[k]=1;
      room[i]=Math.min(clip,room[i]);
    }
    const {lines,axes}=MapLab.spine.trace({w,h,land,labels,sizes,room});
    const data={w,h,labels,sizes,total,counts,order,rank,start,cells,edge,room,lines,axes};
    const {info:terrain,coreMask,natural}=interiors(data);
    // 小碎片不抽骨架。需要顯示時才選最靠近重心的陸格，避免配置數十萬個物件。
    function small(label){
      const lo=start[label],hi=start[label+1],size=hi-lo;
      let center=cells[lo],x=0,y=0,best=Infinity;
      for(let j=lo;j<hi;j++){
        x+=cells[j]%w;y+=Math.floor(cells[j]/w);
      }
      for(let j=lo;j<hi;j++){
        const i=cells[j],d=(i%w-x/size)**2+(Math.floor(i/w)-y/size)**2;
        if(d<best){best=d;center=i;}
      }
      return {cores:[{center,radius:room[center],area:0}],necks:[]};
    }
    function describe(label){
      if(!Number.isInteger(label)||label<1||label>m)throw Error('找不到指定的陸塊。');
      const size=sizes[label],key=cells[start[label]];
      const info=terrain.get(label)||small(label);
      const radius=info.cores[0].radius;
      const type=size*10>=total?0:size>=1024&&radius>=6?1:size>=32?2:3;
      const clipped=!!edge[label];
      return {label,key,size,rank:rank[label],clipped,kind:clipped&&type?'邊界陸塊':types[type],
        major:type===0,axis:axes.get(label),...info};
    }
    return {...data,coreMask,natural,describe};
  }

  // 從各腹地由寬到窄展開，路徑以經過的最窄半徑決定優先順序。同寬時採四向廣度搜尋。
  // 先保留中心。第一次抵達一格就已經有最佳通道，故每格只需入列一次。
  function flood({w,h,labels,cells,start,room},k,sites,zones,next){
    const top=4*Math.ceil(Math.min(w,h)/2);
    const head=new Int32Array(top+1).fill(-1),tail=new Int32Array(top+1);
    let level=top;
    function visit(i,zone){
      if(labels[i]!==k||zones[i])return;
      const bucket=Math.min(level,Math.round(room[i]*4));
      if(head[bucket]<0)head[bucket]=i;
      else next[tail[bucket]]=i;
      tail[bucket]=i;next[i]=-1;zones[i]=zone;
    }
    for(let j=start[k];j<start[k+1];j++)zones[cells[j]]=0;
    for(let j=0;j<sites.length;j++)visit(sites[j],j+1);
    while(level>0){
      const i=head[level];
      if(i<0){level--;continue;}
      head[level]=next[i];
      const x=i%w,z=zones[i];
      if(x)visit(i-1,z);
      if(x+1<w)visit(i+1,z);
      visit(i-w,z);visit(i+w,z);
    }
  }

  // 每對相接的自然分區只取一處地峽候選。找出跨越區界時餘裕最大的格子，
  // 避免取到海灣凹角，或沿一條偏離天然分界的捷徑標記另一處狹路。
  function passages({w,labels,cells,start,room,lines},k,cores,natural){
    const pairs=new Map();
    function inspect(i,j){
      if(labels[i]!==k||natural[i]===natural[j])return;
      const a=Math.min(natural[i],natural[j])-1,b=Math.max(natural[i],natural[j])-1;
      const id=a*cores.length+b,old=pairs.get(id);
      const center=room[j]<room[i]?j:i,radius=room[center];
      if(old&&(old.radius>radius||old.radius===radius&&(lines[old.center]||!lines[center])))return;
      pairs.set(id,{center,radius,from:cores[a].center,to:cores[b].center});
    }
    for(let j=start[k];j<start[k+1];j++){
      const i=cells[j];
      if(i%w)inspect(i-1,i);
      if(i>=w)inspect(i-w,i);
    }
    const necks=[];
    for(const c of Array.from(pairs.values()).sort((a,b)=>b.radius-a.radius||a.center-b.center)){
      if(c.radius>Math.min(room[c.from],room[c.to])*.55+.25)continue;
      const x=c.center%w,y=Math.floor(c.center/w);
      if(necks.every(o=>Math.hypot(o.center%w-x,Math.floor(o.center/w)-y)>Math.max(2,Math.min(c.radius,o.radius))))
        necks.push(c);
    }
    return necks;
  }

  // 從腹地向海岸逐層加回陸地，以各層連通區的合併歷程找到寬廣且互相隔開的腹地。
  // 相接時若兩側都夠大、夠深，才保留候選地峽。等寬的長條、空心環和小岬角不用硬切。
  function interiors(data){
    const {w,h,labels,sizes,order,start,cells,room}=data;
    const info=new Map(),n=w*h,coreMask=new Uint8Array(n);
    const natural=new Uint8Array(n);
    for(const i of cells)natural[i]=1;
    if(!order.length||sizes[order[0]]<32)return {info,coreMask,natural};
    const bins=new Int32Array(1+4*Math.ceil(Math.min(w,h)/2));
    let length=0;
    for(const k of order){
      if(sizes[k]<32)break;
      let x=0,y=0;
      for(let j=start[k];j<start[k+1];j++){
        const i=cells[j];
        x+=i%w;y+=Math.floor(i/w);
        bins[Math.round(room[i]*4)]++;
      }
      length+=sizes[k];
      info.set(k,{x:x/sizes[k],y:y/sizes[k],joins:[]});
    }
    const sorted=new Int32Array(length);
    for(let d=1;d<bins.length;d++)bins[d]+=bins[d-1];
    for(const k of info.keys())for(let j=start[k];j<start[k+1];j++){
      const i=cells[j];
      sorted[--bins[Math.round(room[i]*4)]]=i;
    }
    // 0 尚未加入，負值為根節點累積面積的相反數，其餘為父格索引加一。
    const parent=new Int32Array(n),peak=new Int32Array(n);
    function root(i){
      while(parent[i]>0){
        const j=parent[i]-1;
        if(parent[j]>0)parent[i]=parent[j];
        i=j;
      }
      return i;
    }
    function dist(p,i){
      return (i%w-p.x)**2+(Math.floor(i/w)-p.y)**2;
    }
    function merge(i,j){
      if(!parent[j])return;
      let a=root(i),b=root(j);
      if(a===b)return;
      if(parent[a]>parent[b]){const t=a;a=b;b=t;}
      const k=labels[i],part=info.get(k);
      let u=peak[a],v=peak[b];
      if(room[u]<room[v]||room[u]===room[v]&&dist(part,u)>dist(part,v)){
        const t=u;u=v;v=t;
      }
      const saddle=Math.round(room[i]*4)/4,support=-parent[b];
      if(support>=Math.max(16,sizes[k]*.018)&&room[v]>=3&&saddle<=room[v]*.55){
        part.joins.push({v,score:support*(room[v]-saddle)});
      }
      peak[a]=u;
      parent[a]+=parent[b];parent[b]=a+1;
    }
    for(let j=length-1;j>=0;j--){
      const i=sorted[j],x=i%w;
      parent[i]=-1;peak[i]=i;
      if(x)merge(i,i-1);
      if(x+1<w)merge(i,i+1);
      merge(i,i-w);merge(i,i+w);
    }
    // 共用工作陣列，依陸塊重用。最寬處選為地理核心，次要核心依面積及深度差排列。
    for(const [k,part] of info)part.primary=peak[root(cells[start[k]])];
    const queue=sorted;
    for(const [k,part] of info){
      const first=part.primary;
      const joins=part.joins.sort((a,b)=>b.score-a.score||a.v-b.v).slice(0,7);
      const cores=[first,...joins.map(j=>j.v)].map(center=>({center,radius:room[center],area:0}));
      if(cores.length>1)flood(data,k,cores.map(c=>c.center),natural,parent);
      const necks=cores.length>1?passages(data,k,cores,natural):[];
      for(let a=0;a<cores.length;a++){
        const c=cores[a],cut=Math.max(2,Math.ceil(c.radius*.6));
        if(c.radius<cut)continue;
        let head=0,tail=0;
        function visit(i){
          if(labels[i]===k&&natural[i]===a+1&&!coreMask[i]&&room[i]>=cut){
            coreMask[i]=a+1;queue[tail++]=i;
          }
        }
        visit(c.center);
        while(head<tail){
          const i=queue[head++],x=i%w;
          if(x)visit(i-1);
          if(x+1<w)visit(i+1);
          visit(i-w);visit(i+w);
        }
        c.area=tail;
      }
      info.set(k,{cores,necks});
    }
    return {info,coreMask,natural};
  }
  return {analyse,flood};
})();
