'use strict';
MapLab.workshopUI=({current,selected,accept,job,notify,setView,locate,redraw,dice,dirty,cancelTools,modal})=>{
  const $=id=>document.getElementById(id),{workshop:engine,generate,core}=MapLab;
  const tabs=document.querySelectorAll('[data-work-tab]'),scope=$('workScope');
  const data=()=>current().c.workshop||engine.defaults();
  const groups=()=>data().groups,forms=()=>current().forms||[];
  const variant=(r,id=selected().id)=>r.list.find(v=>v.id===id)||r.pick;
  const fmt=n=>n.toLocaleString('en-US');
  const status=text=>{$('workStatus').textContent=text;};
  const active=()=>!$('workshop').hidden;
  const linked=()=>$('workLinked').value==='full';
  let panel='workRolls',origin,history,last,trial,choosing=false,plan,previous,baseline;
  const inspectors={workPreview:'套用前預覽',workSeaView:'水深預覽',workDiff:'本次調整差異',workOrigin:'初始地圖',workCompare:'與初始地圖比較'};
  function option(key,visible){
    const entry=$('view').querySelector('option[value="'+key+'"]');
    entry.disabled=entry.hidden=!visible;
  }
  function resetViewer(){
    if(Object.hasOwn(inspectors,$('view').value))setView('terrain');
    for(const key of Object.keys(inspectors))option(key,false);
    baseline=null;
  }
  function view(key){
    if(!Object.hasOwn(inspectors,key))return;
    if((key==='workPreview'||key==='workSeaView')&&trial){
      $('legend').hidden=false;
      $('legend').textContent=trial.label+' · 尚未套用';
      if(key==='workSeaView')return trial.water??=MapLab.view.render(trial.result,variant(trial.result),'ocean');
      return trial.image??=MapLab.palette.render(variant(trial.result).data);
    }
    const raw=key==='workOrigin',delta=key==='workDiff'?(trial?.diff||last):baseline?.diff;
    if(!delta)return;
    $('legend').hidden=false;
    $('legend').innerHTML=(trial&&key==='workDiff'?'未套用 · ':'')+inspectors[key]+
      (raw?' · 匯出仍用目前地圖':'<br><b>金色為地格變化</b>　<i>藍色為植被或冰雪變化</i>');
    if(raw)return baseline.image;
    return MapLab.view.render(current(),selected(),'changes',delta.mask);
  }
  function detail(i){
    const key=$('view').value;
    if(key==='workPreview'&&trial)return trial.label+' · 尚未套用';
    if(key==='workSeaView'&&trial)return MapLab.view.seaDetail(variant(trial.result),i);
    if(key==='workOrigin')return '初始地圖預覽';
    const m=key==='workDiff'?(trial?.diff||last):key==='workCompare'?baseline?.diff:null;
    if(m)return ['未變動','地格改變','植被或冰雪改變'][m.mask[i]];
  }
  function difference(a,b){
    const mask=new Uint8Array(a.tiles.length);
    let ground=0,life=0;
    for(let i=0;i<mask.length;i++){
      if(a.map[a.tiles[i]]!==b.map[b.tiles[i]]){mask[i]=1;ground++;}
      else if(a.plants[i]!==b.plants[i]||a.ice.has(i)!==b.ice.has(i)){mask[i]=2;life++;}
    }
    return {mask,message:'地格變動 '+fmt(ground)+' 格，另有 '+fmt(life)+' 格只改變植被或冰雪。'};
  }
  function togglePoint(on){
    choosing=on;$('workPoint').setAttribute('aria-pressed',on);
    $('workPoint').lastChild.textContent=on?'取消選取':'點圖選取';
    $('stage').classList.toggle('placing',on||islands.active());
  }
  function dropTrial(){
    if(!trial)return;
    trial=null;$('coastActions').hidden=true;option('workPreview',false);option('workSeaView',false);
    setView('terrain');option('workDiff',!!last);
    $('generatorExport').inert=$('saveConfig').inert=false;
  }
  function cancel(){
    if(islands.cancel()||shape.cancel())return true;
    if(choosing){togglePoint(false);return true;}
    if(trial){dropTrial();return true;}
    return false;
  }
  function close(){
    if(!active())return;
    islands.cancel();shape.cancel();togglePoint(false);dropTrial();resetViewer();
    $('studio').classList.remove('editingMap');
    $('workshop').hidden=true;
    $('openWorkshop').setAttribute('aria-expanded','false');
    $('scrollArea').scrollTop=0;
    plan=null;
  }
  function open(){
    cancelTools();
    $('studio').classList.add('editingMap');
    $('workshop').hidden=false;
    $('openWorkshop').setAttribute('aria-expanded','true');
    setView('terrain');sync();
  }
  $('openWorkshop').onclick=()=>active()?close():open();
  function load(r,state,replace){
    // 匯入及載入 JSON 會更換底圖。一般套用、重抽、重校及復原都沿用首次設定。
    if(replace||!origin)origin=r.c.workshop?.origin||engine.compact(r.c);
    if(r.c.workshop)origin=r.c.workshop.origin;
    previous=null;plan=null;baseline=null;
    history=state?.workUndo;last=state?.workDiff;
    for(const key of Object.keys(inspectors))option(key,false);
    if(Object.hasOwn(inspectors,$('view').value))$('view').value='terrain';
    $('openWorkshop').disabled=r.c.version!=='0.6.11';
    $('openWorkshop').title=$('openWorkshop').disabled?'請先在「風格」切換至 v0.6.11 地形':'';
    if(!state?.work&&active())close();
    if(!state?.work){scope.replaceChildren();panel='workRolls';status('');}
  }
  function sync(){
    if(!active())return;
    $('workTools').hidden=dirty();
    if(dirty()){status('請先收合「地圖調整」，再套用或取消未完成的設定。');return;}
    const r=current(),v=selected();
    if(previous!==v){
      if(previous&&previous.id!==v.id)last=null;
      previous=v;plan=null;
      islands.cancel();shape.cancel();togglePoint(false);dropTrial();resetViewer();
      $('workLinked').value=data().linked?'full':'local';
      buildMenu();
      islands.sync();shape.reset();
      sea.populate(data().sea||r.c.ocean||MapLab.ocean.defaults());
      status('');
    }
    for(const tab of tabs){
      const id=tab.dataset.workTab;
      tab.setAttribute('aria-pressed',panel===id);
      $(id).hidden=panel!==id;
    }
    $('workArea').hidden=!['workCoast','workRolls','workRemodel'].includes(panel);
    $('workLink').hidden=panel==='workRestore'||panel==='workOcean';
    $('workLinked').value=(panel==='workRemodel'?data().chain:data().linked)?'full':'local';
    $('restoreOcean').disabled=!data().sea;
    $('restoreShape').disabled=!data().reshapes?.length;
    if(panel==='workOcean'){
      const counts=[0,0,0];
      for(let i=0;i<v.land.length;i++)if(!v.land[i])counts[v.types[i]]++;
      $('currentSea').textContent='目前　淺海 '+fmt(counts[2])+' · 近海 '+fmt(counts[1])+' · 深海 '+fmt(counts[0])+' 格';
      seaReady();
    }
    $('workOriginNote').textContent='以「'+origin.seed+'」建立的'+(r.c.terrain?'圖片地圖':'隨機世界')+
      '為基準。'+(r.c.imageImport?'按上方「返回匯入」可沿用原圖與匯入設定。':'');
    $('workUndo').disabled=!history;
    $('workChanges').disabled=!last;
    option('workDiff',!!last);
    $('removeIslands').disabled=!groups().length&&!r.c.adjust?.islands.length;
    $('workLinked').onchange();
    if(!$('workArea').hidden)updateScope();
  }
  for(const tab of tabs)tab.onclick=()=>{
    islands.cancel();shape.cancel();togglePoint(false);dropTrial();resetViewer();
    panel=tab.dataset.workTab;
    status('');setView('terrain');sync();$('scrollArea').scrollTop=0;
  };
  $('workLinked').onchange=()=>{
    dropTrial();
    $('linkNote').textContent=linked()?'下次套用會連動全圖降雨、水系及生態，其他陸塊也可能改變。':
      '下次套用只更新受影響的陸塊與附近水深，全圖重新檢查交通。';
  };
  function landPlan(){
    if(plan)return plan;
    const {w,h}=current().b,{land,sourceLand}=selected();
    plan=current().divisions||core.groups(land,w,h);
    if(!plan.order){
      plan.order=plan.sizes.map((_,i)=>i).slice(1).sort((a,b)=>plan.sizes[b]-plan.sizes[a]);
    }
    const anchors=new Int32Array(plan.sizes.length).fill(-1);
    const room=plan.room||core.coastDistance(land,w,h);
    for(let i=0;i<land.length;i++)if(land[i]){
      const k=plan.labels[i],p=anchors[k];
      // 自然化新增的岬角可能在下一次重抽時消失，原有大陸優先選用底圖內的格子。
      if(p<0||(sourceLand&&sourceLand[i]!==sourceLand[p]?sourceLand[i]:room[i]>room[p]))anchors[k]=i;
    }
    const manual=new Map();
    for(const f of forms()){
      const k=plan.labels[f.body[0]];
      anchors[k]=f.body[0];manual.set(k,f);
    }
    // 自然化之後首格可能改變，繼續以相同陸塊先前的錨點重抽。
    for(const row of [...data().coasts,...data().rolls,...data().reshapes||[]])if(row.at>=0&&land[row.at])anchors[plan.labels[row.at]]=row.at;
    plan={...plan,anchors,manual};
    return plan;
  }
  function addMass(k){
    const {manual,anchors,sizes,total}=landPlan(),f=manual.get(k),i=anchors[k],w=current().b.w;
    const name=f?'第 '+(f.group+1)+' 組 · 島 '+(f.index+1):sizes[k]>=total*.1?'大陸':'島嶼';
    const value='m'+i;
    scope.add(new Option(name+' · '+fmt(sizes[k])+' 格 ('+i%w+', '+Math.floor(i/w)+')',value));
    return value;
  }
  function buildMenu(){
    const keep=scope.value;
    scope.replaceChildren(new Option('整張地圖','all'));
    groups().forEach((g,j)=>scope.add(new Option('第 '+(j+1)+' 組 · '+MapLab.islands.title(g)+(g.locked?'（已鎖定）':''),'g'+j)));
    const {order,manual,labels}=landPlan();
    const listed=new Set(order.slice(0,200));
    for(const k of manual.keys())listed.add(k);
    if(keep.startsWith('m')&&labels[+keep.slice(1)])listed.add(labels[+keep.slice(1)]);
    for(const k of listed)addMass(k);
    if(Array.from(scope.options).some(o=>o.value===keep))scope.value=keep;
  }
  function target(){
    const key=scope.value,j=+key.slice(1),p=landPlan();
    if(key==='all')return {at:-1,all:true};
    if(key[0]==='g')return {group:j,locked:groups()[j].locked};
    const k=p.labels[j],form=p.manual.get(k);
    return {at:j,k,form,locked:!!form?.locked};
  }
  function pick(pt){
    if(!active()||!pt)return false;
    if(islands.place(pt)||shape.place(pt))return true;
    if(!choosing)return false;
    const p=landPlan(),k=p.labels[pt.y*current().b.w+pt.x];
    if(!k){notify('請點選要調整的陸地。');return true;}
    const id='m'+p.anchors[k];
    if(!Array.from(scope.options).some(o=>o.value===id))addMass(k);
    scope.value=id;togglePoint(false);scope.onchange();
    $('workArea').scrollIntoView({block:'nearest'});
    return true;
  }
  $('workPoint').onclick=()=>{
    dropTrial();shape.cancel();togglePoint(!choosing);setView('land');
    if(choosing){notify('請在地圖點選一塊陸地');$('stage').scrollIntoView({block:'nearest'});}
  };
  const actions=[
    ['ridge','山脈與丘陵','連動降雨、河湖與生態'],['rain','降雨','保留海岸與高度'],
    ['river','河流與湖泊','保留原有雨量與高度'],['climate','氣候與群系','保留地形與水系'],
    ['plant','植被','保留地格與冰雪'],['all','全部可用圖層','保留海陸輪廓']
  ];
  for(const [key,name,hint] of actions){
    const button=document.createElement('button');button.dataset.workRoll=key;
    const note=document.createElement('span');note.textContent=hint;
    button.append(name,note);$('workParts').append(button);
    button.onclick=()=>roll(key,name);
  }
  function capability(){
    const {c}=current(),t=target(),synthetic=t.group!==undefined||t.form;
    const reshapes=data().reshapes||[],global=reshapes.find(row=>row.at===-1);
    const local=synthetic?null:reshapes.find(row=>row.at===t.at)||global;
    const loose=a=>a?.interior&&!a.limits;
    const ridge=!!(loose(local)||t.all&&reshapes.some(loose)||synthetic||!c.terrain||c.contour||c.heightPlan?.limits?.strength&&selected().terrain.alt.movable.some((v,i)=>v&&(t.all||plan.labels[i]===t.k)));
    const base=(c.contour||c.hydrology)?.water??!c.terrain?.layers.locked;
    const enabled=a=>a?.water==='on'||a?.water!=='off'&&base;
    return {ridge,water:enabled(local)||t.all&&reshapes.some(enabled),plant:!!c.environment.vegetation};
  }
  function updateScope(){
    const t=target(),allow=capability(),p=landPlan(),onIsland=t.form||t.group!==undefined;
    const noCoast=!!onIsland||t.at>=0&&selected().sourceLand&&!selected().sourceLand[t.at];
    if(panel==='workRemodel'){
      const blocked=!!onIsland||t.at>=0&&selected().remodelLand&&!selected().remodelLand[t.at];
      shape.sync(!!(blocked||!p.total));
      $('workNote').textContent=blocked?'請選擇原有陸塊，手動島嶼請在「島嶼」編輯。':
        !p.total?'全圖為水域，請先匯入或選取有陸地的世界。':
        t.all?'全圖重塑會取代各陸塊的重塑設定，原始圖和手動島嶼會保留。':
        '重塑所選陸塊，可在全圖重塑後繼續細調單一大陸。';
      return;
    }
    $('workNote').textContent=t.locked?'請先在「島嶼」解除鎖定。':
      panel==='workCoast'&&noCoast?'手動島嶼請到「島嶼」編輯輪廓，自動伴島請調整母島或全圖。':
      panel==='workCoast'&&t.all?'全圖預覽會取代各陸塊的自然化設定，套用前可取消。':
      panel==='workCoast'&&p.sizes[t.k]<Math.max(32,p.total*.1)?'想改小島的海岸，請取消勾選「保留原有小島輪廓」。':
      panel==='workCoast'&&data().coasts[0]?.at===-1?'以全圖自然化為基礎，只再調整這塊陸地。':
      t.all?'可點圖指定陸塊，也可在清單選擇一整組島嶼。':onIsland?'只調整所選島嶼，保留主島和伴島的位置。':
      '依河湖生成前的四向相連陸格判定範圍。';
    for(const button of $('workParts').children){
      const key=button.dataset.workRoll;
      button.disabled=!!(t.locked||!p.total||allow[key]===false||key==='river'&&!allow.water);
    }
    $('workRollNote').textContent=(!allow.ridge?'原圖高度固定，可在高度約束模式放寬誤差，或改選手動島嶼。':'')+
      (!allow.water?'此範圍的河湖已關閉或鎖定。':'')+
      (t.all?'全圖重算會略過鎖定的手動島嶼。':'');
    $('tryCoast').disabled=$('rollCoast').disabled=!!(noCoast||!p.total);
    const op=data().coasts.find(a=>a.at===t.at);
    $('workStrength').value=op?.strength??45;$('workShelf').value=op?.shelf??0;$('workKeep').checked=op?.keepIslands??true;
    outputs();
  }
  scope.onchange=()=>{togglePoint(false);dropTrial();updateScope();status('');};
  function draft(){
    const editingBase=['workRolls','workCoast','islandStudio'].includes(panel);
    return {...data(),origin,linked:editingBase?linked():data().linked};
  }
  function withWork(changes,input=current().c){
    // 忠實還原的分區在分析圖上直接修改，尚未寫入底圖參數。
    if(input.terrain&&!input.contour&&!input.elevation){
      const rules=(current().sourcePlan||current().divisions).overrides();
      if(rules.length||input.divisions)input={...input,divisions:rules};
    }
    const {reshapes=[],guards=[],sea=null,chain=false,...work}={...draft(),...changes};
    if(reshapes.length||guards.length||sea){
      return {...input,workshop:{...work,version:2,chain,reshapes,guards,sea}};
    }
    work.version=1;
    if(work.groups.length||work.rolls.length||work.coasts.length)return {...input,workshop:work};
    const {workshop,...base}=input;
    return base;
  }
  function finish(result,message,undo=true){
    const before=selected(),v=variant(result);
    const diff=difference(before.data,v.data);
    const state={work:true,workDiff:diff,view:'terrain',workUndo:undo?generate.snapshot(current(),before):null};
    dropTrial();togglePoint(false);
    accept(result,v,state);
    $('workChanges').disabled=false;option('workDiff',true);
    status(message+'。'+diff.message);notify(message);
  }
  function apply(input,label){
    job('正在重建'+label+'與相關圖層…',()=>finish(generate.run(input,current()),label+'已套用'));
  }
  const islands=MapLab.islandsUI({root:$('islandStudio'),current,groups,redraw,dice,notify,locate,setView,
    preview:next=>engine.preview(current(),next),
    apply:(next,label)=>{
      const updated=MapLab.islands.build(current().b,next);
      // 已刪除島嶼的個別重算不得套到之後同位置的新島。
      const old=new Set(forms().map(f=>f.body[0])),keep=new Set(updated.map(f=>f.body[0]));
      const rolls=data().rolls.filter(a=>!old.has(a.at)||keep.has(a.at));
      apply(withWork({groups:next,rolls}),label);
    }
  });
  function roll(part,name){
    const t=target(),p=landPlan(),allow=capability(),r=current();
    const affected=t.group!==undefined?forms().filter(f=>f.group===t.group).map(f=>f.body[0]):
      t.all?[-1,...forms().filter(f=>!f.locked).map(f=>f.body[0])]:[t.at];
    const rolls=data().rolls.map(row=>({...row})),all=part==='all';
    let input=r.c;
    for(const key of all?engine.layers:[part]){
      if(key==='river'&&!allow.water||key==='plant'&&!allow.plant||key==='ridge'&&!allow.ridge)continue;
      // 匯入高度的原有陸塊仍使用逐格上下界，不能用一般山脈覆蓋。
      if(key==='ridge'&&input.elevation&&t.group===undefined&&!t.form&&input.heightPlan?.limits?.strength){
        const source=t.all?undefined:p.sourceKey?p.sourceKey(t.k):p.get(t.k).key;
        if(source!==-1)input=MapLab.heightPlan.roll(input,key,source);
      }
      const salt=dice()||1;
      if(t.all)for(const row of rolls)if(row.at!==-1&&!p.manual.has(p.labels[row.at]))delete row[key];
      for(const at of affected){
        let row=rolls.find(a=>a.at===at);
        if(!row){row={at};rolls.push(row);}
        row[key]=salt;
      }
    }
    apply(withWork({rolls:rolls.filter(a=>Object.keys(a).length>1)},input),'重抽'+name);
  }
  function outputs(){
    $('workStrengthOut').value=$('workStrength').value+'%';
    $('workShelfOut').value=$('workShelf').value+'%';
  }
  for(const id of ['workStrength','workShelf','workKeep'])$(id).oninput=()=>{dropTrial();outputs();};
  function testCoast(randomize){
    const t=target(),previous=data().coasts.find(a=>a.at===t.at);
    const coasts=t.all?[]:data().coasts.filter(a=>a.at!==t.at);
    const strength=+$('workStrength').value,shelf=+$('workShelf').value;
    if((strength||shelf)&&coasts.length>=12)return notify('已達 12 筆自然化設定，請先將其他範圍的強度和密度歸零。');
    if(strength||shelf)coasts.push({at:t.at,strength,shelf,keepIslands:$('workKeep').checked,
      seed:!randomize&&previous?previous.seed:dice(),shelfSeed:!randomize&&previous?previous.shelfSeed:dice()});
    preview({coasts},'自然化');
  }
  function preview(changes,label){
    const input=withWork(changes);
    togglePoint(false);dropTrial();
    job('正在預覽'+label+'…',()=>{
      const result=generate.run(input,current()),v=variant(result),diff=difference(selected().data,v.data);
      let text='';
      if(label==='自然化'){
        const stats=v.coastStats;
        text=stats?'相對底圖，海岸新增 '+fmt(stats.added)+' 格、退縮 '+fmt(stats.removed)+' 格，伴島 '+stats.islets+' 座。':'已清除自然化。';
      }else if(label==='水深'){
        const [deep,near,shallow]=v.seaCounts;
        text='淺海 '+fmt(shallow)+'、近海 '+fmt(near)+'、深海 '+fmt(deep)+' 格。';
      }else if(v.remodelStats){
        const s=v.remodelStats;
        text='相對重塑前，新增陸地 '+fmt(s.added)+' 格、退縮 '+fmt(s.removed)+' 格，高度變動 '+
          fmt(s.raised+s.lowered)+' 格，河湖改變 '+fmt(s.changedWater)+' 格。';
      }
      trial={result,diff,label};
      $('coastActions').hidden=false;
      $('generatorExport').inert=$('saveConfig').inert=true;
      $('coastStats').textContent=text+'與目前地圖相比，'+diff.message;
      $('commitCoast').textContent='套用'+label;
      for(const key of ['workPreview','workDiff','workSeaView'])option(key,true);
      setView(label==='自然化'?'workDiff':label==='水深'?'workSeaView':'workPreview');
      $('coastActions').scrollIntoView({block:'nearest'});
      $('stage').scrollIntoView({block:'nearest'});
    });
  }
  const shape=MapLab.remodelUI({current,data,target,dice,locate,notify,setView,redraw,dropTrial,
    stopPoint:()=>togglePoint(false),preview:changes=>preview({...changes,chain:linked()},'重塑'),
    apply:(changes,label)=>apply(withWork(changes),label)});
  const sea=MapLab.oceanUI($('seaControls'),'workSea',reroll=>{
    dropTrial();seaReady();
    if(reroll)$('tryOcean').click();
  });
  function seaReady(){
    $('tryOcean').disabled=!sea.valid()||!selected().land.includes(0);
    const v=selected(),mode=$('workSeaMode').value,source=current().c.terrain?.layers.depth;
    const known=mode==='auto'&&v.land.every((t,i)=>t||(v.terrain.alt?v.terrain.alt.quality[i]:source&&!v.sourceLand?.[i]));
    $('rollOcean').disabled=$('tryOcean').disabled||known||['legacy','faithful'].includes(mode);
    $('workSeaReroll').disabled=!!known;
    if(known)$('workSeaNote').textContent='海格已有完整水深資料。選「自然生成」或「混合生成」即可重抽。';
    if(!v.land.includes(0))$('workSeaNote').textContent='這張地圖沒有可重算的海格。';
  }
  $('toOcean').onclick=()=>document.querySelector('[data-work-tab=workOcean]').click();
  $('seeSea').onclick=()=>{setView(trial?'workSeaView':'ocean');$('stage').scrollIntoView({block:'nearest'});};
  $('tryOcean').onclick=()=>preview({sea:sea.read()},'水深');
  $('rollOcean').onclick=()=>{
    sea.populate({...sea.read(),seed:dice()});
    $('tryOcean').click();
  };
  $('previewSea').onclick=()=>setView('workSeaView');
  $('restoreOcean').onclick=()=>apply(withWork({sea:null}),'原始水深');
  $('restoreShape').onclick=()=>apply(withWork({reshapes:[],chain:false}),'移除進階重塑');
  $('tryCoast').onclick=()=>testCoast(false);
  $('rollCoast').onclick=()=>testCoast(true);
  $('previewTiles').onclick=()=>setView('workPreview');
  $('previewDelta').onclick=()=>setView('workDiff');
  $('cancelCoast').onclick=dropTrial;
  $('commitCoast').onclick=()=>{if(trial)finish(trial.result,'已套用'+trial.label);};
  $('workUndo').onclick=()=>{
    if(!history)return;
    const before=history;
    job('正在還原調整前的地圖…',()=>{
      const {result,selected:v}=generate.restore(before,current());
      dropTrial();accept(result,v,{work:true,view:'terrain'});status('已復原上一步。');
    });
  };
  $('workChanges').onclick=()=>{
    dropTrial();setView($('view').value==='workDiff'?'terrain':'workDiff');
    $('stage').scrollIntoView({block:'nearest'});
  };
  function showOriginal(mode){
    function show(){
      option(mode,true);setView(mode);status(baseline.diff.message);
      $('stage').scrollIntoView({block:'nearest'});
    }
    if(baseline)return show();
    job('正在比對初始地圖…',()=>{
      const result=generate.run(engine.initial(current().c,origin)),v=variant(result);
      baseline={diff:difference(v.data,selected().data),image:MapLab.palette.render(v.data)};
      show();
    });
  }
  $('showOrigin').onclick=()=>showOriginal('workOrigin');
  $('diffOrigin').onclick=()=>showOriginal('workCompare');
  $('showCurrent').onclick=()=>setView('terrain');
  function confirm(label,body,run){
    modal(label,'<p>'+body+'</p><button class="wide primary" id="confirmRestore">確認'+label+'</button>');
    $('confirmRestore').onclick=run;
  }
  $('restoreWorld').onclick=()=>confirm('恢復初始地圖','這會移除初始地圖之後的全部調整，包含鎖定的島嶼。可復原上一步。',()=>{
    apply(engine.initial(current().c,origin),'初始地圖');
  });
  $('removeIslands').onclick=()=>confirm('清除手動島嶼','將移除全部手動島嶼與群島，包含已鎖定的島嶼。',()=>{
    const c={...current().c},centers=new Set(forms().map(f=>f.body[0]));
    if(c.adjust)c.adjust={...c.adjust,islands:[]};
    apply(withWork({groups:[],rolls:data().rolls.filter(a=>!centers.has(a.at))},c),'清除手動島嶼');
  });
  $('restoreCoast').onclick=()=>{
    const c={...current().c};
    if(!c.terrain){
      for(const key of ['coastSeed','detail','shape','arms','count','land','distribution','focus','depth','bay',
        'boundary','edges','islands','islandCount','islandScale','islandRange','islandPlain','seaLayout','bridge','channel','lock','style'])
        if(key in origin)c[key]=origin[key];
      if(c.adjust)c.adjust={...c.adjust,shelfSeed:origin.adjust?.shelfSeed||0,bridgeLine:origin.adjust?.bridgeLine||0};
    }
    const reshapes=(data().reshapes||[]).map(a=>({...a,coast:0})).filter(a=>a.interior||a.water!=='inherit');
    apply(withWork({coasts:[],reshapes},c),'原始海岸');
  };
  $('restoreRelief').onclick=()=>{
    const c={...current().c},base=engine.initial(c,origin);
    if(c.elevation){
      c.elevation=base.elevation;
      const record=c.heightPlan||MapLab.contour.emptyRolls();
      const next=MapLab.heightPlan.apply(c,base.heightPlan?.limits??null,restoreRidges(record,base.heightPlan));
      if(next.heightPlan)c.heightPlan=next.heightPlan;else delete c.heightPlan;
    }else if(c.terrain){
      if(base.contour){
        const record=c.contour||base.contour;
        c.contour={...base.contour,water:record.water,lakes:record.lakes,release:record.release,
          ...restoreRidges(record,base.contour)};
        c.divisions=base.divisions;
      }else delete c.contour;
      c.seed=base.seed;
    }else for(const key of ['ridgeSeed','relief','passes'])c[key]=base[key];
    const rolls=data().rolls.map(({ridge,...a})=>a).filter(a=>Object.keys(a).length>1);
    const reshapes=(data().reshapes||[]).map(a=>({...a,interior:0})).filter(a=>a.coast||a.water!=='inherit');
    apply(withWork({rolls,reshapes},c),'原始高度');
  };
  function restoreRidges(record,base){
    const local=record.local.map(a=>({...a,ridge:0})).filter(a=>a.river||a.climate||a.plant);
    for(const a of base?.local||[])if(a.ridge){
      const row=local.find(t=>t.key===a.key);
      if(row)row.ridge=a.ridge;else local.push({key:a.key,...MapLab.contour.emptyRolls().salts,ridge:a.ridge});
    }
    return {salts:{...record.salts,ridge:base?.salts.ridge||0},local};
  }
  return {sync,load,view,detail,pick,close,cancel,active,draw(ctx,x,y,s){islands.draw(ctx,x,y,s);shape.draw(ctx,x,y,s);}};
};
