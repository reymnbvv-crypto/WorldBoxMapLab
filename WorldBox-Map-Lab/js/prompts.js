'use strict';
// 說明視窗會重建內容。保留同一份表單，關閉後仍能繼續編輯，不寫入世界設定。
(()=>{
  const $=id=>document.getElementById(id);
  const templates={
    color:  {name:'標準彩色分層設色',format:'color',land:48,count:2,islands:2,mountains:2,plateaus:1,plains:2,style:'自然'},
    gray:   {name:'灰階高度圖',format:'gray',land:55,count:1,islands:1,mountains:2,plateaus:2,plains:2,style:'自然'},
    many:   {name:'多大陸',format:'color',land:58,count:4,islands:1,mountains:2,plateaus:1,plains:2,style:'歐洲'},
    islands:{name:'群島海洋',format:'color',land:24,count:0,islands:3,mountains:1,plateaus:1,plains:2,style:'自然'},
    high:   {name:'高原山脈',format:'color',land:72,count:1,islands:1,mountains:3,plateaus:3,plains:1,style:'東亞'},
    outline:{name:'指定輪廓補地形',format:'color',mountains:2,plateaus:1,plains:2,style:'自然'}
  };
  const styles={
    自然:'讓各地的地勢走向不對稱，避免規則排列與重複地形',
    中原:'以連續的內陸腹地為主，西高東低，搭配兩側丘陵與寬谷',
    歐洲:'讓低地穿插在走向各異的山系之間，形成多個相通的盆地',
    東亞:'從西側高地逐級下降到東側沿海平原，留出由內陸通海的寬谷',
    地中海:'沿海岸安排弧形山系，山間盆地與沿海低地相接'
  };
  const features={
    islands:['不另加島嶼','少量離島','大小島嶼成群分布','大量群島與弧形島鏈'],
    mountains:['不設主山脈','少數短山脈','有主脈與支脈的山系','多道連續山系與山間谷地'],
    plateaus:['不設高原','小片台地','成片高原','廣闊而平坦的高原腹地'],
    plains:['少量谷底低地','局部平原','多片相連的平原','寬廣連續的低地平原']
  };
  const builder=document.createElement('details');
  builder.id='promptBuilder';
  // 只有固定選項進入 HTML，使用者輸入一律以純文字處理。
  const options=items=>Object.entries(items).map(([k,label])=>`<option value="${k}">${label}</option>`).join('');
  const choice=(id,label,items)=>`<label>${label}<select id="prompt-${id}">${options(items)}</select></label>`;
  const size=(id,label,value)=>`<label>${label}度 · 區塊<input type="number" id="prompt-${id}" min="2" max="23" required value="${value}"></label>`;
  builder.innerHTML=`
    <summary>AI 圖片提示詞產生器</summary>
    <p>選範本、調整條件，再複製到繪圖工具。工坊只在本機組合文字，不會連線生圖或上傳圖片。關閉說明會保留草稿，重新整理就會清除。</p>
    <div class="promptColumns">
    <div id="promptFields">
      <div class="promptPair">
        ${choice('template','情境範本',Object.fromEntries(Object.entries(templates).map(([k,t])=>[k,t.name])))}
        ${choice('format','圖片類型',{color:'彩色分層設色',gray:'灰階高度圖'})}
      </div>
      <div id="promptScale" aria-hidden="true"></div>
      <div class="promptSize">
        ${size('width','寬',8)}${size('height','高',5)}
        <span id="promptRatio"></span>
      </div>
      <p id="promptOutline" hidden>請在繪圖工具附上輪廓原圖，區塊長寬比盡量配合原圖。陸地比例、大陸與島嶼沿用輪廓。</p>
      <div class="promptPair">
        <label>陸地比例 · %<input id="prompt-land" type="number" min="1" max="99" required></label>
        ${choice('count','主要大陸數',['無，僅群島','1 塊','2 塊','3 塊','4 塊','5 塊','6 塊'])}
        ${choice('islands','島嶼',['不另加島嶼','少量離島','多組島群','大量群島'])}
        ${choice('style','地理風格',Object.fromEntries(Object.keys(styles).map(k=>[k,k+'型'])))}
        ${choice('mountains','山脈',['無主脈','短山脈','主脈與支脈','多道山系'])}
        ${choice('plateaus','高原',['無高原','小片台地','成片高原','廣闊高原'])}
        ${choice('plains','平原',['谷底低地','局部平原','相連平原','寬廣低地'])}
      </div>
      <label>特殊要求（選填）<textarea id="prompt-extra" rows="2" placeholder="例如東北側有一片環山盆地，西岸保留寬谷。"></textarea></label>
    </div>
    <div class="promptResult">
      <div id="promptError" role="alert"></div>
      <label>提示詞 · 可直接編輯<textarea id="promptText" rows="10" spellcheck="false"></textarea></label>
      <div class="promptButtons">
        <button type="button" id="promptBuild">重新產生</button>
        <button type="button" id="promptCopy" class="primary">複製提示詞</button>
      </div>
      <div id="promptStatus" role="status"></div>
      <p id="promptImport"></p>
    </div>
    </div>`;
  const field=k=>builder.querySelector('#prompt-'+k);
  const value=k=>field(k).value;
  const get=id=>builder.querySelector('#'+id);
  const output=get('promptText'),copy=get('promptCopy'),build=get('promptBuild'),status=get('promptStatus');
  function changeTemplate(){
    const fixed=value('template')==='outline';
    for(const k of ['land','count','islands'])field(k).disabled=fixed;
    get('promptOutline').hidden=!fixed;
    for(const [k,v] of Object.entries(templates[value('template')]))if(k!=='name')field(k).value=v;
  }
  function guide(){
    const color=value('format')==='color';
    const scale=get('promptScale');
    scale.replaceChildren();
    if(color)for(const {color:hex} of MapLab.altimetry.standard()){
      const chip=document.createElement('i');chip.style.background=hex;scale.append(chip);
    }
    get('promptImport').textContent=(color?
      '收到 PNG 後，按「匯入圖片」，選「忠實高度 · 分層設色」，先用「工坊標準圖例」。若顏色偏移，按色票旁的「取」到原圖取色。':
      '收到 PNG 後，按「匯入圖片」，選「忠實高度 · 灰階圖」，用亮處較高、0 至 6,000 公尺、海陸門檻 8。')+
      '匯入時填入相同區塊尺寸。AI 可能改變色值或比例，請核對海岸和高度預覽後再生成。';
  }
  function encoding(){
    if(value('format')==='gray')return '輸出 8 位元灰階高度圖。只用中性灰，RGB 三個通道相等。灰階值 0～255 線性對應海拔 0～6,000 公尺，亮處較高。水域統一純黑 #000000，保留 0～8 給水域，陸地只用 9～255。灰階連續變化只表達高度，平坦處維持相同灰階。';
    const bands=MapLab.altimetry.standard().map(b=>
      b.color.toUpperCase()+'　'+(b.type==='water'?'水深':'陸地海拔')+b.min+'～'+b.max+' 公尺');
    return '輸出教科書式彩色分層設色地形圖。僅使用下列純色，每個高度區間整片平塗，色塊相接，無漸層、無混色、無描邊。顏色只代表海拔與水深，這份對照表不可畫在圖上。\n'+bands.join('\n');
  }
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  function compose(){
    const w=+value('width'),h=+value('height');
    MapLab.core.checkSize(w,h);
    const d=gcd(w,h),ratio=w/d+'∶'+h/d;
    get('promptRatio').textContent=ratio+'　'+w*64+' × '+h*64+' 格';
    const fixed=value('template')==='outline';
    if(!fixed&&!field('land').validity.valid)throw Error('陸地比例請填 1 到 99 的整數。');
    if(!fixed&&value('count')==='0'&&value('islands')==='0')throw Error('僅群島的地圖至少要有少量離島。');
    const layout=fixed?'以我附上的輪廓圖為準。保留原海岸、島嶼、海峽和內湖的位置、比例與形狀，不裁切、旋轉或增減陸塊，只在輪廓內補地形。':
      '陸地約占全圖 '+value('land')+'%，'+(value('count')==='0'?'以群島為主，沒有大陸':'有 '+value('count')+' 塊主要大陸')+
      '，'+features.islands[value('islands')]+'。海岸自然曲折，保留清楚可辨的海峽與水道。';
    return [
      '請製作一張可匯入 WorldBox 地圖工坊的高度圖。正上方垂直俯視，北方朝上，畫面寬高比 '+ratio+'（對應 '+w+' × '+h+' 區塊），地形鋪滿畫布，輸出單張完全不透明的 PNG。',
      layout,
      value('style')+'型地貌，'+styles[value('style')]+'。'+['mountains','plateaus','plains'].map(k=>features[k][value(k)]).join('，')+'。高低過渡自然，讓平坦腹地與陡峭稜線容易區分。',
      value('extra').trim(),
      encoding(),
      '只輸出高度圖。無陰影、光照、立體透視、材質紋理或裝飾。不要畫圖例、文字、數字、符號、國界、等高線、河道線、格線、指北針、邊框或浮水印。'
    ].filter(Boolean).join('\n\n');
  }
  let last='';
  function refresh(replace){
    get('promptError').textContent=status.textContent=get('promptRatio').textContent='';
    try{
      const text=compose();
      if(replace||output.value===last){output.value=last=text;output.scrollTop=0;}
      else status.textContent='已保留手動編輯。按「重新產生」會以目前條件取代草稿。';
      build.disabled=false;copy.disabled=!output.value.trim();
    }catch(e){
      get('promptError').textContent=e.message;
      build.disabled=copy.disabled=true;
    }
  }
  get('promptFields').oninput=e=>{
    if(e.target===field('template'))changeTemplate();
    if(e.target===field('template')||e.target===field('format'))guide();
    refresh(false);
  };
  output.oninput=()=>{
    copy.disabled=build.disabled||!output.value.trim();
    status.textContent=output.value===last?'':'手動編輯中。按「重新產生」會取代草稿。';
  };
  build.onclick=()=>refresh(true);
  copy.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(output.value);
      status.textContent='已複製提示詞。';
    }catch{
      output.focus();output.select();
      status.textContent='瀏覽器無法自動複製，已選取全文。請按 Ctrl+C 或 ⌘C，手機可長按選「複製」。';
    }
  };
  builder.ontoggle=()=>{if(builder.open)builder.scrollIntoView({block:'start'});};
  $('guide').addEventListener('click',()=>{
    builder.open=false;
    $('aiPrompts').append(builder);
    if(!last){changeTemplate();guide();refresh(true);}
  });
  $('openPrompts').onclick=()=>{
    $('guide').click();builder.open=true;
    builder.querySelector('summary').focus({preventScroll:true});
    builder.scrollIntoView({block:'start'});
  };
})();
