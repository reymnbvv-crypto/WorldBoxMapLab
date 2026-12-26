'use strict';
// 框選始終用完整原圖的像素座標。只有按下套用後才改動匯入預覽。
MapLab.legendPicker=({source,pixels,apply})=>{
  const $=id=>document.getElementById(id);
  const dialog=$('legendPicker'),canvas=$('legendCanvas'),stage=$('legendStage');
  const axis=$('legendAxis'),accept=$('applyLegend'),advice=$('legendAdvice');
  const tools=Array.from(dialog.querySelectorAll('[data-mark]'));
  const bounds=['X','Y','W','H'].map(k=>$('legend'+k));
  let full,rects,mode,drag,rows,estimate;
  const overlaps=({x,y,w,h},r)=>x<r.x+r.w&&x+w>r.x&&y<r.y+r.h&&y+h>r.y;
  function paint(){
    if(!dialog.open)return;
    const {bitmap}=source();
    const {w,h}=estimate?rects.map:full;
    const s=Math.min(stage.clientWidth/w,stage.clientHeight/h);
    if(s<=0)return;
    canvas.style.width=w*s+'px';canvas.style.height=h*s+'px';
    const size=Math.min(2400/Math.max(w,h),s*(window.devicePixelRatio||1));
    canvas.width=Math.max(1,Math.round(w*size));canvas.height=Math.max(1,Math.round(h*size));
    const ctx=canvas.getContext('2d');
    if(estimate){
      MapLab.image.drawSource(ctx,source(),{x:0,y:0,width:canvas.width,height:canvas.height});
      return;
    }
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const sx=canvas.width/w,sy=canvas.height/h;
    function outline(r,color){
      ctx.strokeStyle=color;ctx.lineWidth=2;
      ctx.strokeRect(r.x*sx+1,r.y*sy+1,Math.max(1,r.w*sx-2),Math.max(1,r.h*sy-2));
    }
    const {key,map}=rects;
    ctx.beginPath();ctx.rect(0,0,canvas.width,canvas.height);
    ctx.rect(map.x*sx,map.y*sy,map.w*sx,map.h*sy);
    ctx.fillStyle='#060d1abd';ctx.fill('evenodd');
    outline(map,'#6de2c1');
    if(key)outline(key,'#ffbc46');
  }
  new ResizeObserver(paint).observe(stage);
  function describe(){
    const map=rects.map,key=rects.key;
    $('cropSize').textContent='地圖 '+map.w+' × '+map.h+' px';
    $('cropToKey').disabled=!key;
    $('legendExclude').textContent=estimate?'只取主要顏色，保留目前取景。':
      key&&overlaps(key,map)?'地圖內的色帶框會留白。可裁切地圖，排除文字和圖例。':'只保留綠框內的地圖。';
    accept.textContent=estimate?'套用推估值':'套用圖例與範圍';
    for(const b of tools)b.setAttribute('aria-pressed',b.dataset.mark===mode);
    $('legendHelp').textContent=estimate?'依工坊標準色階推估用途和高度。顏色相近的主要色可能合併為一列。':
      mode==='key'?'在原圖拖曳橙框，只框色塊，避開數字。可輸入像素位置微調。':
      '拖曳綠框保留地圖。方向鍵平移，Shift 加方向鍵調整大小。';
  }
  function updateFields(){
    const r=rects[mode];
    ['x','y','w','h'].forEach((k,i)=>{
      bounds[i].max=(i%2?full.h:full.w)-(i<2?1:0);
      bounds[i].value=r?r[k]:'';
    });
  }
  function review(){
    const strip=$('legendSwatches'),list=$('legendList'),title=$('legendResult');
    strip.replaceChildren();list.replaceChildren();
    rows=null;accept.disabled=true;
    advice.classList.remove('warn');
    describe();paint();
    try{
      let colors,orientation;
      if(estimate){
        colors=MapLab.altimetry.suggest(pixels()).map(c=>c.color);
        orientation='主要顏色';
      }else{
        if(!rects.key){
          title.textContent='尚未選取色帶';
          advice.textContent='先框選橫向或縱向色帶，再裁切要保留的地圖。';
          return;
        }
        const scan=MapLab.legend.extract(source().pixels,{...rects.key,axis:axis.value});
        if(scan.gradient)throw Error('這段可能是連續漸層。此版本只支援離散色塊，請改框清楚分層的色帶。');
        colors=scan.colors;
        orientation=scan.axis==='x'?'橫向圖例':'縱向圖例';
      }
      rows=MapLab.legend.estimate(colors,{ordered:!estimate});
      title.textContent=orientation+' · '+rows.length+' 色';
      advice.textContent='高度與水深為推估值，未讀取數字。套用後請確認每列用途與刻度。';
      for(const {color,type,min,max} of rows){
        const swatch=document.createElement('i'),line=document.createElement('div');
        swatch.style.backgroundColor=color;strip.append(swatch);
        const label=document.createElement('span');
        label.textContent=type==='land'?'陸高':'水深';
        line.append(swatch.cloneNode(),label,min.toLocaleString('en-US')+'–'+max.toLocaleString('en-US')+' m');
        list.append(line);
      }
      accept.disabled=false;
    }catch(e){
      title.textContent='請調整選取範圍';
      advice.textContent=e.message;advice.classList.add('warn');
    }
  }
  function set(r){
    rects[mode]=r;updateFields();review();
  }
  for(const b of tools)b.onclick=()=>{
    mode=b.dataset.mark;updateFields();review();canvas.focus({preventScroll:true});
  };
  $('keepAll').onclick=()=>{mode='map';set({...full});};
  $('cropToKey').onclick=()=>{
    const {x,y,w,h}=rects.key;
    // 從最靠近色帶的邊裁掉整條圖例欄，結果仍可手動修正。
    const choices=[{x:x+w,y:0,w:full.w-x-w,h:full.h},{x:0,y:0,w:x,h:full.h},
      {x:0,y:y+h,w:full.w,h:full.h-y-h},{x:0,y:0,w:full.w,h:y}];
    const [r]=choices.sort((a,b)=>b.w*b.h-a.w*a.h);
    if(r.w*r.h){mode='map';set(r);}
  };
  axis.onchange=review;
  for(const input of bounds)input.oninput=()=>{
    const [x,y,w,h]=bounds.map(el=>el.valueAsNumber);
    if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<1||h<1||x+w>full.w||y+h>full.h){
      advice.textContent='請確認四個數值都是整數，且選取範圍在原圖內。';advice.classList.add('warn');
      accept.disabled=true;return;
    }
    rects[mode]={x,y,w,h};review();
  };
  const clamp=(n,max,min=0)=>Math.max(min,Math.min(max,n));
  function point(e){
    const r=canvas.getBoundingClientRect();
    return {x:clamp(Math.round((e.clientX-r.left)*full.w/r.width),full.w),
      y:clamp(Math.round((e.clientY-r.top)*full.h/r.height),full.h)};
  }
  canvas.onpointerdown=e=>{
    if(estimate||!e.isPrimary||e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    drag={...point(e),id:e.pointerId,prior:rects[mode]};
  };
  canvas.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const end=point(e);
    rects[mode]={x:Math.min(drag.x,end.x,full.w-1),y:Math.min(drag.y,end.y,full.h-1),
      w:Math.max(1,Math.abs(drag.x-end.x)),h:Math.max(1,Math.abs(drag.y-end.y))};
    updateFields();paint();
  };
  canvas.onpointerup=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    canvas.onpointermove(e);drag=null;review();
  };
  canvas.onlostpointercapture=canvas.onpointercancel=()=>{
    if(drag){const prior=drag.prior;drag=null;set(prior);}
  };
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(estimate||!delta||!rects[mode])return;
    e.preventDefault();
    const [dx,dy]=delta,{x,y,w,h}=rects[mode];
    set(e.shiftKey?{x,y,w:clamp(w+dx,full.w-x,1),h:clamp(h+dy,full.h-y,1)}:
      {x:clamp(x+dx,full.w-w),y:clamp(y+dy,full.h-h),w,h});
  };
  $('cancelLegend').onclick=$('closeLegend').onclick=()=>dialog.close();
  dialog.onclose=()=>{canvas.width=0;drag=null;};
  accept.onclick=()=>{
    if(!rows||drag)return;
    try{
      apply(rows,estimate?undefined:rects);
      dialog.close();
    }catch(e){advice.textContent=e.message;advice.classList.add('warn');}
  };
  return auto=>{
    const {pixels:{width,height},selection}=source();
    full={x:0,y:0,w:width,h:height};
    rects=selection?structuredClone(selection):{key:null,map:{...full}};
    estimate=auto;mode='key';axis.value='auto';
    $('legendTitle').textContent=auto?'從主要顏色推估圖例':'擷取圖例';
    for(const id of ['legendSteps','legendBounds','legendCrop'])$(id).hidden=auto;
    dialog.classList.toggle('estimating',auto);
    canvas.tabIndex=auto?-1:0;
    canvas.setAttribute('aria-label',auto?'用來推估的圖片範圍':'原圖。拖曳框選，方向鍵微調，Shift 加方向鍵調整大小。');
    dialog.showModal();updateFields();review();
  };
};
