'use strict';
MapLab.core=(()=>{
  const version='0.3.0';
  const revisions={layout:1,coast:1,ridge:1,rain:1,traffic:1};
  const defaults={version,seed:'晨星 731',width:6,height:4,land:48,count:2,distribution:'primary',strict:false,
    shape:65,arms:70,detail:55,coastSeed:0,ridgeSeed:0,rainSeed:0,relief:68,passes:2,
    density:55,riverWidth:2,bay:'double',focus:1,depth:96,bridge:8,channel:5,lock:'free',mode:'balance'};
  const ranges={width:[2,23],height:[2,23],land:[20,70],count:[1,5],shape:[0,100],arms:[0,100],
    detail:[0,100],coastSeed:[0,9999999],ridgeSeed:[0,9999999],rainSeed:[0,9999999],relief:[0,100],
    passes:[0,5],density:[0,100],riverWidth:[1,5],focus:[1,5],depth:[0,100],bridge:[1,15],channel:[1,15]};
  const options={distribution:['even','primary'],lock:['free','land','water','split'],mode:['balance','land','water','natural'],bay:['double','inner','none']};
  function checkSize(width,height){
    for(const [key,n] of [['width',width],['height',height]]){
      const [lo,hi]=ranges[key];
      if(!Number.isInteger(n)||n<lo||n>hi)throw Error('地圖尺寸無效，每邊須為 2 至 23 區塊。');
    }
    if(width*height>299)throw Error('本版一次最多生成 299 區塊，例如 23 × 13。');
  }
  function config(input,regional=false){
    const c={};
    for(const k of Object.keys(defaults)){
      const v=input[k];
      const range=regional&&k==='land'?[10,95]:ranges[k];
      if(typeof v!==typeof defaults[k] || (range&&(!Number.isInteger(v)||v<range[0]||v>range[1])) ||
        (options[k]&&!options[k].includes(v)))throw Error('生成參數缺漏或超出範圍（'+k+'）。');
      c[k]=v;
    }
    if(c.version!==version)throw Error('不支援此演算法版本，請使用 '+version+' 的設定。');
    if(!c.seed.trim()||c.seed.length>64)throw Error('請輸入 1 至 64 字的種子。');
    checkSize(c.width,c.height);
    if(c.focus>regions(regional?{...c,version:input.version,style:input.style,atlas:true}:c))throw Error('指定的區域超出骨架數量。');
    return c;
  }
  function regions(c){
    const shared=(c.atlas||MapLab.atlas?.supports(c.version))&&
      (c.bay==='inner'||c.style?.sea||c.style&&MapLab.styles.lead(c.style)===3);
    return Math.max(1,c.count-(c.lock==='split'&&!shared?1:0));
  }
  const clamp=(v,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v));
  function mix(a){
    a=Math.imul(a^(a>>>16),0x7feb352d);a=Math.imul(a^(a>>>15),0x846ca68b);
    return (a^(a>>>16))>>>0;
  }
  function seed(c,key){
    let s=2166136261;
    const str=JSON.stringify([c.seed,key,revisions[key]??MapLab.biomes?.revisions[key],
      c[key+'Seed']??c.environment?.[key+'Seed']??0]);
    for(let i=0;i<str.length;i++)s=Math.imul(s^str.charCodeAt(i),16777619);
    return mix(s);
  }
  function random(s){return ()=>mix(s=(s+0x9e3779b9)|0)/4294967296;}
  const lerp=(a,b,t)=>a+(b-a)*t;
  function noise(s,x,y){
    let a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b;
    u*=u*(3-2*u);v*=v*(3-2*v);
    const i=(s+Math.imul(a,131071)+Math.imul(b,5242879))|0;
    return lerp(lerp(mix(i),mix(i+131071),u),lerp(mix(i+5242879),mix(i+5373950),u),v)/2147483648-1;
  }
  // Manhattan distance to a zero. A map edge may optionally act as a wall.
  function distance(mask,w,h,edge=false){
    const d=new Uint16Array(mask.length);
    for(let i=0;i<d.length;i++){
      if(mask[i]) d[i]=1+Math.min(i%w?d[i-1]:edge?0:60000,i>=w?d[i-w]:edge?0:60000);
    }
    for(let i=d.length-1;i>=0;i--)if(d[i])d[i]=Math.min(d[i],
      1+Math.min((i+1)%w?d[i+1]:edge?0:60000,i+w<d.length?d[i+w]:edge?0:60000));
    return d;
  }
  function groups(mask,w,h){
    const labels=new Int32Array(mask.length),queue=new Int32Array(mask.length),sizes=[0];
    let total=0,max=0;
    for(let i=0;i<mask.length;i++)if(mask[i]&&!labels[i]){
      const k=sizes.length;
      let tail=1;queue[0]=i;labels[i]=k;
      for(let j=0;j<tail;j++){
        const t=queue[j],x=t%w;
        if(x&&mask[t-1]&&!labels[t-1]){labels[t-1]=k;queue[tail++]=t-1;}
        if(x<w-1&&mask[t+1]&&!labels[t+1]){labels[t+1]=k;queue[tail++]=t+1;}
        if(mask[t-w]&&!labels[t-w]){labels[t-w]=k;queue[tail++]=t-w;}
        if(mask[t+w]&&!labels[t+w]){labels[t+w]=k;queue[tail++]=t+w;}
      }
      sizes.push(tail);total+=tail;max=Math.max(max,tail);
    }
    const counts=[5,10,15].map(p=>sizes.slice(1).filter(n=>n*100>=p*total).length);
    return {labels,sizes,max,total,counts};
  }
  // Chamfer distance avoids the diamond-shaped contours of grid-step distances.
  function coastDistance(mask,w,h){
    const d=new Float32Array(mask.length);
    for(let i=0;i<d.length;i++)if(mask[i]){
      const x=i%w;
      d[i]=Math.min(x?1+d[i-1]:1e5,i>=w?1+d[i-w]:1e5,
        x&&i>=w?1.414+d[i-w-1]:1e5,x<w-1&&i>=w?1.414+d[i-w+1]:1e5);
    }
    for(let i=d.length-1;i>=0;i--)if(mask[i]){
      const x=i%w;
      d[i]=Math.min(d[i],x<w-1?1+d[i+1]:1e5,i+w<d.length?1+d[i+w]:1e5,
        x&&i+w<d.length?1.414+d[i+w-1]:1e5,x<w-1&&i+w<d.length?1.414+d[i+w+1]:1e5);
    }
    return d;
  }
  return {version,revisions,defaults,config,checkSize,regions,clamp,seed,random,noise,distance,coastDistance,groups};
})();
