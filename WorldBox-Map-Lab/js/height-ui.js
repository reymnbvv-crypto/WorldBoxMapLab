'use strict';
// 辨識只在原圖仍開啟時進行。高度模式與山勢參數作用於已取樣的格網。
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
  // 匯入與生成後共用同一組全圖參數。切換模式保留欄位，忠實模式不送出約束。
  function constraints(root,prefix,scale){
    const field=name=>$(prefix+name);
    const ranges=[
      ['Strength','局部起伏強度'],['Scale','地形變化尺度'],['Smooth','地形平滑程度'],
      ['Continuity','山脈連續性'],['Passes','山口數量上限',5,' 處']
    ];
    const box=document.createElement('div');
    box.className='heightPlan';
    box.innerHTML=`
      <div class="planHead"><label for="${prefix}Mode">高度模式</label><span>全圖共用</span></div>
      <select id="${prefix}Mode" aria-describedby="${prefix}Hint">
        <option value="faithful">忠實高度還原</option><option value="bounded">高度約束生成</option>
      </select>
      <fieldset id="${prefix}Bounds" hidden disabled>
        <div class="heightPair">
          <label><span id="${prefix}Label"></span><input id="${prefix}Error" type="number" min="0" step="any" required aria-describedby="${prefix}Hint"></label>
          <label>誤差單位<select id="${prefix}ErrorUnit"><option value="m">公尺</option><option value="percent">百分比</option></select></label>
        </div>
        <div class="planPresets" id="${prefix}Presets" role="group" aria-label="快速設定容許誤差">
          ${[0,1,2,3].map(()=>'<button type="button"></button>').join('')}
        </div>
      </fieldset>
      <p class="muted" id="${prefix}Hint" role="status"></p>
      <details id="${prefix}Details" hidden>
        <summary>地形微調與缺值處理</summary>
        ${ranges.map(([id,label,max,unit])=>slider(prefix+id,label,0,max,unit)).join('')}
        <p class="muted">尺度愈大，山谷愈寬廣。山脈連續性只影響新增的起伏，無法保證山地格相連。平滑與開山口都會遵守高度限制。</p>
        <label>缺值處理<select id="${prefix}Fill">
          <option value="nearest">保守補值 · 同島最近高度</option>
          <option value="natural">自然補全 · 參考周邊地勢</option>
          <option value="free">自由生成 · 依陸塊造山</option>
        </select></label>
        <label class="tick"><input type="checkbox" id="${prefix}LowQuality">將低可信陸格視為缺值</label>
        <p class="muted">勾選後，可信度 1～39 的陸格也會重新補值，原圖的高度限制不再套用到這些格子。</p>
      </details>`;
    root.prepend(box);
    const mode=field('Mode'),unit=field('ErrorUnit'),error=field('Error'),hint=field('Hint');
    const presets=Array.from(field('Presets').children);
    const bounded=()=>mode.value==='bounded';
    const invalid=()=>bounded()&&!error.validity.valid;
    let kind,lastUnit,wasBounded,panelRamp;
    for(const button of presets)button.onclick=()=>{
      error.value=button.value;
      error.dispatchEvent(new Event('input',{bubbles:true}));
    };
    function sync(){
      const relative=$(scale+'Unit').value==='relative',ceiling=$(scale+'Ceiling').valueAsNumber;
      if(relative)unit.value='percent';
      unit.disabled=relative;
      const percent=unit.value==='percent';
      // 在同一標尺下切換單位時，盡量維持使用者輸入的實際高度範圍。
      if(lastUnit!==unit.value&&ceiling>0&&error.value){
        const onePercent=ceiling*(relative?6000:1)/100;
        error.value=Number((error.valueAsNumber*(percent?1/onePercent:onePercent)).toPrecision(10));
      }
      lastUnit=unit.value;
      error.max=percent?100:65535;
      field('Bounds').hidden=field('Bounds').disabled=field('Details').hidden=!bounded();
      error.setAttribute('aria-invalid',String(invalid()));
      hint.classList.toggle('planWarn',invalid());
      if(!bounded()){
        hint.textContent=wasBounded?'切回忠實高度後，套用會清除山勢重抽次數，保留其他圖層的次數。':
          '固定原圖高度。想生成不同山勢，可改選「高度約束生成」。';
        return;
      }
      const gray=kind==='gray',amount=error.valueAsNumber;
      const continuous=gray||(prefix==='tune'?panelRamp:$('landStyle').value==='ramp');
      field('Label').textContent=continuous?'容許誤差 ±':'色帶額外誤差 ±';
      presets.forEach((button,i)=>{
        const value=(percent?[0,2,5,10]:[0,100,300,500])[i];
        button.value=value;
        button.textContent=value?'±'+value+(percent?'%':' m'):'0';
        button.setAttribute('aria-pressed',String(amount===value));
      });
      const equivalent=percent&&ceiling>0?'換算上限的 '+amount+'% 為 '+Number((ceiling*amount/100).toPrecision(5))+(relative?'。':' 公尺。'):'';
      hint.textContent=invalid()?'請輸入 0 到 '+error.max+(percent?'%':' 公尺')+' 的誤差。':
        !+field('Strength').value?'起伏強度為 0，保留原始山勢。':
        !amount?(continuous?'已知'+(gray?'灰階':'漸層')+'高度固定。選擇大於 0 的誤差，才可重抽這些格子的山勢。':'嚴守原色帶上下限。在色帶內生成山脊、谷地與山口。'):
        equivalent+(continuous?'在各格高度的誤差內生成山勢。':'各陸地色帶的上下限都會向外放寬。');
    }
    function populate(config,limits,draft){
      kind=config.kind;panelRamp=config.ramps?.land;wasBounded=prefix==='tune'&&!!limits;
      const values=limits||draft||MapLab.heightPlan.defaults(config);
      mode.value=limits?'bounded':'faithful';
      unit.value=lastUnit=values.unit;error.value=values.error;
      field('Fill').value=values.fill;field('LowQuality').checked=values.low;
      for(const [name] of ranges)field(name).value=values[name.toLowerCase()];
      sync();
    }
    function draft(){
      if(!error.value||error.valueAsNumber<0||error.valueAsNumber>+error.max)return null;
      const values={unit:unit.value,error:error.valueAsNumber,fill:field('Fill').value,low:field('LowQuality').checked};
      for(const [name] of ranges)values[name.toLowerCase()]=+field(name).value;
      return values;
    }
    function read(){
      if(invalid())throw Error(hint.textContent);
      return bounded()?draft():null;
    }
    return {populate,sync,invalid,read,draft};
  }
  function calibration(root,prefix,editing){
    const field=k=>$(prefix+k);
    const depthId=editing?'tuneDepth':'bandDepth';
    root.innerHTML='<div id="'+depthId+'Field"><label>圖例水深資料<select id="'+depthId+'" aria-describedby="'+depthId+'Note">'+
      (editing?'':'<option value="auto">自動判斷</option>')+
      '<option value="coast">僅辨識海陸</option>'+
      '<option value="legend">依圖例取水深</option></select></label>'+
      '<p class="muted" id="'+depthId+'Note"></p></div>'+
      '<div class="heightPair"><label>高度單位<select id="'+prefix+'Unit">'+
      '<option value="m">公尺</option><option value="relative">相對高度</option></select></label>'+
      number(prefix+'Ceiling','換算上限')+'</div>'+
      '<div id="'+prefix+'Gray"><label>灰階方向<select id="'+prefix+'Direction"><option value="bright">亮處較高</option>'+
      '<option value="dark">暗處較高</option></select></label><div class="heightPair">'+
      number(prefix+'Low','最低點')+number(prefix+'High','最高點')+'</div></div>'+
      '<p class="muted" id="'+prefix+'UnitNote"></p><p class="bandAlert" id="'+prefix+'Overlap" hidden></p>'+
      (editing?'<label class="tick" id="tuneConfirm" hidden><input id="tuneConfirmed" type="checkbox">色票高度為推估值 · 我已核對刻度</label>'+
        '<details id="bandEdit"><summary>重校色帶上下限</summary><div class="bandHead" aria-hidden="true"><span>色票</span><span>用途</span><span>下限</span><span>上限</span></div><div id="heightRanges"></div></details>'+
        '<label>地格判定<select id="heightLandform" aria-describedby="heightLandformNote">'+
        '<option value="2">山脊與高原</option><option value="1">經典</option></select></label>'+
        '<p class="muted" id="heightLandformNote">「山脊與高原」參考山脊走向與平坦區的範圍。舊設定沿用「經典」，可切換後套用。</p>'+
        slider('heightMountain','山地敏感度')+slider('heightPlateau','高原保留程度')+
        '<p class="muted">敏感度愈高愈容易成山。保留程度愈高，平坦高地愈適合通行。兩者都不會改動高程。</p>':'');
    const table=$(editing?'heightRanges':'bandTable'),depth=$(depthId);
    let kind,ramps,waterBands=0;
    const coast=()=>kind==='bands'&&(depth.value==='coast'||depth.value==='auto'&&!ramps?.water&&waterBands<2);
    function note(){
      const m=field('Unit').value==='m';
      field('UnitNote').textContent=(m?'換算上限對應工坊最高地勢，原海拔會另行保留。':'無標尺時可用 0～1 表示相對高低。水深 1 對應 6,000 公尺。')+
        (kind==='gray'?(editing?'重新校準會保留原海陸。':'灰階以 8 位元讀取，有負值才解讀水深。'):'')+
        (editing?'':'預設採用「山脊與高原」，生成後可在「高度」切換地格判定。');
    }
    function rows(palette){
      table.replaceChildren();
      palette.forEach(({color,type,min,max,tolerance},i)=>{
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
          MapLab.legendEditor.decorate(row,i,palette.length,tolerance);
        }
        row.querySelector('.lo').value=min;row.querySelector('.hi').value=max;
        table.append(row);
      });
    }
    function palette(full=false){
      return Array.from(table.children,row=>{
        const type=editing?row.dataset.type:row.querySelector('select').value;
        const color=editing?row.dataset.color:row.querySelector('input').value.toUpperCase();
        const item={color,type,min:type==='ignore'?0:row.querySelector('.lo').valueAsNumber,
          max:type==='ignore'?0:row.querySelector('.hi').valueAsNumber};
        if(ramps?.[type])item.max=item.min;
        if(full){
          const input=row.querySelector('.rowTolerance');
          item.tolerance=input.value||input.validity.badInput?input.valueAsNumber:null;
        }
        return item;
      });
    }
    field('Unit').oninput=()=>{
      const factor=field('Unit').value==='m'?6000:1/6000;
      const inputs=[field('Low'),field('High'),field('Ceiling'),...table.querySelectorAll('.lo,.hi')];
      for(const input of inputs)if(input.value)input.value=Number((input.valueAsNumber*factor).toPrecision(10));
      note();
    };
    function populate(config,choice){
      kind=config.kind;ramps=config.ramps;
      $(depthId+'Field').hidden=kind!=='bands';
      depth.value=editing?config.depth||'legend':choice||'auto';
      waterBands=0;
      field('Gray').hidden=kind!=='gray';
      field('Low').value=config.low;field('High').value=config.high;
      field('Ceiling').value=config.ceiling;field('Unit').value=config.unit;
      field('Direction').value=config.reverse?'dark':'bright';
      if(editing){
        $('tuneConfirm').hidden=!config.estimated;
        $('tuneConfirmed').checked=false;
        $('heightLandform').value=config.landform??1;
        $('heightMountain').value=config.mountain;$('heightPlateau').value=config.plateau;
        $('bandEdit').hidden=kind!=='bands';
        $('bandEdit').querySelector('summary').textContent=ramps?'重校漸層刻度與色帶':'重校色帶上下限';
      }
      if(!editing)$('estimatedBands').hidden=!config.estimated;
      rows(config.palette);note();
    }
    function syncBands(grid){
      const alert=field('Overlap');
      alert.hidden=true;
      if(kind!=='bands')return;
      const auto=depth.value==='auto';
      if(auto&&grid)waterBands=MapLab.altimetry.waterBands(grid);
      const result=auto?(ramps?.water?'已指定水深漸層。':'占可信水格至少 1% 的水色有 '+waterBands+' 種。'):'';
      const estimated=coast();
      $(depthId+'Note').textContent=result+(estimated?'水色只標示水域。':
        ramps?.water?'依水域校準點內插水深。':'依水域色票的上下限推算水深。')+
        (editing?'可在「地圖調整」選擇水深生成方式。':'上方「海洋水深」決定是否採用這些資料，以及如何補足缺值。');
      const bands=palette();
      bands.forEach(({type,min,max},i)=>{
        const row=table.children[i];
        // 保留水深數值供切回圖例。若玩家正修正錯誤輸入，避免把欄位鎖住。
        const valid=min>=0&&min<=max&&max<=65535;
        const point=!!ramps?.[type];
        const inactive=type==='ignore'||type==='water'&&estimated&&valid&&!point;
        const lo=row.querySelector('.lo'),hi=row.querySelector('.hi');
        lo.disabled=inactive;hi.disabled=inactive||point;hi.hidden=point;
        row.classList.toggle('rampPoint',point);
        if(!editing)row.querySelector('[data-action=insert]').hidden=!point||!bands.some((r,j)=>j>i&&r.type===type);
        if(point)hi.value=lo.value;
        lo.setAttribute('aria-label','第 '+(i+1)+' 色'+(point?'漸層刻度':'下限'));
      });
      const head=table.previousElementSibling;
      head.classList.toggle('withRamps',!!ramps);
      head.children[2].textContent=ramps?'漸層刻度／色塊上下限':'下限';
      head.children[3].hidden=!!ramps;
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
        palette:kind==='bands'?palette():[],...(ramps?{ramps}:{}),mountain:editing?+$('heightMountain').value:50,
        plateau:editing?+$('heightPlateau').value:70,...(coast()?{depth:'coast'}:{}),
        ...(kind==='bands'&&(editing?!$('tuneConfirm').hidden&&!$('tuneConfirmed').checked:!$('estimatedBands').hidden)?{estimated:true}:{}),
        ...(editing&&$('heightLandform').value==='1'?{}:{landform:MapLab.heightLandform.version})});
    }
    return {populate,read,palette,syncBands,coast,get ramps(){return ramps;}};
  }

  function importer(actions){
    const {rescan}=actions;
    const build=$('imageBuild'),mask=$('heightMask'),table=$('bandTable');
    const editor=calibration($('heightCalibration'),'alt',false);
    const plan=constraints($('heightImport'),'band','alt');
    const enabled=()=>['gray','bands'].includes(build.value);
    const legend=MapLab.legendEditor.create({...actions,editor,initial:()=>initial('bands')});
    let blocked=false,previous;
    const drafts=new Map();
    $('goToUnknown').onclick=()=>$('unknownChoice').focus();
    function capture(){
      const config=editor.read(),limits=plan.read();
      let match=null;
      if(config.kind==='bands'){
        const {metric,tolerance,tolerances}=legend.options();
        match={metric,tolerance,tolerances};
      }
      return {config,mask:mask.value,depth:$('bandDepth').value,limits,draft:limits?null:plan.draft(),match};
    }
    function snapshot(){
      const saved=Object.fromEntries(drafts);
      if(enabled())saved[build.value]=capture();
      return saved;
    }
    function reset(clear,saved){
      if(clear){
        drafts.clear();
        if(saved)for(const [k,d] of Object.entries(saved))drafts.set(k,d);
      }
      else if(previous){
        // 在同一張圖片切換生成方式時保留有效的圖例與標尺。
        try{drafts.set(previous,capture());}catch{}
      }
      previous=enabled()?build.value:null;
      const gray=build.value==='gray',bands=build.value==='bands';
      blocked=false;
      $('heightImport').hidden=!enabled();
      $('legendStart').hidden=$('bandTools').hidden=!bands;
      legend.reset();
      $('unknownChoice').value='review';$('unknownPolicy').hidden=true;
      $('heightCoverage').textContent='';
      mask.options[0].hidden=!gray;mask.options[1].hidden=!bands;
      const draft=drafts.get(previous);
      mask.value=draft?.mask||(gray?'threshold':'legend');
      if(enabled()){
        const config=draft?.config||initial(build.value);
        if(bands)legend.populate(draft&&{...config,...draft.match,depth:draft.depth,
          rows:config.palette.map((r,i)=>({...r,tolerance:draft.match.tolerances[i]}))});
        else editor.populate(config,draft?.depth);
        plan.populate(config,draft?.limits,draft?.draft);
      }
      for(const k of ['evidence','quality'])document.querySelector('[data-preview="'+k+'"]').hidden=!enabled();
    }
    function syncPlan(){
      plan.sync();outputs($('heightImport'));
    }
    function sync(){
      const use=enabled(),existing=!use||mask.value==='existing';
      $('goToUnknown').hidden=true;$('imageStatus').hidden=false;
      $('maskControls').hidden=$('imageModeTip').hidden=$('imageAdvice').hidden=!existing;
      if(!use)return;
      $('grayLimit').hidden=mask.value!=='threshold';
      syncPlan();editor.syncBands();
      if(build.value==='bands')legend.sync();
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
        reverse:config.reverse,...(config.kind==='bands'?legend.options():{}),palette:config.palette};
    }
    function report(grid,total){
      if(build.value==='bands'&&$('bandDepth').value==='auto')editor.syncBands(grid);
      let known=0,unknown=0,low=0,ambiguous=0;
      const counts=new Uint32Array(256);
      for(let i=0;i<grid.land.length;i++){
        unknown+=grid.unknown[i];ambiguous+=grid.ambiguous?.[i]||0;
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
      $('heightCoverage').textContent='陸高覆蓋 '+pct(known,total)+' · 全圖未辨識 '+pct(unknown,n)+
        (ambiguous?'（含難分色 '+ambiguous.toLocaleString('en-US')+' 格）':'')+' · 低可信 '+pct(low,n)+
        (missing?'。陸地缺值 '+missing.toLocaleString('en-US')+' 格。忠實模式在同島補值，約束模式可自選補法。':'');
      for(let i=0;i<table.children.length;i++){
        const row=table.children[i],share=pct(counts[i+1],n);
        row.firstChild.title='第 '+(i+1)+' 層 · '+share+'。點選可調容差，拖曳可排序。';
        row.classList.toggle('noMatch',!counts[i+1]);
      }
      return {blocked,unknown,known};
    }
    return {reset,snapshot,sync,syncPlan,enabled,options,report,restoreImage:legend.restoreImage,add:legend.add,read:editor.read,limits:plan.read,coast:editor.coast,
      get selected(){return legend.selected;},get blocked(){return blocked||enabled()&&plan.invalid();}};
  }

  function tuner({changed,reveal,dice}){
    const editor=calibration($('heightTune'),'tune',true);
    const plan=constraints($('heightTune'),'tune','tune');
    const panel=$('heightTerrain');
    let rainSeed,previous;
    $('heightRivers').innerHTML=slider('heightDensity','支流密度')+slider('heightWidth','河道最大筆寬',1,5,' 格')+
      slider('heightLakes','湖泊多寡');
    panel.oninput=changed;
    for(const b of panel.querySelectorAll('[data-height-view]'))b.onclick=()=>reveal(b.dataset.heightView);
    $('heightFlowView').onclick=()=>reveal('flow');
    $('heightRain').onclick=()=>{rainSeed=dice()%10000000;changed();};
    function sync(){
      $('heightRivers').hidden=!$('heightWater').checked;
      $('heightRain').textContent='重抽全圖降雨 · '+rainSeed;
      outputs(panel);editor.syncBands();plan.sync();
    }
    function populate(r){
      const {c,pick:v}=r,config=c.elevation.config,{quality,heights,movable,unrepresentable}=v.terrain.alt;
      // 同一張圖在本頁切回約束模式時，保留尚未寫進忠實設定的調整值。
      const draft=previous?.values===c.elevation.values&&previous.positions===c.elevation.positions?plan.draft():null;
      previous=c.elevation;
      editor.populate(config);
      plan.populate(config,c.heightPlan?.limits,draft);
      rainSeed=c.rainSeed;
      MapLab.heightDistribution.render($('heightBins'),v,config,c.heightPlan?.limits);
      const mode=config.ramps?(config.ramps.land&&config.ramps.water?'海陸漸層':config.ramps.land?'陸高漸層':'水深漸層'):
        config.kind==='bands'?config.palette.length+' 層色票':'8 位元灰階';
      $('heightSource').textContent=mode+(config.estimated?' · 推估':'');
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
      if(movable){
        const count=movable.reduce((n,x)=>n+x,0);
        $('heightSummary').textContent+=count?' · 可重抽 '+count.toLocaleString('en-US')+' 格':' · 目前沒有可重抽高度的陸格';
        if(unrepresentable)$('heightSummary').textContent+='。'+unrepresentable.toLocaleString('en-US')+' 格沒有適用的高度刻度，保留原值。';
      }
      sync();
    }
    function read(c){
      const config=editor.read();
      return MapLab.heightPlan.configure({...c,elevation:{...c.elevation,config},rainSeed,density:+$('heightDensity').value,
        riverWidth:+$('heightWidth').value,hydrology:{water:$('heightWater').checked,lakes:+$('heightLakes').value}},plan.read());
    }
    return {populate,read,sync};
  }
  return {importer,tuner};
})();
