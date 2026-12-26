'use strict';
// 辨識只在原圖仍開啟時進行。產生地圖後只編輯既有格網的校準和地格規則。
MapLab.heightUI=(()=>{
  const $=id=>document.getElementById(id);
  const pct=(v,n)=>n?(100*v/n).toFixed(1)+'%':'—';
  const initial=kind=>({kind,unit:'m',low:0,high:6000,reverse:false,
    palette:kind==='bands'?MapLab.altimetry.standard():[],ceiling:6000,mountain:50,plateau:70});
  const number=(id,label)=>'<label>'+label+'<input type="number" required step="any" min="-65535" max="65535" id="'+id+'"></label>';
  const slider=(id,label,min=0,max=100,unit='%')=>'<label class="slider"><span>'+label+'<output></output></span>'+
    '<input type="range" id="'+id+'" min="'+min+'" max="'+max+'" data-unit="'+unit+'"></label>';
  function outputs(box){
    for(const input of box.querySelectorAll('input[type=range]')){
      input.closest('label').querySelector('output').value=input.value+(input.dataset.unit||'');
    }
  }
  function calibration(root,prefix,editing){
    const field=k=>$(prefix+k);
    const depthId=editing?'tuneDepth':'bandDepth';
    root.innerHTML='<div id="'+depthId+'Field"><label>水深來源<select id="'+depthId+'" aria-describedby="'+depthId+'Note">'+
      (editing?'':'<option value="auto">自動判斷</option>')+
      '<option value="coast">單色海洋 · 依距岸生成</option>'+
      '<option value="legend">分層水深 · 依圖例還原</option></select></label>'+
      '<p class="muted" id="'+depthId+'Note"></p></div>'+
      '<div class="heightPair"><label>高度單位<select id="'+prefix+'Unit">'+
      '<option value="m">公尺</option><option value="relative">相對高度</option></select></label>'+
      number(prefix+'Ceiling','換算上限')+'</div>'+
      '<div id="'+prefix+'Gray"><label>灰階方向<select id="'+prefix+'Direction"><option value="bright">亮處較高</option>'+
      '<option value="dark">暗處較高</option></select></label><div class="heightPair">'+
      number(prefix+'Low','最低點')+number(prefix+'High','最高點')+'</div></div>'+
      '<p class="muted" id="'+prefix+'UnitNote"></p><p class="bandAlert" id="'+prefix+'Overlap" hidden></p>'+
      (editing?'<details id="bandEdit"><summary>重校色帶上下限</summary><div class="bandHead" aria-hidden="true"><span>色票</span><span>用途</span><span>下限</span><span>上限</span></div><div id="heightRanges"></div></details>'+
        slider('heightMountain','山地敏感度')+slider('heightPlateau','高原保留程度')+
        '<p class="muted">敏感度愈高愈容易成山。保留程度愈高，平坦高地愈適合通行。兩者都不會改動高程。</p>':'');
    const table=$(editing?'heightRanges':'bandTable'),depth=$(depthId);
    let kind,waterBands=0;
    const coast=()=>kind==='bands'&&(depth.value==='coast'||depth.value==='auto'&&waterBands<2);
    function note(){
      const m=field('Unit').value==='m';
      field('UnitNote').textContent=(m?'換算上限對應工坊最高地勢，原海拔會另行保留。':'無標尺時可用 0～1 表示相對高低。水深 1 對應 6,000 公尺。')+
        (kind==='gray'?(editing?'重新校準會保留原海陸。':'灰階以 8 位元讀取，有負值才解讀水深。'):'');
    }
    function rows(palette){
      table.replaceChildren();
      palette.forEach(({color,type,min,max},i)=>{
        const row=document.createElement('div'),id='第 '+(i+1)+' 色';
        row.className='bandRow';
        // 顏色由原圖 RGB 或通過驗證的 #RRGGBB 產生，數字用 value 設定。
        row.innerHTML=(editing?'<i></i><span></span>':
          '<button type="button" data-action="focus" aria-label="查看'+id+'" aria-pressed="false">'+(i+1)+'</button>'+
          '<input type="color" aria-label="'+id+'色票">'+
          '<select aria-label="'+id+'用途"><option value="land">陸地</option><option value="water">水深</option><option value="ignore">忽略</option></select>')+
          '<input class="lo" type="number" step="any" required aria-label="'+id+'下限">'+
          '<input class="hi" type="number" step="any" required aria-label="'+id+'上限">'+
          (editing?'':'<button type="button" data-action="pick" title="從原圖取色" aria-label="取樣'+id+'">取</button>'+
            '<button type="button" data-action="remove" title="移除" aria-label="刪除'+id+'">×</button>');
        if(editing){
          row.querySelector('i').style.backgroundColor=color;
          row.querySelector('span').textContent=(i+1)+' '+({land:'陸高',water:'水深',ignore:'忽略'})[type];
          row.dataset.color=color;row.dataset.type=type;
        }else{
          row.querySelector('input').value=color;
          row.querySelector('select').value=type;
        }
        row.querySelector('.lo').value=min;row.querySelector('.hi').value=max;
        table.append(row);
      });
    }
    function palette(){
      return Array.from(table.children,row=>{
        const type=editing?row.dataset.type:row.querySelector('select').value;
        const color=editing?row.dataset.color:row.querySelector('input').value.toUpperCase();
        return {color,type,min:type==='ignore'?0:row.querySelector('.lo').valueAsNumber,
          max:type==='ignore'?0:row.querySelector('.hi').valueAsNumber};
      });
    }
    field('Unit').oninput=()=>{
      const factor=field('Unit').value==='m'?6000:1/6000;
      const inputs=[field('Low'),field('High'),field('Ceiling'),...table.querySelectorAll('input[type=number]')];
      for(const input of inputs)if(input.value)input.value=Number((input.valueAsNumber*factor).toPrecision(10));
      note();
    };
    function populate(config,choice){
      kind=config.kind;
      $(depthId+'Field').hidden=kind!=='bands';
      depth.value=editing?config.depth||'legend':choice||'auto';
      waterBands=0;
      field('Gray').hidden=kind!=='gray';
      field('Low').value=config.low;field('High').value=config.high;
      field('Ceiling').value=config.ceiling;field('Unit').value=config.unit;
      field('Direction').value=config.reverse?'dark':'bright';
      if(editing){
        $('heightMountain').value=config.mountain;$('heightPlateau').value=config.plateau;
        $('bandEdit').hidden=kind!=='bands';
      }
      rows(config.palette);note();
    }
    function syncBands(grid){
      const alert=field('Overlap');
      alert.hidden=true;
      if(kind!=='bands')return;
      const auto=depth.value==='auto';
      if(auto&&grid)waterBands=MapLab.altimetry.waterBands(grid);
      const result=auto?'占可信水格至少 1% 的水色有 '+waterBands+' 種。':'';
      const estimated=coast();
      $(depthId+'Note').textContent=result+(estimated?
        '水色只標示水域，工坊依距岸遠近推估水深。':
        '依水域色票的上下限還原水深，缺值依距岸推估。');
      const bands=palette();
      bands.forEach(({type,min,max},i)=>{
        const row=table.children[i];
        // 保留水深數值供切回圖例。若玩家正修正錯誤輸入，避免把欄位鎖住。
        const valid=min>=0&&min<=max&&max<=65535;
        const inactive=type==='ignore'||type==='water'&&estimated&&valid;
        row.querySelector('.lo').disabled=row.querySelector('.hi').disabled=inactive;
      });
      for(let i=0;i<bands.length;i++)for(let j=0;j<i;j++){
        const a=bands[i],b=bands[j];
        if(a.type==='water'&&estimated)continue;
        if(a.type!=='ignore'&&a.type===b.type&&a.max>b.min&&a.min<b.max){
          alert.textContent='第 '+(j+1)+'、'+(i+1)+' 列範圍重疊。可修改上下限，或保留兩列各自的高度，兩者交界不做高低內插。';
          alert.hidden=false;
          return;
        }
      }
    }
    function read(){
      return MapLab.elevation.settings({kind,unit:field('Unit').value,
        low:field('Low').valueAsNumber,high:field('High').valueAsNumber,
        reverse:field('Direction').value==='dark',ceiling:field('Ceiling').valueAsNumber,
        palette:kind==='bands'?palette():[],mountain:editing?+$('heightMountain').value:50,
        plateau:editing?+$('heightPlateau').value:70,...(coast()?{depth:'coast'}:{})});
    }
    return {populate,read,rows,palette,syncBands,coast};
  }

  function importer({pixels,rescan,pick,highlight,message}){
    const build=$('imageBuild'),mask=$('heightMask'),table=$('bandTable');
    const editor=calibration($('heightCalibration'),'alt',false);
    const enabled=()=>['gray','bands'].includes(build.value);
    let selected=0,blocked=false,previous;
    const drafts=new Map();
    $('goToUnknown').onclick=()=>$('unknownChoice').focus();
    function reset(clear){
      if(clear)drafts.clear();
      else if(previous){
        // 在同一張圖片切換生成方式時保留有效的圖例與標尺。
        try{drafts.set(previous,{config:editor.read(),mask:mask.value,depth:$('bandDepth').value});}catch{}
      }
      previous=enabled()?build.value:null;
      const gray=build.value==='gray',bands=build.value==='bands';
      selected=0;blocked=false;
      $('heightImport').hidden=!enabled();
      $('bandTools').hidden=!bands;
      $('mainColors').hidden=true;$('mainColors').replaceChildren();
      $('unknownChoice').value='review';$('unknownPolicy').hidden=true;
      $('heightCoverage').textContent='';
      mask.options[0].hidden=!gray;mask.options[1].hidden=!bands;
      const draft=drafts.get(previous);
      mask.value=draft?.mask||(gray?'threshold':'legend');
      if(enabled())editor.populate(draft?.config||initial(build.value),draft?.depth);
      for(const k of ['evidence','quality'])document.querySelector('[data-preview="'+k+'"]').hidden=!enabled();
    }
    function sync(){
      const use=enabled(),existing=!use||mask.value==='existing';
      $('goToUnknown').hidden=true;$('imageStatus').hidden=false;
      $('maskControls').hidden=$('imageModeTip').hidden=$('imageAdvice').hidden=!existing;
      if(!use)return;
      $('grayLimit').hidden=mask.value!=='threshold';
      outputs($('heightImport'));editor.syncBands();
      const lo=$('altLow').valueAsNumber,hi=$('altHigh').valueAsNumber;
      const zero=Math.floor(-lo*255/(hi-lo)+1e-10);
      $('zeroSea').hidden=mask.value!=='threshold'||!(lo<0&&hi>0);
      if(!$('zeroSea').hidden){
        $('zeroSea').textContent='用零海拔設定門檻（'+zero+'）';
        $('zeroSea').onclick=()=>{
          $('graySea').value=zero;rescan();
        };
      }
      const sea=+$('graySea').value;
      $('heightMaskNote').textContent=({
        threshold:($('altDirection').value==='dark'?'原灰碼 ≥ '+(255-sea):'原灰碼 ≤ '+sea)+' 為水，其餘為陸。黑色低地可改用全陸或輪廓辨識。',
        legend:'水域色票決定海岸，無法辨識處先參考鄰近顏色。忽略色視為圖外留白。',
        existing:'下方「輪廓辨識」決定海陸，取樣高度時只保留相符的資料。',
        all:'透明背景為水，其餘保留陸地，包括零高度及低窪盆地。'
      })[mask.value];
      $('heightCoverage').textContent='';$('unknownPolicy').hidden=true;blocked=false;
    }
    function options(){
      const config=editor.read();
      return {kind:config.kind,mask:mask.value,threshold:+$('graySea').value,
        reverse:config.reverse,tolerance:+$('bandTolerance').value,palette:config.palette};
    }
    function report(grid,total){
      if(build.value==='bands'&&$('bandDepth').value==='auto')editor.syncBands(grid);
      let known=0,unknown=0,low=0;
      const counts=new Uint32Array(256);
      for(let i=0;i<grid.land.length;i++){
        unknown+=grid.unknown[i];
        if(grid.quality[i]){
          known+=grid.land[i];
          if(grid.quality[i]<40)low++;
          counts[grid.values[i]]++;
        }
      }
      const n=grid.land.length,missing=total-known;
      const review=unknown>.02*n||missing>.02*total;
      blocked=review&&$('unknownChoice').value!=='estimate';
      $('unknownPolicy').hidden=!review;
      $('goToUnknown').hidden=!blocked;$('imageStatus').hidden=blocked;
      $('heightCoverage').textContent='陸高覆蓋 '+pct(known,total)+' · 全圖未辨識 '+pct(unknown,n)+' · 低可信 '+pct(low,n)+
        (missing?'。陸地缺值 '+missing.toLocaleString('en-US')+' 格，沿同島補值，整島未知時採距岸坡度。':'');
      for(let i=0;i<table.children.length;i++){
        const row=table.children[i],share=pct(counts[i+1],n);
        row.firstChild.title='第 '+(i+1)+' 層 · '+share;
        row.classList.toggle('noMatch',!counts[i+1]);
      }
      return {blocked,unknown,known,selectedCount:counts[selected]};
    }
    function refresh(rows){
      selected=0;editor.rows(rows);rescan();
    }
    function add(color,index=-1){
      const rows=editor.palette();
      const other=rows.findIndex(r=>r.color.toLowerCase()===color.toLowerCase());
      if(other>=0&&other!==index){
        message('與第 '+(other+1)+' 列顏色相同，請調整該列或選其他顏色。');return false;
      }
      if(index>=0)rows[index].color=color;
      else{
        if(rows.length>=32){message('最多設定 32 個色票。');return false;}
        rows.push({color,type:'land',min:0,max:$('altUnit').value==='m'?200:.03});
      }
      refresh(rows);
      if(index<0)table.lastElementChild.querySelector('select').focus();
      return true;
    }
    $('addBand').onclick=()=>{
      const used=editor.palette().map(x=>x.color.toLowerCase());
      let c=0;
      while(used.includes('#'+c.toString(16).padStart(6,'0')))c+=0x050505;
      add('#'+c.toString(16).padStart(6,'0'));
    };
    $('sampleBand').onclick=()=>pick(-1);
    $('oneBand').onclick=()=>refresh(editor.palette().slice(0,1));
    $('standardBands').onclick=()=>{
      selected=0;editor.populate(initial('bands'));$('bandTolerance').value=40;rescan();
    };
    table.onclick=e=>{
      const b=e.target.closest('[data-action]');
      if(!b)return;
      const i=Array.from(table.children).indexOf(b.parentElement);
      if(b.dataset.action==='pick')return pick(i);
      if(b.dataset.action==='focus'){
        selected=selected===i+1?0:i+1;
        for(const [idx,row] of Array.from(table.children).entries())row.firstChild.setAttribute('aria-pressed',selected===idx+1);
        highlight();return;
      }
      const rows=editor.palette();
      if(rows.length===1)return message('請保留至少一個色票。');
      rows.splice(i,1);refresh(rows);
    };
    $('findColors').onclick=()=>{
      const box=$('mainColors'),chips=MapLab.altimetry.suggest(pixels());
      box.hidden=false;box.replaceChildren();
      const tip=document.createElement('p');tip.className='muted';
      tip.textContent=chips.length?'點主要顏色可新增色票。選取編號後點顏色則替換該列。高度與用途請依圖例確認。':'沒有找到不透明的色塊。';
      box.append(tip);
      for(const chip of chips){
        const button=document.createElement('button'),swatch=document.createElement('i');
        button.type='button';button.title=chip.color;swatch.style.background=chip.color;
        button.append(swatch,pct(chip.share,1));button.onclick=()=>add(chip.color,selected-1);
        box.append(button);
      }
    };
    return {reset,sync,enabled,options,report,add,read:editor.read,coast:editor.coast,get selected(){return selected;},get blocked(){return blocked;}};
  }

  function tuner({changed,reveal,dice}){
    const editor=calibration($('heightTune'),'tune',true);
    const panel=$('heightTerrain');
    let rainSeed;
    $('heightRivers').innerHTML=slider('heightDensity','支流密度')+slider('heightWidth','河道最大筆寬',1,5,' 格')+
      slider('heightLakes','湖泊多寡');
    panel.oninput=changed;
    for(const b of panel.querySelectorAll('[data-height-view]'))b.onclick=()=>reveal(b.dataset.heightView);
    $('heightFlowView').onclick=()=>reveal('flow');
    $('heightRain').onclick=()=>{rainSeed=dice()%10000000;changed();};
    function sync(){
      $('heightRivers').hidden=!$('heightWater').checked;
      $('heightRain').textContent='重抽降雨 · '+rainSeed;
      outputs(panel);editor.syncBands();
    }
    function populate(r){
      const {c,pick:v}=r,config=c.elevation.config,{quality,heights}=v.terrain.alt;
      editor.populate(config);
      rainSeed=c.rainSeed;
      $('heightSource').textContent=config.kind==='bands'?config.palette.length+' 層色票':'8 位元灰階';
      $('heightWater').checked=c.hydrology.water;
      $('heightDensity').value=c.density;$('heightWidth').value=c.riverWidth;
      $('heightLakes').value=c.hydrology.lakes;
      let known=0,lo=Infinity,hi=-Infinity,clipped=0;
      for(let i=0;i<quality.length;i++)if(v.land[i]&&quality[i]){
        known++;lo=Math.min(lo,heights[i]);hi=Math.max(hi,heights[i]);
        if(heights[i]>config.ceiling||heights[i]<0)clipped++;
      }
      const num=x=>Number(x.toFixed(config.unit==='m'?1:5));
      $('heightSummary').textContent=(known?num(lo)+'～'+num(hi)+(config.unit==='m'?' m':' 相對高度')+' · 陸高覆蓋 '+pct(known,v.t.landTotal):
        '缺少有效陸高，請檢查原圖和海陸。')+(clipped?'。'+clipped.toLocaleString('en-US')+' 格超出工坊換算範圍，原值保留。':'');
      sync();
    }
    function read(c){
      const config=editor.read();
      return {...c,elevation:{...c.elevation,config},rainSeed,density:+$('heightDensity').value,
        riverWidth:+$('heightWidth').value,hydrology:{water:$('heightWater').checked,lakes:+$('heightLakes').value}};
    }
    return {populate,read,sync};
  }
  return {importer,tuner};
})();
