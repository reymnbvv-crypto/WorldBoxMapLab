'use strict';
MapLab.routes=(()=>{
  const {groups}=MapLab.core;
  function path(mask,w,start,end,diagonal=false){
    if(!mask[start]||!mask[end])return null;
    const queue=new Int32Array(mask.length),prev=new Int32Array(mask.length).fill(-1);
    const dirs=diagonal?[1,-1,w,-w,w+1,w-1,-w+1,-w-1]:[1,-1,w,-w];
    let tail=1;queue[0]=start;prev[start]=start;
    for(let p=0;p<tail;p++){
      const i=queue[p];
      if(i===end){
        const cells=[end];
        while(cells.at(-1)!==start)cells.push(prev[cells.at(-1)]);
        const direct=Math.hypot(start%w-end%w,Math.floor(start/w)-Math.floor(end/w));
        return {cells:cells.reverse(),steps:p?cells.length-1:0,stretch:direct?(cells.length-1)/direct:1};
      }
      for(const d of dirs){
        const j=i+d;
        if(mask[j]&&prev[j]===-1&&Math.abs(j%w-i%w)<=1){prev[j]=i;queue[tail++]=j;}
      }
    }
    return null;
  }
  // Largest square that can slide by one cell at a time between footprints covering both endpoints.
  function width(mask,w,a,b,limit=16){
    const n=mask.length,side=new Uint16Array(n),seen=new Uint8Array(n),queue=new Int32Array(n);
    for(let i=n-1;i>=0;i--)if(mask[i])side[i]=1+((i+1)%w&&i+w<n?Math.min(side[i+1],side[i+w],side[i+w+1]):0);
    function fits(k){
      let tail=0;
      for(let y=0;y<k;y++)for(let x=0;x<k&&x<=a%w;x++){
        const i=a-y*w-x;
        if(side[i]>=k){queue[tail++]=i;seen[i]=k;}
      }
      for(let p=0;p<tail;p++){
        const i=queue[p],dx=b%w-i%w;
        if(dx>=0&&dx<k&&b-i-dx>=0&&b-i-dx<k*w)return true;
        for(const j of [i-1,i+1,i-w,i+w])if(side[j]>=k&&seen[j]!==k&&Math.abs(i%w-j%w)<=1){
          seen[j]=k;queue[tail++]=j;
        }
      }
      return false;
    }
    let low=0,high=limit+1;
    while(high-low>1){const k=(low+high)>>1;if(fits(k))low=k;else high=k;}
    return low;
  }
  function route(mask,w,a,b){
    const r=path(mask,w,a,b);
    if(r){r.width=width(mask,w,a,b);return r;}
    return {steps:null,width:0,diagonal:!!path(mask,w,a,b,true),cells:[],invalid:!mask[a]||!mask[b]};
  }
  const fraction=(n,total)=>total?n/total:null;
  function harbors(w,h,walk,sea,range=16){
    const ports=new Uint8Array(w*h),queue=new Int32Array(w*h),d=new Uint8Array(w*h);
    let total=0,tail=0;
    for(let i=0;i<walk.length;i++)if(walk[i]){
      total++;
      if((i%w&&sea[i-1])||((i+1)%w&&sea[i+1])||sea[i+w]||sea[i-w]){
        ports[i]=d[i]=1;queue[tail++]=i;
      }
    }
    const count=tail;
    for(let p=0;p<tail;p++){
      const i=queue[p];if(d[i]>range)break;
      for(const j of [i-1,i+1,i-w,i+w])if(walk[j]&&!d[j]&&Math.abs(j%w-i%w)<=1){
        d[j]=d[i]+1;queue[tail++]=j;
      }
    }
    return {ports,count,coverage:fraction(tail,total)};
  }
  function diagnose(w,h,land,walk,water,points,boundary){
    const g=groups(land,w,h),l=groups(walk,w,h),m=groups(water,w,h);
    const oceans=boundary&&MapLab.geography.oceans(boundary,land,water,m);
    const sea=oceans?oceans.sea:water.map((v,i)=>+(v&&m.labels[i]===m.labels[0]));
    const port=harbors(w,h,walk,sea);
    const shares=g.sizes.slice(1).sort((x,y)=>y-x).slice(0,5).map(t=>t/g.total);
    const stats={shares,counts:g.counts,islands:g.sizes.length-1-g.counts[1],landTotal:g.total,
      reach:fraction(l.max,l.total),open:fraction(oceans?oceans.total:m.sizes[m.labels[0]],m.total),
      ...(oceans?{oceanCount:oceans.count}:{}),port,sea};
    // An externally supplied coast has no planner-defined road or ship endpoints.
    if(!points)return stats;
    const [a,b,n,s]=points;
    return {...stats,road:route(walk,w,a,b),ship:route(water,w,n,s),
      separated:!!(land[a]&&land[b]&&g.labels[a]!==g.labels[b]),
      banks:[l.sizes[l.labels[a]],l.sizes[l.labels[b]]]};
  }
  // Add visible river cells in descending Q, tie by index. Find first loss of an existing route.
  function firstCut(base,water,q,w,a,b){
    if(!path(base,w,a,b))return -1;
    const ids=[];
    for(let i=0;i<base.length;i++)if(base[i]&&water[i])ids.push(i);
    ids.sort((x,y)=>q[y]-q[x]||x-y);
    let lo=0,hi=ids.length+1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1,test=base.slice();
      for(let j=0;j<mid;j++)test[ids[j]]=0;
      if(path(test,w,a,b))lo=mid;else hi=mid;
    }
    return ids[hi-1]??-1;
  }
  function score(t,mode){
    const value=r=>r.steps===null?0:45+12/r.stretch+Math.min(5,r.width);
    const land=value(t.road)+45*(t.reach||0),water=value(t.ship)+35*(t.open||0)+6*(t.port.coverage||0);
    return land*(mode==='land'?12:1)+water*(mode==='water'?12:1);
  }
  return {path,width,route,harbors,diagnose,firstCut,score};
})();
