'use strict';
// Preview a disposable list of groups. Nothing is written back until the host
// accepts a complete world, including its channel and land checks.
MapLab.islandsUI=({root,current,groups,apply,preview,redraw,dice,notify,locate,setView})=>{
  const {islands}=MapLab;
  const $=id=>root.querySelector('#is'+id);
  const idFor=k=>k[0].toUpperCase()+k.slice(1);
  const input=(key,title,min,max)=>'<label>'+title+'<input type="number" id="is'+idFor(key)+'" min="'+min+'" max="'+max+'" step="1"></label>';
  const select=(key,title,choices)=>'<label>'+title+'<select id="is'+idFor(key)+'">'+
    Object.entries(choices).map(([value,text])=>'<option value="'+value+'">'+(Array.isArray(text)?text[0]:text)+'</option>').join('')+'</select></label>';
  const sliders={rough:'海岸複雜度',density:'分布密度',variation:'大小差異',scatter:'排列不規則度',bend:'彎曲程度'};
  const slider=([key,title])=>'<label class="slider"><span>'+title+'<output></output></span>'+
    '<input type="range" id="is'+idFor(key)+'" min="0" max="100"></label>';
  root.innerHTML=`
    <section id="isManage">
      <div class="row"><h2>手動島嶼</h2><span class="tag" id="isSummary"></span></div>
      <p class="muted">先選單島或群島，再到海面點選中心。確認前可移動和重抽。</p>
      <div class="row isButtons"><button type="button" class="wide" id="isNew">新增單島</button>
        <button type="button" class="wide" id="isGroup">新增群島</button></div>
      <div id="isSaved" hidden>
        <label>選擇已加入的島嶼<select id="isList"></select></label>
        <p class="muted" id="isInfo"></p>
        <div class="row isActions">
          <button type="button" id="isLocate" class="link">定位</button><button type="button" id="isEdit" class="link">移動／編輯</button>
          <button type="button" id="isLock" class="link">鎖定</button><button type="button" id="isDelete" class="link">刪除</button>
        </div>
        <p class="muted">鎖定後須先解鎖才能移動、編輯或刪除。單島與伴島會一起調整。</p>
      </div>
    </section>
    <section id="isDraft" hidden>
      <div class="row"><h2 id="isHeading"></h2><button type="button" class="link" id="isCancel">取消</button></div>
      <p class="muted" id="isGuide"></p>
      <div class="row" id="isPosition">
        ${input('x','中心 X',0,1471)}${input('y','中心 Y',0,1471)}
        <button type="button" id="isPick" class="link">到地圖</button>
      </div>
      <div class="row">${select('type','排列方式',islands.patterns)}
        ${select('terrain','地勢',islands.terrains)}</div>
      <div class="row">${select('shape','輪廓',islands.shapes)}
        ${input('r','主島半徑（格）',2,128)}${input('area','主島面積（格）',10,18022)}</div>
      <label class="tick"><input id="isByArea" type="checkbox">指定主島面積</label>
      <div class="row">${input('count','主島數量',1,10)}${input('companions','伴島數量',0,24)}
        ${input('gap','水道（格）',1,5)}</div>
      <div class="row isButtons">
        <button type="button" class="wide" id="isAgain">整組重抽</button>
        <button type="button" class="wide" id="isCompanionsAgain">只重抽伴島</button>
      </div>
      <details id="isTuning">
        <summary>方向、密度與種子</summary>
        <div class="row">${input('angle','方向（度）',-1,359)}
          <button type="button" class="link" id="isAxis">點兩端定方向</button></div>
        <p class="muted">−1 隨機，0° 向東，90° 向北。以兩端的中點為中心。弧形和線形島鏈會依兩端距離估算主島半徑。</p>
        ${Object.entries(sliders).map(slider).join('')}
        <div class="row">${input('seed','主島種子',0,4294967295)}${input('companionSeed','伴島種子',0,4294967295)}</div>
      </details>
      <p class="muted" id="isStatus" role="status"></p>
      <button type="button" id="isApply" class="primary wide" disabled>確認新增</button>
    </section>`;
  const {clamp}=MapLab.core;
  const fields=['x','y','type','r','area','angle','terrain','shape','count','companions','gap','seed','companionSeed',...Object.keys(sliders)];
  let editing=null,outlines=[],removed=[],draft=null,axis=false,first=null;
  function placing(on){
    document.getElementById('stage').classList.toggle('placing',on);
    document.getElementById('saveConfig').inert=document.getElementById('generatorExport').inert=on;
  }
  const active=()=>editing!==null;
  const isSingle=()=>$('Type').value==='single';
  const selected=()=>groups()[+$('List').value];
  const show=(key,on)=>{$(key).closest('label').hidden=!on;};
  function describe(){
    const g=selected();if(!g)return;
    $('Info').textContent='中心 ('+g.x+', '+g.y+') · '+islands.terrains[g.terrain]+
      ' · 主島 '+g.count+' 座 · 伴島 '+g.companions+' 座';
    $('Lock').textContent=g.locked?'解鎖':'鎖定';
    $('Edit').disabled=$('Delete').disabled=g.locked;
  }
  function sync(){
    if(active())return;
    const all=groups(),idx=+$('List').value;
    $('Summary').textContent=all.length+' 組 · '+all.reduce((n,g)=>n+g.count+g.companions,0)+' 座';
    $('Saved').hidden=!all.length;
    $('New').disabled=$('Group').disabled=all.length>=islands.limit;
    $('List').replaceChildren(...all.map((g,j)=>new Option((j+1)+' · '+islands.title(g)+(g.locked?' · 已鎖定':''),j)));
    if(all.length)$('List').value=Math.min(idx,all.length-1);
    describe();
  }
  function cancel(){
    if(!active())return false;
    const j=editing;
    editing=null;outlines=[];removed=[];draft=first=null;axis=false;
    $('Draft').hidden=true;$('Manage').hidden=false;
    placing(false);
    sync();
    if(groups()[j]){$('List').value=j;describe();}
    redraw();
    return true;
  }
  function center(){
    const x=$('X').valueAsNumber,y=$('Y').valueAsNumber;
    return Number.isInteger(x)&&Number.isInteger(y)?{x,y}:null;
  }
  function write(g){
    for(const k of fields)if(g[k]!==undefined)$(idFor(k)).value=g[k];
  }
  function settings(){
    const g={};
    for(const k of fields){
      const el=$(idFor(k));
      g[k]=el.tagName==='SELECT'?el.value:el.valueAsNumber;
    }
    if(!isSingle()||!$('ByArea').checked)g.area=0;
    if(g.area)g.r=clamp(Math.round(Math.sqrt(g.area/2)),2,+$('R').max);
    return g;
  }
  function tune(){
    const single=isSingle(),satellites=+$('Companions').value>0;
    show('Count',!single);show('Gap',satellites||!single);
    show('ByArea',single);show('Area',single&&$('ByArea').checked);show('R',!single||!$('ByArea').checked);
    show('CompanionSeed',satellites);
    show('Density',satellites||!single);show('Variation',satellites||!single);
    show('Scatter',!single);show('Bend',!single&&$('Type').value!=='linear');
    $('Again').textContent=single&&!satellites?'重抽輪廓':'整組重抽';
    $('CompanionsAgain').hidden=!satellites;
    for(const key of Object.keys(sliders)){
      const el=$(idFor(key));el.closest('label').querySelector('output').value=el.value+'%';
    }
    $('Axis').textContent=axis?'取消定向':'點兩端定方向';
    $('Guide').textContent=axis?(first?'再點地圖上的終點。':'點地圖上的起點。'):
      '在海面點選中心，或輸入左下起算的座標。綠色是主島，金色是伴島，紅色表示位置有衝突。';
  }
  function update(){
    tune();outlines=[];removed=[];draft=null;$('Apply').disabled=true;
    const status=$('Status'),b=current().b;
    status.classList.remove('invalid');
    if(axis)status.textContent=$('Guide').textContent;
    else if(!center())status.textContent='請設定中心座標 X 和 Y。';
    else try{
      const next=groups().slice();next[editing]=settings();
      const valid=islands.validate(next,b.w,b.h);
      const pick=forms=>forms.filter(f=>f.group===editing);
      outlines=pick(preview(valid));
      draft=valid;$('Apply').disabled=false;
      const area=outlines.reduce((n,f)=>n+f.body.length,0);
      if(editing<groups().length){
        const nextCells=new Uint8Array(b.w*b.h);
        for(const f of outlines)for(const i of f.body)nextCells[i]=1;
        for(const f of current().forms)if(f.group===editing)for(const i of f.body)if(!nextCells[i])removed.push(i);
      }
      status.textContent='預覽 '+outlines.length+' 座島嶼，共 '+area.toLocaleString('en-US')+' 格陸地。'+
        (removed.length?'橘色標示將移除的舊輪廓。':'');
    }catch(e){
      status.textContent=e.message;status.classList.add('invalid');
      // Show the rejected footprint in red if the geometry itself is valid.
      try{outlines=islands.build(b,[settings()]);}catch{outlines=[];}
    }
    redraw();
  }
  function toMap(){document.getElementById('stage').scrollIntoView({block:'nearest'});}
  function start(j,type){
    const b=current().b,original=groups()[j];
    if(original?.locked){notify('請先解鎖這組島嶼。');return;}
    editing=j;axis=false;first=null;
    const g=original||{...islands.defaults(type,dice()),x:'',y:'',r:type==='single'?14:Math.max(4,Math.min(12,Math.round(Math.min(b.w,b.h)/36)))};
    $('X').max=b.w-1;$('Y').max=b.h-1;
    $('R').max=islands.maxRadius(b);
    $('Area').max=Math.floor(islands.maxRadius(b)**2*1.1);
    write({...g,area:g.area||Math.min(+$('Area').max,2*g.r*g.r)});
    $('ByArea').checked=!!g.area;
    $('Tuning').open=false;
    $('Heading').textContent=original?'編輯第 '+(j+1)+' 組':'新增島嶼';
    $('Apply').textContent=original?'確認更新':'確認新增';
    $('Manage').hidden=true;$('Draft').hidden=false;
    placing(true);
    setView('terrain');update();
    // 編輯時保留目前倍率，避免自動放大後看不到島鏈兩端。
    toMap();
  }
  function place(pt){
    if(!active()||!pt)return false;
    if(axis){
      if(!first){first=pt;update();return true;}
      if(pt.x===first.x&&pt.y===first.y){notify('起點與終點需選不同位置。');return true;}
      write({x:Math.round((pt.x+first.x)/2),y:Math.round((pt.y+first.y)/2),
        angle:(360+Math.round(Math.atan2(pt.y-first.y,pt.x-first.x)*180/Math.PI))%360});
      if(['arc','linear'].includes($('Type').value)){
        const length=Math.hypot(pt.x-first.x,pt.y-first.y),count=+$('Count').value;
        const spacing=2.84-.0109*+$('Density').value;
        const r=(length-(count-1)*+$('Gap').value)/(2+Math.max(0,count-1)*spacing*.9);
        write({r:clamp(Math.round(r),2,+$('R').max)});
      }
      first=null;axis=false;
    }else write({x:pt.x,y:pt.y});
    update();$('Apply').scrollIntoView({block:'nearest'});
    return true;
  }
  function draw(ctx,x,y,s){
    if(!active())return;
    const p=axis?first:center();
    if(!p)return;
    const {w,h}=current().b;
    const cx=x+s*(p.x+.5),cy=y+s*(h-p.y-.5);
    ctx.save();
    const color=draft||axis?'#72ffca':'#ff8e6d';
    ctx.globalAlpha=.76;
    ctx.fillStyle='#ff8960';
    for(const i of removed)ctx.fillRect(x+i%w*s,y+(h-1-Math.floor(i/w))*s,s,s);
    for(const f of outlines){
      ctx.fillStyle=draft&&!f.main?'#ffdd8d':color;
      for(const i of f.body)ctx.fillRect(x+i%w*s,y+(h-1-Math.floor(i/w))*s,s,s);
    }
    ctx.globalAlpha=1;ctx.lineWidth=2;ctx.setLineDash([3,3]);ctx.strokeStyle=color;
    ctx.beginPath();ctx.arc(cx,cy,10,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle='#101c29';ctx.strokeStyle='white';ctx.beginPath();
    ctx.arc(cx,cy,3,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();
  }
  $('New').onclick=()=>start(groups().length,'single');
  $('Group').onclick=()=>start(groups().length,'arc');
  $('List').onchange=describe;
  $('Locate').onclick=()=>{const g=selected();locate(g.x+g.y*current().b.w);toMap();};
  $('Edit').onclick=()=>start(+$('List').value);
  $('Lock').onclick=()=>{
    const next=groups().slice(),j=+$('List').value;
    next[j]={...next[j],locked:!next[j].locked};
    apply(next,next[j].locked?'鎖定島嶼':'解鎖島嶼');
  };
  $('Delete').onclick=()=>{
    if(selected().locked)return;
    const next=groups().slice();next.splice(+$('List').value,1);
    apply(next,'刪除島嶼');
  };
  $('Pick').onclick=toMap;
  $('Axis').onclick=()=>{axis=!axis;first=null;update();if(axis)toMap();};
  $('Cancel').onclick=cancel;
  $('Draft').oninput=e=>{
    if(e.target===$('Type')){
      const {count,companions,density,bend,rough}=islands.defaults($('Type').value,+$('Seed').value);
      write({count,companions,density,bend,rough});
    }
    update();
  };
  $('Again').onclick=()=>{write({seed:dice(),companionSeed:dice()});update();};
  $('CompanionsAgain').onclick=()=>{write({companionSeed:dice()});update();};
  $('Apply').onclick=()=>{if(draft)apply(draft,editing<groups().length?'更新島嶼':'新增島嶼');};
  return {sync,cancel,place,draw,active};
};
