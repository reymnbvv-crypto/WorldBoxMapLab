'use strict';
MapLab.morphology=(()=>{
  const {clamp}=MapLab.core;
  // Count shared land/sea edges of the same orientation, before adding rivers.
  function coast({w,h},mask){
    let shore=0,edges=0,coastAt=-1;
    for(const step of [1,w]){
      const d=step===1?w:1;
      for(let j=0;j<(step===1?h-1:w-1);j++){
        let run=0,prev=0;
        for(let k=0;k<(step===1?w:h);k++){
          const i=j*d+k*step,dir=mask[i]-mask[i+d];
          if(!dir){run=0;continue;}
          run=dir===prev?run+1:1;prev=dir;edges++;
          if(run>shore){shore=run;coastAt=i-step*Math.floor(run/2);}
        }
      }
    }
    return {shore,coastAt,edges};
  }
  // A centreline must carry the threshold discharge. Exclude lakes, elbows and brush edges.
  function streams({w,h,stages},v,{sequence,filled,down,q,omitted}){
    const line=i=>i>=0&&!omitted?.[i]&&v.wet[i]===1&&q[i]>=v.threshold&&filled[i]-v.z[i]<=(v.lakeDepth??440);
    const runs=new Uint16Array(w*h);
    let straight=0,diagonal=0,segments=0,sharp=0,riverAt=-1,diagonalAt=-1;
    for(const i of sequence)if(line(i)){
      const j=down[i];
      if(!line(j))continue;
      const d=j-i,next=down[j]-j;
      const length=runs[i]=1+(next===d?runs[j]:0);
      segments++;
      if(Math.abs(d)===1||Math.abs(d)===w){
        if(length>straight){straight=length;riverAt=i;}
      }else if(length>diagonal){diagonal=length;diagonalAt=i;}
      if(d!==next&&line(down[j])){
        const dx=j%w-i%w,dy=(d-dx)/w,nx=down[j]%w-j%w;
        if(dx*nx+dy*(next-nx)/w<=0)sharp++;
      }
    }
    const result={straight,diagonal,segments,sharp,riverAt};
    if(stages?.composition){
      // Accumulate contributing tiles independently of precipitation.
      // Count hidden headwaters, but only offer a visible river mouth.
      const area=new Uint32Array(w*h);
      let catchment=0,mouthAt=-1;
      for(let k=sequence.length-1;k>=0;k--){
        const i=sequence[k],j=down[i];
        area[i]++;
        if(j>=0)area[j]+=area[i];
        else if(line(i)&&area[i]>catchment){catchment=area[i];mouthAt=i;}
      }
      Object.assign(result,{diagonalAt,catchment,mouthAt});
    }
    return result;
  }
  function peaks({w,h,s},types){
    // The largest inscribed square is sensitive to solid masses, not the length of a range.
    const a=new Uint16Array(w+1),b=new Uint16Array(w+1);
    let mountain=0,summit=0,high=0,tops=0,peakAt=-1,mountainAt=-1,exposed=0;
    const support=MapLab.core.distance(types.map(t=>+(t>=6)),w,h,true);
    const rim=Math.max(1,Math.round(s*.008));
    for(let y=0;y<types.length;y+=w){
      let leftA=0,leftB=0;
      for(let x=1;x<=w;x++){
        const i=y+x-1,t=types[i],u=a[x],v=b[x];
        a[x]=t>=7?1+Math.min(u,leftA,a[x-1]):0;
        b[x]=t===8?1+Math.min(v,leftB,b[x-1]):0;
        leftA=u;leftB=v;
        if(t>=7){high++;if(support[i]<=rim)exposed++;}
        if(t===8)tops++;
        if(a[x]>mountain){mountain=a[x];mountainAt=i-Math.floor(mountain/2)*(w+1);}
        if(b[x]>summit){summit=b[x];peakAt=i-Math.floor(summit/2)*(w+1);}
      }
    }
    return {mountain,summit,high,tops,peakAt,mountainAt,exposed};
  }
  function measure(b,v,flow){
    const f={...streams(b,v,flow),...coast(b,v.land),...peaks(b,v.types)},s=b.s;
    const excess=(x,base,width)=>clamp((x-base)/width);
    const stream=f.segments?1-.81*excess(Math.max(f.straight,f.diagonal),Math.max(4,.035*s),.067*s)
      -.19*excess(f.sharp/f.segments,.12,.34):.72;
    const shore=1-excess(f.shore,Math.max(5,.042*s),.082*s);
    const ridge=f.high?1-.5*excess(f.summit,Math.max(2,.014*s),.028*s)
      -.3*excess(f.mountain,Math.max(4,.036*s),.058*s)-.2*excess(f.exposed/f.high,.2,.5):.72;
    return {...f,quality:.4*stream+.31*shore+.29*ridge};
  }
  return {measure};
})();
