'use strict';
// 高度來源保留原灰碼或從 1 開始編號的圖例索引，校準及高度內插在地格化後進行。
// quality 為 0 才是缺值。黑色像素即使是 0，仍可能代表已知陸高或水深。
MapLab.altimetry=(()=>{
  const byte=v=>Number.isInteger(v)&&v>=0&&v<=255;
  function check(pixels){
    const {width,height,data}=pixels||{};
    if(![width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192)||width*height>16777216||
       !(data instanceof Uint8ClampedArray)||data.length!==4*width*height)
      throw Error('高度圖片的尺寸或 RGBA 像素資料不符。');
  }
  function standard(){
    return [
      ['#174A8B',2001,11000],['#3288C8',201,2000],['#80D4E8',0,200],
      ['#3F9142',0,200],['#94C95B',200,500],['#F2DF72',500,1000],
      ['#EAA34C',1000,2000],['#B97541',2000,3000],['#794733',3000,4500],['#F5F5F5',4500,6000]
    ].map(([color,min,max],i)=>({color,type:i<3?'water':'land',min,max}));
  }

  // 只看取景與縮放後的可靠水格。忽略邊緣混色、留白和零星誤匹配，
  // 讓單色海洋不會因少數相鄰藍色像素而被當成分層水深。
  function waterBands({land,values,quality}){
    const counts=new Uint32Array(256);
    let total=0;
    for(let i=0;i<land.length;i++)if(!land[i]&&values[i]&&quality[i]>=40){
      counts[values[i]]++;
      total++;
    }
    let bands=0;
    for(const count of counts)if(count&&count*100>=total)bands++;
    return bands;
  }

  // 各色版取高 5 位統計，將 JPEG 的近似顏色合併。色票取自實際像素，
  // 避免把平均後原圖沒有的顏色交給零容差辨識。分母排除透明背景。
  function suggest(pixels){
    check(pixels);
    const {data}=pixels,count=new Uint32Array(32768),sample=new Uint32Array(32768),votes=new Uint32Array(32768);
    const bins=[];
    let total=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<128)continue;
      const r=data[i],g=data[i+1],b=data[i+2],k=(r>>3)<<10|(g>>3)<<5|b>>3;
      if(!count[k])bins.push(k);
      count[k]++;total++;
      // 不同顏色的票互相抵銷，色群內若有過半的純色便一定能選中。
      const rgb=r<<16|g<<8|b;
      if(!votes[k])sample[k]=rgb;
      votes[k]+=sample[k]===rgb?1:-1;
    }
    const picks=[];
    for(const k of bins.sort((a,b)=>count[b]-count[a]||a-b)){
      const rgb=sample[k],r=rgb>>16,g=rgb>>8&255,b=rgb&255;
      const near=picks.find(c=>(r-c.r)**2+(g-c.g)**2+(b-c.b)**2<=3*8**2);
      if(near)near.count+=count[k];
      else if(picks.length<12)picks.push({r,g,b,rgb,count:count[k]});
    }
    return picks.sort((a,b)=>b.count-a.count).map(p=>({
      color:'#'+p.rgb.toString(16).padStart(6,'0').toUpperCase(),share:p.count/total
    }));
  }

  // sRGB → 線性 RGB → OKLab（D65）。座標乘 255，黑白距離與 RGB 均方根同為 255。
  const linear=Float64Array.from({length:256},(_,i)=>{
    const c=i/255;
    return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  });
  function oklab(r,g,b,out){
    r=linear[r];g=linear[g];b=linear[b];
    const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
    const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
    const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    out.x=255*(.2104542553*l+.793617785*m-.0040720468*s);
    out.y=255*(1.9779984951*l-2.428592205*m+.4505937099*s);
    out.z=255*(.0259040371*l+.7827717662*m-.808675766*s);
  }
  function swatches(palette,{metric='rgb',tolerance=0,tolerances}){
    if(!byte(tolerance)||!Array.isArray(palette)||!palette.length||palette.length>32)
      throw Error('請建立 1 至 32 列圖例，色彩容差須為 0 至 255。');
    if(!['rgb','oklab'].includes(metric))throw Error('請選擇 RGB 或 OKLab 色差比對。');
    if(tolerances!==undefined&&(!Array.isArray(tolerances)||tolerances.length!==palette.length))
      throw Error('個別容差的數量須與圖例一致。');
    const colors=[],lab=metric==='oklab',scale=lab?1:3;
    for(const [i,row] of palette.entries()){
      if(typeof row?.color!=='string'||!/^#[a-f0-9]{6}$/i.test(row.color)||!['land','water','ignore'].includes(row.type))
        throw Error('請檢查圖例的顏色與陸地、水域或忽略類別。');
      const override=tolerances===undefined?null:tolerances[i];
      if(override!==null&&!byte(override))throw Error('第 '+(i+1)+' 色的容差須留空或填入 0 至 255 的整數。');
      const rgb=parseInt(row.color.slice(1),16),radius=override??tolerance;
      const c={x:rgb>>16,y:rgb>>8&255,z:rgb&255,radius,limit:scale*radius*radius};
      if(lab)oklab(c.x,c.y,c.z,c);
      colors.push(c);
    }
    return {colors,lab,scale};
  }

  // 同類別、互相容得下對方原色且色差很小，才建議合併。保留原色供玩家決定。
  function similar(palette,options){
    const {colors,lab,scale}=swatches(palette,{tolerance:40,...options}),cap=scale*(lab?8:12)**2;
    const pairs=[];
    for(let i=0;i<colors.length;i++)for(let j=i+1;j<colors.length;j++){
      if(palette[i].type!==palette[j].type)continue;
      const a=colors[i],b=colors[j];
      const d=(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2;
      if(d<=Math.min(a.limit,b.limit,cap))pairs.push([i,j]);
    }
    return pairs;
  }

  // 保留完整 RGB 作快取鍵。最低位元組是色票編號，高位為可信度，
  // 編號 0 表示無法辨識，其中最高位用來區分歧義及超出容差。
  const ambiguousCode=1<<15;
  function matcher(palette,options){
    const {colors,lab,scale}=swatches(palette,options),point={x:0,y:0,z:0};
    const keys=new Uint32Array(65536),matches=new Uint16Array(65536);
    return (x,y,z)=>{
      const key=(x<<16|y<<8|z)+1,slot=(key^(key>>12))&65535;
      if(keys[slot]===key)return matches[slot];
      if(lab){oklab(x,y,z,point);x=point.x;y=point.y;z=point.z;}
      let best=Infinity,second=Infinity,rejected=Infinity,id=0;
      for(let k=0;k<colors.length;k++){
        const c=colors[k],d=(x-c.x)**2+(y-c.y)**2+(z-c.z)**2;
        if(d>c.limit){rejected=Math.min(rejected,d);continue;}
        if(d<best){second=best;best=d;id=k+1;}
        else if(d<second)second=d;
      }
      keys[slot]=key;
      // 同色多義和距離幾乎相同的兩色不任意擇一。完全符合單一色票時優先。
      if(!id)return matches[slot]=0;
      if(best===second)return matches[slot]=ambiguousCode;
      if(!best)return matches[slot]=100<<8|id;
      const radius=colors[id-1].radius,distance=Math.sqrt(best/scale);
      if(Math.sqrt(second/scale)-distance<=Math.min(2,radius/8))return matches[slot]=ambiguousCode;
      // 只有合格色票參與選色。更近但因個別容差排除的色票仍會拉低可信度。
      const margin=Math.max(0,Math.sqrt(Math.min(second,rejected)/scale)-distance);
      const certainty=(1-distance/(radius+1))*Math.min(1,margin/(distance+1));
      return matches[slot]=Math.max(1,Math.round(100*certainty))<<8|id;
    };
  }

  // 未辨識的字跡、邊線只推估海陸，不填入鄰格海拔。從已辨識的四鄰
  // 同步向內延伸，透明和忽略區不傳遞。孤立且完全未知的色塊保留為待確認陸地。
  function inferMask({land,coverage,quality,unknown},width,count){
    const queue=new Uint32Array(count);
    let end=0,total,votes;
    function vote(j){if(quality[j]){total++;votes+=land[j];}}
    for(let i=0;i<land.length;i++)if(unknown[i]){
      const x=i%width;
      total=votes=0;
      if(x)vote(i-1);
      if(x<width-1)vote(i+1);
      vote(i-width);vote(i+width);
      if(total){
        land[i]=+(votes*2>=total);
        queue[end++]=i;
      }
    }
    function spread(i,v){
      if(land[i]===2){land[i]=v;queue[end++]=i;}
    }
    for(let p=0;p<end;p++){
      const i=queue[p],x=i%width;
      if(x)spread(i-1,land[i]);
      if(x<width-1)spread(i+1,land[i]);
      spread(i-width,land[i]);spread(i+width,land[i]);
    }
    for(let i=0;i<land.length;i++)if(unknown[i]){
      if(land[i]===2)land[i]=1;
      coverage[i]=land[i]*255;
    }
  }

  function read(pixels,options){
    check(pixels);
    const {width,height,data}=pixels,n=width*height;
    const {kind,mask,reverse=false,threshold=0,palette}=options?.altitude||{};
    const gray=kind==='gray',existing=mask==='existing',legend=mask==='legend';
    if(!['gray','bands'].includes(kind)||!['all','existing',gray?'threshold':'legend'].includes(mask)||
        gray&&(!byte(threshold)||typeof reverse!=='boolean'))
      throw Error('高度辨識方式、海陸來源或灰階門檻無效。');
    const match=gray?null:matcher(palette,options.altitude);
    const result=existing?MapLab.segment.read(pixels,options):{
      land:new Uint8Array(n),coverage:new Uint8Array(n),confidence:new Uint8Array(n),filled:0,repaired:0,removed:0
    };
    const {land,coverage,confidence}=result;
    const values=new Uint8Array(n),quality=new Uint8Array(n),unknown=new Uint8Array(n);
    if(!gray)result.ambiguous=new Uint8Array(n);
    let missing=0;
    for(let i=0,p=0;i<n;i++,p+=4){
      const alpha=data[p+3];
      if(!alpha||!existing&&alpha<128){
        if(!existing)confidence[i]=100;
        continue;
      }
      const r=data[p],g=data[p+1],b=data[p+2];
      // 原辨識修補或刪除的像素有新的海陸歸屬，不能沿用原先的高度。
      if(existing&&!confidence[i]&&(coverage[i]===0||coverage[i]===255)){
        unknown[i]=1;continue;
      }
      const code=gray?Math.round((299*r+587*g+114*b)/1000):match(r,g,b);
      if(code===ambiguousCode)result.ambiguous[i]=1;
      const id=code&255,type=gray?null:palette[id-1]?.type;
      if(!existing){
        if(legend&&!id){
          unknown[i]=1;land[i]=2;missing++;
          continue;
        }
        const dry=legend?type==='land':mask==='all'||(reverse?255-code:code)>threshold;
        land[i]=+dry;
        coverage[i]=dry?alpha:0;
        confidence[i]=legend&&id&&type!=='ignore'?code>>8:100;
      }
      if(!gray){
        if(type==='ignore')continue;
        if(!id||(type==='land')!==!!land[i]){unknown[i]=1;continue;}
      }
      values[i]=id;
      quality[i]=Math.max(1,Math.round(alpha*(gray?100:code>>8)/255));
    }
    Object.assign(result,{kind,values,quality,unknown});
    if(missing)inferMask(result,width,missing);
    return result;
  }
  return {read,standard,suggest,similar,waterBands};
})();
