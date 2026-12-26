'use strict';
MapLab.studio=({show,job,modal,notify,changeLayer,locate,clearFocus,exportMap,redraw})=>{
  const $=id=>document.getElementById(id),{generate,core,view}=MapLab;
  const pct=v=>v==null?'不適用':(v*100).toFixed(1)+'%';
  const count=n=>n.toLocaleString('en-US');
  const steps=r=>r.unavailable?'不適用':(r.local?'局部 ':'')+
    (r.steps==null?r.invalid?'測點不符':r.diagonal?'僅對角':'中斷':r.steps+' 步');
  const info=r=>steps(r)+(r.steps==null?'':' · '+r.stretch.toFixed(2)+' 倍');
  const width=r=>!r.width?'—':(r.width===16?'≥':'')+r.width+' 格';
  let result,v,tab='geography',dirty=false;
  const forms=[$('settings'),$('geology')];
  const slider=(key,label,min=0,max=100,unit='%')=>'<label class="slider"><span>'+label+'<output></output></span>'+
    '<input type="range" name="'+key+'" min="'+min+'" max="'+max+'" data-unit="'+unit+'"></label>';
  const reroll=(name,key)=>'<div class="row reroll"><span></span><button type="button" class="link" data-reroll="'+key+'">重抽'+name+'</button>'+
    '<input type="hidden" name="'+key+'"></div>';
  $('landSlider').innerHTML=slider('land','目標陸地率',10,95);
  const {atlas}=MapLab;
  $('edgeChoices').innerHTML=atlas.sides.map((side,j)=>'<label>'+side+'側<select id="edge'+j+'">'+
    '<option value="free">自由形成</option><option value="sea">全海</option><option value="land">大陸接壤</option>'+
    '<option value="mixed">海陸混合</option></select></label>').join('');
  $('islandControls').innerHTML=slider('islands','近岸島群')+
    '<p class="muted">控制近岸小島及伴島，調至 0 可關閉。大型島嶼另行規劃。</p>';
  $('coastControls').innerHTML=slider('shape','大陸起伏')+slider('arms','半島與灣岸')+slider('detail','近岸細節')+reroll('岸線','coastSeed');
  $('bayControls').innerHTML=slider('depth','海灣深入程度')+slider('bridge','陸橋保留寬度',1,15,' 格')+slider('channel','海峽開挖寬度',1,15,' 格');
  $('hillControls').innerHTML=slider('relief','山脈高度')+slider('passes','每條主脊的鞍部',0,5,' 處')+reroll('山脈','ridgeSeed');
  $('rainControls').innerHTML=slider('density','可見支流密度')+slider('riverWidth','河道最大筆寬',1,5,' 格')+reroll('降雨','rainSeed');
  const fields=Object.fromEntries(forms.flatMap(form=>Array.from(form.elements).filter(f=>f.name).map(f=>[f.name,f])));
  const environment=MapLab.environmentUI({update,modal,notify,setView,current:()=>v,redraw});
  const geography=MapLab.styleUI({fields,environment,update,modal,tab:setTab,current:()=>result,rank:weights=>{
    const c={...result.c,style:{...result.c.style,weights}};
    result=generate.run(c,result);
    v=result.list.find(item=>item.id===v.id);
    display();
    notify('已更新推薦，保留選定方案');
  }});
  const dice=()=>crypto.getRandomValues(new Uint32Array(1))[0];
  const adjustments=MapLab.adjustUI({current:()=>result,selected:()=>v,accept,job,notify,setView,locate,redraw,dice});
  MapLab.batch({current:()=>result,dirty:()=>dirty,accept,job,notify,dice});
  const images=MapLab.imageUI({job,accept,notify,size:()=>result.c.terrain?result.c:
    {width:+fields.width.value,height:+fields.height.value}});
  $('returnImport').onclick=()=>images.reopen(result.c.imageImport);
  const divisions=MapLab.divisionUI({setView,locate,clearFocus,notify,job,
    onSelect:()=>contours.selected(),onResize:(m,n)=>contours.resize(m,n)});
  const contours=MapLab.contourUI({current:()=>result,divisions,environment,accept,job,notify,setView,locate,
    dice,redraw,setDirty:value=>{dirty=value;}});
  const work=MapLab.workshopUI({current:()=>result,selected:()=>v,accept,job,notify,setView,locate,redraw,dice,
    dirty:()=>dirty,modal,cancelTools:()=>{environment.cancel();adjustments.cancel();}});
  $('contourTabs').addEventListener('click',e=>{if(e.target.closest('[data-contour-tab]'))work.close();},true);
  function read(){
    const c={version:core.version};
    for(const [key,f] of Object.entries(fields))c[key]=f.type==='checkbox'?f.checked:typeof generate.defaults[key]==='number'?Number(f.value):f.value;
    const env=environment.read(),style=geography.read();
    if(style&&atlas.supports($('terrainVersion').value))c.edges=atlas.sides.map((_,i)=>$('edge'+i).value);
    else for(const k of Object.keys(atlas.defaults))delete c[k];
    if(style&&atlas.hasIslands($('terrainVersion').value))c.latitude=$('latitude').value;
    else for(const k of Object.keys(MapLab.insular.defaults))delete c[k];
    const input=env?{...c,version:style?$('terrainVersion').value:MapLab.biomes.version,environment:env,...(style?{style}:{})}:c;
    const old=result?.c;
    if(old?.workshop&&['seed','width','height','version'].every(k=>input[k]===old[k]))input.workshop=old.workshop;
    if(old?.adjust&&['seed','width','height','version'].every(k=>input[k]===old[k])){
      const crossing=['count','distribution','focus','bridge','bay','lock','depth','coastSeed','detail','shape','arms','land','boundary'];
      const keep=crossing.every(k=>input[k]===old[k])&&JSON.stringify(old.style)===JSON.stringify(input.style);
      input.adjust={...old.adjust,bridgeLine:keep?old.adjust.bridgeLine:0};
    }
    return input;
  }
  function update(){
    if(result?.c.contour||result?.c.elevation)return contours.changed();
    geography.sync();
    const active=!!geography.read()&&atlas.supports($('terrainVersion').value);
    fields.land.min=active?10:20;fields.land.max=active?95:70;
    $('boundaries').hidden=$('islandControls').hidden=!active;
    const regional=active&&atlas.hasIslands($('terrainVersion').value);
    $('islandPlan').hidden=$('latitudeField').hidden=!regional;
    for(const k of ['islandScale','islandRange','islandPlain'])fields[k].disabled=fields.islandCount.value==='0';
    $('seaLayoutField').hidden=!active||fields.bay.value!=='inner';
    $('edgeChoices').hidden=fields.boundary.value!=='custom';
    $('edgeNote').textContent=({auto:'依風格、種子與海陸比例決定哪些陸地延伸出圖。',ocean:'四邊保留海面，陸地不接觸邊界。',
      extend:'至少一塊主要大陸要沿邊界延伸一段。',custom:'「接壤」保留一段主要大陸，「混合」需同時有連續海面。各段至少占短邊約 9.5%。'})[fields.boundary.value]+
      (+fields.land.value>=80?' 高陸地率仍會預留河湖與指定航道，實際比例見評分。':'');
    for(const f of Object.values(fields)){
      if(f.type==='range')f.parentElement.querySelector('output').textContent=f.value+f.dataset.unit;
      if(f.type==='hidden')f.parentElement.firstChild.textContent='子種子 '+f.value;
    }
    const c=read(),n=c.width*c.height;
    if(regional)$('latitudeNote').textContent='本圖採用'+MapLab.climate.latitude(c).name+'，只影響溫度、群系、冰雪與植被。';
    const total=core.regions(c);
    for(const opt of fields.focus.options)opt.disabled=+opt.value>total;
    if(c.focus>total)fields.focus.value=c.focus=1;
    $('sizeHelp').textContent=c.width*64+' × '+c.height*64+' 格　·　'+count(n*4096)+' 格';
    fields.depth.disabled=c.bay==='none';
    dirty=!result||Object.keys(c).some(k=>typeof c[k]==='object'?JSON.stringify(result.c[k])!==JSON.stringify(c[k]):result.c[k]!==c[k]);
    if(result)adjustments.sync(dirty);
    if($('adjustScore'))$('adjustScore').disabled=dirty;
    $('submitMap').textContent=dirty?'套用並生成':'換種子生成';
    $('generatorExport').disabled=dirty||!!v?.reasons.length;
    $('saveConfig').disabled=dirty;
    const msg=dirty?'設定已變更，生成後才會套用。':v.reasons.join('。');
    $('warning').hidden=!msg;$('warning').textContent=msg;
  }
  function populate(c){
    $('terrainVersion').value=c.style?c.version:generate.defaults.version;
    environment.populate(c.environment);
    fields.land.min=10;fields.land.max=95;
    $('latitude').value=c.latitude??'auto';
    for(const [key,f] of Object.entries(fields)){
      const value=c[key]??atlas.defaults[key]??MapLab.insular.defaults[key];
      if(f.type==='checkbox')f.checked=value;else f.value=value;
    }
    (c.edges||atlas.defaults.edges).forEach((val,i)=>$('edge'+i).value=val);
    geography.populate(c.style);
    update();
  }
  function setTab(key){
    work.close();environment.cancel();adjustments.cancel();
    tab=key;
    for(const btn of document.querySelectorAll('[data-tab]')){
      const active=key===btn.dataset.tab;
      btn.setAttribute('aria-pressed',active);$(btn.dataset.tab).hidden=!active;
    }
    $('scrollArea').scrollTop=0;
    if(key==='adjustments')setView('terrain');
    else if(key==='traffic')setView(v.analysis?'regions':'routes');
    else if(key==='environment'&&v.climate)setView('biomes');
    else if(['routes','regions'].includes($('view').value)||$('ecoViews').contains($('view').selectedOptions[0]))setView(result.b.atlas?'terrain':'relief');
    redraw();
  }
  function setView(key){
    $('view').value=key;changeLayer(canvas());
  }
  function canvas(){
    const key=$('view').value,legend=$('legend');
    const inspector=work.view(key);
    if(inspector)return inspector;
    if(result.c.elevation)for(const b of document.querySelectorAll('[data-height-view]'))
      b.setAttribute('aria-pressed',b.dataset.heightView===key);
    if(result.divisions){
      divisions.sync(key);
      if(divisions.analysing(key)){
        legend.hidden=true;
        return divisions.canvas(key);
      }
      if(v.survey){
        const {rivers,lakes,mountains}=v.survey.summary;
        $('divisionKey').textContent='山地與山峰 '+count(mountains)+' 格　'+
          ((result.c.contour||result.c.hydrology).water||v.remodelStats?'河 '+count(rivers)+' 格　湖 '+count(lakes)+' 格':'河湖已關閉');
      }
    }
    legend.hidden=['relief','terrain'].includes(key);legend.innerHTML=view.legends[key];
    return view.render(result,v,key,contours.mask,contours.delta);
  }
  function xy(i){return '('+i%result.b.w+', '+Math.floor(i/result.b.w)+')';}
  function mark(i){
    return '<button class="link" data-focus="'+i+'">'+xy(i)+'</button>';
  }
  const line=(name,value)=>'<div class="row line"><span>'+name+'</span><b>'+value+'</b></div>';
  function rationale(){
    const {pick,c,list}=result;
    if(pick.reasons.length)return '本次三案都未達必要條件。可換種子或調整條件。';
    if(c.style){
      const lead='建議'+generate.names[pick.id]+'。';
      if(c.lock!=='free')return lead+'已優先保護指定的區域關係。';
      if(c.mode==='natural'&&pick.id==='natural')return '自然生成保留原貌，不採用交通修正。';
      const other=list.filter(m=>m!==pick&&!m.reasons.length&&!m.identical).sort((a,b)=>b.score-a.score)[0];
      if(!other)return lead+'僅此案符合必要條件。';
      if(pick.score===null)return '權重皆為 0，依原始順序列出合格方案。';
      const gains=pick.analysis.scores.map((x,i)=>x==null||other.analysis.scores[i]==null?0:x-other.analysis.scores[i]);
      const k=gains.indexOf(Math.max(...gains));
      return lead+'與'+generate.names[other.id]+'相比，'+(gains[k]>0?MapLab.styles.axes[k]+'高 '+gains[k]+' 分。':'分項相近。')+
        '綜合分數 '+pick.score.toFixed(1)+' ／ '+other.score.toFixed(1)+'。';
    }
    if(c.lock!=='free')return '已優先保護指定的區域關係。其他方案供對照。';
    if(c.mode==='natural')return '自然生成保留原貌，不採用交通修正。';
    if(c.bay==='none'&&c.mode==='balance'&&pick===list[0])return '未指定海灣，平衡模式優先保留原貌。';
    const [o,l,s]=list;
    let reason='綜合可達範圍、繞行、大陸數及改動量。';
    if(pick===s){
      reason=l.t.ship.steps==null?'海峽讓原先隔開的水域相通。':'海峽縮短水路 '+Math.max(0,l.t.ship.steps-s.t.ship.steps)+' 步。';
      if(s.t.road.steps==null)reason+='兩側平原會失去陸路。';
    }else if(s.t.road.steps==null&&pick.t.road.steps!=null){
      reason='開峽會切斷 A–B，最大可達陸地降至 '+pct(s.t.reach)+'。';
    }else if(pick===l&&o.t.road.steps==null)reason='恢復兩側平原間的陸路。';
    else if(pick===o)reason='原貌的全圖評分最高，無須額外開挖或填土。';
    return '建議'+generate.names[pick.id]+'。'+reason;
  }
  function traffic(){
    const {t,points,pre,cut}=v;
    const [a,b,n,s]=points;
    const losses=[];
    if(cut>=0)losses.push('按流量由大到小加入水格，陸路首斷於 '+mark(cut));
    else if(v.landBlock!=null)losses.push('陸橋路線受阻於 '+mark(v.landBlock));
    if(v.shipBlock!=null)losses.push('海峽直航受阻於 '+mark(v.shipBlock));
    if(t.road.invalid||t.ship.invalid)losses.push('測點落在不適用的地格，此點對無法比較。');
    const stable=result.b.stages?.traffic>=3;
    const note=t.ship.unavailable?'缺少兩個共用海面測點，水路測線不適用。':
      t.ship.invalid?'原測點已失效，無法判定這段航道是否中斷。':
      t.ship.local?'兩點位於同側或相距過近，僅供局部參考。':
      t.ship.relocated?'沿用三案共用的替代海面測點。':'';
    const omit=t.ship.unavailable||t.ship.local||t.ship.invalid;
    $('traffic').innerHTML=geography.report(v,result)+'<h2>全圖取捨</h2><p class="advice">'+rationale()+'</p>'+
      line('交會處'+(v.crossLand?'陸帶':'水道')+'橫截面',v.cross+' 格')+
      '<h3>陸路 A → B　'+mark(a)+' '+mark(b)+'</h3>'+
      line('開河前',pre?pre.steps+' 步':stable&&(!v.before[a]||!v.before[b])?'測點不符':'不通')+line('成圖最短路',info(t.road))+line('可通行方形寬度',width(t.road))+
      line('最大可達陸地',pct(t.reach))+line('兩端可達格數',t.banks.map(count).join(' / '))+
      '<h3>水路 C → D　'+(t.ship.unavailable?'不適用':mark(n)+' '+mark(s))+'</h3>'+
      (stable&&note?'<p class="muted">'+note+(omit?'此測線不計入水路評分。':'')+'</p>':'')+
      line('成圖最短路',info(t.ship))+line('可通行方形寬度',width(t.ship))+line('通外海水域',pct(t.open))+
      (t.edges?line('圖內獨立外海',t.oceanCount+' 處'):'')+
      line('候選岸格 / 16 步覆蓋',count(t.port.count)+' / '+pct(t.port.coverage))+
      (losses.length?'<p class="loss">'+losses.join('<br>')+'</p>':'')+
      '<h3>大陸與河網</h3>'+line('5% / 10% / 15% 門檻',t.counts.join(' / ')+' 塊')+line('次要島嶼',t.islands+' 座')+
      line('河湖前陸地率',pct(t.landTotal/v.types.length))+line('成圖 / 目標',pct(v.ratio)+' / '+result.c.land+'%')+
      (t.edges?line('外海離島 / 最大面積',t.offshore+' 座 / '+count(t.offshoreMax)+' 格')+
        line('島群生成新增',t.placed+' 座')+line('小陸塊土壤',count(t.islandSoil)+' 格')+
        line('湖面填高門檻',v.lakeDepth+'／萬'):'')+
      line('與原貌相異',count(v.edits)+' 格')+line('成河流量門檻',isFinite(v.threshold)?Math.round(v.threshold):'關閉')+
      line('陸橋保護省略河格',count(v.suppressed))+
      '<p class="muted">前五大陸塊占比　'+t.shares.map(pct).join('、')+'</p>'+
      '<p class="muted">四方向估算，排除山地、山峰，水深不限。寬度測試可繞路，與最短路分開計算。兩端在同區時，可達格數會相同。對角、通航、建港與軍隊通行仍待遊戲實測。</p>'+
      '<button id="compareGenerated" class="link">與遊戲重存檔逐格比對</button>';
    $('compareGenerated').onclick=()=>$('other').click();
    if($('adjustScore'))$('adjustScore').onclick=geography.adjust;
    $('traffic').querySelectorAll('[data-form]').forEach(btn=>btn.onclick=()=>{
      setView('terrain');locate(+btn.dataset.form);
    });
    $('traffic').querySelectorAll('[data-region]').forEach(btn=>btn.onclick=()=>{
      setView('regions');if(btn.dataset.region!=='null')locate(+btn.dataset.region);
    });
    $('traffic').querySelectorAll('[data-focus]').forEach(btn=>btn.onclick=()=>{setView('routes');locate(+btn.dataset.focus);});
  }
  function showSource(){
    const {layers}=result.c.terrain,{t,data}=v;
    const height=v.remodelStats?'進階重塑':result.c.heightPlan?.limits?'高度約束生成':result.c.elevation?'忠實高度還原':result.c.contour?'依輪廓生成':layers.z?'指定高度':layers.minZ?'距岸坡度與高度區間':'距岸坡度';
    const ocean=result.c.workshop?.sea||result.c.ocean;
    const depth=ocean?({auto:'自動判斷',natural:'自然生成',mixed:'混合生成',legacy:'傳統距岸',faithful:'忠實還原'})[ocean.mode]:
      v.seaEdit?'局部自然生成':result.c.elevation?.config.depth==='coast'?'依距岸推估':
      result.c.elevation?'圖例／標尺或距岸':layers.depth?'指定水深':'距岸距離';
    $('terrainSummary').innerHTML=line('地圖尺寸',data.w+' × '+data.h+' 格')+
      line('來源陸地',count(t.landTotal)+' 格')+line('成圖陸地率',pct(v.ratio))+
      line('高度來源',height)+line('水深來源',depth)+
      line('最大可達陸地',pct(t.reach))+line('通外海水域',pct(t.open))+
      line('植被',count(data.plantCount)+' 株')+line('凍結',count(data.ice.size)+' 格');
    $('variants').hidden=true;
    $('variants').replaceChildren();
    if(result.c.contour||result.c.elevation)return contours.changed();
    $('warning').hidden=true;
    $('submitMap').textContent='回預設世界';
    $('saveConfig').disabled=$('generatorExport').disabled=dirty=false;
  }
  function display(reset=false){
    const {list,pick,c}=result;
    if(!c.terrain)$('variants').innerHTML=list.map((m,i)=>'<button data-index="'+i+'" aria-pressed="'+(v===m)+'">'+
      '<span>'+generate.names[m.id]+(m.reasons.length?'<em>不符</em>':pick===m?'<em>'+(c.mode==='natural'?'採用':'建議')+'</em>':
        m.identical?'<em class="same">'+(m.id==='channel'&&m.analysis.sea?.valid?'原貌已通航':'同原貌')+'</em>':'')+'</span>'+
      '<small>'+(m.analysis&&m.score!=null&&!m.reasons.length?'<b>'+m.score.toFixed(1)+'</b> · ':'')+'陸 '+steps(m.t.road)+'　水 '+steps(m.t.ship)+'</small></button>').join('');
    $('variants').querySelectorAll('button').forEach(btn=>btn.onclick=()=>{v=list[+btn.dataset.index];display();});
    $('ecoViews').disabled=!v.climate;
    $('regionView').disabled=!v.analysis;
    if(!v.analysis&&$('view').value==='regions')$('view').value='routes';
    if(!v.climate&&$('ecoViews').contains($('view').selectedOptions[0]))$('view').value='relief';
    show(v.data,reset);
    $('title').textContent=c.seed;$('title').title=c.seed+' · '+(v.remodelStats?'進階重塑':c.heightPlan?.limits?'高度約束生成':c.elevation?'忠實高度還原':c.contour?'依輪廓生成':generate.names[v.id]);
    $('badge').textContent=v.data.w+' × '+v.data.h;
    $('mapHint').textContent='陸地 '+pct(v.ratio)+'　·　主要大陸 '+v.t.counts[1]+' 塊　·　'+count(v.data.tiles.length)+' 格';
    if(c.terrain){showSource();work.sync();return;}
    environment.stats(v);geography.stats(result);
    if($('showCores'))$('showCores').onclick=()=>setView('skeleton');
    traffic();update();work.sync();
  }
  function accept(r,sel,state){
    const source=!!r.c.terrain,change=source!==!!result?.c.terrain;
    const reset=change||!result||result.b.w!==r.b.w||result.b.h!==r.b.h||!state&&result.c.seed!==r.c.seed;
    const replace=state?.replace||change||!result||reset||result.c.version!==r.c.version||(!state&&source);
    adjustments.reset();
    environment.cancel();
    work.load(r,state,replace);
    result=r;v=sel||r.pick;
    $('returnImport').hidden=!r.c.imageImport;
    divisions.load(r.divisions,state?.focus,!!v.survey);
    $('heightViews').hidden=$('heightViews').disabled=!r.c.elevation;
    // External surfaces never rebuild from the random-world form.
    $('tabs').hidden=$('openBatch').disabled=source;
    $('terrainInfo').hidden=!source;
    $('environment').hidden=true;
    $(tab).hidden=source;
    if(change)$('scrollArea').scrollTop=0;
    for(const option of $('view').options){
      if(['skeleton','outline','shore','diff'].includes(option.value))option.disabled=source;
      if(option.value==='routes')option.disabled=source&&!v.survey;
    }
    if(source||change)$('view').value=state?.view||'terrain';
    contours.load(r,state);
    if(!source)populate(r.c);
    display(reset);
  }
  $('dice').onclick=()=>{fields.seed.value='島嶼 '+dice();update();};
  $('resetConfig').onclick=()=>{populate(generate.defaults);redraw();notify('已填入預設值');};
  for(const form of forms){
    form.oninput=update;
    form.onsubmit=e=>{e.preventDefault();$('submitMap').click();};
  }
  document.querySelectorAll('[data-reroll]').forEach(btn=>btn.onclick=()=>{
    fields[btn.dataset.reroll].value=dice()%10000000;update();
  });
  document.querySelectorAll('[data-tab]').forEach(btn=>btn.onclick=()=>setTab(btn.dataset.tab));
  $('contourReturn').onclick=()=>job('正在重建預設世界…',()=>accept(generate.run(generate.defaults)));
  $('submitMap').onclick=()=>{
    if(result.c.contour||result.c.elevation)return contours.submit();
    if(result.c.terrain)return $('contourReturn').click();
    const fresh=!dirty;
    for(const f of forms)if(!f.checkValidity()){setTab(f.id);f.reportValidity();return;}
    const input=read();
    if(fresh){input.seed='島嶼 '+dice();delete input.adjust;delete input.workshop;}
    const run=()=>job('正在計算地勢、水系、群系與路線…',()=>{
      const next=generate.run(input,result);
      accept(next,next.list.find(m=>m.id===v.id&&m.q===v.q));
    });
    if(result.c.adjust?.islands.length&&!input.adjust||result.c.workshop&&!input.workshop){
      modal('更換世界','<p>更換世界種子、尺寸或演算法會清除手動新增的島嶼與調整。若想保留目前的世界，請先儲存設定。</p><button class="wide primary" id="confirmWorld">清除並生成</button>');
      $('confirmWorld').onclick=run;
    }else run();
  };
  $('saveConfig').onclick=()=>{
    const snapshot=generate.snapshot(result,v);
    let body=JSON.stringify(snapshot,null,2);
    // 大量自訂區數的設定可能接近讀取上限，避免因加入縮排而無法再載入。
    if(body.length>MapLab.terrain.fileLimit-4096)body=JSON.stringify(snapshot);
    const file=new Blob([body],{type:'application/json'});
    if(file.size>MapLab.terrain.fileLimit)return notify('設定超過 24 MiB，請減少自訂分區或個別重算紀錄後再儲存。');
    const a=document.createElement('a');a.download=v.data.name+'.json';
    a.href=URL.createObjectURL(file);a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  $('loadConfig').onclick=()=>$('configFile').click();
  $('configFile').onchange=()=>{
    const f=$('configFile').files[0];$('configFile').value='';if(!f)return;
    job('正在重建指定版本與方案…',async()=>{
      if(f.size>MapLab.terrain.fileLimit)throw Error('地形設定檔超出 24 MiB。');
      const json=JSON.parse(await f.text());
      if(f.size>65536&&!json?.settings?.terrain&&!json?.settings?.workshop)throw Error('一般設定檔超出 64 KiB。');
      const r=generate.restore(json,result);
      accept(r.result,r.selected,{replace:true});notify('已還原設定與選定方案');
    });
  };
  $('view').onchange=()=>setView($('view').value);
  $('generatorExport').onclick=()=>{if(!dirty&&!v.reasons.length)exportMap();};
  $('returnStudio').onclick=()=>display(true);
  $('distribution').onclick=()=>$('all').click();
  function detail(i){
    const key=$('view').value;
    if(key==='ocean')return view.seaDetail(v,i);
    const detail=work.detail(i);
    if(detail)return detail;
    if(result.divisions&&divisions.analysing(key))return divisions.detail(i);
    if(key==='changes')return contours.detail(i);
    if(v.terrain?.alt&&(['terrain','relief'].includes(key)||$('heightViews').contains($('view').selectedOptions[0]))){
      const {heights,quality,values,slope}=v.terrain.alt,c=result.c.elevation.config;
      const value=values[i],band=c.palette[value-1],q=quality[i];
      const number=n=>Number(n.toFixed(c.unit==='m'?1:5));
      const scale=c.unit==='m'?' m':'（相對）';
      if(key==='heightDelta'&&v.land[i]){
        const d=contours.delta[i],pct=(100*d/MapLab.elevation.top).toFixed(3);
        return d?'工作高程 '+(d>0?'+':'')+pct+'%（相對換算上限）':'工作高程與上一步相同';
      }
      if(key==='deviation'&&v.land[i]){
        const {reference,lower,upper}=v.terrain.alt;
        const d=number(heights[i]-reference[i]);
        return '偏差 '+(d>0?'+':'')+d+scale+' · 參考 '+number(reference[i])+' · 允許 '+number(lower[i])+'～'+number(upper[i]);
      }
      const source=!q?(v.land[i]?'推估':v.seaCounts?'海底推估':'依距岸推估'):c.ramps?.[band?.type]?'漸層 · 鄰近第 '+value+' 色':
        band?'色帶 '+value+' · '+band.min+'～'+band.max:'灰碼 '+value;
      const amount=(v.land[i]?'海拔 ':'水深 ')+number(v.land[i]?heights[i]:-heights[i])+scale;
      if(key==='mountains'){
        const tile=!v.land[i]?'原圖水域':v.wet[i]?'河湖':v.types[i]===8?'山峰':v.types[i]===7?'山地':'可通行陸地';
        return tile+' · '+source+' · '+amount;
      }
      const extra=key==='gradient'&&v.land[i]?' · 坡度指標 '+slope[i]:key==='quality'?' · 可信度 '+q+'%':'';
      return source+' · '+amount+extra;
    }
    if(key==='relief'&&v.terrain?.depth&&!v.land[i])return '水深 '+count(v.terrain.depth[i])+' 公尺';
    const mask={skeleton:result.b.skeleton,outline:result.b.outline,shore:result.shore,land:v.land}[key];
    if(mask)return mask[i]?'陸地':'水域';
    if(key==='height')return '高度 '+(v.z[i]/10000).toFixed(3);
    if(key==='flow')return 'Q '+v.q[i].toFixed(1)+(v.wet[i]?' · 河湖':'');
    if(v.climate&&$('ecoViews').contains($('view').selectedOptions[0])){
      if(key==='rain')return v.land[i]?'相對降雨 '+v.rain[i].toFixed(2):'海面';
      if(key==='temperature')return '暖度 '+pct(v.climate.temperature[i]);
      if(key==='humidity')return '濕度 '+pct(v.climate.humidity[i])+(v.climate.bank[i]?' · 河岸增濕':'');
      if(key==='plants'&&v.data.plants[i])return '植被 · '+MapLab.ecology.assets.get(v.data.map[v.data.tiles[i]]);
      if(key==='biomes'&&v.area.lock[i])return '已鎖定 · '+MapLab.palette.info(v.data.map[v.data.tiles[i]]).label;
    }
    if(key==='routes'&&v.t.port.ports[i])return '通海候選岸格';
    return '';
  }
  return {init:()=>accept(generate.run(generate.defaults)),images,canvas,detail,
    marker:divisions.marker,analysing:()=>divisions.analysing($('view').value),
    place:pt=>work.pick(pt)||divisions.place(pt)||adjustments.place(pt)||environment.place(pt),cancel:()=>work.cancel()||adjustments.cancel(),
    draw:(ctx,x,y,s)=>{
      divisions.overlay(ctx,x,y,s);
      if($('view').value==='routes'){
        if(v.survey)contours.overlay(ctx,x,y,s);
        else view.overlay(ctx,v,x,y,s);
      }
      if($('view').value==='regions'&&v.analysis)view.network(ctx,v,x,y,s);
      if($('view').value==='skeleton')view.labels(ctx,result,x,y,s);
      environment.draw(ctx,x,y,s,v.data.h);
      adjustments.draw(ctx,x,y,s);work.draw(ctx,x,y,s);
    }};
};
