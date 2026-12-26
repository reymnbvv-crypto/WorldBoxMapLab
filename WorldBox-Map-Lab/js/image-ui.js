'use strict';
MapLab.imageUI=({job,accept,notify,size})=>{
  const {image,imageRecipe,core,terrain,generate}=MapLab;
  const $=id=>document.getElementById(id);
  const dialog=$('imageDialog'),form=$('imageSettings'),canvas=$('imageCanvas'),stage=$('imageStage');
  const apply=$('applyImage'),mode=$('imageMode'),target=$('imageTarget'),fit=$('imageFit');
  const holes=$('imageHoles'),zoom=$('imageZoom'),color=$('imageColor');
  const previews=dialog.querySelectorAll('[data-preview]');
  const mask=document.createElement('canvas');
  const depthKey=$('imageDepthKey');
  const seaColors=generate.codes.slice(0,3).map((code,i)=>{
    const {label,color}=MapLab.palette.info(code);
    const item=document.createElement('span'),swatch=document.createElement('i');
    swatch.style.backgroundColor=color;
    item.title=['超過 2,000 公尺','超過 200 至 2,000 公尺','0 至 200 公尺'][i];
    item.append(swatch,label);depthKey.prepend(item);
    return color.slice(1).match(/../g).map(x=>parseInt(x,16));
  });
  const request=document.createElement('p'),resume=document.createElement('div');
  request.setAttribute('role','status');
  $('imageStart').prepend(request);
  resume.innerHTML='<div class="row"><h3>微調原圖</h3><button type="button" id="restoreImport" class="link">還原匯入設定</button></div>'+
    '<p class="muted">關閉可取消。按「生成地圖」會建立新世界，取代目前的地形與後續調整。</p><div class="imageDivider"></div>';
  form.prepend(resume);
  const num=id=>Number($(id).value);
  const fmt=n=>n.toLocaleString('en-US');
  const hex=rgb=>'#'+Array.from(rgb,v=>v.toString(16).padStart(2,'0')).join('');
  let file,pixels,engine,grid,params,preview,picking,drag,dx=0,dy=0,lastZoom=100,revision=0,timer;
  // committed 只保留最近一次確認的壓縮圖片。未套用的草稿由對話框獨立管理。
  let committed,pending;
  let seaBasis,seaPreview,seaTimer;
  const sea=MapLab.oceanUI($('importOcean'),'importSea',()=>{
    clearTimeout(seaTimer);
    seaPreview=null;
    if(!file)return;
    picking=null;preview='ocean';ready();
    if(!grid||!sea.valid())return draw();
    // 拖動滑桿只重算水深，不重新辨識原圖。
    canvas.setAttribute('aria-busy','true');
    seaTimer=setTimeout(draw,85);
  });
  const heights=MapLab.heightUI.importer({source:()=>file,pixels:()=>pixels,setRegion,message,
    rescan:()=>{picking=null;preview='evidence';schedule();},
    pick:i=>{
      picking=picking?.band===i?null:{band:i};
      message();ready();draw();
    },
    highlight:()=>{picking=null;preview='evidence';ready();draw();}
  });
  function message(text=''){
    $('imageError').textContent=text;
    $('imageError').hidden=!text;
  }
  function status(text,warn=false){
    $('imageStatus').textContent=text;
    $('imageStatus').classList.toggle('warn',warn);
  }
  function ready(){
    apply.disabled=!grid||!!picking||heights.blocked||!sea.valid();
  }
  function invalidate(){
    clearTimeout(timer);
    clearTimeout(seaTimer);
    seaBasis=seaPreview=null;
    canvas.removeAttribute('aria-busy');
    revision++;
    grid=null;ready();message();
  }
  function clear(){
    invalidate();
    engine?.close();engine=null;
    file?.bitmap.close();file=pixels=params=drag=picking=null;
    $('uncropImage').hidden=true;
    canvas.width=mask.width=0;
    $('imageSize').textContent='';
    $('imageWork').hidden=$('imageFooter').hidden=$('changeImage').hidden=true;
    $('imageStart').hidden=false;
    dialog.classList.remove('editing','dragging');
  }
  function open(recipe){
    if(!dialog.open){
      clear();
      pending=recipe;
      request.hidden=resume.hidden=!pending;
      request.textContent=pending?'已保留匯入設定。請重新選取 '+pending.source.w+' × '+pending.source.h+' 像素的原始圖片，以便重新取色或調整取景。':'';
      dialog.showModal();
    }
  }
  function reopen(recipe){
    if(dialog.open||!recipe)return;
    open(recipe);
    if(imageRecipe.same(committed?.source,recipe.source))return load([committed.blob]);
  }
  function center(){
    dx=dy=0;zoom.value=lastZoom=100;
  }
  // 應用圖例與裁切時從完整原圖重取像素。重複框選不會累積裁切或縮放誤差。
  function setRegion(selection){
    const raw=file.pixels;
    let next=raw;
    if(selection){
      const {map:{x,y,w,h},areas}=selection;
      next=new ImageData(w,h);
      const holes=Object.values(areas).map(k=>({left:Math.max(0,k.x-x),right:Math.min(w,k.x+k.w-x),
        top:k.y-y,bottom:k.y+k.h-y}));
      for(let j=0;j<h;j++){
        const a=((j+y)*raw.width+x)*4;
        next.data.set(raw.data.subarray(a,a+4*w),j*w*4);
        for(const {left,right,top,bottom} of holes)if(left<right&&j>=top&&j<bottom)
          next.data.fill(0,(j*w+left)*4,(j*w+right)*4);
      }
    }
    engine?.close();
    pixels=next;file.selection=selection;
    picking=null;
    $('mainColors').hidden=true;
    engine=image.engine(pixels);
    $('imageSize').textContent=pixels.width+' × '+pixels.height+' px';
    $('uncropImage').hidden=!selection;
    center();
  }
  $('uncropImage').onclick=()=>{
    if($('imageBuild').value==='bands')heights.restoreImage();
    else{setRegion(null);schedule();}
  };
  function defaults(){
    if(file.selection)setRegion(null);
    form.reset();
    sea.populate();$('importSeaAdvanced').open=false;
    buildMode(true);
    const {width,height}=size();
    $('imageWidth').value=width;
    $('imageHeight').value=height;
    const suggestion=image.suggest(pixels);
    mode.value=suggestion.mode;
    target.value=suggestion.target;
    if(suggestion.color)color.value=hex(suggestion.color);
    form.scrollTop=0;
    center();
    picking=null;preview='overlay';
    schedule();
  }
  // 記錄匯入時的輸入值，而非縮放後的視窗大小、推算的像素面積或生成後重校的高度。
  const fieldsToSave=['width','height','fit','pad','mode','target','color','threshold','tolerance',
    'denoise','gap','holes','area','islands'];
  const formField=key=>$('image'+key[0].toUpperCase()+key.slice(1));
  function recipe(){
    const options={version:1,source:file.source,build:$('imageBuild').value,lock:$('imageLock').checked,
      zoom:+zoom.value,dx,dy,preview,selection:file.selection,graySea:num('graySea'),
      unknown:$('unknownChoice').value,drafts:heights.snapshot(),ocean:sea.read()};
    for(const k of fieldsToSave){
      const v=formField(k).value;
      options[k]=['width','height','threshold','tolerance','denoise','gap','area'].includes(k)?+v:v;
    }
    return options;
  }
  function restore(){
    if(!file||!pending)return;
    const r=pending;
    form.reset();
    // v0.15 的舊來源保留校準資料，沒有水深時沿用傳統距岸。
    sea.populate(r.ocean||{...MapLab.ocean.defaults(),mode:'faithful'});
    if(file.selection!==r.selection)setRegion(r.selection);
    $('imageBuild').value=r.build;
    buildMode(true,r.drafts);
    for(const k of fieldsToSave)formField(k).value=r[k];
    $('imageLock').checked=r.lock;
    $('graySea').value=r.graySea;
    $('unknownChoice').value=r.unknown;
    zoom.value=lastZoom=r.zoom;
    dx=r.dx;dy=r.dy;preview=r.preview;
    form.scrollTop=0;drag=picking=null;
    schedule();
  }
  $('restoreImport').onclick=restore;
  async function load(list){
    open();clear();
    const ticket=revision;
    if(list.length!==1){message('請一次選擇一張 PNG 或 JPEG 圖片。');return;}
    $('imageSize').textContent='讀取中…';
    try{
      const next=await image.decode(list[0]);
      if(ticket!==revision||!dialog.open){next.bitmap.close();return;}
      if(pending&&!imageRecipe.same(pending.source,next.source)){
        next.bitmap.close();
        throw Error('這張圖片與原始檔不符。請重新選取原檔，或關閉後從「匯入圖片」開啟另一張。');
      }
      file=next;
      setRegion(pending?.selection??null);
      $('imageWork').hidden=$('imageFooter').hidden=false;
      $('changeImage').hidden=!!pending;
      $('imageStart').hidden=true;
      dialog.classList.add('editing');
      if(pending){
        committed={blob:file.blob,source:file.source};
        restore();
      }else defaults();
    }catch(e){if(ticket===revision){clear();message(e.message);}}
  }

  function fields(){
    heights.sync();
    const alpha=mode.value==='alpha',sample=!alpha&&['land','sea'].includes(target.value);
    $('imageTargetField').hidden=$('imagePicks').hidden=alpha;
    $('imageColorField').hidden=$('imageToleranceField').hidden=!sample;
    $('imageThresholdField').hidden=sample;
    $('thresholdName').textContent=alpha?'透明度門檻':'亮度門檻';
    $('imageAreaField').hidden=holes.value!=='small';
    for(const id of ['imageThreshold','imageTolerance','imageArea']){
      const input=$(id);
      input.nextElementSibling.textContent=input.value+(id==='imageArea'?' 格':'');
    }
    $('imageZoomValue').textContent=zoom.value+'%';
    const note=[];
    if(holes.value==='all')note.push('填滿輪廓會一併填平湖泊。');
    if(num('imageGap'))note.push('修補可能封住窄海峽。');
    if(num('imageDenoise'))note.push('雜點清理可能移除小島。');
    if($('imageIslands').value==='preserve')note.push('盡量為縮小後消失的島嶼保留一格。');
    if($('imageIslands').value==='simplify')note.push('移除未貼邊的 1 至 3 格孤島。');
    if(!note.length)note.push(alpha?'透明背景為水，調高門檻可去除半透明邊緣。':'顏色相近時，點選海洋或陸地取色，再調整色彩容差。');
    $('imageAdvice').textContent=note.join('');
  }
  function settings(){
    const width=num('imageWidth'),height=num('imageHeight');
    core.checkSize(width,height);
    const w=64*width,h=64*height;
    const p=pixels;
    const frame=image.frame(p,w,h,fit.value,$('imagePad').value,+zoom.value/100,dx,dy);
    // Convert the hole limit in output cells back to source pixels. Detect
    // enclosed areas before cropping so clipping cannot open a closed outline.
    const area=p.width*p.height/(frame.width*frame.height);
    const cap=holes.value==='small'?Math.floor(num('imageArea')*area+1e-9):1;
    const options={mode:mode.value,target:target.value,threshold:num('imageThreshold'),
      color:color.value.slice(1).match(/../g).map(v=>parseInt(v,16)),tolerance:num('imageTolerance'),
      denoise:num('imageDenoise'),gap:num('imageGap'),holes:cap?holes.value:'keep',holeArea:cap||1};
    if(heights.enabled())options.altitude=heights.options();
    return {w,h,frame,options,policy:$('imageIslands').value};
  }

  function schedule(){
    if(!file)return;
    invalidate();
    fields();
    $('imageMetrics').textContent='';
    try{params=settings();}
    catch(e){
      params=null;
      $('imageResolution').textContent='設定無效';
      status('請調整設定',true);
      message(e.message);
      return;
    }
    const ticket=revision,{w,h}=params;
    $('imageResolution').textContent=w+' × '+h+' 格';
    status(heights.enabled()?'正在辨識高度…':'正在辨識海陸…');
    draw();
    timer=setTimeout(()=>engine.run(params,result=>{
      if(ticket!==revision||!dialog.open)return;
      if(result.error){message(result.error);status('請檢查圖片與設定',true);return;}
      grid=result.grid;
      const {land,added,removed,repaired,filled,cleaned}=grid;
      const total=land.reduce((s,v)=>s+v,0);
      $('imageMetrics').textContent='陸地 '+(100*total/land.length).toFixed(1)+'%';
      const changes=[];
      if(cleaned)changes.push('清理 '+fmt(cleaned)+' px');
      if(repaired)changes.push('補縫 '+fmt(repaired)+' px');
      if(filled)changes.push('填補 '+fmt(filled)+' px');
      if(added)changes.push('保留小島 +'+fmt(added)+' 格');
      if(removed)changes.push('簡化 −'+fmt(removed)+' 格');
      const report=grid.values?heights.report(grid,total):null;
      if(report?.blocked)status('請校正色票或選擇推估缺值',true);
      else if(!total||total===land.length)status((total?'全陸':'全海')+'，請確認辨識設定',true);
      else if(report)status('陸高覆蓋 '+(100*report.known/total).toFixed(1)+'% · 未辨識 '+fmt(report.unknown)+' 格',!!report.unknown);
      else if(mode.value==='line'&&holes.value==='all'&&!filled)status('未找到封閉區域，可嘗試修補缺口',true);
      else status(changes.join(' · ')||'已辨識 '+fmt(total)+' 格陸地');
      ready();draw();
    }),70);
  }

  // The comparison uses exactly the same grid as the export, aligned with the
  // transformed source. An eyedropper always samples the original RGBA bytes.
  function resize(){
    if(!params)return;
    const {w,h}=params,s=Math.min((stage.clientWidth-12)/w,(stage.clientHeight-12)/h);
    if(s<=0)return;
    canvas.style.width=w*s+'px';canvas.style.height=h*s+'px';
  }
  function worldSeed(land){
    let id=0;
    for(const bit of land)id=(Math.imul(id,31)+bit)>>>0;
    return '圖片世界 '+id.toString(36).toUpperCase();
  }
  function previewDepth(){
    if(seaPreview)return seaPreview;
    const {land,w,h}=grid;
    if(!seaBasis){
      // 使用取樣後的原始地形與同一套高度校準。尚未生成的山勢不在匯入時重算。
      let {surface}=terrain.resolve(terrain.pack({w,h,land}));
      if(heights.enabled())surface=MapLab.elevation.reference(MapLab.elevation.pack(grid,heights.read()),surface);
      const {depth,z,alt}=surface,quality=alt?.quality;
      let water=0,known=0;
      for(let i=0;i<land.length;i++)if(!land[i]){
        water++;
        if(quality?.[i])known++;
      }
      // 快取只留重抽水深用到的圖層，釋放校準時解碼的原始圖例和海拔。
      seaBasis={water,known,c:{width:w/64,height:h/64,seed:worldSeed(land)},
        v:{land,z,terrain:{depth,alt:quality&&{quality}}}};
    }
    const {water,known,c,v}=seaBasis,options=sea.read(),{mode}=options;
    const depth=MapLab.waterMap.field(c,v,options);
    const coverage=known?'原圖水深覆蓋 '+(100*known/water).toFixed(1)+'%。':'原圖未提供可用水深。';
    const note=!water?'目前全圖為陸地，沒有可預覽的水域。':
      mode==='legacy'?'依距岸格數推估全部水深。':
      mode==='faithful'?coverage+(known<water?'其餘依傳統距岸推估。':'') :
      mode==='auto'&&water===known?'水深全部取自原圖。可選「自然生成」重新塑造海底。':
      (mode==='natural'?'':coverage)+'水深為預估值，生成山勢後可能改變。';
    return seaPreview={depth,note};
  }
  function paintMask(layer,depth){
    const {w,h,land}=grid;
    mask.width=w;mask.height=h;
    const ctx=mask.getContext('2d'),pixels=ctx.createImageData(w,h);
    const a=pixels.data,showHeight=layer==='evidence'||layer==='quality';
    const colorAt=showHeight?MapLab.view.samples(params.options.altitude,grid,layer,heights.selected):null;
    const coast=layer==='quality'&&heights.coast(),inferred=[20,49,80];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(h-1-y)*w+x,j=4*(y*w+x);
      if(depth&&!land[i]){
        a.set(seaColors[MapLab.waterMap.type(depth[i])],j);
      }else if(showHeight){
        a.set(coast&&!land[i]&&!grid.unknown[i]?inferred:colorAt(i),j);
      }else if(layer==='confidence'){
        const t=grid.confidence[i]/100;
        a[j]=255-218*t;a[j+1]=165+19*t;a[j+2]=82+79*t;
      }else if(land[i]){
        a[j]=114;a[j+1]=222;a[j+2]=169;
      }else{
        a[j]=29;a[j+1]=82;a[j+2]=137;
      }
      a[j+3]=255;
    }
    ctx.putImageData(pixels,0,0);
  }
  function draw(){
    clearTimeout(seaTimer);
    canvas.removeAttribute('aria-busy');
    if(!params)return;
    const {w,h,frame:f}=params;
    const layer=picking||!grid||preview==='ocean'&&!sea.valid()?'source':preview;
    const ocean=layer==='ocean'?previewDepth():null;
    depthKey.hidden=!ocean;
    for(const btn of previews)btn.setAttribute('aria-pressed',btn.dataset.preview===layer);
    for(const key of ['Sea','Land'])$('pick'+key).setAttribute('aria-pressed',picking===key.toLowerCase());
    canvas.classList.toggle('picking',!!picking);
    $('imageHint').classList.toggle('picking',!!picking);
    $('imageHint').textContent=picking?.band!==undefined?'點原圖替'+(picking.band<0?'新色票':'第 '+(picking.band+1)+' 列')+'取色，按原按鈕可取消。':
      picking?'請點原圖中的'+(picking==='sea'?'海洋':'陸地')+'取色，再按一次取色鍵可取消。':
      layer==='quality'?'高度信度由橙至綠，桃紅為未知，深藍為留白或推估水深。'+(grid.ambiguous?.some(Boolean)?'紫色為難分色。':''):
      layer==='evidence'?(heights.selected?'反白顯示最接近第 '+heights.selected+' 色的範圍，點同一編號取消。':'原始灰階或校準色階。桃紅為未知，深藍為留白。'+(grid.ambiguous?.some(Boolean)?'紫色為難分色。':'')):
      layer==='confidence'?'青綠代表高可信度，橘色表示邊界不明或經過修補。':
      ocean?ocean.note:
      layer==='source'?'拖曳調整位置，格紋代表透明或留白區域。':
      '綠色為陸地，藍色為水域。可拖曳圖片調整位置。';
    resize();
    const scale=Math.max(1,Math.floor(1800/Math.max(w,h)));
    canvas.width=w*scale;canvas.height=h*scale;
    const ctx=canvas.getContext('2d');
    ctx.scale(scale,scale);
    if(layer==='source'||layer==='overlay')image.drawSource(ctx,file,f);
    if(layer!=='source'){
      paintMask(layer,ocean?.depth);
      ctx.imageSmoothingEnabled=false;
      if(layer==='overlay')ctx.globalAlpha=.68;
      ctx.drawImage(mask,0,0);
    }
  }
  function sample(e){
    const {frame:f,w,h}=params,{width,height,data}=pixels;
    const rect=canvas.getBoundingClientRect();
    const x=Math.floor(((e.clientX-rect.left)*w/rect.width-f.x)*width/f.width);
    const y=Math.floor(((e.clientY-rect.top)*h/rect.height-f.y)*height/f.height);
    const i=(y*width+x)*4;
    if(x<0||x>=width||y<0||y>=height||!data[i+3]){
      $('imageHint').textContent='這裡是留白或透明區域，請點選原圖中有顏色的位置。';
      return;
    }
    if(picking?.band!==undefined){
      heights.add(hex(data.subarray(i,i+3)),picking.band);
      return;
    }
    color.value=hex(data.subarray(i,i+3));
    target.value=picking;
    picking=null;
    schedule();
  }
  function move(x,y){
    const {w,h,frame:f}=params;
    const a=(w+f.width)/2,b=(h+f.height)/2;
    dx=core.clamp(x,(-a+Math.min(1,f.width))/w,(a-Math.min(1,f.width))/w);
    dy=core.clamp(y,(-b+Math.min(1,f.height))/h,(b-Math.min(1,f.height))/h);
    schedule();
  }
  canvas.onpointerdown=e=>{
    if(!params||!e.isPrimary||e.button!==0)return;
    if(picking){sample(e);return;}
    canvas.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx,dy};
  };
  canvas.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id||!params)return;
    const r=canvas.getBoundingClientRect();
    move(drag.dx+(e.clientX-drag.x)/r.width,drag.dy+(e.clientY-drag.y)/r.height);
  };
  canvas.onlostpointercapture=canvas.onpointercancel=()=>{drag=null;};
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!delta||!params)return;
    e.preventDefault();
    const step=e.shiftKey?10:1;
    move(dx+step*delta[0]/params.w,dy+step*delta[1]/params.h);
  };
  for(const btn of previews)btn.onclick=()=>{
    picking=null;preview=btn.dataset.preview;ready();draw();
  };
  for(const [id,key] of [['pickSea','sea'],['pickLand','land']])$(id).onclick=()=>{
    picking=picking===key?null:key;ready();draw();
  };
  new ResizeObserver(resize).observe(stage);
  $('openImage').onclick=()=>open();
  $('imageModeLink').onclick=()=>{
    mode.focus();
    // Embedded browsers may only allow focusing the native selector.
    try{mode.showPicker?.();}catch{}
  };
  $('closeImage').onclick=()=>dialog.close();
  dialog.onclose=()=>{if(!dialog.open){pending=null;clear();}};
  $('changeImage').onclick=$('chooseImage').onclick=()=>$('imageFile').click();
  $('imageFile').onchange=e=>{
    const list=[...e.target.files];e.target.value='';
    if(list.length)load(list);
  };
  function buildMode(clear=false,saved){
    const sculpt=$('imageBuild').value==='contour',gray=$('imageBuild').value==='gray';
    heights.reset(clear,saved);
    $('imageLock').checked=!sculpt;
    if(heights.enabled()){
      $('imageBuildNote').textContent=(gray?'灰階明暗決定高度。':'可分別設定陸地與水域的離散色塊或連續漸層。')+
        '在下方「高度模式」選擇忠實還原或約束生成，生成後仍可切換。';
      return;
    }
    $('imageBuildNote').textContent=sculpt?'依海陸輪廓生成山系、平原與河湖。生成後可單獨重算一塊陸地。':
      '依距岸遠近設定高度。生成後仍可改用「依輪廓生成」。';
  }
  form.onsubmit=e=>e.preventDefault();
  form.oninput=e=>{
    // 高度約束只影響成圖，不需重新辨識原圖或中斷取色。
    if(e.target.closest('#legendLibrary,#importOcean'))return;
    if(e.target.closest('.heightPlan')){heights.syncPlan();ready();return;}
    if(e.target===$('imageBuild')){
      buildMode();preview=heights.enabled()?'evidence':'overlay';
    }
    if(e.target===$('imageLock'))return;
    if(e.target===mode){
      const line=mode.value==='line';
      holes.value=line?'all':'keep';
      if(line)target.value='dark';
    }
    if([fit,$('imageWidth'),$('imageHeight')].includes(e.target))center();
    picking=null;schedule();
  };
  zoom.oninput=()=>{
    // Keep the source point at the map centre fixed, or the nearest edge
    // when the centre falls in padding. Zooming out cannot lose a panned image.
    if(params){
      const {w,h,frame:f}=params,delta=+zoom.value/lastZoom-1;
      dx+=core.clamp(dx,-f.width/(2*w),f.width/(2*w))*delta;
      dy+=core.clamp(dy,-f.height/(2*h),f.height/(2*h))*delta;
    }
    lastZoom=+zoom.value;
    schedule();
  };
  $('imageCenter').onclick=()=>{center();schedule();};
  $('resetImage').onclick=defaults;
  apply.onclick=()=>{
    if(!grid||picking||!sea.valid())return;
    const {w,h,land,confidence}=grid,locked=$('imageLock').checked,sculpt=$('imageBuild').value==='contour';
    if(heights.blocked)return;
    let elevation,limits,imageImport;
    try{
      imageImport=recipe();
      if(heights.enabled()){
        elevation=MapLab.elevation.pack(grid,heights.read());limits=heights.limits();
      }
    }catch(e){message(e.message);return;}
    const original={blob:file.blob,source:file.source};
    dialog.close();
    job(limits?'正在高度限制內生成山勢與水系…':elevation?'正在還原地形高度與水系…':'正在依照圖片輪廓生成世界…',()=>{
      const surface=terrain.pack({w,h,land,confidence,...(locked&&!elevation?{locked:land}:{})});
      // Derive a reproducible world seed without storing the filename or metadata.
      const seed=worldSeed(land);
      const base={...generate.defaults,seed,width:w/64,height:h/64,terrain:surface,divisions:[],imageImport,ocean:imageImport.ocean};
      if(elevation)Object.assign(base,{elevation,hydrology:{water:!locked,lakes:40}});
      const result=generate.run(elevation?MapLab.heightPlan.configure(base,limits):sculpt?MapLab.contour.start(base):base);
      accept(result);
      committed=original;
      if(limits)notify(result.pick.terrain.alt.movable.some(Boolean)?
        '已依高度約束生成，可在「重算」重抽所選陸塊的山勢':'沒有可重抽高度的陸格，請到「高度」查看誤差與起伏強度');
      else notify(elevation?'已還原高度，可在「重算」重抽河湖與生態':sculpt?'已依輪廓生成，可調整山川、環境或選取陸塊重算':'已建立圖片世界，可在「大陸分區」查看輪廓與分區');
    });
  };
  return {drop:load,reopen};
};
