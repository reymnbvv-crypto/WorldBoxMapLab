'use strict';
// Image coordinates throughout. The grid sampler owns the vertical flip.
MapLab.segment=(()=>{
  const inRange=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
  function check(image,options){
    const {width:w,height:h,data}=image||{};
    if(!inRange(w,8192)||!w||!inRange(h,8192)||!h||w*h>16777216)
      throw Error('原圖每邊須為 1 至 8192 像素，總計不得超過 16,777,216 像素。');
    if(!(data instanceof Uint8ClampedArray)||data.length!==4*w*h)
      throw Error('圖片的 RGBA 像素資料與尺寸不符。');
    const {mode,target,color,threshold,tolerance,denoise,gap,holes,holeArea}=options||{};
    if(!['color','alpha','line'].includes(mode)||!['dark','light','sea','land'].includes(target)||
      !Array.isArray(color)||color.length!==3||![0,1,2].every(k=>inRange(color[k],255))||
      !inRange(threshold,255)||!inRange(tolerance,255))
      throw Error('圖片辨識模式、顏色、門檻或容差無效。');
    if(!inRange(denoise,3)||!inRange(gap,6)||!['keep','small','all'].includes(holes)||
      !Number.isSafeInteger(holeArea)||holeArea<1)
      throw Error('圖片去雜點、補縫或補洞設定無效。');
  }

  // Map [0,split) to water and [split,255] to land. A narrow transition
  // softens antialiased edges without shifting the chosen threshold. For
  // alpha at 128 this table is exactly the identity, including both ends.
  function ramp(split,span){
    const a=new Uint8Array(256);
    if(split===0)return a.fill(255);
    if(split===256)return a;
    const lo=Math.min(span,split-1),hi=Math.min(span,255-split);
    for(let i=0;i<256;i++){
      if(i<split)a[i]=lo?127-Math.round(127*Math.min(1,(split-1-i)/lo)):0;
      else a[i]=hi?128+Math.round(127*Math.min(1,(i-split)/hi)):255;
    }
    return a;
  }
  function classify(data,{mode,target,color,threshold,tolerance},land,coverage,confidence){
    const alpha=mode==='alpha',sampled=target==='sea'||target==='land';
    const invert=target==='dark'||target==='land',[r,g,b]=color;
    const lookup=alpha?ramp(threshold,127):sampled?ramp(tolerance+1,tolerance?16:0):ramp(threshold,16);
    for(let i=0,p=0;i<land.length;i++,p+=4){
      const opacity=data[p+3];
      let value=0;
      if(opacity){
        if(alpha)value=lookup[opacity];
        else{
          // Ceil keeps integer tolerance inclusive for the exact RGB RMS distance.
          const d=sampled?Math.ceil(Math.sqrt(((data[p]-r)**2+(data[p+1]-g)**2+(data[p+2]-b)**2)/3)):
            Math.round((299*data[p]+587*data[p+1]+114*data[p+2])/1000);
          value=Math.min(opacity,invert?255-lookup[d]:lookup[d]);
        }
      }
      coverage[i]=value;
      land[i]=+(value>=128);
      confidence[i]=Math.round(100*Math.abs(2*value-255)/255);
    }
  }

  // Visit whole components, never erode individual peninsulas or land bridges.
  // Use eight neighbours for ink and four for water. A diagonal outline can
  // enclose a lake, but a single orthogonal exit still lets water escape.
  function clean({land,coverage,confidence},w,target,limit,queue){
    const n=land.length;
    let count=0;
    for(let i=0;i<n;i++){
      if(land[i]!==target)continue;
      let tail=1,border=false;
      queue[0]=i;land[i]=2;
      for(let head=0;head<tail;head++){
        const j=queue[head],x=j%w;
        if(!x||x===w-1||j<w||j>=n-w)border=true;
        if(land[j-w]===target){land[j-w]=2;queue[tail++]=j-w;}
        if(land[j+w]===target){land[j+w]=2;queue[tail++]=j+w;}
        for(let dx=-1;dx<=1;dx+=2){
          if(x+dx<0||x+dx>=w)continue;
          const k=j+dx;
          if(land[k]===target){land[k]=2;queue[tail++]=k;}
          if(target&&land[k-w]===1){land[k-w]=2;queue[tail++]=k-w;}
          if(target&&land[k+w]===1){land[k+w]=2;queue[tail++]=k+w;}
        }
      }
      if(border||tail>limit)continue;
      count+=tail;
      for(let j=0;j<tail;j++){
        const p=queue[j];
        land[p]=1-target;
        if(coverage){coverage[p]=land[p]*255;confidence[p]=0;}
      }
    }
    for(let i=0;i<n;i++)if(land[i]===2)land[i]=target;
    return count;
  }

  // Count set pixels in every overlapping k × k window, indexed by its
  // bottom-right corner. Off-image pixels are empty. Full padding during
  // dilation is important to preserve strokes right up to the image border.
  function boxes(src,w,h,k,emit){
    const columns=new Uint8Array(w);
    for(let y=0;y<h+k-1;y++){
      let total=0;
      for(let x=0;x<w+k-1;x++){
        if(x<w){
          if(y<h)columns[x]+=src[y*w+x];
          if(y>=k)columns[x]-=src[(y-k)*w+x];
          total+=columns[x];
        }
        if(x>=k)total-=columns[x-k];
        emit(total,x,y);
      }
    }
  }
  function close(result,w,h,pad,expanded,seal){
    const {land,coverage,confidence}=result;
    const k=pad+1,dw=w+pad,dh=h+pad;
    let count=0;
    boxes(land,w,h,k,(total,x,y)=>{expanded[y*dw+x]=+(total>0);});
    function erode(total,x,y){
      if(total!==k*k||x<pad||y<pad||x>=dw||y>=dh)return;
      const i=(y-pad)*w+x-pad;
      if(land[i])return;
      land[i]=1;coverage[i]=255;confidence[i]=0;count++;
    }
    boxes(expanded,dw,dh,k,erode);
    result.repaired=count;
    // Thin, offset pen strokes can disconnect again after erosion. Only for
    // full line-art fill, flood the dilated strokes before restoring their edge.
    if(seal&&clean({land:expanded},dw,0,dw*dh,seal)){
      boxes(expanded,dw,dh,k,erode);
      result.filled=count-result.repaired;
    }
  }

  function read(image,options){
    check(image,options);
    const {width:w,height:h,data}=image,n=w*h;
    const {denoise,gap,holes,holeArea}=options;
    const result={land:new Uint8Array(n),coverage:new Uint8Array(n),confidence:new Uint8Array(n),
      filled:0,repaired:0,removed:0};
    classify(data,options,result.land,result.coverage,result.confidence);
    // Scratch space is shared across passes. The default path needs none.
    const pad=2*gap,bytes=gap?(w+pad)*(h+pad):0;
    const seal=gap&&options.mode==='line'&&holes==='all';
    const queue=new Uint32Array(seal?bytes:Math.max(denoise||holes!=='keep'?n:0,Math.ceil(bytes/4)));
    if(denoise)result.removed=clean(result,w,1,denoise**2,queue);
    if(gap)close(result,w,h,pad,seal?new Uint8Array(bytes):new Uint8Array(queue.buffer),seal?queue:null);
    if(holes!=='keep')result.filled+=clean(result,w,0,holes==='all'?n:holeArea,queue);
    return result;
  }
  return {read};
})();
