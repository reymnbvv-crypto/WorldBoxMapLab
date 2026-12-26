'use strict';
// 框選始終用完整原圖的像素座標。只有按下套用後才改動匯入預覽。
MapLab.legendPicker=({source,pixels,read,apply})=>{
  const $=id=>document.getElementById(id);
  const dialog=$('legendPicker'),canvas=$('legendCanvas'),stage=$('legendStage');
  const axis=$('legendAxis'),accept=$('applyLegend'),advice=$('legendAdvice');
  const tools=Array.from(dialog.querySelectorAll('[data-mark]'));
  const bounds=['X','Y','W','H'].map(k=>$('legend'+k));
  const ramp=MapLab.rampUI,format=$('legendMode'),keepBox=$('keepOtherBands');
  const start=$('rampStart'),end=$('rampEnd');
  let full,rects,mode,drag,estimate,scan,next,custom,invalid;
  function keptArea(){
    if(!scan?.type||!keepBox.checked)return;
    const previous=source().selection?.areas;
    return previous?.[ramp.other(scan.type)]||previous?.all;
  }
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
    const kept=keptArea();
    if(kept)outline(kept,'#77a3db');
    if(key)outline(key,'#ffbc46');
  }
  new ResizeObserver(paint).observe(stage);
  function describe(){
    const map=rects.map,key=rects.key;
    $('cropSize').textContent='地圖 '+map.w+' × '+map.h+' px';
    $('cropToKey').disabled=!key;
    const kept=keptArea();
    $('legendExclude').textContent=estimate?'只取主要顏色，保留目前取景。':
      (key&&overlaps(key,map)||kept&&overlaps(kept,map))?'地圖內的色帶框會留白。可裁切地圖，排除文字和圖例。':'只保留綠框內的地圖。';
    accept.textContent=estimate?'套用推估值':'套用圖例與範圍';
    for(const b of tools)b.setAttribute('aria-pressed',b.dataset.mark===mode);
    $('legendHelp').textContent=estimate?'依工坊標準色階推估用途和高度。顏色相近的主要色可能合併為一列。':
      mode==='key'?'橙框請避開文字。漸層一次只框陸地或水域，套用後可再框另一組。':
      '拖曳綠框保留地圖。方向鍵平移，Shift 加方向鍵調整大小。';
  }
  function updateFields(){
    invalid=false;
    const r=rects[mode];
    ['x','y','w','h'].forEach((k,i)=>{
      bounds[i].max=(i%2?full.h:full.w)-(i<2?1:0);
      bounds[i].value=r?r[k]:'';
    });
  }
  function fail(e){
    accept.disabled=true;next=null;
    $('legendResult').textContent='請調整圖例';
    advice.textContent=e.message;advice.classList.add('warn');
  }
  function show(){
    const list=$('legendList'),strip=$('legendSwatches');
    list.replaceChildren();strip.replaceChildren();strip.style.background='';
    accept.disabled=true;next=null;
    if(invalid)return fail(Error('請填入四個整數，選取範圍須在原圖內。'));
    if(!scan)return;
    const {axis:dir,stops,type}=scan;
    const unit=$('altUnit').value;
    const symbol=unit==='m'?' m':'';
    advice.classList.remove('warn');
    const keep=!!type&&keepBox.checked;
    try{
      const rows=stops?ramp.calibrated(scan,start.valueAsNumber,end.valueAsNumber):scan.rows;
      next=ramp.compose(read(),rows,scan,keep);
      const heading=estimate?'主要顏色':(dir==='x'?'橫向':'縱向')+(stops?ramp.title(type)+'漸層':'圖例');
      $('legendResult').textContent=heading+' · '+rows.length+' 色';
      advice.textContent=stops?'沿色帶位置推估中間刻度。請對照原圖，套用後仍可逐列校準。':
        '高度與水深為推估值，未讀取數字。套用後請確認每列用途與刻度。';
      const number=n=>n.toLocaleString('en-US',{maximumFractionDigits:unit==='m'?2:6});
      if(stops)strip.style.background='linear-gradient(to right,'+stops.map(s=>s.color+' '+s.t*100+'%').join(',')+')';
      else ramp.strip(strip,rows,false);
      for(const r of rows){
        const swatch=document.createElement('i'),line=document.createElement('div');
        swatch.style.backgroundColor=r.color;swatch.title=r.color;
        const label=document.createElement('span');
        label.textContent=ramp.title(r.type);
        const row=next.rows.find(item=>item.color===r.color);
        line.append(swatch,label,number(row.min)+(stops?'':'–'+number(row.max))+symbol);
        list.append(line);
      }
      accept.disabled=false;
    }catch(e){fail(e);}
  }
  function review(){
    scan=null;show();
    advice.classList.remove('warn');
    $('rampRange').hidden=$('keepOther').hidden=true;
    try{
      if(invalid)return fail(Error('請填入四個整數，選取範圍須在原圖內。'));
      if(estimate){
        const colors=MapLab.altimetry.suggest(pixels()).map(c=>c.color);
        scan={rows:MapLab.legend.estimate(colors)};
      }else{
        if(!rects.key){
          $('legendResult').textContent='尚未選取色帶';
          advice.textContent='漸層請分別框選陸地與水域。可手動指定圖例類型，套用一組後再框另一組。';
          return;
        }
        scan=ramp.scan(source().pixels,{...rects.key,axis:axis.value},format.value);
        // 第二次框選純離散色帶時保留另一側的漸層，手選全圖離散才替換兩側。
        if(format.value==='auto'&&scan.rows){
          const kind=scan.rows[0].type;
          if(read().ramps?.[ramp.other(kind)]&&scan.rows.every(r=>r.type===kind))scan.type=kind;
        }
        const {type,stops,descending}=scan;
        if(type){
          $('keepOther').hidden=false;
          $('keepOther').querySelector('span').textContent='保留現有'+(type==='land'?'水域':'陸地')+'與忽略色';
        }
        if(stops){
          $('rampRange').hidden=false;
          const unit=$('altUnit').value;
          $('rampDirection').textContent=(scan.axis==='x'?'左 → 右':'上 → 下')+' · '+(unit==='m'?'公尺':'相對高度');
          start.min=end.min=type==='land'?-65535:0;
          if(custom!==type){
            const max=ramp.scale(ramp.top(type),unit);
            start.value=descending?max:0;
            end.value=descending?0:max;
          }
        }
      }
      show();
    }catch(e){fail(e);}
    finally{describe();paint();}
  }
  function changeRange(){
    custom=scan?.type;show();
  }
  start.oninput=end.oninput=changeRange;
  keepBox.oninput=()=>{show();describe();paint();};
  $('swapRamp').onclick=()=>{[start.value,end.value]=[end.value,start.value];changeRange();};
  format.onchange=()=>{custom=null;review();};
  function set(r){
    rects[mode]=r;updateFields();review();
  }
  for(const b of tools)b.onclick=()=>{
    mode=b.dataset.mark;updateFields();review();canvas.focus({preventScroll:true});
  };
  $('keepAll').onclick=()=>{mode='map';set({...full});};
  $('cropToKey').onclick=()=>{
    const {x,y,w,h}=rects.key,r=rects.map;
    // 從當前綠框裁去色帶，第二次框選不會把前一次裁掉的區域加回來。
    const choices=[{...r,x:x+w,w:r.x+r.w-x-w},{...r,w:x-r.x},
      {...r,y:y+h,h:r.y+r.h-y-h},{...r,h:y-r.y}];
    const [best]=choices.sort((a,b)=>b.w*b.h-a.w*a.h);
    mode='map';set(overlaps(rects.key,r)&&best.w*best.h>0?best:r);
  };
  axis.onchange=review;
  for(const input of bounds)input.oninput=()=>{
    const [x,y,w,h]=bounds.map(el=>el.valueAsNumber);
    if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<1||h<1||x+w>full.w||y+h>full.h){
      invalid=true;show();return;
    }
    invalid=false;rects[mode]={x,y,w,h};review();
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
    if(!next||drag||accept.disabled)return;
    try{
      let region;
      if(!estimate){
        const {key,map}=rects,which=scan.type||'all';
        const areas={[which]:key};
        const kept=keptArea();
        if(kept)areas[ramp.other(scan.type)]=kept;
        region={map,key,areas};
      }
      apply(next,region);
      dialog.close();
    }catch(e){advice.textContent=e.message;advice.classList.add('warn');}
  };
  return auto=>{
    const {pixels:{width,height},selection}=source();
    full={x:0,y:0,w:width,h:height};
    rects=selection?structuredClone(selection):{key:null,map:{...full}};
    estimate=auto;mode='key';custom=null;keepBox.checked=true;
    format.value=axis.value='auto';
    $('legendTitle').textContent=auto?'從主要顏色推估圖例':'擷取圖例';
    for(const id of ['legendSteps','legendBounds','legendCrop'])$(id).hidden=auto;
    dialog.classList.toggle('estimating',auto);
    canvas.tabIndex=auto?-1:0;
    canvas.setAttribute('aria-label',auto?'用來推估的圖片範圍':'原圖。拖曳框選，方向鍵微調，Shift 加方向鍵調整大小。');
    dialog.showModal();updateFields();review();
  };
};
