'use strict';
// 只分析原圖陸地，骨架、主軸及半島候選均不回寫海陸遮罩。
MapLab.spine=(()=>{
  // 以右鄰為第 0 位，逆時針排列 3 × 3 外圈。偶數位是四向鄰格。
  // 拿掉中心之後，原本接觸中心的同類地格仍須能沿著外圈四向互通。
  function joined(bits){
    const direct=bits&85;
    if(!direct)return false;
    let seen=0;
    const first=31-Math.clz32(direct);
    for(const d of [-1,1])for(let s=0;s<8;s++){
      const bit=1<<((first+s*d+8)%8);
      if(!(bits&bit))break;
      seen|=bit;
    }
    return (seen&direct)===direct;
  }
  const simple=Uint8Array.from({length:256},(_,bits)=>{
    const direct=bits&85;
    return +!!((direct&(direct-1))&&joined(bits)&&joined(bits^255));
  });

  // 加一圈空白只為了限制在圖內取樣。依幾何厚度由淺至深逐格細化，
  // 每次刪除後重檢鄰格，不會在同一輪把窄橋的兩岸同時削掉。
  function thin({w,h,land,labels,sizes,room}){
    const stride=w+2,n=stride*(h+2);
    const cells=new Uint8Array(n),rank=new Uint16Array(n),next=new Int32Array(n).fill(-2);
    const head=new Int32Array(4*Math.min(w,h)+1).fill(-1),tail=new Int32Array(head.length);
    let first=head.length;
    function enqueue(i){
      const r=rank[i];
      if(!r||!cells[i]||next[i]!==-2)return;
      if(head[r]<0)head[r]=i;
      else next[tail[r]]=i;
      next[i]=-1;tail[r]=i;
      if(r<first)first=r;
    }
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,p=(y+1)*stride+x+1;
      if(!land[i])continue;
      cells[p]=1;
      if(sizes[labels[i]]<32)continue;
      rank[p]=Math.round(room[i]*4);
      if(room[i]<=1)enqueue(p);
    }
    const delta=[1,stride+1,stride,stride-1,-1,-stride-1,-stride,1-stride];
    while(first<head.length){
      const p=head[first];
      if(p<0){first++;continue;}
      head[first]=next[p];next[p]=-2;
      const bits=cells[p+1]|cells[p+stride+1]<<1|cells[p+stride]<<2|cells[p+stride-1]<<3|
        cells[p-1]<<4|cells[p-stride-1]<<5|cells[p-stride]<<6|cells[p-stride+1]<<7;
      if(!simple[bits])continue;
      cells[p]=0;
      for(let d=0;d<8;d++)enqueue(p+delta[d]);
    }
    const lines=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=(y+1)*stride+x+1;
      if(rank[p])lines[y*w+x]=cells[p];
    }
    return lines;
  }

  function onward(lines,w,i,prev){
    if(i%w&&lines[i-1]&&i-1!==prev)return i-1;
    if(i%w<w-1&&lines[i+1]&&i+1!==prev)return i+1;
    if(lines[i-w]&&i-w!==prev)return i-w;
    return i+w;
  }
  // 只修剪從端點到第一個分岔的短枝。保留完整環、兩端之間的單線，
  // 以及通過狹頸再進入次級腹地的支線。固定輪數限制鋸齒岸線的成本。
  function prune({w,room},lines,path,degree){
    for(let pass=0;pass<=8;pass++){
      for(let i=0;i<lines.length;i++)if(lines[i]){
        const x=i%w;
        degree[i]=(x?lines[i-1]:0)+(x<w-1?lines[i+1]:0)+(lines[i-w]||0)+(lines[i+w]||0);
      }
      if(pass===8)break;
      let changed=false;
      for(let i=0;i<lines.length;i++)if(lines[i]&&degree[i]===1){
        let j=i,prev=-1,length=0,peak=0,trim=0,best=0,arm=false;
        do{
          peak=Math.max(peak,room[j]);
          path[length++]=j;
          const t=onward(lines,w,j,prev);
          prev=j;j=t;
          // 角落的對角短枝每兩步約增加一格厚度。長窄岬角有一段
          // 持續窄的末端，不能因為根部接到很寬的腹地就整條刪掉。
          if(length>=Math.max(6,3*peak))arm=true;
          const score=room[j]-room[i]-.4*length;
          if(!arm&&score>best){best=score;trim=length;}
        }while(degree[j]===2&&room[j]>=peak*.5);
        let cut=!arm&&degree[j]>=3&&length<=Math.max(5,room[j]*2.35)?length:trim;
        if(degree[j]===1)cut=Math.min(cut,Math.floor((length-2)*.5));
        if(cut>0){
          for(let k=0;k<cut;k++)lines[path[k]]=2;
          changed=true;
        }
      }
      if(!changed)break;
      for(let i=0;i<lines.length;i++)if(lines[i]===2)lines[i]=0;
    }
  }

  // 只把持續狹長、明顯窄於主體且末端未被圖框截斷的葉節點當候選。
  function peninsula({w,h,room},lines,degree,i,peak){
    const x=i%w,y=Math.floor(i/w);
    if(peak<3||Math.min(x,y,w-1-x,h-1-y)<room[i])return false;
    let j=i,prev=-1,length=0,radius=0;
    while(room[j]<=peak*.65&&(j===i||degree[j]===2)){
      radius=Math.max(radius,room[j]);
      length++;
      if(length>=Math.max(8,3.75*radius,peak*.35))return true;
      const t=onward(lines,w,j,prev);
      prev=j;j=t;
    }
    return false;
  }

  // 正方形等緊湊陸塊有時只剩一個中心點。從這個點沿圖內最長的
  // 水平或垂直陸段保留一小段軸線，不推測岬角。
  function compact({w,land,room},lines,root){
    let left=root,right=root,down=root,up=root;
    while(left%w&&land[left-1])left--;
    while(right%w<w-1&&land[right+1])right++;
    while(land[down-w])down-=w;
    while(land[up+w])up+=w;
    const horizontal=right-left>=(up-down)/w;
    const step=horizontal?1:w,first=horizontal?left:down,last=horizontal?right:up;
    const radius=Math.max(1,Math.floor(room[root]*.5));
    const from=Math.max(first,root-step*radius),to=Math.min(last,root+step*radius);
    for(let i=from;i<=to;i+=step)lines[i]=2;
    return {length:1+(to-from)/step,from,to,tips:[]};
  }

  function trace(source){
    const {w,land,labels,sizes,room}=source,axes=new Map();
    if(!sizes.some(n=>n>=32))return {lines:new Uint8Array(land.length),axes};
    const lines=thin(source),degree=new Uint8Array(land.length);
    const queue=new Int32Array(land.length),parent=new Int32Array(land.length).fill(-1);
    prune(source,lines,queue,degree);
    const roots=new Int32Array(sizes.length).fill(-1);
    for(let i=0;i<lines.length;i++)if(lines[i]){
      const k=labels[i];
      if(roots[k]===-1||room[i]>room[roots[k]])roots[k]=i;
    }
    // 兩趟骨架廣度搜尋。樹上得到直徑，環上留住其餘弧段作為支線。
    let count=0;
    function sweep(start){
      count=1;queue[0]=start;parent[start]=start;
      for(let k=0;k<count;k++){
        const i=queue[k],x=i%w;
        if(x&&lines[i-1]&&parent[i-1]<0){parent[i-1]=i;queue[count++]=i-1;}
        if(x<w-1&&lines[i+1]&&parent[i+1]<0){parent[i+1]=i;queue[count++]=i+1;}
        if(lines[i-w]&&parent[i-w]<0){parent[i-w]=i;queue[count++]=i-w;}
        if(lines[i+w]&&parent[i+w]<0){parent[i+w]=i;queue[count++]=i+w;}
      }
      return queue[count-1];
    }
    for(let id=1;id<roots.length;id++){
      const root=roots[id];
      if(root<0)continue;
      if(!degree[root]){axes.set(id,compact(source,lines,root));continue;}
      const from=sweep(root);
      for(let k=0;k<count;k++)parent[queue[k]]=-1;
      const to=sweep(from),tips=[];
      let length=0;
      for(let i=to;;i=parent[i]){
        lines[i]=2;length++;
        if(i===from)break;
      }
      for(let k=0;k<count;k++){
        const i=queue[k];
        if(degree[i]===1&&peninsula(source,lines,degree,i,room[root])){tips.push(i);lines[i]=3;}
      }
      axes.set(id,{length,from,to,tips});
    }
    return {lines,axes};
  }
  return {trace};
})();
