'use strict';
// 版本 1 儲存灰階原碼或色票編號。版本 2 加入色帶位置，重校刻度不必重新取色。
MapLab.elevation=(()=>{
  const {clamp,distance}=MapLab.core;
  const version=1,rampVersion=2,top=16640,limit=299*64*64;
  const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
  const valid=n=>Number.isFinite(n)&&Math.abs(n)<=65535;
  const percent=n=>Number.isInteger(n)&&n>=0&&n<=100;

  // 位置沿原圖例方向遞增。陸地和水域各有獨立的 0～65535 刻度。
  function rampTable({ramps,palette}){
    const table={land:[],water:[]};
    if(ramps)for(const type of ['land','water'])if(ramps[type]){
      const points=table[type];
      palette.forEach((row,i)=>{if(row.type===type)points.push({id:i+1});});
      points.forEach((point,i)=>point.position=Math.round(i*65535/Math.max(1,points.length-1)));
    }
    return table;
  }
  function checkRamps(config){
    for(const [type,points] of Object.entries(rampTable(config))){
      if(!config.ramps[type])continue;
      const name=type==='land'?'陸高':'水深';
      if(points.length<2)throw Error('連續'+name+'至少需要兩個色票。');
      let previous,direction;
      for(const {id} of points){
        const {min,max}=config.palette[id-1];
        if(min!==max)throw Error('第 '+id+' 個色票屬於連續'+name+'，請只指定一個刻度。');
        if(previous!==undefined){
          direction??=Math.sign(min-previous);
          if(!direction||Math.sign(min-previous)!==direction)
            throw Error('連續'+name+'刻度須依序遞增或遞減，請檢查第 '+id+' 個色票。');
        }
        previous=min;
      }
    }
  }
  function settings(c){
    const fields=['kind','unit','low','high','reverse','palette','ceiling','mountain','plateau'];
    if(c&&Object.hasOwn(c,'ramps')){
      const r=c.ramps;
      if(c.kind!=='bands'||!exact(r,['land','water'])||typeof r.land!=='boolean'||
         typeof r.water!=='boolean'||!r.land&&!r.water)throw Error('連續色帶設定無效。');
      fields.push('ramps');
    }
    // 省略判定版本時沿用經典地格，避免舊設定重載後改變。
    if(c&&Object.hasOwn(c,'landform')){
      if(c.landform!==MapLab.heightLandform.version)throw Error('不支援此高度圖的地格判定版本。');
      fields.push('landform');
    }
    if(c&&Object.hasOwn(c,'estimated')){
      if(c.kind!=='bands'||c.estimated!==true)throw Error('圖例推估標記無效。');
      fields.push('estimated');
    }
    // 只記錄已決定的距岸模式。舊版與明確採圖例的來源不帶此欄，重載時不再猜測。
    if(c&&Object.hasOwn(c,'depth')){
      if(c.kind!=='bands'||c.depth!=='coast')throw Error('分層設色的水深來源無效。');
      fields.push('depth');
    }
    if(!exact(c,fields)||
      !['gray','bands'].includes(c.kind)||!['m','relative'].includes(c.unit)||typeof c.reverse!=='boolean')
      throw Error('高度來源、單位或方向設定無效。');
    if(!valid(c.low)||!valid(c.high)||c.kind==='gray'&&c.low>=c.high)
      throw Error('請檢查高度範圍。灰階低點須小於高點，數值須介於 −65535 至 65535。');
    if(!valid(c.ceiling)||c.ceiling<=0||!percent(c.mountain)||!percent(c.plateau))
      throw Error('換算上限須大於 0 且不超過 65535，山地和高原設定須為 0 至 100 的整數。');
    if(!Array.isArray(c.palette)||(c.kind==='gray'?c.palette.length!==0:c.palette.length<1||c.palette.length>32))
      throw Error('灰階不使用圖例，分層設色需 1 至 32 個色票。');
    const seen=new Set(),palette=[];
    for(const row of c.palette){
      const index=palette.length+1;
      if(!exact(row,['color','type','min','max'])||typeof row.color!=='string'||
        !/^#[\da-f]{6}$/i.test(row.color)||!['land','water','ignore'].includes(row.type))
        throw Error('第 '+index+' 個色票的顏色或類別無效。');
      const color=row.color.toLowerCase();
      if(seen.has(color))throw Error('第 '+index+' 個色票的顏色重複，請合併或重新取色。');
      if(!valid(row.min)||!valid(row.max)||row.min>row.max||row.type==='water'&&row.min<0)
        throw Error('第 '+index+' 個色票的範圍無效。下限不可高於上限，水深請填非負數。');
      seen.add(color);
      palette.push({...row});
    }
    const config={...c,palette};
    if(config.ramps){
      config.ramps={...config.ramps};
      checkRamps(config);
    }
    return config;
  }

  function check(values,quality,config,positions,land){
    const bands=config.kind==='bands',{palette}=config;
    const anchors=[];
    if(config.ramps){
      if(!(positions instanceof Uint16Array)||positions.length!==values.length)
        throw Error('連續色帶的位置圖層型別或格數無效。');
      for(const points of Object.values(rampTable(config)))points.forEach(({id,position},i)=>{
        // 編號記錄量化後最近的色票。兩點等距時取先出現的色票。
        const prev=points[i-1],next=points[i+1];
        const low=prev?Math.floor((prev.position+position)/2)+1:0;
        const high=next?Math.floor((next.position+position)/2):65535;
        anchors[id]={id,position,prev,next,low,high};
      });
    }else if(positions!==undefined)throw Error('沒有連續色帶時不可指定位置圖層。');
    for(let i=0;i<values.length;i++){
      if(quality[i]>100)throw Error('高度可信度須介於 0 至 100（第 '+i+' 格）。');
      if(!bands)continue;
      const id=values[i],row=palette[id-1];
      if(positions){
        const point=anchors[id],p=positions[i];
        if(point?p<point.low||p>point.high:p!==0)
          throw Error('色票與連續色帶位置不符（第 '+i+' 格）。');
      }
      if(!id&&!quality[i])continue;
      if(!quality[i]||!row||row.type==='ignore')throw Error('色票編號與高度可信度不符（第 '+i+' 格）。');
      if(land&&!!land[i]!==(row.type==='land'))throw Error('色票類別與原始海陸不符（第 '+i+' 格）。');
    }
    return anchors;
  }
  function encode(a){
    const parts=[];
    for(let i=0;i<a.length;i+=16384)parts.push(String.fromCharCode(...a.subarray(i,i+16384)));
    return btoa(parts.join(''));
  }
  function decode(text,n){
    const invalid=()=>Error('高度圖層的編碼或格數錯誤。');
    if(typeof text!=='string'||text.length!==4*Math.ceil(n/3))throw invalid();
    let raw;
    try{raw=atob(text);}catch{throw invalid();}
    if(raw.length!==n||btoa(raw)!==text)throw invalid();
    const a=new Uint8Array(n);
    for(let i=0;i<n;i++)a[i]=raw.charCodeAt(i);
    return a;
  }
  // 設定一律先存低位元組，再存高位元組，與平台及輸入檢視的位移無關。
  function encodePositions(positions){
    const bytes=new Uint8Array(2*positions.length);
    for(let i=0;i<positions.length;i++){
      bytes[2*i]=positions[i];
      bytes[2*i+1]=positions[i]>>>8;
    }
    return encode(bytes);
  }
  function decodePositions(text,n){
    const bytes=decode(text,2*n),positions=new Uint16Array(n);
    for(let i=0;i<n;i++)positions[i]=bytes[2*i]|bytes[2*i+1]<<8;
    return positions;
  }
  function pack({values,quality,positions},input){
    if(!(values instanceof Uint8Array)||!(quality instanceof Uint8Array)||
      !values.length||values.length>limit||values.length!==quality.length)
      throw Error('高度資料和可信度的型別或格數無效。');
    const config=settings(input);
    check(values,quality,config,positions);
    return {version:config.ramps?rampVersion:version,values:encode(values),quality:encode(quality),config,
      ...(positions?{positions:encodePositions(positions)}:{})};
  }

  // 先找與較低或較高色帶接壤的格子，再沿同色四鄰量距。單位為格，
  // 1 表示邊界旁的第一格。海岸、圖框和未知格都不當作零高度邊界。
  function edges(w,values,palette,queue,lower,anchors){
    const n=values.length,steps=new Uint32Array(n);
    let tail=0;
    function boundary(id,other){
      if(!other||id===other)return false;
      const a=palette[id-1],b=palette[other-1];
      return a.type===b.type&&(lower?b.max<=a.min&&b.min<a.min:b.min>=a.max&&b.max>a.max);
    }
    for(let i=0;i<n;i++){
      const id=values[i];
      if(!id||anchors[id])continue;
      const x=i%w;
      if(x&&boundary(id,values[i-1])||x<w-1&&boundary(id,values[i+1])||
        boundary(id,values[i-w])||boundary(id,values[i+w])){
        steps[i]=1;queue[tail++]=i;
      }
    }
    function visit(i,j){
      if(values[i]===values[j]&&!steps[j]){
        steps[j]=steps[i]+1;queue[tail++]=j;
      }
    }
    for(let p=0;p<tail;p++){
      const i=queue[p],x=i%w;
      if(x)visit(i,i-1);
      if(x<w-1)visit(i,i+1);
      visit(i,i-w);visit(i,i+w);
    }
    return steps;
  }
  function interpolate({w,h},values,palette,queue,heights,positions,anchors){
    // 只有離散區間需要計算與兩側色帶的距離。
    const ranges=palette.some(row=>row.min!==row.max);
    const low=ranges&&edges(w,values,palette,queue,true,anchors);
    const high=ranges&&edges(w,values,palette,queue,false,anchors);
    const radius=Math.max(2,Math.min(w,h)/64);
    for(let i=0;i<values.length;i++)if(values[i]){
      const row=palette[values[i]-1],point=anchors[values[i]];
      let v=row.min;
      if(point){
        // 依量化後的兩端刻度內插。錨點自身精確取回原值，避免跨海陸或外推。
        const p=positions[i];
        if(p!==point.position){
          const before=p<point.position;
          const a=before?point.prev:point,b=before?point:point.next;
          const first=palette[a.id-1].min,last=palette[b.id-1].min;
          v=first+(last-first)*((p-a.position)/(b.position-a.position));
        }
      }else if(row.min!==row.max){
        const a=low[i],b=high[i];
        // 邊界位於相鄰格心中間。單側有界時往區間中點漸近，兩側皆無則取中點。
        let t=.5;
        if(a&&b)t=(a-.5)/(a+b-1);
        else if(a||b)t+=(b?1:-1)*.5*Math.exp(-((a||b)-.5)/radius);
        v+=(row.max-row.min)*t;
      }
      heights[i]=row.type==='water'&&v?-v:v;
    }
  }

  // 多源廣度優先搜尋，只沿同一陸塊補最近高度，不改原始碼與可信度。
  function fill({w,land},heights,queue,steps){
    let tail=0;
    for(let i=0;i<land.length;i++)if(land[i]&&Number.isFinite(heights[i]))queue[tail++]=i;
    function visit(i,j){
      if(land[j]&&Number.isNaN(heights[j])){
        heights[j]=heights[i];queue[tail++]=j;
        if(steps)steps[j]=steps[i]+1;
      }
    }
    for(let p=0;p<tail;p++){
      const i=queue[p],x=i%w;
      if(x)visit(i,i-1);
      if(x<w-1)visit(i,i+1);
      visit(i,i-w);visit(i,i+w);
    }
  }
  function calibrate({w,h,land,z:fallback},values,quality,c,positions,anchors){
    const n=land.length,z=new Uint16Array(n),depth=new Uint16Array(n);
    const heights=(positions?new Float64Array(n):new Float32Array(n)).fill(NaN),queue=new Uint32Array(n);
    if(c.kind==='bands')interpolate({w,h},values,c.palette,queue,heights,positions,anchors);
    else for(let i=0;i<n;i++)if(quality[i]){
      const t=(c.reverse?255-values[i]:values[i])/255;
      const v=c.low+(c.high-c.low)*t;
      if(land[i]||c.low<0&&v<=0)heights[i]=v;
      else quality[i]=0; // 無負值標尺或校準值為正的海格無水深證據，灰碼仍留在設定。
    }
    for(let i=0;i<n;i++)if(land[i]&&!quality[i]){
      fill({w,land},heights,queue);
      break;
    }
    const s=Math.min(w,h),depthScale=c.unit==='m'?1:6000;
    let offshore;
    for(let i=0;i<n;i++){
      if(land[i]){
        // 整座島沒有測值才回退距岸坡度。0 和負海拔仍是有效陸地。
        if(Number.isNaN(heights[i])){
          z[i]=fallback[i];heights[i]=z[i]/top*c.ceiling;
        }else z[i]=Math.round(clamp(heights[i]/c.ceiling)*top);
      }else if(c.depth==='coast'||Number.isNaN(heights[i])){
        // 色票僅辨識海陸時，水深屬推估。只調整解碼後的可信度，保存的原始色票與信度不變。
        quality[i]=0;
        offshore??=distance(land.map(t=>1-t),w,h);
        depth[i]=offshore[i]>s*.044?3000:offshore[i]>s*.016?1000:100;
        heights[i]=-depth[i]/depthScale;
      }else depth[i]=Math.round(clamp(-heights[i]*depthScale,0,65535));
    }
    return {z,depth,heights};
  }

  // 以四向近鄰落差和較大範圍的起伏判斷山地。沿陸上射線取樣，
  // 遇海、圖框或未知格停止。只改地格，不動排水和氣候使用的工作高程。
  function classifier({w,h,land},z,quality,{mountain,plateau,landform}){
    const radius=Math.max(2,Math.round(Math.min(w,h)/96));
    const threshold=7100+(50-mountain)*48;
    // 灰階圖的平頂仍可能帶有少量紋理。讓高原保留程度也決定緩坡何時轉為丘陵。
    const hillSlope=.12+plateau*.004;
    return (i,slope)=>{
      const x=i%w,e=z[i];
      let near=0,far=0,drop=0,coast=false;
      for(let d=0;d<4;d++){
        const step=d===0?-1:d===1?1:d===2?-w:w;
        const len=d===0?Math.min(x,radius):d===1?Math.min(w-1-x,radius):radius;
        for(let r=1;r<=len;r++){
          const j=i+step*r;
          if(!land[j]){
            if(r===1&&land[j]===0)coast=true;
            break;
          }
          if(!quality[i]||!quality[j])break;
          const delta=e-z[j],span=Math.abs(delta);
          if(r===1)near=Math.max(near,span);
          far=Math.max(far,span);drop=Math.max(drop,delta);
        }
      }
      const steep=clamp((.5*near+.5*far)/2400);
      if(slope)slope[i]=Math.round(100*steep);
      // 經典判定也用於試降鞍部。新版先取得基底地格，再以整張圖判定山地。
      if(!landform){
        const rugged=steep*drop/Math.max(1,far);
        const score=e+1800*rugged-plateau*160*(1-rugged)**2;
        if(score>threshold)return score>threshold+3200?8:7;
      }
      return e>4650&&steep>hillSlope?6:coast&&e<900?3:e>2440?5:4;
    };
  }
  function classify(surface,z,quality,config,cuts){
    const {land}=surface,n=land.length,types=new Uint8Array(n),slope=new Uint8Array(n);
    const at=classifier(surface,z,quality,config);
    for(let i=0;i<n;i++)if(land[i])types[i]=at(i,slope);
    if(config.landform)MapLab.heightLandform.apply(surface,z,quality,config,types,cuts);
    return {types,slope};
  }
  // 先讀取與校準來源，約束模式只需在完成起伏後進行一次地貌判定。
  function reference(source,surface){
    const ramps=source?.config?.ramps,fields=['version','values','quality','config'];
    if(ramps)fields.push('positions');
    if(!exact(source,fields)||source.version!==(ramps?rampVersion:version))
      throw Error('不支援此高度來源版本或格式。');
    const {w,h,land}=surface,n=w*h;
    MapLab.core.checkSize(w/64,h/64);
    if(!(land instanceof Uint8Array)||land.length!==n||!(surface.z instanceof Uint16Array)||surface.z.length!==n)
      throw Error('高度來源與海陸遮罩格數不符。');
    const config=settings(source.config),values=decode(source.values,n),quality=decode(source.quality,n);
    const positions=ramps?decodePositions(source.positions,n):undefined;
    const anchors=check(values,quality,config,positions,land);
    const {z,depth,heights}=calibrate(surface,values,quality,config,positions,anchors);
    return {...surface,z,depth,alt:{values,quality,heights,...(positions?{positions}:{})}};
  }
  function label(surface,config){
    const {alt,z}=surface;
    return {...surface,alt:{...alt,...classify(surface,z,alt.quality,config)}};
  }
  function resolve(source,surface){
    return label(reference(source,surface),source.config);
  }
  return {version,rampVersion,rampTable,settings,pack,reference,label,resolve,top,fill,classifier,classify};
})();
