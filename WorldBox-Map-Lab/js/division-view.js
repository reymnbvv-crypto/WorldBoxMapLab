'use strict';
// 分區與骨架只在工坊顯示。存檔和匯出預覽仍從遊戲地格繪製。
MapLab.divisionView=(()=>{
  const palette=[
    [104,211,179],[248,191,105],[181,162,239],[115,190,238],
    [240,142,139],[175,211,107],[112,211,223],[231,152,199],
    [231,208,127],[129,163,237],[216,146,106],[122,185,143],
    [193,174,136],[157,189,209],[217,142,171],[174,206,165]
  ];
  const color=(rank,zone)=>palette[((rank-1)*3+zone-1)%palette.length];
  function name(rank){
    let s='';
    for(let n=rank;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;
    return s;
  }

  const depthCache=new WeakMap();
  function render(plan,mode,selected,active){
    const {w,h,labels,rank,room,coreMask,zones,lines}=plan;
    if(!depthCache.has(plan)){
      const water=Uint8Array.from(labels,id=>+!id);
      depthCache.set(plan,MapLab.core.distance(water,w,h));
    }
    const sea=depthCache.get(plan),skeleton=mode==='spine';
    const canvas=typeof document==='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d'),img=ctx.createImageData(w,h),a=img.data;
    const base=[56,107,127],core=[87,178,159],edge=[176,223,218],cut=[26,53,66];
    const branch=[154,219,242],axis=[255,210,115];
    for(let y=h-1,p=0;y>=0;y--)for(let x=0;x<w;x++){
      const i=y*w+x,k=labels[i],zone=zones[i];
      if(!k){
        const light=sea[i]<2 ? 1 : sea[i]<5 ? .72 : sea[i]<10 ? .4 : sea[i]<18 ? .22 : 0;
        a[p++]=16+11*light;a[p++]=42+45*light;a[p++]=66+50*light;a[p++]=255;
        continue;
      }
      const focus=k===selected,inside=focus&&active===zone;
      const shore=!x||x===w-1||!y||y===h-1||!labels[i-1]||!labels[i+1]||!labels[i-w]||!labels[i+w];
      const border=!shore&&(zones[i-1]!==zone||zones[i-w]!==zone);
      const level=Math.min(1,room[i]/12);
      let rgb,light=1;
      if(skeleton){
        const path=lines[i],main=path===2||path===3&&endpoint(plan,k,i);
        rgb=main?axis:path?branch:shore?edge:coreMask[i]?core:base;
        light=(focus?1:.72)*(lines[i]||shore?1:.8+.2*level);
      }else{
        rgb=border?cut:color(rank[k],zone);
        light=(focus ? (active&&!inside ? .78 : 1) : .63)*(.87+.13*level);
        if(shore&&focus)light=1.23;
      }
      for(let c=0;c<3;c++)a[p++]=rgb[c]*light;
      a[p++]=255;
    }
    ctx.putImageData(img,0,0);
    return canvas;
  }

  function endpoint(plan,k,i){
    const a=plan.axes.get(k);
    return a&&(i===a.from||i===a.to);
  }

  // 主軸只有一格寬。縮小時若直接取最近像素會成為斷線，因此在螢幕解析度上再畫一次。
  const scaled=new WeakMap();
  function thinLines(ctx,x,y,s,plan,selected){
    const {w,h,lines,labels}=plan;
    const width=Math.ceil(w*s),height=Math.ceil(h*s);
    let frame=scaled.get(plan);
    if(!frame||frame.width!==width||frame.height!==height||frame.selected!==selected){
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const brush=canvas.getContext('2d'),pixels=brush.createImageData(width,height),a=pixels.data;
      for(let i=0;i<lines.length;i++)if(lines[i]){
        const k=labels[i],axis=lines[i]===2||lines[i]===3&&endpoint(plan,k,i);
        const u=Math.floor((i%w+.5)*width/w),v=Math.floor((h-.5-Math.floor(i/w))*height/h);
        const p=4*(v*width+u);
        if(!axis&&a[p]===255)continue;
        a[p]=axis?255:154;a[p+1]=axis?210:219;a[p+2]=axis?115:242;
        a[p+3]=(k===selected?255:155)*(axis?1:.7);
      }
      brush.putImageData(pixels,0,0);
      frame={canvas,width,height,selected};
      scaled.set(plan,frame);
    }
    ctx.drawImage(frame.canvas,x,y,w*s,h*s);
  }

  // 標籤用畫面像素繪製。避開彼此重疊的位置，縮放時才顯示離島上的小區。
  function draw(ctx,x,y,s,plan,mode,selected,active){
    const {w,h,order}=plan;
    const X=i=>x+(i%w+.5)*s,Y=i=>y+(h-.5-Math.floor(i/w))*s;
    ctx.save();ctx.beginPath();ctx.rect(x,y,w*s,h*s);ctx.clip();
    if(mode==='spine'){
      const a=plan.get(selected);
      if(s<1)thinLines(ctx,x,y,s,plan,selected);
      const marker=(i,shape,fill,r)=>{
        const u=X(i),v=Y(i);
        ctx.fillStyle=fill;ctx.strokeStyle='#102638';ctx.lineWidth=1.7;
        ctx.beginPath();
        if(shape==='diamond'){
          ctx.moveTo(u,v-r);ctx.lineTo(u+r,v);ctx.lineTo(u,v+r);ctx.lineTo(u-r,v);ctx.closePath();
        }else if(shape==='tip'){
          ctx.moveTo(u,v-r);ctx.lineTo(u+r,v+r*.7);ctx.lineTo(u-r,v+r*.7);ctx.closePath();
        }else ctx.arc(u,v,r,0,Math.PI*2);
        ctx.fill();ctx.stroke();
      };
      for(const i of a.axis?.tips||[])marker(i,'tip','#81dcff',4);
      for(const c of a.necks)marker(c.center,'diamond','#ff917f',6);
      for(const c of a.cores)if(c.area)marker(c.center,'core','#93ffce',5);
    }else{
      const placed=[];
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 12px "Segoe UI",sans-serif';
      function label(m,z){
        const r=m.regions[z-1],text=name(m.rank)+z;
        let u=X(r.center),v=Y(r.center);
        const width=Math.ceil(ctx.measureText(text).width/2)+6;
        const focus=m.label===selected,chosen=focus&&z===active;
        if(!chosen&&r.size*s*s<(focus?220:1500)){
          if(focus&&m.count===1){
            ctx.strokeStyle='#fff';ctx.lineWidth=1.4;
            ctx.beginPath();ctx.arc(u,v,8,0,Math.PI*2);ctx.stroke();
          }
          return;
        }
        u=Math.max(x+width+1,Math.min(x+w*s-width-1,u));
        v=Math.max(y+11,Math.min(y+h*s-11,v));
        if(placed.some(p=>Math.abs(p.u-u)<width+p.width+3&&Math.abs(p.v-v)<23))return;
        placed.push({u,v,width});
        ctx.fillStyle=chosen?'#f8fbff':'#0c1a2bed';
        ctx.strokeStyle=chosen?'#122436':focus?'#e0ffffcc':'#e0ffff66';ctx.lineWidth=1.25;
        ctx.beginPath();ctx.roundRect(u-width,v-10,width*2,20,6);ctx.fill();ctx.stroke();
        ctx.fillStyle=chosen?'#0d2433':'#fff';ctx.fillText(text,u,v+.7);
      }
      function mass(k){
        const m=plan.get(k);
        if(k===selected&&active)label(m,active);
        for(let z=1;z<=m.count;z++)if(k!==selected||z!==active)label(m,z);
      }
      mass(selected);
      for(let j=0;j<Math.min(80,order.length);j++){
        const k=order[j];
        if(plan.sizes[k]*s*s<1500)break;
        if(k!==selected)mass(k);
      }
    }
    ctx.restore();
  }
  return {render,draw,color,name};
})();
