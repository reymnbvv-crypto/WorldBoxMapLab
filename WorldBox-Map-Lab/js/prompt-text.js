'use strict';
// 只組合文字。範本給起始值，玩家選填的條件、圖面編碼與水系要求各自處理。
MapLab.promptText=(()=>{
  const templates={
    color:  {name:'標準彩色分層設色',land:55,count:1,islands:2,mountains:2,plateaus:1,plains:2,style:'自然'},
    gray:   {name:'灰階高度圖',format:'gray',land:55,count:1,islands:1,mountains:2,plateaus:2,plains:2,style:'自然'},
    many:   {name:'多大陸',land:58,count:4,islands:1,mountains:2,plateaus:1,plains:2,style:'歐洲'},
    islands:{name:'群島海洋',land:24,count:0,islands:3,mountains:1,plateaus:1,plains:2,style:'自然'},
    high:   {name:'高原山脈',land:72,count:1,islands:1,mountains:3,plateaus:3,plains:1,style:'東亞'},
    outline:{name:'指定輪廓補地形',mountains:2,plateaus:1,plains:2,style:'自然',water:'source'},
    custom: {name:'自訂地圖 · 自由描述'}
  };
  const styles={
    中原:()=> '將最大的連續低地放在內陸核心，邊緣的高地以不對稱弧形圍合，在兩個不同方向留下寬谷出口。其餘低地分散在外圍，與核心以緩坡相連。',
    歐洲:f=> (fixed(f)?'沿現有沿岸低地分布腹地。':'海灣由不同方向切入陸地，形成寬窄各異、與腹地相連的半島。')+
      '讓數個面積不同的低地盆地沿斜向相連，盆地之間高低交錯，保留可橫越分水嶺的低鞍部。',
    東亞:f=> '全圖共用一次由西向東下降的地勢。西部高地向中部伸出長短不一的支稜，中部有較低的盆地與開闊谷地，向東連到低地，東南部高低交錯。'+
      (fixed(f)?'':(f.count==='0'?'西側島嶼較高，向東逐漸降低。':'把主要腹地集中在西部與中部，海洋集中於東側和東南側。')+
        (f.count>1?'主大陸明顯較大，西部高地只在主大陸。其餘陸塊偏居一角，以沿岸縱向丘陵和低地為主。':'')+
        (f.islands>0&&f.count!=='0'?'東方離島錯落成弧，島上的稜線沿島身延伸。':'')),
    地中海:f=> (fixed(f)?'沿現有海灣安排高低地。':'以一片深入陸地的內海為構圖中心，留下通往外海的開口，兩岸輪廓明顯不同。')+
      '一岸地勢陡峻、低地狹長，對岸坡度平緩、低地深入內陸。讓相鄰盆地以缺口相通。',
    自然:()=> '用幾條走向不同的分水嶺組織全圖。高地偏向一側，低地沿谷底展開，坡度有緩有陡。保留大面積連續地形，避免均勻散布的碎色塊。'
  };
  const features={
    islands:['不另加島嶼','少量離島','多組疏密不一的島群','大量群島與弧形島鏈'],
    mountains:['不設主山脈','少數短山脈','有主脈、山口與支脈的山系','多道連續山系與山間谷地'],
    plateaus:['不設高原','小片台地','成片高原','廣闊而平坦的高原腹地'],
    plains:['少量谷底低地','局部平原','多片相連的平原','寬廣連續的低地平原']
  };
  const menus={
    template:Object.fromEntries(Object.entries(templates).map(([k,t])=>[k,t.name])),
    format:{color:'彩色分層設色',gray:'灰階高度圖'},
    style:{none:'不套用風格',...Object.fromEntries(Object.keys(styles).map(k=>[k,k+'型']))},
    ocean:{single:'單色海洋 · 工坊算水深',bands:'分層水深 · 三色'},
    water:{workshop:'由工坊生成水系',lakes:'只畫大型湖泊',custom:'自訂水域',source:'依附圖保留水域'},
    count:['無，僅群島','1 塊','2 塊','3 塊','4 塊','5 塊','6 塊'],
    islands:['不另加島嶼','少量離島','多組島群','大量群島'],
    mountains:['無主脈','短山脈','主脈與支脈','多道山系'],
    plateaus:['無高原','小片台地','成片高原','廣闊高原'],
    plains:['谷底低地','局部平原','相連平原','寬廣低地']
  };
  const optional=['count',...Object.keys(features)];
  const fixed=f=>f.template==='outline';
  function defaults(template){
    const {name,...values}=templates[template];
    const fields={template,format:'color',ocean:'single',water:'workshop',style:'none',width:8,height:5,
      extra:'',waterText:'',land:'',...Object.fromEntries(optional.map(k=>[k,''])),...values};
    return Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,String(v)]));
  }
  const keys=Object.keys(defaults('color'));
  const invalid=()=>Error('範本欄位不完整或超出範圍，請檢查檔案。');
  function validate(f){
    if(!f||typeof f!=='object'||Array.isArray(f)||Object.keys(f).length!==keys.length||
      !keys.every(k=>Object.hasOwn(f,k)&&typeof f[k]==='string'))throw invalid();
    for(const [k,items] of Object.entries(menus)){
      if(optional.includes(k)&&f[k]==='')continue;
      if(!Object.hasOwn(items,f[k])||typeof items[f[k]]!=='string')throw invalid();
    }
    if(![f.width,f.height].every(s=>/^\d{1,2}$/.test(s)))throw Error('寬、高須為 2 至 23 的整數。');
    MapLab.core.checkSize(+f.width,+f.height);
    if(f.land!==''&&(!/^\d{1,2}$/.test(f.land)||+f.land<1))throw Error('陸地比例請填 1 到 99 的整數，或留空。');
    if(f.count==='0'&&f.islands==='0')throw Error('僅群島的地圖至少要有少量離島。');
    if(fixed(f)!==(f.water==='source')||fixed(f)&&(f.land||f.count||f.islands))throw invalid();
    if(f.extra.length>4000||f.waterText.length>1000)throw invalid();
    if(f.water==='custom'&&!f.waterText.trim())throw Error('請描述要畫出的水域及位置。');
  }
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  function ratio(f){
    const w=Number(f.width),h=Number(f.height),d=gcd(w,h);
    return (w/d)+'∶'+(h/d);
  }
  function layout(f){
    if(fixed(f))return '以我附上的輪廓圖為準。保留原海岸、島嶼、海峽與內湖的位置、比例與形狀，不裁切、旋轉或增減陸塊，只在輪廓內補地形。';
    const parts=[];
    if(f.land)parts.push('陸地約占全圖 '+f.land+'%');
    if(f.count)parts.push(f.count==='0'?'以群島為主，沒有大陸':'有 '+f.count+' 塊主要大陸');
    if(f.islands)parts.push(features.islands[f.islands]);
    let text=parts.length?parts.join('，')+'。':'';
    if(f.count>1)text+='主要大陸錯開分布，面積、輪廓和地勢方向各異。主地形只出現一次，其餘大陸另設次級地勢，避免鏡像、平行排列或上下複製。';
    return text;
  }
  function terrain(f){
    const style=f.style==='none'?'':f.style+'型地貌，'+styles[f.style](f);
    const detail=['mountains','plateaus','plains'].filter(k=>f[k]).map(k=>features[k][f[k]]);
    return style+(detail.length?detail.join('，')+'。平坦腹地與狹長稜線要能區分。':'');
  }
  function water(f){
    if(f.water==='source')return '只保留附圖已經標明的水域，沿用原有範圍。不要另外補畫河網、支流或湖泊。';
    if(f.water==='custom')return '水域要求如下。\n'+f.waterText.trim()+'\n除此之外不要另畫河流、湖泊或支流。';
    const valley='河谷、沖積平原與乾谷一律以較低的陸地色階表達，谷底仍是連續的陸地。';
    return f.water==='lakes'?
      '內陸只允許少數面積大的封閉湖泊。湖岸清楚，湖泊與海洋之間保留陸地。不要畫任何河流、支流、運河或溪流。'+valley:
      '水域色只用於海洋。陸地內禁止任何水色、河流、溪流、運河、湖泊或分支狀水線，所有內陸水系留給工坊生成。'+valley;
  }
  function colors(f){
    const rows=MapLab.altimetry.standard();
    return f.ocean==='single'?rows.filter((r,i)=>i===0||r.type==='land'):rows;
  }
  function encoding(f){
    if(f.format==='gray')return '輸出 8 位元灰階高度圖。只用中性灰，RGB 三個通道相等。灰階值 0～255 線性對應海拔 0～6,000 公尺，亮處較高。水域統一純黑 #000000，保留 0～8 給水域，陸地只用 9～255。灰階連續變化只表達高度，平坦處維持相同灰階。';
    const single=f.ocean==='single';
    const palette=colors(f).map(({type,color,min,max})=>color.toUpperCase()+'　'+
      (single&&type==='water'?'全部水域，單一純色':(type==='water'?'水深':'陸地海拔')+min+'～'+max+' 公尺'));
    return '請用教科書式分層設色。只使用以下 '+palette.length+' 種純色，每個高度區間整片平塗，無漸層、無混色、無描邊。'+
      (single?'海面從岸邊到外海完全同色，陸地色塊直接接觸海色，島嶼周圍不加色環。':
        '大陸棚寬度隨地形而變，平緩海灣較寬，陡岸直接鄰接深海。相近島嶼可共用一片淺海，禁止沿海岸等寬描邊或逐島畫同心圓。')+
      '下列對照表不可畫在圖上。\n'+palette.join('\n');
  }
  function compose(f){
    validate(f);
    return [
      '製作一張可匯入 WorldBox 地圖工坊的原創架空高度圖。垂直俯視，北方朝上，畫面寬高比 '+ratio(f)+
      '（對應 '+f.width+' × '+f.height+' 區塊），地形鋪滿畫布，輸出單張完全不透明的 PNG。',
      [layout(f),terrain(f)].filter(Boolean).join('\n'),
      f.extra.trim(),water(f),encoding(f),
      '只輸出高度圖。無陰影、光照、立體透視、材質紋理或裝飾。不要畫圖例、文字、數字、符號、國界、等高線、格線、指北針、邊框或浮水印。'
    ].filter(Boolean).join('\n\n');
  }
  return {menus,optional,defaults,validate,ratio,colors,compose};
})();
