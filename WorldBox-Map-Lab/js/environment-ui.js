'use strict';
MapLab.environmentUI=({update,modal,notify,setView,current,redraw})=>{
  const $=id=>document.getElementById(id),{codes,defaults}=MapLab.biomes;
  const list=codes.map(([code])=>{
    const {label,color}=MapLab.palette.info(code);
    return {label:label.split(' · ')[0],color};
  });
  const fmt=n=>n.toLocaleString('en-US');
  const slider=(id,title,min=0,max=100)=>'<label class="slider"><span>'+title+'<output id="out-'+id+'"></output></span>'+
    '<input type="range" id="eco-'+id+'" min="'+min+'" max="'+max+'"></label>';
  $('coverInputs').innerHTML=slider('transition','交界起伏')+slider('vegetation','植被密度')+slider('snow','高山冰雪');
  $('climateInputs').innerHTML=slider('rainfall','相對降雨量',10,200)+slider('shadow','雨影強度')+slider('heat','氣候暖度');
  const sliders=['transition','vegetation','snow','rainfall','shadow','heat'];
  const seedNames=['climateSeed','biomeSeed','plantSeed'];
  let weights=[],zones=[],placing=false,seeds={};
  function read(){
    if($('classic').checked)return null;
    const e={...defaults,wind:$('wind').value,mode:$('ecoMode').value,weights:[...weights],zones:zones.map(z=>({...z})),...seeds};
    for(const key of sliders)e[key]=+$('eco-'+key).value;
    return e;
  }
  function cancel(){
    placing=false;$('addZone').setAttribute('aria-pressed','false');$('addZone').textContent='在地圖上指定中心';
  }
  function sync(){
    const e=read();
    $('ecoOptions').hidden=!e;
    if(!e){cancel();return;}
    for(const key of sliders)$('out-'+key).value=e[key]+'%';
    $('zoneControls').hidden=e.mode==='natural';
    if(e.mode==='natural')cancel();
    $('editWeights').textContent=e.mode==='ratio'?'設定比例':'選擇群系';
    const hints={natural:'按氣候與地勢分布。',ratio:'權重會換算成土壤比例。核心優先，超額會列入報告。',custom:'點地圖放置核心，周圍按氣候過渡。重疊處以較新的核心為準。'};
    if(current()?.survey){
      hints.ratio='各陸塊依土壤格數分別取整，核心只影響所在陸塊。';
      hints.custom='在土壤上點選核心，影響範圍限同一陸塊。重疊處以較新的核心為準。';
    }
    $('ecoModeHint').textContent='已啟用 '+weights.filter(n=>n>0).length+' 種。'+hints[e.mode];
    $('radiusValue').value=$('zoneRadius').value+' 格';
    $('biomeZoneList').innerHTML=zones.map(({id,x,y,r},j)=>'<div class="row"><span>'+list[id].label+' ('+x+', '+y+') · '+r+' 格</span><button class="link" data-remove="'+j+'">移除</button></div>').join('');
    $('biomeZoneList').querySelectorAll('button').forEach(btn=>btn.onclick=()=>{zones.splice(+btn.dataset.remove,1);changed();});
    seedNames.forEach(key=>$(key).title='子種子 '+seeds[key]);
  }
  function changed(){sync();update();redraw();}
  function populate(env){
    const e=env||defaults;
    $('classic').checked=!env;
    $('wind').value=e.wind;$('ecoMode').value=e.mode;
    weights=e.weights.slice();zones=e.zones.map(z=>({...z}));
    for(const key of sliders)$('eco-'+key).value=e[key];
    for(const key of seedNames)seeds[key]=e[key];
    cancel();sync();
  }
  function stats(v){
    $('areaReport').disabled=!v.area;
    const a=v.area,box=$('ecoStats');
    if(!a){box.textContent='目前使用 v0.3。取消下方勾選後可生成氣候與植被。';return;}
    box.innerHTML=[['群系',a.counts.filter(n=>n).length],['植被',v.data.plantCount],['凍結格',v.data.ice.size]]
      .map(([label,n])=>'<div>'+label+'<b>'+fmt(n)+'</b></div>').join('');
    if(a.warnings.length)box.innerHTML+='<p>'+a.warnings[0]+'</p>';
  }
  function swatch(k){return '<i class="swatch" style="background:'+list[k].color+'"></i>'+list[k].label;}
  $('areaReport').onclick=()=>{
    const v=current(),{area:a,vegetation:g}=v;
    const lines=a.counts.map((n,k)=>{
      const goal=a.goals?.[k],delta=n-goal;
      const share=t=>a.total?(100*t/a.total).toFixed(2)+'%':'—';
      return n||goal?'<tr><td>'+swatch(k)+'</td><td>'+fmt(n)+'</td><td>'+share(n)+'</td>'+
        (a.goals?'<td>'+share(goal)+'</td><td>'+(delta>0?'+':'')+fmt(delta)+'</td>':'')+'</tr>':'';
    }).join('');
    const gaps=[...g.missing].map(([key,n])=>MapLab.palette.info(key).label+' '+fmt(n)+' 格');
    modal('群系面積與植被','<p>已生成地圖的高低土合計 '+fmt(a.total)+' 格。植被 '+fmt(g.count)+' 筆，凍結 '+fmt(g.ice.size)+' 格。</p>'+
      '<table class="areas"><thead><tr><th>群系</th><th>格數</th><th>占比</th>'+(a.goals?'<th>目標</th><th>差額</th>':'')+'</tr></thead><tbody>'+lines+'</tbody></table>'+
      a.warnings.map(t=>'<p class="diff">'+t+'</p>').join('')+
      (gaps.length?'<h3>缺少對應植被的土壤</h3><p>'+gaps.join('、')+'。已保留群系，未放置未核對的物件。</p>':'')+
      '<p>冰雪採凍結索引。植被位置請切換「植被與冰雪」圖層。</p>');
  };
  $('editWeights').onclick=()=>{
    const ratio=$('ecoMode').value==='ratio';
    modal(ratio?'設定群系比例':'允許的群系','<p>'+(ratio?'輸入 0 到 100 的整數權重，會自動換算為比例。0 表示不分配額外土壤。':'勾選可自然生成的群系。特殊群系會優先集中在特定區域。')+'</p>'+
      '<div class="row"><button id="weightDefault" class="link">預設九種</button><button id="weightAll" class="link">全部選取</button><button id="weightClear" class="link">全部清除</button></div>'+
      '<div id="weightGrid">'+list.map((item,k)=>'<label><span>'+swatch(k)+'</span><input aria-label="'+item.label+'" data-id="'+k+'" type="'+(ratio?'number':'checkbox')+'" min="0" max="100" step="1"></label>').join('')+'</div>'+
      '<div id="weightNote" role="status"></div><button id="weightDone" class="wide primary">套用到設定</button>');
    const inputs=Array.from($('weightGrid').querySelectorAll('input'));
    const values=()=>inputs.map((f,k)=>ratio?Number(f.value):f.checked?Number(f.dataset.weight)||1:0);
    const note=()=>{
      const vals=values(),sum=vals.reduce((a,b)=>a+b,0);
      const invalid=ratio&&inputs.some(f=>!f.value||!f.validity.valid);
      $('weightNote').textContent=invalid?'請輸入 0 到 100 的整數。':!sum?'請至少選取一個群系。':'已選 '+vals.filter(n=>n).length+' 種'+(ratio?'　·　權重合計 '+sum:'');
      $('weightDone').disabled=invalid||!sum;
    };
    function fill(vals){
      inputs.forEach((f,k)=>{f.value=vals[k];f.dataset.weight=vals[k];f.checked=!!vals[k];f.oninput=note;});note();
    }
    fill(weights);
    $('weightDefault').onclick=()=>fill(defaults.weights);
    $('weightAll').onclick=()=>fill(list.map(()=>1));
    $('weightClear').onclick=()=>fill(list.map(()=>0));
    $('weightDone').onclick=()=>{weights=values();$('modal').close();changed();};
  };
  $('zoneId').innerHTML=list.map((i,k)=>'<option value="'+k+'">'+i.label+'</option>').join('');
  $('zoneId').value='7';
  $('environment').oninput=changed;
  $('ecoSeeds').innerHTML=seedNames.map((key,k)=>'<button class="link" id="'+key+'">重抽'+['氣候','群系','植被'][k]+'</button>').join('');
  seedNames.forEach(key=>$(key).onclick=()=>{seeds[key]=crypto.getRandomValues(new Uint32Array(1))[0]%10000000;changed();});
  $('windView').onclick=()=>{if(current().climate)setView('rain');else notify('請先套用新版設定');};
  $('addZone').onclick=()=>{
    if(placing){cancel();return;}
    if(zones.length>=64){notify('最多設定 64 個群系核心。');return;}
    if(current().climate)setView('biomes');
    placing=true;$('addZone').setAttribute('aria-pressed','true');$('addZone').textContent='取消放置';
    $('stage').scrollIntoView({block:'nearest'});notify('請點選地圖的高土或低土');
  };
  function place(pt){
    if(!placing||!pt)return false;
    const v=current(),i=pt.y*v.data.w+pt.x;
    if(![4,5].includes(v.types[i])){notify('此處無土壤，請改點高土或低土');return true;}
    zones.push({x:pt.x,y:pt.y,r:+$('zoneRadius').value,id:+$('zoneId').value});
    cancel();changed();notify('已標出核心，按「套用並生成」更新群系');return true;
  }
  function draw(ctx,x,y,s,h){
    if($('classic').checked||$('ecoMode').value==='natural'||$('environment').hidden)return;
    ctx.save();ctx.lineWidth=2;ctx.setLineDash([5,3]);
    for(const z of zones){
      const a=x+(z.x+.5)*s,b=y+(h-.5-z.y)*s;
      ctx.beginPath();ctx.arc(a,b,z.r*s,0,2*Math.PI);
      ctx.fillStyle=list[z.id].color+'55';ctx.fill();ctx.strokeStyle='#ffffff';ctx.stroke();
      ctx.fillStyle='#0a192c';ctx.fillRect(a-20,b-10,40,20);
      ctx.font='12px Microsoft JhengHei';ctx.textAlign='center';ctx.fillStyle='white';ctx.fillText(list[z.id].label,a,b+5);
    }
    ctx.restore();
  }
  return {read,populate,stats,draw,place,cancel};
};
