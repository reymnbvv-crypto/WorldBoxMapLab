'use strict';
// 進階重塑的面板與地圖保護圈。草稿只有按下套用才成為可重播的設定。
MapLab.remodelUI=({current,data,target,dice,preview,apply,dropTrial,notify,locate,setView,redraw,stopPoint})=>{
  const $=id=>document.getElementById(id);
  const visible=()=>!$('workRemodel').hidden&&!$('workshop').hidden;
  const entries=()=>data().reshapes||[];
  const seedFields=[$('shapeCoastSeed'),$('shapeLandSeed')];
  const slider=id=>+$(id).value;
  let guards=[],placing=false,show=true,disabled=false;
  function toggle(on){
    placing=on;
    $('placeGuard').setAttribute('aria-pressed',on);
    $('placeGuard').textContent=on?'結束新增':'點圖新增';
    $('stage').classList.toggle('placing',on);
  }
  function cancel(){
    if(!placing)return false;
    toggle(false);return true;
  }
  function guardList(){
    $('guardCount').textContent=guards.length+' / 32';
    $('guardList').replaceChildren();
    for(const [j,g] of guards.entries()){
      const row=document.createElement('div'),go=document.createElement('button'),remove=document.createElement('button');
      row.className='row';go.className=remove.className='link';
      go.textContent=(j+1)+'　('+g.x+', '+g.y+')　半徑 '+g.r;
      go.title='定位保護區';
      go.onclick=()=>{locate(g.y*current().b.w+g.x);$('stage').scrollIntoView({block:'nearest'});};
      remove.textContent='移除';remove.setAttribute('aria-label','移除第 '+(j+1)+' 處保護區');
      remove.onclick=()=>{dropTrial();guards.splice(j,1);guardList();};
      row.append(go,remove);$('guardList').append(row);
    }
    $('placeGuard').disabled=guards.length>=32;
    $('clearGuards').disabled=!guards.length;
    $('saveGuards').disabled=JSON.stringify(guards)===JSON.stringify(data().guards||[]);
    if(guards.length>=32)toggle(false);
    $('toggleGuards').setAttribute('aria-pressed',show);
    $('toggleGuards').textContent=show?'隱藏範圍':'顯示範圍';
    redraw();
  }
  function place(pt){
    if(!placing||!visible())return false;
    dropTrial();show=true;
    guards.push({x:pt.x,y:pt.y,r:slider('guardRadius')});
    guardList();notify('已加入第 '+guards.length+' 處保護區草稿');
    return true;
  }
  function draw(ctx,x,y,s){
    if(!visible()||!show||!guards.length)return;
    const {w,h}=current().b;
    ctx.save();ctx.beginPath();ctx.rect(x,y,w*s,h*s);ctx.clip();
    ctx.lineWidth=1.5;ctx.strokeStyle='#6bffe8';ctx.fillStyle='#1db8ae30';
    ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    for(const [j,g] of guards.entries()){
      const u=x+(g.x+.5)*s,v=y+(h-g.y-.5)*s;
      ctx.beginPath();ctx.arc(u,v,(g.r+.5)*s,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.save();ctx.fillStyle='#13353e';ctx.beginPath();ctx.arc(u,v,10,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#a2ffed';ctx.fillText(j+1,u,v);ctx.restore();
    }
    ctx.restore();
  }
  function update(){
    for(const id of ['keepCoast','keepHeight'])$(id+'Out').value=$(id).value+'%';
    $('guardRadiusOut').value=$('guardRadius').value+' 格';
    const limit=$('shapeLimits').checked;
    $('shapeLimitNote').classList.toggle('unbound',!limit);
    $('shapeLimitNote').textContent=!limit?'已放寬高度限制，重塑可超出原始標尺的誤差範圍。原始取樣仍會保留。':
      current().c.heightPlan?.limits||current().c.terrain?.layers.minZ?'高度只在各格允許的範圍內變化。':
      '保留原圖高度。若要重塑已有陸地的山系，請取消勾選。';
    const bad=seedFields.some(input=>!input.validity.valid);
    $('tryShape').disabled=$('rollShape').disabled=disabled||bad;
    $('shapeHint').textContent=bad?'請使用 0 至 4,294,967,295 的整數種子。':
      $('shapeWater').value==='on'?'新河湖可能占用原始陸格，保護區內不變。':
      '重塑會沿新地勢重算降雨、河湖與生態。先預覽，可隨時取消。';
  }
  function populate(a){
    $('keepCoast').value=100-a.coast;$('keepHeight').value=100-a.interior;
    $('shapeStyle').value=a.style;$('shapeWater').value=a.water;
    $('shapeLimits').checked=a.limits;$('shapeIslands').checked=a.keepIslands;
    seedFields[0].value=a.coastSeed;seedFields[1].value=a.landSeed;
    update();
  }
  function fresh(){
    return {...MapLab.remodel.defaults(),coastSeed:dice(),landSeed:dice()};
  }
  function reset(){
    toggle(false);
    guards=(data().guards||[]).slice();show=true;
    const {w,h}=current().b;
    $('guardRadius').max=Math.max(w,h);
    $('guardRadius').value=Math.max(3,Math.round(Math.min(w,h)*.06));
    guardList();
  }
  function sync(disable){
    cancel();
    const {c}=current(),t=target(),row=entries().find(a=>a.at===t.at);
    disabled=disable;
    $('shapeLimitsBox').hidden=!(c.elevation||c.terrain?.layers.z||c.terrain?.layers.minZ);
    $('removeShape').hidden=t.all?!entries().length:!row;
    $('removeShape').textContent=t.all?'移除全部進階重塑':'移除此陸塊的重塑';
    populate(row||fresh());
    redraw();
  }
  function test(){
    if($('tryShape').disabled)return;
    const t=target(),rows=t.all?[]:entries().filter(a=>a.at!==t.at);
    if(rows.length>=12)return notify('已達 12 筆重塑設定，請先移除其他範圍的重塑。');
    const row={at:t.at,coast:100-slider('keepCoast'),interior:100-slider('keepHeight'),
      coastSeed:seedFields[0].valueAsNumber,landSeed:seedFields[1].valueAsNumber,style:$('shapeStyle').value,
      water:$('shapeWater').value,keepIslands:$('shapeIslands').checked,limits:$('shapeLimits').checked};
    if(row.coast||row.interior||row.water!=='inherit')rows.push(row);
    cancel();
    preview({reshapes:rows,guards:guards.slice()});
  }
  $('workRemodel').oninput=e=>{
    if(e.target!==$('guardRadius'))dropTrial();
    update();
  };
  $('resetShape').onclick=()=>{dropTrial();populate(fresh());};
  $('tryShape').onclick=test;
  for(const [j,id] of ['rollShapeCoast','rollShapeLand','rollShape'].entries())$(id).onclick=()=>{
    if(disabled)return;
    dropTrial();
    for(const [k,input] of seedFields.entries())if(j===2||k===j)input.value=dice();
    update();test();
  };
  $('placeGuard').onclick=()=>{
    if(placing)return toggle(false);
    dropTrial();stopPoint();toggle(true);setView('terrain');
    $('stage').scrollIntoView({block:'nearest'});
    notify('點選要保護的區域，按 Esc 或「結束新增」停止');
  };
  $('toggleGuards').onclick=()=>{show=!show;guardList();};
  $('clearGuards').onclick=()=>{dropTrial();guards=[];guardList();};
  $('saveGuards').onclick=()=>{cancel();dropTrial();apply({guards:guards.slice()},'保護區');};
  $('removeShape').onclick=()=>{
    const t=target();
    apply({reshapes:t.all?[]:entries().filter(op=>op.at!==t.at)},'移除重塑');
  };
  return {sync,reset,place,cancel,draw};
};
