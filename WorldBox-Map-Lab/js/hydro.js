'use strict';
MapLab.hydro=(()=>{
  const {seed,noise,clamp}=MapLab.core;
  function rainfall(c,b){
    const {w,h,s}=b,rain=new Float32Array(w*h),k=seed(c,'rain');
    for(let i=0;i<w*h;i++){
      const x=i%w*6/s,y=Math.floor(i/w)*6/s;
      rain[i]=1+.6*noise(k,x,y)+.27*noise(k+1,2.5*x,2.5*y);
    }
    return rain;
  }
  // Priority flood with integer height buckets. Every flat cell points to an earlier cell.
  function drain(land,w,h,z,rain,runoff,regional=false){
    const n=land.length,filled=z.slice(),next=new Int32Array(n),heads=new Int32Array(65536).fill(-1);
    const tails=new Int32Array(65536),down=new Int32Array(n).fill(-2),order=new Int32Array(n),q=new Float64Array(n);
    const flat=new Float32Array(n);
    const dirs=[1,-1,w,-w,w+1,w-1,-w+1,-w-1];
    function add(i,parent,level){
      down[i]=parent;filled[i]=level;next[i]=-1;
      if(heads[level]===-1)heads[level]=i;else next[tails[level]]=i;
      tails[level]=i;
    }
    let length=0;
    for(let i=0;i<n;i++)if(land[i]){
      q[i]=runoff?rain[i]*runoff[i]:rain[i];
      if(regional){
        // A clipped edge is not an ocean. Only seed actual in-bounds shores.
        if((i%w&&!land[i-1])||((i+1)%w&&!land[i+1])||(i>=w&&!land[i-w])||(i<n-w&&!land[i+w]))add(i,-1,z[i]);
      }else if(!land[i-1]||!land[i+1]||!land[i-w]||!land[i+w]||i%w===0||i%w===w-1)add(i,-1,z[i]);
    }
    for(let level=0;level<heads.length;level++)while(heads[level]!==-1){
      const i=heads[level];heads[level]=next[i];order[length++]=i;
      let best=0,travel=Infinity;
      for(let d=0;d<8;d++){
        const j=i+dirs[d];
        if(!land[j]||Math.abs(j%w-i%w)>1)continue;
        if(d<4&&down[j]===-2)add(j,i,Math.max(level,z[j]));
        const slope=(level-filled[j])*(d<4?1:Math.SQRT1_2);
        if(down[i]<0||!flat[j])continue;
        if(slope>best){best=slope;down[i]=j;}
        // On a filled flat prefer a short, low valley through already drained cells.
        if(slope===0&&best===0){
          const cost=flat[j]+(d<4?1:1.414)*(.65+.35*z[j]/Math.max(1,level));
          if(cost<travel){travel=cost;down[i]=j;}
        }
      }
      flat[i]=best||!Number.isFinite(travel)?1:travel;
    }
    const sequence=order.subarray(0,length);
    accumulate(sequence,down,q);
    return {filled,down,q,sequence};
  }
  function accumulate(sequence,down,q){
    for(let t=sequence.length-1;t>=0;t--){
      const i=sequence[t];if(down[i]>=0)q[down[i]]+=q[i];
    }
  }
  function rivers({w,h,atlas},v,z,flow,threshold,width,lakeDepth=440){
    const {land,protect}=v,{sequence,filled,q,down}=flow,water=new Uint8Array(w*h),skip=water.slice();
    const elbow=new Int32Array(w*h).fill(-1);
    let suppressed=0;
    // Legacy crossings and pockets with no alternative drain can still
    // intersect a dry footprint. Never draw a disconnected river stub.
    for(const i of sequence){
      const j=down[i];
      if(j>=0&&Math.abs(j-i)!==1&&Math.abs(j-i)!==w){
        const a=i+(j%w-i%w),b=j-(j%w-i%w);
        elbow[i]=protect[a]===1?b:protect[b]===1?a:z[a]<z[b]?a:b;
      }
      if(protect[i]===1||skip[j]||protect[elbow[i]]===1){skip[i]=1;if(q[i]>=threshold)suppressed++;continue;}
      if(filled[i]!==MapLab.drainage?.divide&&filled[i]-z[i]>lakeDepth)water[i]=2;
      if(q[i]<threshold)continue;
      if(elbow[i]>=0)water[elbow[i]]=1;
      const mouth=atlas&&z[i]<950&&q[i]>threshold*2.2&&(j<0||down[j]<0);
      const d=clamp(1+Math.floor(Math.log2(q[i]/threshold)/1.6)+Number(!!mouth),1,width);
      const lo=-Math.floor((d-1)/2),hi=lo+d-1;
      for(let y=lo;y<=hi;y++)for(let x=lo;x<=hi;x++){
        const t=i+y*w+x;
        if(i%w+x>=0&&i%w+x<w&&land[t]&&protect[t]!==1)water[t]=1;
      }
    }
    // A neighbour's wide brush may cover a suppressed tributary. Preserve
    // which actual stream centres were skipped for downstream diagnostics.
    return {water,suppressed,omitted:atlas?skip:null};
  }
  function threshold(c,b){
    return c.density?Math.max(20,Math.round(210*2**((55-c.density)/17)*(b.s/320)**1.2)):Infinity;
  }
  return {rainfall,drain,accumulate,rivers,threshold};
})();
