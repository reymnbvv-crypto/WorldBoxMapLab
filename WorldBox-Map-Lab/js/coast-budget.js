'use strict';
// v0.6.11. Fit the mainland contour to the islands that actually found
// room. The provisional surface also supplies stable gate and host labels.
MapLab.coastBudget=(()=>{
  const {clamp,seed,noise,groups}=MapLab.core;
  function shares(b,g,hosts){
    const weights=hosts.map(()=>b.regions.map(()=>0));
    for(let i=0;i<g.labels.length;i++){
      const id=g.labels[i];
      if(weights[id])weights[id][b.owner[i]]++;
    }
    return weights.map((a,id)=>a.map(n=>n/g.sizes[id]));
  }
  function allowances(b,weights,amounts){
    const result=b.regions.map(()=>0);
    amounts.forEach((amount,id)=>{
      weights[id].forEach((share,j)=>{result[j]+=amount*share;});
    });
    return result.map(Math.round);
  }
  // A contracted contour may cross a thin saddle. Keep the original
  // neighbourhood around disconnected lobes rather than a one-cell thread.
  function reconnect(b,mask,plan,removed){
    const {w,h}=b,{g,used}=plan,parts=groups(mask,w,h);
    const main=[];
    for(const f of b.big)main[f.id]=parts.labels[f.anchor];
    const lost=new Map();
    for(let i=0;i<mask.length;i++){
      const id=g.labels[i];
      if(used[id]&&mask[i]&&parts.labels[i]!==main[id])lost.set(parts.labels[i],id);
    }
    if(!lost.size)return;
    // Search outwards from the retained core within each original mass.
    // Record one shortest reconnection per lobe. A long saddle must not
    // cancel the reservation for the entire continent.
    const parent=new Int32Array(mask.length).fill(-1),front=new Int32Array(mask.length);
    let end=0;
    for(let i=0;i<mask.length;i++){
      const id=g.labels[i];
      if(!used[id]||parts.labels[i]!==main[id])continue;
      parent[i]=i;
      if(!mask[i-1]||!mask[i+1]||!mask[i-w]||!mask[i+w])front[end++]=i;
    }
    const around=new Uint8Array(mask.length),queue=[];
    for(let k=0;k<end&&lost.size;k++){
      const i=front[k];
      for(const j of [i-1,i+1,i-w,i+w]){
        if(parent[j]!==-1||g.labels[j]!==g.labels[i]||Math.abs(i%w-j%w)>1)continue;
        parent[j]=i;front[end++]=j;
        if(!lost.delete(parts.labels[j]))continue;
        for(let p=j;!around[p];p=parent[p]){
          around[p]=1;queue.push(p);
          if(parent[p]===p)break;
        }
      }
    }
    const span=Math.max(3,Math.round(.012*b.s));
    for(let k=0;k<queue.length;k++){
      const i=queue[k];
      if(!mask[i]){mask[i]=1;removed[g.labels[i]]--;}
      if(around[i]>=span)continue;
      for(const j of [i-1,i+1,i-w,i+w]){
        if(around[j]||g.labels[j]!==g.labels[i]||Math.abs(i%w-j%w)>1)continue;
        around[j]=around[i]+1;queue.push(j);
      }
    }
  }
  function contract(b,plan,draw,weights,amounts){
    const {g,used,reserved}=plan,{outline,coast}=draw(allowances(b,weights,amounts));
    const removed=used.map(()=>0),mask=new Uint8Array(g.labels.length);
    // Intersect with the site survey. A redraw cannot reclaim a channel,
    // grow into an island, or move a previously reserved endpoint.
    for(let i=0;i<mask.length;i++){
      const id=g.labels[i];
      if(!id)continue;
      if(!used[id]||coast[i]||reserved[i]||b.fixed[i])mask[i]=1;
      else removed[id]++;
    }
    reconnect(b,mask,plan,removed);
    return {outline,mask,removed};
  }
  // Only a single coastal layer is eligible for residual rounding. Keep
  // both land and water connected locally. Every surviving land neighbour
  // must still have a 2 x 2 foothold, even after the previous edits.
  function balance(c,b,plan,fit){
    const {w,h}=b,{g,used,reserved}=plan,{mask,removed}=fit;
    const left=used.map((n,id)=>n-removed[id]),rank=[],key=seed(c,'shore-balance');
    const ring=[-1,-1-w,-w,1-w,1,1+w,w,w-1];
    for(let i=w*2;i<mask.length-2*w;i++){
      const id=g.labels[i],x=i%w;
      if(!left[id]||x<2||x>=w-2||reserved[i]||b.fixed[i]||mask[i]!==+(left[id]>0))continue;
      const degree=mask[i-1]+mask[i+1]+mask[i-w]+mask[i+w];
      if(degree===0||degree===4)continue;
      // Prefer filling concave corners and trimming convex ones in arcs.
      rank.push({i,score:(mask[i]?degree:4-degree)+.7*noise(key,9*x/b.s,9*Math.floor(i/w)/b.s)});
    }
    function broad(i){
      for(const x of [-1,1])for(const y of [-w,w])if(mask[i+x]&&mask[i+y]&&mask[i+x+y])return true;
      return false;
    }
    rank.sort((a,d)=>a.score-d.score);
    for(const {i} of rank){
      const id=g.labels[i];
      if(!left[id])continue;
      let runs=0;
      for(let k=0;k<8;k++)if(mask[i+ring[k]]&&!mask[i+ring[(k+7)%8]])runs++;
      const degree=mask[i-1]+mask[i+1]+mask[i-w]+mask[i+w];
      if(runs!==1||!degree||degree===4)continue;
      mask[i]^=1;
      if(mask[i]?!broad(i):ring.some(d=>mask[i+d]&&!broad(i+d))){mask[i]^=1;continue;}
      left[id]+=mask[i]?1:-1;
    }
    return left;
  }
  function settle(c,b,shore,plan,draw){
    const {g,used}=plan,weights=shares(b,g,used);
    let amounts=used.slice(),fit=contract(b,plan,draw,weights,amounts);
    const error=f=>used.reduce((s,n,id)=>s+Math.abs(n-f.removed[id]),0);
    // Fixed shores and a channel that bisects a region can change the
    // effective quota. Refine the contour before any local corrections.
    let trial=fit;
    const low=used.map(()=>0),high=used.map(()=>Infinity);
    for(let pass=0;pass<4&&error(fit)>Math.max(8,.0003*shore.length);pass++){
      amounts=amounts.map((n,id)=>{
        const actual=trial.removed[id];
        if(actual===used[id])return n;
        if(actual<used[id])low[id]=n;else high[id]=n;
        const guess=n*clamp(used[id]/Math.max(1,actual),.6,2);
        return Math.round(guess>low[id]&&guess<high[id]?guess:(low[id]+high[id])/2);
      });
      trial=contract(b,plan,draw,weights,amounts);
      if(error(trial)<error(fit))fit=trial;
    }
    const left=balance(c,b,plan,fit);
    b.outline=fit.outline;
    b.coastBudget=[];
    used.forEach((area,id)=>b.coastBudget.push({id,area,reserved:fit.removed[id],residual:left[id]}));
    for(let i=0;i<shore.length;i++)if(g.labels[i]&&!fit.mask[i])shore[i]=0;
  }
  return {settle};
})();
