'use strict';
// 圖片與天然生成共用環境表單。輪廓的編輯只更新草稿，重算與復原都以已生成的設定為準。
MapLab.contourUI=({current,divisions,environment,accept,job,notify,setView,locate,dice,redraw,setDirty})=>{
  const $=id=>document.getElementById(id),{contour,generate,styles,divisionView,heightPlan}=MapLab;
  const tabs=document.querySelectorAll('[data-contour-tab]');
  const heights=MapLab.heightUI.tuner({changed,reveal,dice});
  const scopes=document.querySelectorAll('[data-scope]');
  const layer=()=>$('view').value;
  const fmt=n=>n.toLocaleString('en-US');
  const mass=()=>divisions.selected?current().divisions.get(divisions.selected):null;
  const title=()=>mass()?'陸塊 '+divisionView.name(mass().rank):'沒有陸地';
  const set=(id,text)=>{$(id).textContent=text;};
  const ranges=[['spread','大陸差異'],['relief','山脈高度'],['passes','每塊陸地的山口上限',5,' 處'],
    ['density','支流密度'],['riverWidth','河道最大筆寬',5,' 格',1],['lakes','湖泊多寡']];
  const tips=['低地寬廣，山系集中在平原外側。','起伏平緩，保留零散丘陵與短山脊。',
    '主脊連綿，高地和低地的落差較大。','沿海山地較多，平原分布較零碎。','各地山勢的變化較大。'];
  const style=$('contourStyle'),water=$('contourWater'),seed=$('contourSeed'),model=$('contourModel');
  let panel='contourTerrain',local=true,dirty=false,baseline,history,difference,resume,movable;
  for(const [j,name] of styles.labels.entries())style.add(new Option(styles.ids[j]+' · '+name,j));
  style.add(new Option('混合風格','mix'));
  $('contourMix').innerHTML=styles.labels.map(name=>'<label>'+name+'<input type="number" min="0" max="100" required></label>').join('');
  const weights=Array.from($('contourMix').querySelectorAll('input'));
  for(const [i,[key,name,max=100,unit='%',min=0]] of ranges.entries()){
    $(i<3?'contourHills':'contourRivers').insertAdjacentHTML('beforeend',
      '<label class="slider"><span>'+name+'<output id="cout-'+key+'"></output></span>'+
      '<input type="range" id="ct-'+key+'" min="'+min+'" max="'+max+'" data-unit="'+unit+'"></label>');
  }
  function read(){
    const c=current().c;
    if(c.elevation)return heights.read({...c,latitude:$('latitude').value,environment:environment.read()});
    const f={...contour.withRelief(c.contour,+model.value),mix:weights.map(x=>x.valueAsNumber),water:water.checked,
      release:water.checked&&contour.completeLock(c)};
    const input={...c,seed:seed.value,latitude:$('latitude').value,environment:environment.read(),contour:f};
    for(const [key] of ranges)(Object.hasOwn(f,key)?f:input)[key]=+$('ct-'+key).value;
    return input;
  }
  // 原始遮罩可能有數百萬格。滑動控制項時只比對編輯中的參數。
  function signature({seed,density,riverWidth,latitude,environment,contour:f,elevation,hydrology,rainSeed,heightPlan}){
    if(elevation)return JSON.stringify([elevation.config,heightPlan?.limits,hydrology,density,riverWidth,rainSeed,latitude,environment]);
    return JSON.stringify([seed,density,riverWidth,latitude,environment,f.reliefVersion,f.mix,f.spread,f.relief,f.passes,f.water,f.lakes]);
  }
  function populate(c){
    $('latitude').value=c.latitude;
    $('latitudeField').hidden=false;
    environment.populate(c.environment);
    if(c.elevation){
      heights.populate(current());baseline=signature(read());
      return;
    }
    seed.value=c.seed;
    model.value=c.contour.reliefVersion??1;
    water.checked=c.contour.water;
    const mix=c.contour.mix,one=mix.findIndex(x=>x===100);
    style.value=one>=0&&mix.filter(Boolean).length===1?String(one):'mix';
    weights.forEach((x,i)=>{x.value=mix[i];});
    for(const [key] of ranges)$('ct-'+key).value=c.contour[key]??c[key];
    baseline=signature(read());
    set('contourWaterLabel',contour.completeLock(c)?'允許河湖占用原本鎖定的陸格':'允許生成河湖');
  }
  function changed(){
    if(current().c.elevation){
      heights.sync();
      let error='',input;
      try{input=read();}catch(e){error=e.message;}
      return draft(input,error);
    }
    const input=read(),f=input.contour,mix=style.value==='mix';
    $('contourMix').hidden=!mix;
    const validMix=weights.every(x=>x.checkValidity())&&f.mix.some(Boolean);
    const error=!seed.value.trim()?'請填寫世界種子。':!validMix?'權重請填 0 到 100 的整數，至少一項大於 0。':'';
    set('contourStyleNote',mix?'依權重混合，無須加到 100。':tips[+style.value]);
    set('contourModelNote',f.reliefVersion===2?'大型半島、沿海及內陸都可能成山。想換個走向，可重算「山脈與平原」。':
      '沿用舊版主軸與分區。切換「多樣山系」可讓半島分支也參與造山。');
    set('contourWaterNote',!water.checked?'保留全部陸格，降雨仍會影響氣候與植被。':
      input.terrain.layers.locked&&!f.release?'局部鎖定的格子不會變成河湖。':'沿地勢匯流，可能切斷狹窄陸橋。');
    $('contourRivers').hidden=!water.checked;
    for(const [key] of ranges){
      const x=$('ct-'+key);
      $('cout-'+key).value=x.value+x.dataset.unit;
    }
    draft(input,error);
  }
  function draft(input,error){
    if(input){
      const actual={...input,land:100*current().divisions.total/current().pick.land.length};
      set('latitudeNote','本圖採用'+MapLab.climate.latitude(actual).name+'。只影響溫度、群系、冰雪與植被。');
    }
    dirty=!!error||signature(input)!==baseline;
    setDirty(dirty);
    $('submitMap').disabled=!!error;
    set('submitMap',dirty?'套用並生成':panel==='contourAdjust'||input?.elevation?'查看遊戲地格':'同種子重算');
    $('contourUndo').disabled=!dirty&&!history;
    set('contourUndo',dirty?'取消修改':'復原上一步');
    $('contourStop').disabled=dirty;
    $('generatorExport').disabled=$('saveConfig').disabled=dirty;
    $('warning').hidden=!dirty;
    set('warning',error||(dirty?'全圖設定尚未套用。請先生成或取消修改。':''));
    if(panel==='contourAdjust')rolls();
  }
  style.oninput=()=>{
    if(style.value!=='mix')weights.forEach((x,i)=>{x.value=i===+style.value?100:0;});
  };
  $('contourTerrain').oninput=changed;
  seed.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&dirty)$('submitMap').click();};
  $('contourDice').onclick=()=>{seed.value='圖片世界 '+dice().toString(36).toUpperCase();changed();};
  function reveal(mode){
    setView(mode);
    $('stage').scrollIntoView({block:'nearest'});
  }
  $('contourFlowView').onclick=()=>reveal('flow');

  function layout(){
    for(const tab of tabs){
      const id=tab.dataset.contourTab,active=id===panel;
      tab.setAttribute('aria-pressed',active);
      $(id).hidden=!active;
    }
    const chooser=$('massChooser');
    chooser.hidden=!divisions.selected;
    if(panel==='contourAdjust'&&local)$('adjustMass').append(chooser);
    else if(panel==='contourSurvey')$('surveyMass').append(chooser);
    else $('divisionControls').prepend(chooser);
    if(panel==='contourSurvey')survey();
    changed();
  }
  function showTab(next){
    environment.cancel();
    panel=next;layout();
    $('scrollArea').scrollTop=0;
    setView(({terrainInfo:'divisions',contourTerrain:'terrain',heightTerrain:'terrain',environment:'biomes',
      contourAdjust:'terrain',contourSurvey:'routes'})[next]);
  }
  for(const tab of tabs)tab.onclick=()=>showTab(tab.dataset.contourTab);
  for(const button of scopes)button.onclick=()=>{local=button.dataset.scope==='local';layout();};
  function selected(){
    if(panel==='contourAdjust')rolls();
    if(panel==='contourSurvey'){
      survey();
      if(!divisions.analysing(layer()))return 'routes';
    }
  }
  function load(r,state){
    const {c}=r,height=!!c.elevation,enabled=!!c.contour||height;
    $('contourTabs').classList.toggle('fromHeight',height);
    $('contourTabs').setAttribute('aria-label',height?'高度圖':'依輪廓生成');
    for(const tab of tabs){
      const id=tab.dataset.contourTab;
      tab.hidden=id==='heightTerrain'?!height:height&&id==='contourTerrain';
    }
    set('sourceMode',c.heightPlan?.limits?'高度約束':height?'高度還原':'輪廓生成');
    history=state?.history;
    difference=state?.difference;
    resume=state?.resume;
    panel=state?.panel||(height?'heightTerrain':'contourTerrain');
    local=state?.local??true;
    dirty=false;
    $('contourTools').hidden=$('contourTabs').hidden=!enabled;
    $('classic').parentElement.hidden=enabled;
    $('contourEntry').hidden=!c.terrain||enabled;
    $('contourDiff').hidden=$('contourDiff').disabled=!difference;
    $('compareHeights').hidden=!difference?.delta;
    for(const [id,active] of [['sourceDeviation',c.heightPlan?.limits],['previousHeight',difference?.delta]]){
      const option=$(id);
      option.hidden=option.disabled=!active;
      document.querySelector('[data-height-view="'+option.value+'"]').hidden=!active;
      if(!active&&layer()===option.value)$('view').value='terrain';
    }
    // 一次統計所有可動陸格，切換陸塊時不必掃描整張地圖。
    movable=null;
    if(c.heightPlan?.limits){
      const {labels,sizes}=r.divisions,flags=r.pick.terrain.alt.movable;
      movable=new Uint32Array(sizes.length);
      for(let i=0;i<flags.length;i++)if(flags[i]){movable[labels[i]]++;movable[0]++;}
    }
    $('submitMap').disabled=false;
    if(!enabled){
      $('divisionControls').prepend($('massChooser'));
      $('massChooser').hidden=false;
      for(const id of ['contourTerrain','contourSurvey','contourAdjust','heightTerrain'])$(id).hidden=true;
      if(c.terrain){
        const supported=contour.supports(c);
        $('contourStart').hidden=!supported;
        set('contourEntryNote',!supported?'此來源已指定高度，保留原地形。':
          resume?'可帶回上次的山川與環境設定，沿用現在的分區。':
          '保留分區與海岸，依種子生成山系、平原與生態。'+(contour.completeLock(c)?'陸地已鎖定，可在「山川」開啟河湖。':''));
      }
      return;
    }
    populate(c);
    environment.stats(r.pick);
    layout();
    $('scrollArea').scrollTop=state?.top||0;
  }

  // 只保留上次設定、差異遮罩和高度圖的工作高程差。復原時重新載入設定。
  function compare(old,next){
    const a=old.data,b=next.data,mask=new Uint8Array(a.tiles.length);
    const delta=next.terrain?.alt&&old.terrain?.alt?new Int16Array(mask.length):null;
    let changed=0,cover=0,shifted=0,peak=0;
    for(let i=0;i<mask.length;i++){
      const ground=a.tiles[i]!==b.tiles[i];
      const life=a.plants[i]!==b.plants[i]||a.ice.has(i)!==b.ice.has(i);
      if(delta&&next.land[i]){
        delta[i]=next.z[i]-old.z[i];
        if(delta[i]){shifted++;peak=Math.max(peak,Math.abs(delta[i]));}
      }
      if(ground){mask[i]=1;changed++;}
      else if(life){mask[i]=2;cover++;}
    }
    return {mask,changed,cover,delta,shifted,peak};
  }
  function state(){
    return {panel,local,focus:divisions.selected,top:$('scrollArea').scrollTop,view:['changes','heightDelta'].includes(layer())?'terrain':layer()};
  }
  function commit(input,message,view){
    const old=current(),nextState=state();
    if(view)nextState.view=view;
    job(input.elevation?'正在校準高度與重建水系生態…':'正在依輪廓計算山川與生態…',()=>{
      const next=generate.run(input,old);
      nextState.history=generate.snapshot(old,old.pick);
      nextState.difference=compare(old.pick,next.pick);
      accept(next,null,nextState);
      const d=nextState.difference;
      notify(message+(d.delta?' · 高度變化 '+fmt(d.shifted)+' 格，地格或生態變化 '+fmt(d.changed+d.cover)+' 格':
        ' · '+fmt(d.changed+d.cover)+' 格有變化'));
    });
  }
  function submit(){
    if(dirty)return commit(read(),'已更新全圖');
    if(panel==='contourAdjust'||current().c.elevation)reveal('terrain');
    else{
      showTab('contourAdjust');
      $('contourTabs').scrollIntoView({block:'nearest'});
    }
  }
  $('contourUndo').onclick=()=>{
    if(dirty){
      populate(current().c);changed();redraw();notify('已取消未套用的修改');
    }else if(history)job('正在復原上一步…',()=>{
      const restored=generate.restore(history,current());
      accept(restored.result,restored.selected,state());
      notify('已復原上一步');
    });
  };
  $('contourStart').onclick=()=>job('正在依分區生成山川與生態…',()=>{
    const r=current(),source=generate.snapshot(r,r.pick).settings;
    const input=resume?{...resume,divisions:source.divisions||[]}:contour.start(source);
    const next=generate.run(input,r);
    accept(next,null,{focus:divisions.selected,view:'terrain'});
    notify(next.c.contour.water?'已依輪廓生成':'已保留全部陸格，可在「山川」開啟河湖');
  });
  $('contourStop').onclick=()=>job('正在恢復距岸坡度…',()=>{
    const r=current();
    accept(generate.run(contour.stop(r.c)),null,{focus:divisions.selected,resume:r.c,view:'terrain'});
    notify('已恢復原始地形與環境，保留目前分區');
  });
  function resize(m,count){
    if(dirty)return notify('請先套用設定或取消修改，再調整分區');
    const c=current().c,source=originalKey();
    if(source===-1)return;
    const rules=c.divisions.filter(row=>row.key!==source);
    if(count!==null)rules.push({key:source,count});
    commit({...c,divisions:rules},'已更新'+title()+'的分區','divisions');
  }

  const actions=[
    ['ridge','山脈與平原','連動河湖與生態','terrain'],
    ['river','降雨與河湖','保留山勢','flow'],
    ['climate','氣候與群系','保留高度與河湖','biomes'],
    ['plant','植被','保留地格與冰雪','plants'],
    ['all','重算全部圖層','保留輪廓與分區','terrain']
  ];
  function originalKey(){return current().divisions.sourceKey?.(divisions.selected)??mass()?.key;}
  function key(){return local?originalKey():undefined;}
  const available=()=>movable?.[local?divisions.selected:0]||0;
  const roller=()=>current().c.elevation?heightPlan:contour;
  const scope=()=>local?title():'全圖';
  for(const [part,name,reason,view] of actions){
    const b=document.createElement('button');
    b.dataset.roll=part;
    b.innerHTML='<span>'+name+'</span><small>'+reason+'</small>';
    b.onclick=()=>{
      const next=roller().roll(current().c,part,key(),available()>0);
      commit(next,scope()+'已重算'+(part==='all'?'':b.firstChild.textContent),view);
    };
    $('contourRolls').append(b);
  }
  function rolls(){
    const {c}=current(),height=!!c.elevation,k=key();
    const f=c.contour||c.heightPlan||contour.emptyRolls(),vary=!height||available()>0;
    for(const b of scopes)b.setAttribute('aria-pressed',local===(b.dataset.scope==='local'));
    const salts=local?f.local.find(row=>row.key===k):f.salts;
    const none=!divisions.selected||k===-1;
    const note=local?'只重抽'+title()+'。可在大陸分區圖上點選其他陸塊。':
      '重算全圖會保留個別重算次數。「清除全部重算」會一併重設個別次數。';
    const guidance=!height?'':!c.heightPlan?.limits?'忠實高度固定山勢，仍能重抽降雨、氣候和植被。':
      vary?'目前範圍有 '+fmt(available())+' 格可調整高度。':
      '沒有可變高度。請在「高度」調整全圖誤差、起伏強度或換算上限。';
    set('scopeNote',k===-1?'新增島嶼請到「地圖調整」重算。':none?'全圖為水域，沒有可重算的陸地。':note+guidance);
    const buttons=$('contourRolls').children;
    for(const b of buttons)b.disabled=dirty||none;
    buttons[0].disabled||=!vary;
    buttons[0].lastChild.textContent=vary?actions[0][2]:'高度固定';
    buttons[1].firstChild.textContent=(c.contour||c.hydrology).water?'降雨與河湖':'降雨';
    buttons[4].firstChild.textContent=vary?actions[4][1]:'重算可用圖層';
    buttons[4].lastChild.textContent=vary?actions[4][2]:'保留山勢';
    $('contourReset').disabled=dirty||none||(!contour.parts.some(key=>salts?.[key])&&(local||!f.local.length));
    $('contourReset').title=local?'清除所選陸塊的個別重算次數':'一併清除全圖與個別陸塊的重算次數';
    set('contourReset',local?'清除此陸塊重算':'清除全部重算');
    const counts=o=>contour.parts.map(p=>o?.[p]||0).join(' / ');
    set('contourCounts','山脈、降雨、氣候、植被的重算次數\n全圖　'+counts(f.salts)+
      (local&&!none?'\n'+title()+'　'+counts(salts):'\n個別重算過 '+fmt(f.local.length)+' 塊'));
    $('contourCompare').hidden=!difference;
    if(difference){
      const {changed,cover,shifted,peak,delta}=difference;
      set('contourChangeNote','地格變化 '+fmt(changed)+' 格，另有 '+fmt(cover)+' 格只改變植被或冰雪。'+
        (delta?'工作高程變化 '+fmt(shifted)+' 格'+(peak?'，最大差距為換算上限的 '+(100*peak/MapLab.elevation.top).toFixed(2)+'%':'')+'。':''));
    }
  }
  $('compareHeights').onclick=()=>reveal('heightDelta');
  $('contourReset').onclick=()=>commit(roller().reset(current().c,key()),'已清除'+scope()+'重算紀錄','terrain');
  $('contourChanges').onclick=()=>reveal('changes');
  $('contourRoutes').onclick=()=>reveal('routes');

  function survey(){
    const box=$('surveyDetails'),r=current(),k=divisions.selected;
    if(!k){box.textContent='全圖為水域，無法選取陸路或沿岸測點。';return;}
    const {road,ship,summary:s,passes}=r.pick.survey.inspect(k);
    const row=(label,value)=>'<div class="row surveyLine"><span>'+label+'</span><b>'+value+'</b></div>';
    const pair=(a,b)=>fmt(a)+' / '+fmt(b);
    const jump=(i,text)=>'<button class="link" title="定位 ('+i%r.b.w+', '+Math.floor(i/r.b.w)+')" data-probe="'+i+'">'+text+' ↗︎</button>';
    function route(name,letters,path){
      const {ends,steps,width,unavailable,reason,block}=path;
      const points=unavailable?'':ends.map((i,n)=>jump(i,letters[n])).join(' ');
      const head='<div class="row contourSection"><h3>'+name+'</h3><div>'+points+'</div></div>';
      if(unavailable)return head+row('測點不足','不適用');
      if(steps==null)return head+row('路線中斷',block!=null?jump(block,reason+'阻隔'):'外海不相通');
      return head+row('最短路 / 可通行寬度',fmt(steps)+' 步 / '+(width===16?'≥ ':'')+width+' 格');
    }
    box.innerHTML=route('陸路 A → B','AB',road)+route('水路 C → D','CD',ship)+
      '<div class="row contourSection"><h3>'+title()+'的地形</h3><span class="tag">'+fmt(s.size)+' 格</span></div>'+
      row('土壤 / 沙岸',pair(s.soil,s.coast))+row('丘陵 / 山地與山峰',pair(s.hills,s.mountains))+
      row('河流 / 湖泊',pair(s.rivers,s.lakes))+row('植被 / 通海候選岸格',pair(s.plants,s.ports))+
      row('開河前山口',passes.length?passes.map((i,j)=>jump(i,j+1)).join(' '):'無');
    for(const b of box.querySelectorAll('[data-probe]'))b.onclick=()=>{
      setView('routes');locate(+b.dataset.probe);
    };
  }
  function overlay(ctx,x,y,s){
    const r=current(),k=divisions.selected;
    if(!k)return;
    const {road,ship}=r.pick.survey.inspect(k);
    MapLab.view.overlay(ctx,{data:r.pick.data,t:{road,ship},points:[...road.ends,...ship.ends],
      landBlock:road.block},x,y,s,true);
  }
  function detail(i){
    const change=difference?.mask[i];
    return change===1?'地格改變':change===2?'植被或冰雪改變':difference?.delta?.[i]?'地格相同，高程改變':'與上一步相同';
  }
  return {load,changed,submit,selected,resize,overlay,detail,get mask(){return difference?.mask;},get delta(){return difference?.delta;}};
};
