'use strict';
MapLab.styleUI=({fields,environment,update,modal,tab,current,rank})=>{
  const $=id=>document.getElementById(id);
  const {styles}=MapLab,{ids,labels,axes}=styles;
  const descriptions=['平原集中，外圍山系保留通往低地的缺口。','深灣與半島交錯，多片中型腹地向沿岸延伸。','高地與平原隔山相望，河谷穿過山脊。','內海與沿岸腹地環繞狹口，連向外海。','地形自由發展，預設沿用原貌，保留天然隔離。'];
  // Small cartographic keys, kept local so file:// views need no external assets.
  const keys=[
    ['M3 18L9 13 12 5 23 6 29 3 37 6 46 5 50 9 59 10 66 18 62 24 56 25 58 30 37 34 31 31 18 33 11 28 5 27Z','M13 16L18 10 23 13 28 8 36 11M15 22L20 25 26 24 29 29','M26 17Q39 21 45 18T68 20'],
    ['M4 10L14 5 22 7 27 2 39 5 45 3 62 5 67 11 58 14 53 11 50 15 56 21 62 21 65 27 56 32 52 25 42 20 38 23 44 31 38 34 30 23 32 15 23 19 24 25 18 30 9 29 12 21 18 20 16 15 6 18Z','M19 11L25 10 29 14M35 17L39 13 45 14','M39 5L36 9 38 12 31 16'],
    ['M6 8L19 4 26 6 33 3 45 6 56 5 60 9 56 13 62 17 53 19 57 25 49 30 38 33 28 29 22 33 12 29 6 21 10 15Z M61 25L66 19 68 26 62 31Z','M12 10L17 14 17 20 13 24M27 8L31 14 29 17M29 23L34 27 39 28','M19 19Q26 23 34 19T47 19L56 23'],
    ['M3 12L12 5 30 6 38 3 56 6 63 13 67 25 58 32 45 30 32 34 13 31 4 26 9 22 19 20 28 25 45 24 54 19 51 14 42 13 38 17 32 13 21 14 17 18 10 18Z M28 19L34 17 36 21 29 21Z','M16 11L22 9 26 11M45 28L54 27 59 22','M41 4L42 9 45 14'],
    ['M5 22L8 16 16 16 22 9 19 5 31 4 40 11 37 18 29 21 25 30 19 33 13 28 14 23Z M45 14L51 9 59 8 66 14 60 17 63 24 54 30 42 25 48 22Z M36 26L40 31 35 34 32 30Z','M16 24L20 18 28 15 32 9M51 14L53 19 57 22','M22 8L25 12 21 15 22 20 27 22'],
    ['M5 13L15 6 29 4 36 8 26 16 16 17 11 22 4 21Z M38 9L51 4 62 9 64 16 59 20 52 15 42 18 33 14Z M21 24L33 18 45 21 55 28 43 33 34 29 19 32 11 27Z','M18 11L24 8 28 10M42 11L50 9 55 12','M31 20L37 24 47 23']
  ];
  $('styleCards').innerHTML=keys.map(([a,b,c],j)=>'<button type="button" data-style="'+(ids[j]||'mix')+'"><svg viewBox="0 0 70 36" aria-hidden="true"><path fill="#8fbc85" d="'+a+'"/><path stroke="#e3c292" stroke-width="4" fill="none" d="'+b+'"/><path fill="none" stroke="#246588" stroke-width="1.8" d="'+c+'"/></svg>'+(labels[j]?labels[j]+'型':'自訂混合')+'</button>').join('');
  const slider=(id,label)=>'<label class="slider"><span>'+label+'<output id="'+id+'Out"></output></span><input id="'+id+'" type="range" min="0" max="100"></label>';
  $('mixInputs').innerHTML=labels.map((x,i)=>slider('mix'+i,x)).join('');
  $('layoutChoice').innerHTML+=ids.map((key,i)=>'<option value="'+key+'">'+labels[i]+'型</option>').join('');
  const input=key=>document.querySelectorAll('[data-style]').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.style===key));
  const rules=['sea','plain','basin'],checkbox=k=>$('must'+k[0].toUpperCase()+k.slice(1));
  let selected='C',weights=null,preference=null;
  const regional=()=>MapLab.atlas.supports($('terrainVersion').value);
  fields.bay.addEventListener('input',()=>{preference=fields.bay.value;});
  function read(){
    if(selected==='legacy'||$('classic').checked)return null;
    const mix=ids.map((id,i)=>selected==='mix'?+$('mix'+i).value:100*+(selected===id));
    return {mix,main:selected==='mix'?$('layoutChoice').value:'auto',spread:+$('spread').value,weights,
      ...Object.fromEntries(rules.map(k=>[k,checkbox(k).checked]))};
  }
  function sync(){
    const s=read();
    input(s?selected:'legacy');
    $('stylePanel').hidden=!s;
    $('blend').hidden=selected!=='mix';
    const forced=s&&(styles.lead(s)===3||s.sea);
    fields.bay.dataset.lastLead=s?styles.lead(s):-1;
    fields.bay.disabled=!!forced;
    if(!s){$('styleHint').textContent='目前沿用舊版地形。選取上方風格可切換至新版。';return;}
    $('spreadValue').value=s.spread+'%';
    $('ruleCount').textContent=rules.filter(k=>s[k]).length||'';
    const fractions=styles.factors(s);
    ids.forEach((_,j)=>$('mix'+j+'Out').value=s.mix[j]+' · '+(100*fractions[j]).toFixed(1)+'%');
    $('styleHint').textContent=(selected==='mix'?'主構圖 · '+labels[styles.lead(s)]+'型　':'')+descriptions[styles.lead(s)];
    $('mixSummary').textContent=s.mix.some(Boolean)?'比例自動換算。同分時依上方順序選主構圖。':'請至少選取一種風格。';
  }
  function populate(s){
    const v=s||styles.defaults;
    selected=!s?'legacy':v.main==='auto'&&v.mix.filter(Boolean).length===1&&v.mix.includes(100)?ids[styles.lead(v)]:'mix';
    $('layoutChoice').value=v.main;
    ids.forEach((_,i)=>$('mix'+i).value=v.mix[i]);
    $('spread').value=v.spread;
    weights=v.weights?.slice()||null;
    for(const k of rules)checkbox(k).checked=v[k];
    if(!s||!(s.sea||styles.lead(s)===3))
      preference=!regional()&&s&&styles.lead(s)===1&&fields.bay.value==='double'?null:fields.bay.value;
    sync();
  }
  function applyPreset(previous){
    const s=read(),lead=styles.lead(s);
    fields.bay.value=s.sea||lead===3?'inner':regional()?preference||'none':lead===1?'double':'none';
    if(lead===4)fields.mode.value='natural';
    else if(previous===4&&fields.mode.value==='natural')fields.mode.value='balance';
  }
  for(const btn of $('styleCards').children)btn.onclick=()=>{
    const prev=read();
    if($('classic').checked){$('classic').checked=false;$('classic').dispatchEvent(new Event('input',{bubbles:true}));}
    selected=btn.dataset.style;
    if(selected==='mix'&&prev&&prev.mix.filter(Boolean).length===1){
      const k=styles.lead(prev);
      ids.forEach((_,i)=>$('mix'+i).value=i===k?70:i===(k===3?2:3)?30:0);
      $('layoutChoice').value='auto';
    }
    weights=null;applyPreset(prev?styles.lead(prev):-1);update();
  };
  $('stylePanel').oninput=e=>{
    const el=e.target,old=fields.bay.dataset.lastLead;
    if(el.id.startsWith('mix')||el.id==='layoutChoice'||el.id==='mustSea'||el.id==='terrainVersion')applyPreset(Number(old));
    update();
  };
  $('jumpScores').onclick=()=>tab('traffic');
  function stats(result){
    $('localStats').innerHTML=!result.c.style?'':'<div class="row"><h3>成圖參數</h3><button class="link" id="showCores">查看骨架</button></div>'+
      '<table class="areas"><thead><tr><th>核心</th><th>灣岸</th><th>山勢</th><th>平原</th><th>集水</th></tr></thead><tbody>'+
      result.b.plans.map((p,i)=>'<tr><td>'+(i+1)+'</td>'+[p.coast,p.mountain,p.plain,p.runoff].map(x=>'<td>'+x.toFixed(2)+'</td>').join('')+'</tr>').join('')+
      '</tbody></table><p class="muted">灣岸、山勢與集水為倍率，平原為 0 到 1 的平坦程度。核心編號依生成骨架排列。</p>';
  }
  function adjust(){
    const r=current(),initial=styles.priorities(r.c.style);
    modal('調整評分權重','<p>只改推薦順序，保留地圖及手選方案。權重自動換算，全部為 0 時只顯示分項。陸路或通航優先時，對應權重另乘 3。</p>'+
      '<div id="scoreWeights">'+axes.map((x,i)=>slider('score'+i,x)).join('')+'</div>'+
      '<div class="row"><button id="defaultScore" class="link">依風格重設</button><button class="primary" id="setScore">套用權重</button></div>');
    const refresh=()=>axes.forEach((_,i)=>$('score'+i+'Out').value=$('score'+i).value);
    axes.forEach((_,i)=>$('score'+i).value=initial[i]);refresh();
    $('scoreWeights').oninput=refresh;
    const commit=w=>{weights=w;$('close').click();rank(w);};
    $('defaultScore').onclick=()=>commit(null);
    $('setScore').onclick=()=>commit(axes.map((_,i)=>+$('score'+i).value));
  }
  function landforms(f){
    if(!f)return '';
    const row=(label,i,value)=>'<div class="row line"><span>'+label+'</span>'+
      (i<0?'—':'<button class="link" data-form="'+i+'">'+value+' ↗</button>')+'</div>';
    return '<h3>地形檢查</h3>'+row('最長水平或垂直河段',f.riverAt,f.straight+' 步')+
      (f.mouthAt==null?'':row('最長斜向直河段',f.diagonalAt,f.diagonal+' 步')+
        row('最大河口集水區',f.mouthAt,f.catchment.toLocaleString('zh-Hant')+' 格')+
        '<p class="muted">點集水區格數可定位河口。只比較有河格的出水口，面積含上游未畫成河流的地格。</p>')+
      row('最長平直海岸',f.coastAt,f.shore+' 格')+
      row('最大山峰方塊',f.peakAt,f.summit+' × '+f.summit+' 格')+
      row('最大山地方塊（含山峰）',f.mountainAt,f.mountain+' × '+f.mountain+' 格')+
      '<p class="muted">點數字可在遊戲地格定位。河段沿中心線計算，排除湖面。海岸採開河前海陸分界。山地方塊量最厚處，觀察山脊時也請看兩側丘陵。</p>';
  }
  function islands(v,r){
    if(!v.t.big)return '';
    const label={compact:'偏小',regular:'適中',large:'偏大',giant:'巨型'};
    const focus=(i,name)=>'<button class="link" data-form="'+i+'">'+name+' ↗</button>';
    const info=v.t.big.map((a,j)=>{
      const title=focus(a.i,'島 '+(j+1)+' · '+label[a.size])+'　'+focus(a.anchor,'所屬大陸');
      if(!a.intact)return '<p>'+title+'<br>陸塊已連接或分裂，無法按原規劃量測。</p>';
      return '<p>'+title+'<br>'+a.area.toLocaleString('zh-Hant')+' 格，占所屬大陸 '+(100*a.ratio).toFixed(2)+'%'+
        (a.range?'':'（超出規劃範圍）')+'<br>最大相連土壤 '+a.patch.toLocaleString('zh-Hant')+' 格，占島面 '+Math.round(100*a.patch/a.area)+'%'+
        '<br>'+(a.port?'腹地可步行至外海岸':'腹地未連到外海岸')+(Number.isFinite(a.gap)?' · 離最近大陸 '+a.gap+' 格水域':'')+'</p>';
    }).join('');
    return '<h3>大型島嶼與氣候</h3><p class="muted">'+MapLab.climate.latitude(r.c).name+
      ' · '+(v.t.big.length?'點島名可在遊戲地格定位。面積按河湖前陸塊計，腹地按成圖計。':'本圖沒有規劃大島。')+'</p>'+info;
  }
  function report(v,r){
    if(!v.analysis)return '';
    const {network:n,plain:p,sea,basin,scores}=v.analysis,pass=n.pass;
    const outlet=v.drain.basins.find(t=>t.region===r.c.focus-1);
    const mark=(i,title)=>'<button class="link" data-region="'+i+'">'+title+'</button>';
    const fmt=x=>x==null?'中斷':x+' 步';
    const stable=n.comparable!=null;
    const moved=n.centers.map((p,j)=>p.origin==null?'':mark(p.origin,'P'+(j+1)+' 原點 ↗')+
      ' → '+mark(p.i,'共用點 ↗')).filter(Boolean);
    const changes=sea?.exits?.filter(e=>e.gap!=null)||[];
    const info=stable?'<p class="muted">共 '+n.links.length+' 條測線，'+n.connected+' 條相通，'+
      (n.links.length-n.connected-n.invalid)+' 條中斷，'+n.invalid+' 條端點失效。河湖切斷 '+n.lost+' 條。'+
      (n.comparable<n.links.length?'三案均可量測的 '+n.comparable+' 條納入比較。':'')+'</p>'+
      (moved.length?'<p class="muted">部分原點失效，三案改用同一腹地的共用點。<br>'+moved.join('<br>')+'</p>':''):'';
    const weights=styles.priorities(r.c.style).slice();
    if(r.c.mode==='land')weights[1]*=3;
    if(r.c.mode==='water')weights[2]*=3;
    const header='<div class="row"><h2>'+labels[styles.lead(r.c.style)]+'型 · '+(v.reasons.length?'不符條件':v.score==null?'只列分項':v.score.toFixed(1)+' 分')+'</h2><button class="link" id="adjustScore">調整權重</button></div>';
    const geo=!v.t.edges?'':'<h3>邊界與海岸</h3><p class="muted">主要大陸沿邊界最長連續接壤（河湖前）<br>'+
      v.t.edges.map((e,j)=>MapLab.atlas.sides[j]+' '+e.max+' 格').join('　')+'<br>'+
      (v.t.neck?'主體有狹窄陸帶，請對照跨區交通。':'')+
      (v.identical?'本案遊戲地格及凍結狀態與原貌相同。':'')+
      (Math.abs(v.ratio*100-r.c.land)>3?'實際陸地率偏離目標超過 3 個百分點，請檢查河湖、通道與邊界條件。':'')+'</p>'+
      (!sea?'':'<p class="muted">環海主要大陸 '+sea.shores+' 塊，內海島嶼 '+sea.innerIslands+' 座。出口 '+sea.outlets+' 處。'+
        (sea.coastalReach==null?'':'最大相通沿岸陸路覆蓋 '+(100*sea.coastalReach).toFixed(1)+'% 的可走內海岸格。')+
        (sea.exits.some(f=>f.alternate)?'封住其中一口仍有替代航線。':'')+
        '分別封住其他出口，量測本口連接內外海的寬度。</p><div class="seaLinks">'+
        sea.exits.map((f,j)=>mark(f.i,'出口 '+(j+1)+' · '+(f.valid?(f.width===16?'≥':'')+f.width+' 格':
          stable&&!sea.enclosed?'無法判定':'中斷')+' ↗')).join('')+'</div>'+
        changes.map(e=>'<p class="muted">封口檢查已補入 '+mark(e.gap,'岸邊一格 ↗')+'。地圖維持原樣。</p>').join(''));
    return header+'<div class="scores">'+scores.map((x,i)=>'<div><span>'+axes[i]+'</span><meter min="0" max="100" value="'+(x||0)+'"></meter><b>'+(x??'—')+'</b><small>× '+weights[i]+'</small></div>').join('')+'</div>'+
      '<p class="muted">右欄為權重。大陸數與陸地率偏差扣 '+v.penalty.toFixed(1)+' 分。'+(v.reasons.length?'本案僅供比較。':'')+'</p>'+
      islands(v,r)+geo+landforms(v.form)+'<h3>跨區交通　'+mark(null,'顯示路線')+'</h3>'+
      '<p class="muted">最大腹地占土壤 '+(p.share*100).toFixed(1)+'%，中型腹地 '+p.medium+' 處。'+
      '最長連續河段 '+v.drain.longest+' 格。'+(outlet?'指定盆地'+(basin?'有排水出口。':'未達檢查條件。'):'')+
      (outlet?.expected>outlet?.visible?'陸橋保護使盆地下游省略 '+(outlet.expected-outlet.visible)+' 格。':'')+
      (sea?'內海'+(sea.valid?'通外海，封口後面積 '+sea.area+' 格。':stable&&!sea.enclosed?'封口未隔開水域，出口無法判定。':sea.mouth?'可通外海，封口後未符合內海條件。':'未通外海。'):'')+'</p>'+
      (stable&&n.links.length?info:'<p class="muted">'+(n.links.length?'同陸塊測線 '+n.connected+' / '+n.links.length+' 條連通，河湖切斷 '+n.lost+' 條。':'沒有適合比較的腹地對。')+'</p>')+
      n.links.map(l=>'<div class="row line">'+mark(n.centers[l.a].i,'P'+(l.a+1)+' → P'+(l.d+1))+'<span>'+
        (stable&&l.invalid&&l.pre==null?'端點失效':fmt(l.pre)+' → '+(l.invalid?'端點失效':fmt(l.route?.steps)))+
        (l.comparable===false?' · 不計分':'')+'</span></div>').join('')+
      (pass?'<p class="advice">'+mark(pass.pos,'封閉 P'+(pass.a+1)+'–P'+(pass.d+1)+' 間 '+pass.span+' 格')+' 後，陸路由 '+fmt(pass.steps)+' 變為'+fmt(pass.alternate)+'。僅在分析副本模擬。</p>':'')+
      '<p class="muted">P 點為平原內部測點。步數比較開河前與成圖。四方向估算，僅代表地理條件。</p><hr>';
  }
  return {read,populate,sync,stats,adjust,report};
};
