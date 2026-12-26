'use strict';
// 高度約束生成。每次只從忠實還原的結果出發。所有暫存場都使用原始陸塊。
MapLab.heightRelief=(()=>{
  const {clamp,noise,random}=MapLab.core;
  const {top,fill,classifier,classify}=MapLab.elevation;

  // 只沿四向陸格擴散，邊界外不當成零。兩個緩衝區輪替，避免掃描方向影響結果。
  function smooth({w,land},values,mask,amount){
    if(!amount)return values;
    let next=values.slice();
    for(let pass=0;pass<amount;pass++){
      const weight=.8*Math.min(1,amount-pass);
      for(let i=0;i<values.length;i++)if(mask[i]){
        const x=i%w;
        let sum=0,n=0;
        if(x&&land[i-1]){sum+=values[i-1];n++;}
        if(x+1<w&&land[i+1]){sum+=values[i+1];n++;}
        if(land[i-w]){sum+=values[i-w];n++;}
        if(land[i+w]){sum+=values[i+w];n++;}
        if(n)next[i]=values[i]+weight*(sum/n-values[i]);
      }
      [next,values]=[values,next];
    }
    return values;
  }

  // 只有玩家勾選時才將低可信格納入補值。自然補全用同島測值當固定邊界，
  // 越深入缺值區，越能沿用骨架山勢。整座島無參考時以距岸坡度起步。
  function estimate(surface,inland,ceiling,limits){
    const {w,h,land,alt:{quality,heights}}=surface,n=w*h;
    const mask=new Uint8Array(n),threshold=limits.low?40:1;
    let any=false;
    for(let i=0;i<n;i++)if(land[i]&&quality[i]<threshold){
      mask[i]=1;any=true;
    }
    if(!any||!limits.strength||limits.fill==='nearest'&&!limits.low)return {mask,base:heights};
    const base=heights.slice(),steps=new Uint32Array(n);
    for(let i=0;i<n;i++)if(mask[i])base[i]=NaN;
    fill(surface,base,new Uint32Array(n),steps);
    for(let i=0;i<n;i++)if(mask[i]&&!Number.isFinite(base[i])){
      base[i]=Math.round(300+2700*clamp(inland[i]/(.25*Math.min(w,h))))/top*ceiling;
      steps[i]=n;
    }
    return {mask,steps,base:limits.fill==='natural'?smooth(surface,base,mask,6):base};
  }

  // 保留來源單位的界線。工作刻度向區間內取整，守住非常窄的色帶。
  function bounds(surface,config,limits,estimate){
    const {land,alt:{heights,values}}=surface,n=land.length;
    let reference=heights;
    const {mask,base}=estimate,{ceiling,palette,kind}=config;
    const extra=limits.unit==='m'?limits.error:limits.error/100*ceiling;
    const lower=new Float64Array(n),upper=new Float64Array(n),movable=new Uint8Array(n);
    const floor=new Uint16Array(n),roof=new Uint16Array(n),z=surface.z.slice();
    let unrepresentable=0,active=false;
    for(let i=0;i<n;i++)if(land[i]){
      if(mask[i]){
        if(limits.fill==='nearest'){
          lower[i]=upper[i]=base[i];
          z[i]=Math.round(clamp(base[i]/ceiling)*top);
          continue;
        }
        lower[i]=Math.min(0,base[i]);upper[i]=Math.max(ceiling,base[i]);
      }else{
        const row=kind==='bands'&&palette[values[i]-1];
        // 原校準使用 Float32。小數單點與極窄色帶可能因浮點捨入超出圖例，
        // 這時只修正物理高度的顯示值，保留原來的工作刻度。
        if(row&&(reference[i]<row.min||reference[i]>row.max)){
          if(reference===heights)reference=Float64Array.from(heights);
          reference[i]=clamp(reference[i],row.min,row.max);
        }
        lower[i]=(row?row.min:reference[i])-extra;
        upper[i]=(row?row.max:reference[i])+extra;
      }
      // 單點、無法量化或原始值超出工作刻度時，保留來源高度及忠實模式的顯示方式。
      if(lower[i]===upper[i])continue;
      let lo=Math.max(0,Math.ceil(lower[i]/ceiling*top));
      let hi=Math.min(top,Math.floor(upper[i]/ceiling*top));
      if(lo/top*ceiling<lower[i])lo++;
      if(hi/top*ceiling>upper[i])hi--;
      if(lo>hi){unrepresentable++;continue;}
      if(!limits.strength)continue;
      floor[i]=lo;roof[i]=hi;
      z[i]=clamp(Math.round(clamp(base[i]/ceiling)*top),lo,hi);
      if(lo<hi){movable[i]=1;active=true;}
    }
    return {z,floor,roof,active,alt:{reference,lower,upper,movable,unrepresentable}};
  }

  // 在連續陸段上滑動視窗，先橫後縱。用局部均值消除 2H 原有的海拔基線，
  // 使用山脊、支脈與盆地的相對起伏，不把另一張圖的海拔硬裁進色帶。
  function average({w,h,land},field,radius){
    function line(start,length,step,source,out){
      const end=start+length*step;
      let left=start,right=start,sum=0;
      for(let i=start;i<end;i+=step){
        if(!land[i]){left=right=i+step;sum=0;continue;}
        if(left<i-radius*step){sum-=source[left];left+=step;}
        while(right<end&&right<=i+radius*step&&land[right]){
          sum+=source[right];right+=step;
        }
        out[i]=sum*step/(right-left);
      }
    }
    const tmp=new Float32Array(w*h),mean=new Float32Array(w*h);
    for(let i=0;i<w*h;i+=w)line(i,w,1,field,tmp);
    for(let i=0;i<w;i++)line(i,h,w,tmp,mean);
    return mean;
  }

  function shape(c,b,surface,inland,range,estimate){
    const {w,h}=surface,{seed,plan:{order,cells,start}}=b.contour;
    const {strength,scale,smooth:blur,continuity,fill}=c.heightPlan.limits;
    const {z,floor,roof,alt:{movable}}=range,{mask,steps}=estimate;
    const span=Math.min(w,h),size=2+span*(.005+.08*(scale/100)**1.6);
    const material=MapLab.contourRelief.build(c,b,surface,inland).z;
    const mean=average(surface,material,Math.round(size));
    const offset=new Float32Array(w*h),link=continuity/100;
    // 僅兩個合法刻度時，保留兩者之間的原始參考值，待起伏完成再取整。
    // 若先取整，基準會落在端點，邊界衰減足以讓該格永遠無法換到另一端。
    const baseline=i=>roof[i]-floor[i]===1?
      clamp(estimate.base[i]/c.elevation.config.ceiling*top,floor[i],roof[i]):z[i];
    for(const k of order){
      const id=seed(k,'ridge');
      for(let j=start[k];j<start[k+1];j++){
        const i=cells[j];
        if(!movable[i])continue;
        const x=i%w/size,y=Math.floor(i/w)/size;
        const broad=noise(id+91,x*.64,y*.64),detail=noise(id+92,x*2,y*2);
        const fold=noise(id+93,x+.32*detail,y+.62*broad);
        // 低連續性讓山帶分段，較高時保留主稜並縮小局部的斷口。
        const ridge=(material[i]-mean[i])/2200;
        const relief=ridge*(1+(1-link)*1.5*broad)+(.97-.58*link)*fold+.26*detail;
        const center=baseline(i);
        const t=roof[i]-floor[i]===1?.5:(center-floor[i])/(roof[i]-floor[i]);
        const room=relief>0?roof[i]-center:center-floor[i];
        const delta=room*(.18+3.28*t*(1-t))*relief/Math.sqrt(.64+relief*relief);
        if(!mask[i])offset[i]=delta;
        else if(fill==='free')offset[i]=material[i]-z[i];
        else{
          const depth=clamp(steps[i]/Math.max(5,.04*span));
          offset[i]=(.04+.26*depth)*delta+.65*depth*(material[i]-z[i]);
        }
      }
    }
    const field=smooth(surface,offset,movable,blur/25);
    for(let i=0;i<z.length;i++)if(movable[i])
      z[i]=clamp(Math.round(baseline(i)+strength/100*field[i]),floor[i],roof[i]);
  }

  // 以固定的山地判定找鞍部，調整地格敏感度不會連動排水高程。
  // 試降一條狹道，必須整條能走、兩翼仍是山地，且各格都守住原圖下限。
  function saddles(b,surface,range,quality,limits){
    const {z,floor,alt:{movable}}=range,{w,h}=surface;
    const {plan:{order,labels,sizes,cells,start},seed}=b.contour;
    const standard={mountain:50,plateau:70};
    const {types}=classify(surface,z,quality,standard),at=classifier(surface,z,quality,standard);
    const reach=Math.max(4,Math.round(Math.min(w,h)*.026)),passes=[];
    const margin=2*reach+Math.max(5,Math.round(Math.min(w,h)/96)+2);
    function exit(i,step,k){
      const limit=step===1?w-1-i%w:step===-1?i%w:reach;
      for(let d=1;d<=Math.min(limit,reach);d++){
        const j=i+d*step;
        if(labels[j]!==k)return 0;
        if(types[j]<7)return d;
        if(!movable[j]||z[j]===floor[j])return 0;
      }
      return 0;
    }
    const saved=new Uint16Array(2*reach);
    function cut({i,left,right,step,cross},keep){
      const a=z[i-step*left],b=z[i+step*right],summit=Math.max(a,b)+200;
      for(let d=1-left;d<right;d++){
        const j=i+d*step,t=d<0?-d/left:d/right;
        saved[d+left]=z[j];
        const grade=summit+((d<0?a:b)-summit)*t*t;
        const drop=Math.round((z[j]-floor[j])*Math.min(1,limits.strength/60));
        z[j]=clamp(Math.round(grade),z[j]-drop,z[j]);
      }
      if(keep)return true;
      let ok=z[i]<saved[left]&&at(i-cross)>=7&&at(i+cross)>=7;
      for(let d=-left;ok&&d<=right;d++)if(at(i+d*step)>=7)ok=false;
      for(let d=1-left;d<right;d++)z[i+d*step]=saved[d+left];
      return ok;
    }
    for(const k of order){
      if(sizes[k]<512)break;
      const rng=random(seed(k,'ridge')+94),begin=passes.length;
      for(let p=0;p<limits.passes;p++){
        let best=0,choice;
        next:for(let j=start[k];j<start[k+1];j++){
          const i=cells[j];
          if(types[i]<7||!movable[i]||z[i]===floor[i])continue;
          const x=i%w,y=Math.floor(i/w);
          for(let a=begin;a<passes.length;a++){
            const t=passes[a].i;
            if((x-t%w)**2+(y-Math.floor(t/w))**2<margin*margin)continue next;
          }
          const rank=.1+.9*rng();
          for(const step of [1,w]){
            const cross=step===1?w:1;
            if(cross===1&&(!x||x===w-1)||labels[i-cross]!==k||labels[i+cross]!==k||
                types[i-cross]<7||types[i+cross]<7)continue;
            const left=exit(i,-step,k),right=exit(i,step,k);
            if(!left||!right)continue;
            const score=rank/(1+Math.abs(left-right)+.18*(left+right));
            if(score<=best)continue;
            const candidate={i,left,right,step,cross};
            if(cut(candidate,false)){best=score;choice=candidate;}
          }
        }
        if(!choice)break;
        cut(choice,true);passes.push(choice);
      }
    }
    return passes;
  }

  function build(c,b,surface,inland){
    const {land,alt:source}=surface,{limits}=c.heightPlan,config=c.elevation.config;
    const missing=estimate(surface,inland,config.ceiling,limits);
    const range=bounds(surface,config,limits,missing);
    const {z,alt:{movable,lower,upper}}=range;
    let quality=source.quality,cuts=[];
    if(range.active){
      shape(c,b,surface,inland,range,missing);
      // 已生成的缺值地形可參與坡度計算。原始可信度仍在信度圖標為缺值。
      if(limits.fill!=='nearest')quality=quality.map((q,i)=>q||movable[i]);
      if(limits.passes)cuts=saddles(b,surface,range,quality,limits);
    }
    const heights=Float64Array.from(range.alt.reference);
    for(let i=0;i<z.length;i++)if(land[i]){
      if(movable[i]||z[i]!==surface.z[i])heights[i]=z[i]/top*config.ceiling;
      if(missing.mask[i]&&limits.fill==='nearest')heights[i]=missing.base[i];
      if(!Number.isFinite(heights[i])||heights[i]<lower[i]||heights[i]>upper[i])
        throw Error('生成高度超出允許區間（第 '+i+' 格）。');
    }
    const {types,slope}=classify(surface,z,quality,config),passes=[];
    for(const {i,step,cross,left,right} of cuts){
      let open=types[i-cross]>=7&&types[i+cross]>=7;
      for(let d=-left;open&&d<=right;d++)if(types[i+d*step]>=7)open=false;
      if(open)passes.push(i);
    }
    const alt={...source,...range.alt,heights,types,slope};
    return {surface:{...surface,z,alt},passes};
  }
  return {build};
})();
