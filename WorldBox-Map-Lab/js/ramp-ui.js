'use strict';
// 圖例位置決定初始刻度。原圖左到右或上到下的順序保留給玩家核對。
MapLab.rampUI=(()=>{
  const types=['land','water'];
  const title=type=>type==='land'?'陸高':'水深';
  const other=type=>type==='land'?'water':'land';
  const top=type=>type==='land'?6000:11000;
  const rounded=n=>Number(n.toPrecision(10));
  const scale=(n,unit)=>unit==='relative'?rounded(n/6000):n;
  function withMode(data,type,on){
    const ramps={land:false,water:false,...data.ramps,[type]:on};
    if(ramps.land||ramps.water)data.ramps=ramps;
    else delete data.ramps;
    return data;
  }
  // 以最外側的上下限作端點，中間取各層中點。刻度重疊時交由玩家核對。
  function convert(data,type,on){
    const rows=data.rows.filter(r=>r.type===type);
    if(rows.length>=2){
      const ascending=rows[0].min<=rows.at(-1).min;
      const series=ascending?rows:rows.toReversed();
      const at=i=>series[i].min;
      if(on)series.forEach((r,i)=>{
        r.min=r.max=!i?r.min:i===series.length-1?r.max:rounded((r.min+r.max)/2);
      });
      else{
        const edges=series.slice(1).map((r,i)=>rounded((at(i)+r.min)/2));
        series.forEach((r,i)=>{
          const left=edges[i-1]??r.min,right=edges[i]??r.max;
          r.min=Math.min(left,right);r.max=Math.max(left,right);
        });
      }
    }else if(on&&rows.length)rows[0].max=rows[0].min;
    data.estimated=true;
    return withMode(data,type,on);
  }
  function strip(el,rows,smooth){
    const count=rows.length;
    el.style.background=!count?'none':count===1?rows[0].color:
      'linear-gradient(to right,'+rows.map((r,i)=>r.color+(smooth?'':' '+100*i/count+'% '+100*(i+1)/count+'%')).join(',')+')';
  }
  function sync({rows,ramps}){
    for(const type of types){
      const group=rows.filter(r=>r.type===type);
      const el=document.getElementById(type+'Strip');
      el.title=group.length+' 個'+title(type)+(ramps?.[type]?'校準點':'色塊');
      strip(el,group,ramps?.[type]);
    }
    document.getElementById('rampNote').hidden=!ramps;
  }
  function scan(pixels,box,mode){
    const forced=types.includes(mode);
    const legend=MapLab.legend;
    const detected=forced?null:mode==='auto'?legend.detect(pixels,box):legend.extract(pixels,box);
    if(forced||detected.gradient){
      if(!forced&&mode!=='auto')throw Error('選區看起來是連續漸層，請改選陸高或水深漸層。');
      const {axis,stops}=legend.ramp(pixels,detected?{...box,axis:detected.axis}:box);
      const base=legend.estimate(stops.map(s=>s.color),{ordered:true});
      const type=forced?mode:base.filter(r=>r.type==='water').length>base.length/2?'water':'land';
      const group=base.filter(r=>r.type===type);
      const descending=group.length>1&&group[0].min>group.at(-1).min;
      return {axis,stops,type,descending};
    }
    const {axis,colors}=detected;
    const type=types.find(t=>mode===t+'Bands');
    const rows=legend.estimate(colors,{ordered:true});
    if(type&&rows.some(r=>r.type!==type)){
      rows.forEach((r,i)=>{
        const k=type==='land'?i:rows.length-i-1;
        Object.assign(r,{type,min:Math.round(k*top(type)/rows.length),max:Math.round((k+1)*top(type)/rows.length)});
      });
    }
    return {axis,rows,type};
  }
  function calibrated({type,stops},start,end){
    if(![start,end].every(n=>Number.isFinite(n)&&Math.abs(n)<=65535)||start===end)
      throw Error('請填入不同的起點和終點，刻度須在 −65535 至 65535 之間。');
    if(type==='water'&&Math.min(start,end)<0)throw Error('水深請填 0 或正值。');
    return stops.map(({color,t})=>{
      const v=t===0?start:t===1?end:rounded(start+(end-start)*t);
      return {color,type,min:v,max:v};
    });
  }
  function compose(data,rows,{type,stops},keep){
    if(!stops&&data.unit==='relative')
      rows=rows.map(r=>({...r,min:scale(r.min,data.unit),max:scale(r.max,data.unit)}));
    if(!type||!keep){
      data.rows=rows;
      delete data.ramps;
    }else{
      const rest=data.rows.filter(r=>r.type!==type);
      data.rows=type==='water'?[...rows,...rest]:[...rest,...rows];
    }
    if(type)withMode(data,type,!!stops);
    data.estimated=true;
    if(data.rows.length>32)throw Error('合計超過 32 個色票，請先刪減或取消保留另一組。');
    const seen=new Set();
    for(const r of data.rows){
      const key=r.color.toUpperCase();
      if(seen.has(key))throw Error('與現有色票 '+key+' 重複。請調整範圍、移除重複色或取消保留另一組。');
      seen.add(key);
    }
    return data;
  }
  return {types,title,other,top,scale,convert,strip,sync,scan,calibrated,compose};
})();
