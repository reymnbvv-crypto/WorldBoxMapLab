'use strict';
MapLab.adjustUI=({current,selected,accept,job,notify,setView,locate,redraw,dice})=>{
  const $=id=>document.getElementById(id),{adjust,generate}=MapLab;
  const tools=[
    ['coast','海岸細節','更新岸線與離島'],
    ['shelf','近岸島群','保留大陸及大島'],
    ['ridge','山脈與丘陵','連動水系與氣候'],
    ['river','河流與湖泊','保留原高度與降雨'],
    ['climate','氣候與群系','保留山脈與河網'],
    ['plant','植被','只改植被分布']
  ];
  const radius=$('islandRadius');
  let active=false,center,seed,outline,undo;
  const showStatus=t=>{$('adjustStatus').textContent=t;};
  function cancel(){
    if(!active)return false;
    active=false;center=outline=null;
    $('stage').classList.remove('placing');
    $('studioActions').inert=false;
    $('rerolls').hidden=false;
    $('islandEditor').hidden=true;$('addIsland').hidden=false;
    redraw();return true;
  }
  function reset(){
    cancel();undo=null;showStatus('');
  }
  function sync(dirty){
    const r=current(),compatible=r.c.version==='0.6.11',islands=r.c.adjust?.islands||[];
    const blocked=dirty||!compatible;
    if(blocked)cancel();
    $('adjustTools').hidden=blocked;
    $('adjustHint').textContent=dirty?'請先套用變更，再調整目前的地圖。':
      !compatible?'請先在「風格」切換至 v0.6.11 地形，再套用設定。':'保留世界種子和選定方案。點選類別即可重算。';
    $('undoAdjust').disabled=blocked||!undo;
    $('islandCount').textContent='已加 '+islands.length+' 座';
    $('addIsland').disabled=islands.length>=adjust.limit;
    $('addIsland').title=$('addIsland').disabled?'每個世界最多新增 '+adjust.limit+' 座島嶼':'';
    $('addedIslands').replaceChildren();
    islands.forEach(({x,y,r:radius},j)=>{
      const btn=document.createElement('button'),hint=document.createElement('span');
      btn.textContent='定位島嶼 '+(j+1)+' ↗';
      hint.textContent='('+x+', '+y+') · 半徑 '+radius;
      btn.append(hint);
      btn.onclick=()=>{cancel();setView('terrain');locate(y*r.b.w+x);};
      $('addedIslands').append(btn);
    });
  }
  function apply(c,label){
    job('正在重算'+label+'與相關圖層…',()=>{
      const original=current(),before=selected();
      const next=generate.run(c,original),after=next.list.find(v=>v.id===before.id);
      const same=after.data.plantCount===before.data.plantCount&&
        after.data.tiles.every((id,i)=>after.data.map[id]===before.data.map[before.data.tiles[i]]&&
          after.data.plants[i]===before.data.plants[i]&&after.data.ice.has(i)===before.data.ice.has(i));
      const last=generate.snapshot(original,before);
      accept(next,after);
      undo=last;$('undoAdjust').disabled=false;
      const msg=same?'已重算'+label+'，目前方案的地格與植被沒有變動。':'已更新'+label+'，保留「'+generate.names[after.id]+'」。';
      showStatus(msg);notify(msg);
    });
  }
  $('undoAdjust').onclick=()=>job('正在還原上一步…',()=>{
    const {result,selected}=generate.restore(undo,current());
    accept(result,selected);notify('已還原上一次調整前的世界');
  });
  for(const [id,title,hint] of tools){
    const button=document.createElement('button');
    button.dataset.part=id;
    button.innerHTML=title+'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 5v6h-6m6 0a9 9 0 1 0-2 7"/></svg><span>'+hint+'</span>';
    button.onclick=()=>{
      const r=current();
      if(id==='shelf'&&!r.c.islands){notify('請先到「山川」提高近岸島群數值');return;}
      if(id==='plant'&&!r.c.environment.vegetation){notify('請先到「環境」提高植被密度');return;}
      cancel();
      const input=adjust.reroll(r,id,1+dice()%9999999);
      if(id==='plant')setView('plants');
      else if(id==='climate')setView('biomes');
      else setView('terrain');
      apply(input,title);
    };
    $('rerolls').append(button);
  }
  const spec=()=>({...center,r:+radius.value,seed});
  function preview(){
    const r=current(),status=$('islandStatus');
    $('islandRadiusValue').value=radius.value+' 格';
    $('centerLabel').textContent=center?'X '+center.x+'　Y '+center.y:'請點選海面';
    outline=null;$('confirmIsland').disabled=true;
    status.classList.remove('invalid');
    status.textContent='在地圖點一下可設定或更換中心。';
    if(center)try{
      outline=adjust.shape(r.b,spec());
      adjust.check(r.b,outline.body,r.shore);
      for(const v of r.list)adjust.check(r.b,outline.body,v.land,v.protect);
      $('confirmIsland').disabled=false;
      status.textContent='預計新增 '+outline.body.length.toLocaleString('en-US')+' 格陸地。可再點海面移動中心。';
    }catch(e){status.textContent=e.message;status.classList.add('invalid');}
    redraw();
  }
  $('addIsland').onclick=()=>{
    active=true;center=null;seed=dice();
    radius.max=adjust.maxRadius(current().b);
    $('stage').classList.add('placing');
    $('studioActions').inert=true;
    $('rerolls').hidden=true;
    $('islandEditor').hidden=false;$('addIsland').hidden=true;
    showStatus('');setView('terrain');preview();
    $('stage').scrollIntoView({block:'nearest'});
  };
  $('islandAgain').onclick=()=>{seed=dice();preview();};
  radius.oninput=preview;
  $('cancelIsland').onclick=cancel;
  $('confirmIsland').onclick=()=>apply(adjust.add(current(),spec()),'島嶼');
  function place(pt){
    if(!active||!pt)return false;
    center=pt;preview();
    $('islandEditor').scrollIntoView({block:'nearest'});
    return true;
  }
  function draw(ctx,x,y,s){
    if(!active||!center)return;
    const {w,h}=current().b,cx=x+s*(center.x+.5),cy=y+s*(h-center.y-.5);
    const color=$('confirmIsland').disabled?'#ff9575':'#75ffcb';
    ctx.save();
    ctx.fillStyle=color;ctx.globalAlpha=.65;
    if(outline)for(const i of outline.body)ctx.fillRect(x+s*(i%w),y+s*(h-1-Math.floor(i/w)),s,s);
    ctx.globalAlpha=1;ctx.lineWidth=2;ctx.strokeStyle=color;
    ctx.setLineDash([5,3]);ctx.beginPath();ctx.arc(cx,cy,s*radius.value,0,2*Math.PI);ctx.stroke();
    ctx.beginPath();ctx.arc(cx,cy,4,0,2*Math.PI);ctx.fillStyle='#0b2536';ctx.fill();
    ctx.setLineDash([]);ctx.strokeStyle='white';ctx.stroke();ctx.restore();
  }
  return {sync,place,draw,cancel,reset};
};
