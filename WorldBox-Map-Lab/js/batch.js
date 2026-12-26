'use strict';
(()=>{
  // One world at a time. Retain three small raster previews and a replay
  // snapshot, never six copies of the three full drainage solutions.
  const background=typeof document==='undefined';
  function candidate(settings){
    const {generate,view}=MapLab,r=generate.run(settings),v=r.pick,{w,h}=r.b;
    const scale=Math.min(1,720/w,480/h),images={};
    const thumb=background?new OffscreenCanvas(1,1):document.createElement('canvas');
    thumb.width=Math.round(w*scale);thumb.height=Math.round(h*scale);
    const ctx=thumb.getContext('2d',{willReadFrequently:true});
    for(const key of v.climate?['terrain','relief','biomes']:['terrain','relief']){
      const layer=view.render(r,v,key);
      ctx.drawImage(layer,0,0,thumb.width,thumb.height);
      images[key]=ctx.getImageData(0,0,thumb.width,thumb.height);
      layer.width=0;
    }
    const scores=v.analysis?.scores||[];
    return {snapshot:generate.snapshot(r,v),images,total:v.score,land:scores[1],water:scores[2],nature:scores[4],
      ratio:Math.round(v.ratio*1000)/10,count:v.t.counts[1],islands:v.t.islands,reasons:v.reasons};
  }
  if(background){
    self.MapLab={archive:{}};
    importScripts('world.js','palette.js','core.js','coast.js','relief.js','hydro.js','routes.js',
      'climate.js','biomes.js','ecology.js','styles.js','strategy.js','littoral.js','ridges.js',
      'drainage.js','morphology.js','landforms.js','atlas.js','insular.js','coast-budget.js',
      'straits.js','archipelago.js','geography.js','probes.js','adjust.js','terrain.js','height-landform.js','elevation.js','spine.js','landmasses.js','divisions.js','contour.js','contour-ranges.js','contour-relief.js','contour-flow.js','contour-survey.js','height-plan.js','height-relief.js','generate.js','view.js');
    self.onmessage=({data})=>{
      try{
        const item=candidate(data);
        self.postMessage(item,Object.values(item.images).map(image=>image.data.buffer));
      }catch(e){self.postMessage({error:e.message});}
    };
    return;
  }
  const script=document.currentScript.src;
  MapLab.batch=({current,dirty,accept,job,notify,dice})=>{
    const $=id=>document.getElementById(id);
    const dialog=$('batch'),grid=$('batchGrid'),size=$('batchCount'),sort=$('batchSort'),layer=$('batchLayer');
    const start=$('generateBatch'),stop=$('stopBatch');
    let items=[],worker,timer,active=-1,zoom=-1,base,started;
    const message=t=>{$('batchStatus').textContent=t;};
    const kept=()=>items.filter(item=>item?.keep).length;
    function controls(){
      const running=active>=0;
      start.hidden=running;stop.hidden=!running;
      size.disabled=running;
      for(const option of size.options)option.disabled=+option.value<kept();
      start.disabled=kept()>=+size.value;
      start.textContent=kept()?'重抽未保留':items.length?'重新生成':'開始生成';
      $('clearBatch').hidden=running||!items.length;
    }
    function cancel(){
      if(worker){
        worker.onmessage=worker.onerror=worker.onmessageerror=null;
        worker.terminate();worker=null;
      }
      clearTimeout(timer);
      active=-1;controls();
    }
    function choose(item){
      cancel();dialog.close();
      job('正在重建候選世界…',()=>{
        const {result,selected}=MapLab.generate.restore(item.snapshot);
        accept(result,selected);
        notify('已選用「'+result.c.seed+'」，可繼續比較三種方案');
      });
    }
    function render(){
      controls();
      const key=sort.value;
      const order=items.map((item,index)=>({item,index}));
      if(key!=='index')order.sort((a,b)=>{
        const value=i=>!i?.snapshot?-3:i.reasons.length?-2:i[key]??-1;
        return value(b.item)-value(a.item);
      });
      grid.replaceChildren();
      for(const {item,index} of order){
        if(!item?.snapshot){
          const card=document.createElement('article');
          card.className='waiting'+(item?' problem':index===active?' current':'');
          card.textContent=item?.error||('第 '+(index+1)+' 張 · '+(index===active?'生成中…':active<0?'未生成':'等待中'));
          grid.append(card);continue;
        }
        const card=$('candidateCard').content.firstElementChild.cloneNode(true);
        const el=selector=>card.querySelector(selector);
        const {settings,variant}=item.snapshot,seed=settings.seed;
        card.dataset.index=index;
        card.classList.toggle('zoomed',zoom===index);
        card.classList.toggle('kept',!!item.keep);
        el('h3').textContent=(index+1)+'　'+seed;
        const star=el('.keep');
        star.setAttribute('aria-pressed',!!item.keep);
        star.textContent=item.keep?'★ 已保留':'☆ 保留';
        star.onclick=()=>{item.keep=!item.keep;render();};
        const canvas=el('canvas'),img=item.images[layer.value]||item.images.terrain;
        canvas.width=img.width;canvas.height=img.height;
        canvas.getContext('2d').putImageData(img,0,0);
        el('.enlarge').setAttribute('aria-label',(zoom===index?'縮小':'放大')+seed);
        el('.enlarge').onclick=()=>{zoom=zoom===index?-1:index;render();};
        const summary=el('.summary');
        summary.textContent='陸地 '+item.ratio+'% · 大陸 '+item.count+' 塊 · 次要島嶼 '+item.islands+' 座';
        const detail=document.createElement('div');
        detail.textContent=item.reasons.join('。')||('陸路 '+(item.land??'—')+'　水路 '+(item.water??'—')+'　自然 '+(item.nature??'—'));
        detail.classList.toggle('problem',!!item.reasons.length);
        summary.append(detail);
        el('.rating').textContent=MapLab.generate.names[variant]+' · '+(item.reasons.length?'未達條件':item.total==null?'未評分':item.total.toFixed(1)+' 分');
        el('.choose').onclick=()=>choose(item);
        grid.append(card);
      }
    }
    function finish(){
      const done=items.filter(i=>i?.snapshot).length;
      const errors=items.filter(i=>i?.error).length;
      cancel();render();
      message('已完成 '+done+' / '+items.length+' 張'+(errors?'，失敗 '+errors+' 張':'')+' · '+((performance.now()-started)/1000).toFixed(1)+' 秒');
    }
    function next(first=false){
      active=items.indexOf(null);
      if(active<0){finish();return;}
      message('生成第 '+(active+1)+' / '+items.length+' 張，已完成的地圖可直接選用。');
      render();
      let seed;
      do{seed='島嶼 '+dice();}while(seed===current().c.seed||items.some(i=>i?.snapshot?.settings.seed===seed));
      const settings={...base,seed};
      function receive(item){
        items[active]=item;
        next();
      }
      // Classic file:// pages cannot import local worker scripts in Chrome.
      // 離線生成會占用主執行緒。第一張之前留時間顯示停止按鈕並接收點擊，
      // 後續每張之間也讓瀏覽器處理停止或選用候選圖的操作。
      function local(){
        timer=setTimeout(()=>{
          let item;
          try{item=candidate(settings);}catch(e){item={error:e.message};}
          receive(item);
        },first?400:160);
      }
      if(worker){
        // A worker still loading its scripts can report an error after
        // cancellation. A stale event must never advance the new batch.
        const task=worker;
        task.onmessage=e=>{if(worker===task)receive(e.data);};
        task.onerror=task.onmessageerror=e=>{
          e.preventDefault();
          if(worker!==task)return;
          task.terminate();worker=null;local();
        };
        task.postMessage(settings);
      }else local();
    }
    start.onclick=()=>{
      const overflow=items.slice(+size.value).filter(item=>item?.keep);
      items=Array.from({length:+size.value},(_,i)=>items[i]?.keep?items[i]:overflow.shift()||null);
      zoom=-1;started=performance.now();
      if(location.protocol!=='file:'&&window.Worker&&window.OffscreenCanvas){
        try{worker=new Worker(script);}catch{worker=null;}
      }
      next(true);
    };
    stop.onclick=()=>{cancel();render();message('已停止，已完成的候選圖仍可選用。');};
    $('clearBatch').onclick=()=>{items=[];zoom=-1;render();message('選擇張數後開始生成。');};
    $('closeBatch').onclick=()=>dialog.close();
    dialog.onclose=()=>{cancel();grid.replaceChildren();};
    layer.onchange=sort.onchange=render;
    size.onchange=controls;
    $('openBatch').onclick=()=>{
      if(dirty()){notify('請先套用設定，再用相同條件生成一批世界');return;}
      const {seed,adjust,workshop,...settings}=current().c;
      // A change of seed starts a fresh world without a hand-placed island
      // or the previous world's bridge alignment.
      if(adjust&&(adjust.shelfSeed||adjust.riverSeed))
        settings.adjust={...adjust,bridgeLine:0,islands:[]};
      if(JSON.stringify(base)!==JSON.stringify(settings))items=[];
      base=settings;zoom=-1;
      layer.options[2].disabled=!base.environment;
      if(!base.environment)layer.value='terrain';
      $('batchInfo').textContent=base.width+' × '+base.height+' 區塊 · 相同參數，不同種子。點圖放大，保留喜歡的世界再重抽。'+
        (adjust?.islands.length||workshop?'選用新世界後會清除目前新增的島嶼與地圖調整。':'');
      message('每張顯示推薦方案，未達條件的地圖仍可查看。');
      render();dialog.showModal();
    };
  };
})();
