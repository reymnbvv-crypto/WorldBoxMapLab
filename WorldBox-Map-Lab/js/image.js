'use strict';
// Keep the full-resolution classification independent of the viewport. Panning
// and changing the island policy never resample an earlier preview.
(()=>{
  function processor(pixels){
    let previous,source;
    return ({options,w,h,frame,policy})=>{
      const key=JSON.stringify(options);
      if(!source||previous!==key){
        source=null;
        const {width,height}=pixels;
        const reader=options?.altitude?MapLab.altimetry:MapLab.segment;
        source={...reader.read(pixels,options),width,height};
        previous=key;
      }
      const {filled,repaired,removed}=source;
      return {...MapLab.raster.grid(source,w,h,frame,policy),filled,repaired,cleaned:removed};
    };
  }

  // Static hosting can run the same two algorithms off the UI thread. A
  // double-clicked local file works without Worker support or a web server.
  if(typeof document==='undefined'){
    self.MapLab={};
    importScripts('segment.js','altimetry.js','raster.js');
    let process;
    self.onmessage=({data})=>{
      try{
        if(data.pixels)process=processor(data.pixels);
        const grid=process(data.params);
        const buffers=[grid.land.buffer,grid.confidence.buffer];
        if(grid.values)buffers.push(grid.values.buffer,grid.quality.buffer,grid.unknown.buffer);
        if(grid.ambiguous)buffers.push(grid.ambiguous.buffer);
        if(grid.positions)buffers.push(grid.positions.buffer);
        self.postMessage({grid},buffers);
      }catch(e){self.postMessage({error:e.message});}
    };
    return;
  }
  const script=document.currentScript.src;
  function engine(pixels){
    let worker,active,queued,first=true;
    const local=processor(pixels);
    function fallback(){
      worker?.terminate();
      worker=null;
      if(active)execute();
    }
    if(/^https?:$/.test(location.protocol)&&window.Worker){
      try{
        worker=new Worker(script);
        worker.onerror=e=>{e.preventDefault();fallback();};
        worker.onmessage=({data})=>done(data);
      }catch{fallback();}
    }
    function done(data){
      const item=active;
      active=queued;queued=null;
      if(active)execute();
      if(item)item.callback(data);
    }
    function execute(){
      if(worker){
        try{
          worker.postMessage({params:active.params,pixels:first?pixels:undefined});
          first=false;
        }catch{fallback();}
      }else{
        let result;
        try{result={grid:local(active.params)};}catch(e){result={error:e.message};}
        done(result);
      }
    }
    return {
      run(params,callback){
        const next={params,callback};
        if(active)queued=next;
        else{active=next;execute();}
      },
      close(){active=queued=null;worker?.terminate();}
    };
  }

  // Look at decoded dimensions before asking the browser to allocate an image.
  const invalid='無法讀取圖片，請選擇完整的 PNG 或 JPEG 檔案。';
  function check(width,height){
    if(!width||!height)throw Error(invalid);
    if(width>8192||height>8192||width*height>16777216)
      throw Error('圖片每邊最多 8,192 像素，總計最多 16,777,216 像素。請先裁切或縮小。');
  }
  function dimensions(bytes){
    const view=new DataView(bytes),n=bytes.byteLength;
    if(n>=33&&view.getUint32(0)===0x89504e47&&view.getUint32(4)===0x0d0a1a0a&&
        view.getUint32(8)===13&&view.getUint32(12)===0x49484452){
      check(view.getUint32(16),view.getUint32(20));return 'image/png';
    }
    if(n>=12&&view.getUint16(0)===0xffd8){
      for(let i=2;i+3<n;){
        if(view.getUint8(i++)!==255)break;
        while(i<n&&view.getUint8(i)===255)i++;
        if(i+2>=n)break;
        const marker=view.getUint8(i++);
        if(marker===0xda||marker===0xd9)break;
        if(marker===1||marker>=0xd0&&marker<=0xd7)continue;
        const length=view.getUint16(i);
        if(length<2||i+length>n)break;
        if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)&&length>=8){
          check(view.getUint16(i+5),view.getUint16(i+3));return 'image/jpeg';
        }
        i+=length;
      }
    }
    throw Error(invalid);
  }

  async function decode(file){
    if(!file||!file.size)throw Error(invalid);
    if(file.size>24*1024*1024)throw Error('圖片超出 24 MiB，請先壓縮或縮小。');
    const bytes=await file.arrayBuffer(),type=dimensions(bytes);
    // 複製壓縮內容，讓這次工作階段可返回匯入，不保留原始檔名或路徑。
    const blob=new Blob([bytes],{type});
    let bitmap;
    try{
      bitmap=await createImageBitmap(blob,{imageOrientation:'from-image'});
    }catch{throw Error(invalid);}
    const {width,height}=bitmap;
    const canvas=document.createElement('canvas');
    try{
      check(width,height);
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(bitmap,0,0);
      const pixels=ctx.getImageData(0,0,width,height);
      return {pixels,bitmap,blob,source:{w:width,h:height,size:blob.size,crc:MapLab.archive.crc32(new Uint8Array(bytes))}};
    }catch(e){bitmap.close();throw e;}
    finally{canvas.width=0;}
  }

  // A suggestion only. A landmass touching the frame is always valid.
  function suggest({data}){
    let alpha=0,blue=0,red=0,green=0,sky=0,total=0;
    const stride=4*Math.max(1,Math.floor(data.length/4/32768));
    for(let i=0;i<data.length;i+=stride){
      const r=data[i],g=data[i+1],b=data[i+2];
      total++;
      if(data[i+3]<128)alpha++;
      else if(b-r>38&&b-g>12){blue++;red+=r;green+=g;sky+=b;}
    }
    if(alpha>=total*.01)return {mode:'alpha',target:'dark'};
    if(blue>=total*.08)return {mode:'color',target:'sea',color:[red,green,sky].map(x=>Math.round(x/blue))};
    return {mode:'color',target:'dark'};
  }

  function frame(source,w,h,fit,pad,zoom,dx,dy){
    const {width:sw,height:sh}=source;
    const scale=(fit==='crop'?Math.max:Math.min)(w/sw,h/sh);
    const width=(fit==='stretch'?w:sw*scale)*zoom;
    const height=(fit==='stretch'?h:sh*scale)*zoom;
    return {x:(w-width)/2+w*dx,y:(h-height)/2+h*dy,width,height,pad};
  }
  // 匯入預覽和無圖例推估都以同一塊原圖為準，圖例框落在圖內的部分透明。
  function drawSource(ctx,{bitmap,selection},{x,y,width,height}){
    if(!selection){ctx.drawImage(bitmap,x,y,width,height);return;}
    const {map:r,areas}=selection;
    ctx.drawImage(bitmap,r.x,r.y,r.w,r.h,x,y,width,height);
    const sx=width/r.w,sy=height/r.h;
    for(const k of Object.values(areas))ctx.clearRect(x+(k.x-r.x)*sx,y+(k.y-r.y)*sy,k.w*sx,k.h*sy);
  }
  MapLab.image={decode,engine,frame,suggest,drawSource};
})();
