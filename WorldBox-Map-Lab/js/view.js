'use strict';
MapLab.view=(()=>{
  const {clamp,coastDistance,noise}=MapLab.core;
  const legends={ocean:'<i>淺海</i> ≤ 200 m　近海 ≤ 2,000 m　深海 > 2,000 m',relief:'地勢示意 · 匯出顏色請看遊戲地格',terrain:'以存檔的地格代表色顯示',
    evidence:'原灰碼、色塊或漸層 · 桃紅為陸地缺值',quality:'橙色到青綠為低到高可信度 · 桃紅為缺值 · 深藍為推估水深',
    deviation:'與忠實還原比較 · 橙色較高，青色較低 · 灰色相同',
    heightDelta:'與上一步比較 · 橙色升高，青色降低 · 灰色相同',
    mountains:'<b>金色山地</b> · 白色山峰 · 綠色可通行陸地 · 淺藍河湖',
    gradient:'深綠為平坦，橙白為陡峭 · 相對坡度',elevation:'綠色低地 → 黃褐山地 → 白色高峰 · 藍色水深',
    skeleton:'大陸核心與大尺度起伏',outline:'加入岬角與灣岸',shore:'近岸擾動後 · 三案共用',land:'計算大陸數量的海陸圖',
    height:'低地　▂ ▄ ▆ █　高峰',flow:'淺藍為集水區低谷，亮青為河湖',
    regions:'<b>P 腹地與陸路</b>　紅虛線為未連通點對<br><i>藍線為 C–D 航線</i>　白色為試封隘口',
    rain:'少雨 <span class="rainKey"></span> 多雨',temperature:'寒冷 <span class="heatKey"></span> 炎熱',
    humidity:'乾燥 <span class="rainKey"></span> 濕潤',biomes:'低土與高土合併著色 · 點格查看群系',
    plants:'<i>亮綠為植被</i>　白色為凍結山地與山峰',
    changes:'<b>金色為地格改變</b>　<i>藍色為僅植被或冰雪改變</i>',
    routes:'<b>金線 A–B 陸路</b>　<i>藍線 C–D 水路</i><br>薄荷綠為可通海的候選岸格，紅圈為阻礙',diff:'<b>金色為與原始地形相異的地格</b>'};
  const landRamp=[[0,[243,216,153]],[.06,[194,200,133]],[.14,[143,182,111]],[.25,[98,154,99]],
    [.39,[60,120,88]],[.51,[111,134,98]],[.68,[162,148,117]],[.87,[146,139,128]],[1.05,[217,220,207]],[1.27,[251,252,242]]];
  const seaRamp=[[0,[84,187,184]],[.012,[44,159,169]],[.042,[31,111,144]],[.09,[26,79,117]],[.23,[17,50,86]]];
  function ramp(stops){
    const table=[];
    for(let i=0;i<=1600;i++){
      const s=i/1000,j=stops.findIndex(t=>t[0]>=s);
      if(j<0)table.push(stops.at(-1)[1]);
      else if(!j)table.push(stops[0][1]);
      else{
        const [a,A]=stops[j-1],[b,B]=stops[j];
        table.push(A.map((v,k)=>Math.round(v+(B[k]-v)*(s-a)/(b-a))));
      }
    }
    return table;
  }
  const ground=ramp(landRamp),ocean=ramp(seaRamp);
  const bathymetry=ramp([[0,[121,234,218]],[.2,[60,185,208]],[.201,[56,153,200]],
    [.6,[43,110,172]],[.601,[32,83,146]],[1.2,[14,44,87]],[1.6,[10,24,52]]]);
  function seaDetail(v,i){
    if(v.land[i])return v.wet[i]?'內陸河湖':'陸地';
    const label=['深海','近海','淺海'][v.types[i]],depth=v.terrain?.depth;
    return label+(depth?' · '+depth[i].toLocaleString('en-US')+' 公尺':' · 僅記錄水深級別');
  }
  const heat=ramp([[0,[106,142,217]],[.25,[111,205,219]],[.5,[230,224,153]],[.8,[239,152,80]],[1,[190,72,65]]]);
  const waterScale=ramp([[0,[201,130,74]],[.28,[240,203,141]],[.54,[125,194,153]],[.82,[55,160,183]],[1,[96,115,207]]]);
  const colors=MapLab.biomes.codes.map(pair=>pair.map(tile=>{
    const hex=MapLab.palette.info(tile).color;
    return [1,3,5].map(j=>parseInt(hex.slice(j,j+2),16));
  }));
  const gray=Array.from({length:256},(_,i)=>[i,i,i]);
  const confidence=Array.from({length:101},(_,q)=>[255-q*2.18,154+q*.58,64+q*1.14]);
  const steep=ramp([[0,[37,77,67]],[.25,[112,170,123]],[.65,[240,165,75]],[1,[255,244,209]]]);
  const altitude=ramp([[0,[51,144,90]],[.09,[167,202,89]],[.16,[242,220,107]],[.35,[225,146,72]],
    [.5,[162,93,57]],[.7,[103,58,43]],[1,[248,248,244]]]);
  // 取色時和生成後使用相同編號。未辨識的海陸邊界在匯入預覽中另行標示。
  function samples(config,grid,mode,selected=0){
    const colors=config.palette.map(row=>[1,3,5].map(k=>parseInt(row.color.slice(k,k+2),16)));
    const {values,quality,land,unknown,ambiguous,positions}=grid;
    // 保留細於色票間距的變化。用最近校準點及相鄰點重建顯示色，避免逐格搜尋。
    const stops=[];
    if(mode==='evidence'&&positions){
      for(const points of Object.values(MapLab.elevation.rampTable(config)))
        points.forEach(({id,position},i)=>{stops[id]={position,prev:points[i-1],next:points[i+1]};});
    }
    const rgb=[0,0,0];
    const dim=[30,40,52],tie=[177,112,255],missing=[245,78,157],water=[20,49,80];
    return i=>{
      const value=values[i];
      // 距岸推估的水深沒有測值，原圖仍可能有可顯示的水色。
      const sourceWater=mode==='evidence'&&config.depth==='coast'&&!land[i]&&value;
      if(ambiguous?.[i])return tie;
      if(!quality[i]&&!sourceWater)return land[i]||unknown?.[i]?missing:water;
      if(mode==='quality')return confidence[quality[i]];
      if(selected&&value!==selected)return dim;
      const stop=stops[value];
      if(stop&&positions[i]!==stop.position){
        const neighbor=positions[i]<stop.position?stop.prev:stop.next;
        const t=(positions[i]-stop.position)/(neighbor.position-stop.position);
        const a=colors[value-1],b=colors[neighbor.id-1];
        for(let k=0;k<3;k++)rgb[k]=Math.round(a[k]+(b[k]-a[k])*t);
        return rgb;
      }
      return config.kind==='gray'?gray[value]:colors[value-1];
    };
  }
  // 以換算上限的 12% 為飽和點。偏離參考值與超出允許範圍是兩件事。
  const higher=ramp([[0,[91,103,109]],[.06,[176,124,77]],[.45,[245,146,68]],[1,[255,224,146]]]);
  const lower=ramp([[0,[91,103,109]],[.06,[41,139,165]],[.45,[47,193,204]],[1,[170,251,241]]]);
  function render(result,v,mode,changes,delta){
    if(mode==='terrain')return MapLab.palette.render(v.data);
    const {b}=result,{w,h,s}=b,{z,types,t,land,wet}=v;
    const canvas=typeof document==='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d'),img=ctx.createImageData(w,h);
    const metres=v.terrain?.depth,alt=v.terrain?.alt;
    const difference=alt&&(mode==='deviation'||mode==='heightDelta');
    const sample=alt&&(mode==='evidence'||mode==='quality')?samples(result.c.elevation.config,{...alt,land},mode):null;
    const depth=mode==='relief'&&!metres?coastDistance(land.map(a=>1-a),w,h):null;
    const mask={skeleton:b.skeleton,outline:b.outline,shore:result.shore,land}[mode];
    for(let y=h-1,k=0;y>=0;y--)for(let x=0;x<w;x++){
      const i=y*w+x;let color,shade=1;
      if(mode==='ocean'){
        const m=metres?.[i]??MapLab.waterMap.nominal[types[i]];
        const value=m<=200?m:m<=2000?201+399*(m-200)/1800:601+(m-2000)/6;
        color=land[i]?(wet[i]?[100,150,172]:[73,107,86]):bathymetry[Math.min(1600,Math.round(value))];
        if(land[i]&&!wet[i])shade=1+z[i]/51000;
      }else if(difference){
        const d=mode==='deviation'?(alt.heights[i]-alt.reference[i])/result.c.elevation.config.ceiling:
          delta[i]/MapLab.elevation.top;
        color=land[i]?(d>0?higher:lower)[Math.min(1000,Math.ceil(Math.abs(d)*1000/.12))]:[20,49,80];
      }else if(sample)color=sample(i);
      else if(alt&&mode==='mountains'){
        color=!land[i]?[18,45,72]:wet[i]?[101,208,240]:types[i]===8?[255,250,224]:
          types[i]===7?[238,179,79]:types[i]===6?[66,120,98]:[38,82,75];
      }
      else if(alt&&mode==='gradient')color=land[i]?steep[alt.slope[i]*10]:[20,49,80];
      else if(alt&&mode==='elevation'){
        color=land[i]?altitude[Math.round(z[i]*1000/16640)]:ocean[Math.min(1600,Math.round(Math.sqrt(metres[i])*1.6))];
      }else if(mode==='rain'||mode==='humidity'||mode==='temperature'){
        const a=mode==='rain'?v.rain[i]/2:v.climate[mode][i];
        color=(!land[i]||(mode==='humidity'&&wet[i]))?[27,53,84]:(mode==='temperature'?heat:waterScale)[Math.round(clamp(a)*1000)];
      }else if(mode==='plants'){
        color=v.data.plants[i]?[130,248,143]:v.data.ice.has(i)?[244,249,255]:types[i]<=2?[21,54,83]:
          types[i]>=6?[91,92,100]:[51,91,80];
      }else if(mode==='biomes'){
        color=v.area.field[i]!==255?colors[v.area.field[i]][0]:types[i]<=2?[35,84,124]:
          types[i]===3?[228,205,146]:types[i]===6?[98,107,105]:[65,68,76];
      }else if(mask)color=mask[i]?[150,192,143]:[31,74,111];
      else if(mode==='routes'||mode==='regions'){
        color=t.port.ports[i]?[100,231,184]:types[i]>=7?[54,57,71]:types[i]>2?[111,137,100]:
          t.sea[i]?[21,65,102]:[116,99,145];
      }else if(mode==='flow'){
        const q=Math.min(1,Math.log2(1+v.q[i])/10);
        color=wet[i]?[98,244,248]:!land[i]?[17,49,79]:[46+q*42,78+q*104,83+q*153];
      }else if(mode==='changes'){
        color=changes[i]===1?[255,189,92]:changes[i]===2?[113,223,255]:types[i]>2?[69,93,83]:[22,52,78];
      }else if(mode==='diff'){
        color=types[i]!==result.list[0].types[i]?[255,189,92]:types[i]>2?[79,110,98]:[25,66,94];
      }else if(mode==='height'){
        const p=Math.min(1,z[i]/10600);
        color=!land[i]?[24,56,83]:[53+p*202,112+p*131,101+p*91];
      }else if(!land[i]){
        const depthIndex=metres?Math.round(Math.sqrt(metres[i])*1.6):
          Math.round(1000*(depth[i]+.22*Math.min(depth[i],s*.04)*noise(134,x*21/s,y*21/s))/s);
        color=ocean[Math.min(1600,depthIndex)];
        shade=1+noise(16,x/32,y/32)*.026;
      }else if(wet[i])color=wet[i]===2?[55,153,181]:[62,178,210];
      else{
        // No elevation samples across the row seam or outside a clipped edge.
        const slope=((x?z[i-1]:z[i])-(x+1<w?z[i+1]:z[i])+
          (y+1<h?z[i+w]:z[i])-(y?z[i-w]:z[i]))/4900;
        shade=1+clamp(slope,-.36,.32)+.034*noise(22,x*.57,y*.57);
        color=ground[types[i]===3?0:clamp(Math.round(z[i]/10),65,1600)];
        if(v.area&&v.area.field[i]!==255){
          const tone=colors[v.area.field[i]];
          color=color.map((chan,j)=>chan*.2+tone[0][j]*.52+tone[types[i]-4][j]*.28);
          if(v.data.plants[i])shade*=.80;
        }
        if(v.data.ice.has(i))color=[242,249,254];
      }
      for(let j=0;j<3;j++)img.data[k++]=shade*color[j];
      img.data[k++]=255;
    }
    ctx.putImageData(img,0,0);return canvas;
  }
  function overlay(ctx,v,x,y,s,inset=false){
    const {w,h}=v.data;
    const pixel=i=>[x+(i%w+.5)*s,y+(h-.5-Math.floor(i/w))*s];
    ctx.save();ctx.beginPath();ctx.rect(x,y,w*s,h*s);ctx.clip();
    const colors=['#ffcf79','#71dfff'];
    ctx.lineJoin='round';ctx.lineCap='round';
    for(const [j,r] of [v.t.road,v.t.ship].entries()){
      if(!r.cells.length)continue;
      ctx.beginPath();
      for(const i of r.cells)ctx.lineTo(...pixel(i));
      ctx.strokeStyle='#122b40cc';ctx.lineWidth=5;ctx.stroke();
      ctx.strokeStyle=colors[j];ctx.lineWidth=2.5;ctx.stroke();
    }
    const placed=[];
    for(const [j,i] of v.points.entries()){
      if(i==null||i<0||j>=2&&v.t.ship.unavailable)continue;
      let [a,b]=pixel(i);
      if(inset){
        // 圖框與離島上的測點可能貼邊或重疊。只移動字母，以引線標回原格。
        const pad=Math.min(12,w*s/2,h*s/2);
        for(const [dx,dy] of [[0,0],[24,0],[-24,0],[0,24],[0,-24],[24,24],[-24,-24],[24,-24],[-24,24]]){
          const u=clamp(a+dx,x+pad,x+w*s-pad),t=clamp(b+dy,y+pad,y+h*s-pad);
          if(placed.some(([p,q])=>(p-u)**2+(q-t)**2<22**2))continue;
          if(a!==u||b!==t){
            ctx.strokeStyle=colors[j>>1];ctx.lineWidth=2;
            ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(u,t);ctx.stroke();
          }
          a=u;b=t;break;
        }
        placed.push([a,b]);
      }
      ctx.fillStyle='#132331';ctx.beginPath();ctx.arc(a,b,10,0,Math.PI*2);ctx.fill();
      ctx.fillStyle=ctx.strokeStyle=colors[j>>1];ctx.lineWidth=1.6;ctx.stroke();
      ctx.font='bold 12px Segoe UI';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText('ABCD'[j],a,b);
    }
    for(const i of [v.landBlock,v.shipBlock])if(i!=null){
      ctx.beginPath();ctx.arc(...pixel(i),Math.max(6,s*.6),0,Math.PI*2);
      ctx.strokeStyle='#4c2230';ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle='#ff8780';ctx.lineWidth=3;ctx.stroke();
    }
    ctx.restore();
  }
  function labels(ctx,{b,c},x,y,s){
    ctx.save();ctx.font='bold 14px Segoe UI';ctx.textAlign='center';ctx.textBaseline='middle';
    b.regions.forEach((r,j)=>{
      const a=x+r.x*s,d=y+(b.h-r.y)*s;
      ctx.fillStyle='#132331';ctx.beginPath();ctx.arc(a,d,14,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle=ctx.fillStyle=c.focus===j+1?'#ffcf79':'#c2e8e0';ctx.lineWidth=2;ctx.stroke();
      ctx.fillText(j+1,a,d);
    });
    ctx.restore();
  }
  function network(ctx,v,x,y,s){
    const {centers,links,pass}=v.analysis.network,{w,h}=v.data;
    const point=i=>[x+(i%w+.5)*s,y+(h-.5-Math.floor(i/w))*s];
    ctx.save();ctx.beginPath();ctx.rect(x,y,w*s,h*s);ctx.clip();ctx.lineJoin='round';
    function draw(cells,color,dash=false){
      ctx.beginPath();ctx.setLineDash(dash?[5,5]:[]);
      for(const i of cells)ctx.lineTo(...point(i));
      ctx.strokeStyle='#102337bb';ctx.lineWidth=5;ctx.stroke();
      ctx.strokeStyle=color;ctx.lineWidth=2.3;ctx.stroke();ctx.setLineDash([]);
    }
    if(v.t.ship.cells.length)draw(v.t.ship.cells,'#6edcff');
    if(v.analysis.sea?.exits)for(const [j,f] of v.analysis.sea.exits.entries()){
      const [a,d]=point(f.i);
      ctx.fillStyle=f.valid?'#70edee':'#ff9981';ctx.strokeStyle='#113647';ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(a,d,9,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.font='bold 11px Segoe UI';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#132331';
      ctx.fillText(String(j+1),a,d);
    }
    for(const {route,a,d,invalid,comparable} of links){
      if(route)draw(route.cells,'#ffd178');
      else if(!invalid||comparable==null)draw([centers[a].i,centers[d].i],'#ff9790',true);
    }
    if(pass)for(const i of pass.blocked){
      const [a,d]=point(i);ctx.fillStyle='white';ctx.fillRect(a-s/2,d-s/2,Math.max(3,s),Math.max(3,s));
    }
    ctx.font='600 11px Segoe UI';ctx.textAlign='center';ctx.textBaseline='middle';
    centers.forEach(({i},j)=>{
      const [a,d]=point(i);ctx.beginPath();ctx.arc(a,d,11,0,Math.PI*2);
      ctx.fillStyle='#10202d';ctx.fill();ctx.strokeStyle=ctx.fillStyle=v.walk[i]?'#ffda92':'#ff9195';
      ctx.lineWidth=1.5;ctx.stroke();ctx.fillText('P'+(j+1),a,d);
    });
    ctx.restore();
  }
  return {render,overlay,labels,legends,network,samples,seaDetail};
})();
