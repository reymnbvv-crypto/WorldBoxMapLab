'use strict';
// 只在匯入時使用容差和原圖範圍。成圖保存的是辨識後的色票編號與可信度。
MapLab.legendEditor=(()=>{
  const $=id=>document.getElementById(id);
  function decorate(row,index,count,tolerance){
    const handle=row.firstElementChild;
    handle.draggable=true;handle.title='點選查看色帶或拖曳排序';
    const extra=document.createElement('div');
    extra.className='bandExtra';extra.hidden=true;
    extra.innerHTML='<label>個別容差<input type="number" class="rowTolerance" min="0" max="255" placeholder="共用"></label>'+
      '<button type="button" data-action="up">上移</button><button type="button" data-action="down">下移</button>';
    const input=extra.querySelector('input');
    input.value=tolerance??'';
    row.classList.toggle('customTolerance',input.value!=='');
    extra.querySelector('[data-action=up]').disabled=index===0;
    extra.querySelector('[data-action=down]').disabled=index===count-1;
    row.append(extra);
  }
  function create({source,pixels,setRegion,editor,initial,rescan,pick,highlight,message}){
    const table=$('bandTable'),metric=$('bandMetric'),range=$('bandTolerance'),similar=$('similarBands');
    const undo=$('undoBands'),note=$('estimatedBands');
    let selected=0,previous,drag;
    const defaults=()=>({rows:initial().palette.map(r=>({...r,tolerance:null})),unit:'m',
      ceiling:6000,estimated:false,depth:'auto',metric:'rgb',tolerance:40});
    const read=()=>({rows:editor.palette(true),unit:$('altUnit').value,ceiling:$('altCeiling').valueAsNumber,
      estimated:!note.hidden,depth:$('bandDepth').value,metric:metric.value,tolerance:+range.value});
    const matching=({rows,metric,tolerance})=>({metric,tolerance,tolerances:rows.map(r=>r.tolerance)});
    const options=()=>{
      const data=read();
      data.rows.forEach(({tolerance},i)=>{
        if(tolerance!==null&&(!Number.isInteger(tolerance)||tolerance<0||tolerance>255))
          throw Error('第 '+(i+1)+' 色的容差須留空或填入 0 至 255 的整數。');
      });
      return matching(data);
    };
    function validate(data){
      const keys=Object.keys(defaults());
      if(!data||typeof data!=='object'||Array.isArray(data)||keys.length!==Object.keys(data).length||
         !keys.every(k=>Object.hasOwn(data,k))||typeof data.estimated!=='boolean'||
         !['auto','coast','legend'].includes(data.depth)||!Array.isArray(data.rows)||
         data.rows.some(r=>!r||!Object.hasOwn(r,'tolerance')))throw Error('圖例範本格式或水深來源無效。');
      const palette=data.rows.map(({tolerance,...row})=>row);
      MapLab.elevation.settings({...initial(),unit:data.unit,ceiling:data.ceiling,palette});
      MapLab.altimetry.similar(palette,matching(data));
    }
    function reset(){
      previous=null;selected=0;drag=null;undo.disabled=true;
      $('mainColors').hidden=true;$('mainColors').replaceChildren();
    }
    function populate(d=defaults()){
      selected=0;
      metric.value=d.metric;range.value=d.tolerance;
      editor.populate({...initial(),unit:d.unit,ceiling:d.ceiling,estimated:d.estimated,palette:d.rows},d.depth);
    }
    function select(number){
      selected=number;
      for(const [i,row] of Array.from(table.children).entries()){
        const active=selected===i+1;
        row.firstElementChild.setAttribute('aria-pressed',active);
        row.querySelector('.bandExtra').hidden=!active;
      }
    }
    function replace(data,selection,focus=0){
      previous={data:read(),selection:source().selection};undo.disabled=false;
      if(selection!==undefined)setRegion(selection);
      populate(data);
      select(focus);
      $('unknownChoice').value='review';
      rescan();
    }
    const replaceRows=(rows,focus)=>replace({...read(),rows},undefined,focus);
    function add(color,index=-1){
      const rows=editor.palette(true);
      const other=rows.findIndex(r=>r.color.toLowerCase()===color.toLowerCase());
      if(other>=0&&other!==index){
        message('與第 '+(other+1)+' 列顏色相同，請調整該列或選其他顏色。');return false;
      }
      if(index>=0)rows[index].color=color;
      else{
        if(rows.length>=32){message('最多設定 32 個色票。');return false;}
        rows.push({color,type:'land',min:0,max:$('altUnit').value==='m'?200:.03,tolerance:null});
      }
      replaceRows(rows);
      if(index<0)table.lastElementChild.querySelector('select').focus();
      return true;
    }
    const openPicker=MapLab.legendPicker({source,pixels,apply(rows,selection){
      const next=read();
      if(next.unit==='relative')rows=rows.map(r=>({...r,min:r.min/6000,max:r.max/6000}));
      replace({...next,estimated:true,rows},selection);
      $('mainColors').hidden=true;
    }});
    $('captureLegend').onclick=()=>openPicker(false);
    $('estimateBands').onclick=()=>openPicker(true);
    $('confirmBands').onclick=()=>replace({...read(),estimated:false});
    $('standardBands').onclick=()=>replace(defaults());
    $('oneBand').onclick=()=>replaceRows(editor.palette(true).slice(0,1));
    $('reverseHeights').onclick=()=>{
      const rows=editor.palette(true);
      for(const type of ['land','water']){
        const group=rows.filter(row=>row.type===type);
        const ranges=group.map(({min,max})=>({min,max})).reverse();
        group.forEach((row,i)=>Object.assign(row,ranges[i]));
      }
      replaceRows(rows);
    };
    undo.onclick=()=>{
      if(!previous)return;
      if(previous.selection!==source().selection)setRegion(previous.selection);
      populate(previous.data);previous=null;undo.disabled=true;
      $('unknownChoice').value='review';rescan();
    };
    metric.oninput=()=>{
      if(metric.value==='oklab'&&+range.value===40)range.value=24;
      else if(metric.value==='rgb'&&+range.value===24)range.value=40;
    };
    $('addBand').onclick=()=>{
      const used=editor.palette().map(x=>x.color.toLowerCase());
      let c=0;
      while(used.includes('#'+c.toString(16).padStart(6,'0')))c+=0x050505;
      add('#'+c.toString(16).padStart(6,'0'));
    };
    $('sampleBand').onclick=()=>pick(-1);
    function move(i,j){
      const rows=editor.palette(true);
      if(i===j||!rows[i]||!rows[j])return;
      const [item]=rows.splice(i,1);rows.splice(j,0,item);
      replaceRows(rows,j+1);
      table.children[j].firstElementChild.focus({preventScroll:true});
    }
    const indexOf=row=>Array.from(table.children).indexOf(row);
    table.onclick=e=>{
      const b=e.target.closest('[data-action]');
      if(!b)return;
      const i=indexOf(b.closest('.bandRow'));
      switch(b.dataset.action){
        case 'pick':return pick(i);
        case 'focus':select(selected===i+1?0:i+1);highlight();return;
        case 'up':return move(i,i-1);
        case 'down':return move(i,i+1);
        case 'remove':{
          const rows=editor.palette(true);
          if(rows.length===1)return message('請保留至少一個色票。');
          rows.splice(i,1);replaceRows(rows);
        }
      }
    };
    table.oninput=e=>{
      if(e.target.matches('.rowTolerance'))e.target.closest('.bandRow').classList.toggle('customTolerance',!!e.target.value);
    };
    function clearDrag(){
      drag=null;
      for(const r of table.children)r.classList.remove('bandTarget');
    }
    table.ondragstart=e=>{
      const b=e.target.closest('[data-action=focus]');
      if(!b)return;
      drag=indexOf(b.parentElement);
      e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(drag+1));
    };
    table.ondragover=e=>{
      if(drag==null)return;
      e.preventDefault();
      for(const r of table.children)r.classList.toggle('bandTarget',r.contains(e.target));
    };
    table.ondrop=e=>{
      if(drag==null)return;
      e.preventDefault();e.stopPropagation();
      move(drag,indexOf(e.target.closest('.bandRow')));clearDrag();
    };
    table.ondragend=clearDrag;
    function sync(){
      const data=read(),rows=data.rows;
      $('bandCount').textContent=rows.length+' 個色票';
      similar.hidden=true;similar.replaceChildren();
      // 即使重複色票使高度設定失效，仍須讓玩家用近色建議修正。
      let pairs;
      try{pairs=MapLab.altimetry.similar(rows,matching(data));}catch{return;}
      if(!pairs.length)return;
      similar.hidden=false;
      const note=document.createElement('p');
      note.textContent='發現 '+pairs.length+' 組近色。合併會保留前一色與其容差，取兩列的最低至最高值。';
      similar.append(note);
      for(const [i,j] of pairs.slice(0,4)){
        const merge=document.createElement('button'),a=rows[i],b=rows[j];
        merge.type='button';merge.textContent='合併 '+(i+1)+'、'+(j+1);
        for(const {color} of [a,b]){
          const chip=document.createElement('i');chip.style.backgroundColor=color;merge.append(chip);
        }
        merge.disabled=![a.min,a.max,b.min,b.max].every(Number.isFinite)||a.min>a.max||b.min>b.max;
        merge.onclick=()=>{
          a.min=Math.min(a.min,b.min);a.max=Math.max(a.max,b.max);
          rows.splice(j,1);replaceRows(rows,i+1);
        };
        similar.append(merge);
      }
    }
    $('findColors').onclick=()=>{
      const box=$('mainColors'),chips=MapLab.altimetry.suggest(pixels());
      box.hidden=false;box.replaceChildren();
      const tip=document.createElement('p');tip.className='muted';
      tip.textContent=chips.length?'點主要顏色可新增色票。選取編號後點顏色則替換該列。高度與用途請依圖例確認。':'沒有找到不透明的色塊。';
      box.append(tip);
      for(const chip of chips){
        const button=document.createElement('button'),swatch=document.createElement('i');
        button.type='button';button.title=chip.color;swatch.style.background=chip.color;
        button.append(swatch,(100*chip.share).toFixed(1)+'%');button.onclick=()=>add(chip.color,selected-1);
        box.append(button);
      }
    };
    MapLab.presetLibrary({kind:'legends',root:$('legendLibrary'),read,validate,apply:replace,
      changed:()=>JSON.stringify(read())!==JSON.stringify(defaults())});
    return {populate,reset,read,sync,options,add,restoreImage:()=>replace(read(),null),get selected(){return selected;}};
  }
  return {decorate,create};
})();
