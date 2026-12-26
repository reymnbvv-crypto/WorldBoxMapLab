'use strict';
// 取樣範圍沿用原圖座標，從左到右或從上到下。只擷取顏色，高度由玩家校正。
MapLab.legend=(()=>{
  const hex=c=>'#'+c.toString(16).padStart(6,'0').toUpperCase();
  const rgb=s=>parseInt(s.slice(1),16);
  const red=c=>c>>16,green=c=>c>>8&255,blue=c=>c&255;
  const channels=[red,green,blue];
  const delta=(a,b)=>Math.max(Math.abs(red(a)-red(b)),Math.abs(green(a)-green(b)),Math.abs(blue(a)-blue(b)));
  const steadyStep=(a,b,c)=>a!==undefined&&c!==undefined&&channels.every(k=>Math.abs(k(c)-2*k(b)+k(a))<=2);
  const light=c=>(red(c)+2*green(c)+blue(c))/4;
  const neutral=c=>Math.max(red(c),green(c),blue(c))-Math.min(red(c),green(c),blue(c))<14;
  const paper=c=>neutral(c)&&(light(c)<38||light(c)>229);

  // 三通道中位數能避開細小文字與抗鋸齒，再從實際像素挑最接近的一個。
  function representative(samples){
    if(samples.every(c=>c===samples[0]))return samples[0];
    const middle=channel=>samples.map(channel).sort((a,b)=>a-b)[samples.length>>1];
    const target=middle(red)<<16|middle(green)<<8|middle(blue);
    let best=samples[0],dist=delta(best,target);
    for(const c of samples){
      const d=delta(c,target);
      if(d<dist){best=c;dist=d;}
    }
    return best;
  }

  // 黑白外框和穿過色帶的細刻度不參與內插。保留原位置，避免刻度處產生位移。
  function clean(points){
    const limit=Math.min(12,Math.max(2,Math.floor(points.length/8)));
    function edge(start,dir){
      let i=start;
      while(points[i]&&paper(points[i].c)){
        let j=i+dir;
        while(points[j]&&delta(points[i].c,points[j].c)<=5)j+=dir;
        if(!points[j]||Math.abs(j-start)>limit)break;
        const jump=delta(points[j-dir].c,points[j].c);
        if(jump<24||jump<96&&points[j+dir]&&jump<2*delta(points[j].c,points[j+dir].c))break;
        i=j;
      }
      return i;
    }
    const path=[],last=edge(points.length-1,-1);
    for(let i=edge(0,1);i<=last;i++){
      const prev=path.at(-1);
      const jump=prev?delta(prev.c,points[i].c):0;
      if(jump>24){
        for(let j=i+1;j<=last&&points[j].i-points[i].i<=4;j++){
          if(delta(prev.c,points[j].c)<=Math.min(32,jump*.4)){i=j;break;}
        }
      }
      path.push(points[i]);
    }
    return path;
  }

  // 長而平緩的色條可能只有幾十個色碼，逐段合併會誤判為少數大色塊。
  // 分窗取代表色，比較小幅過渡與跳變各占多少，避免把色塊中的雜訊當成漸層。
  function gradual(path){
    if(path.length<9)return false;
    const size=Math.ceil(path.length/128),colors=[];
    for(let i=0;i<path.length;i+=size)colors.push(representative(path.slice(i,i+size).map(p=>p.c)));
    let fine=0,jumps=0,span=0;
    for(let i=1;i<colors.length;i++){
      const a=colors[i-1],b=colors[i],d=delta(a,b);
      if(d<=8||steadyStep(colors[i-2],a,b)||steadyStep(a,b,colors[i+1]))fine+=d;
      else jumps+=d;
      span=Math.max(span,delta(colors[0],b));
    }
    return new Set(colors).size>=9&&span>=12&&fine>=2*jumps;
  }

  // 找出真正穿過色帶的平行線，略過空白邊界。每個位置須有足夠掃描線同意。
  function scan({data,width},{x,y,w,h},axis,extended){
    const horizontal=axis==='x',length=horizontal?w:h,cross=horizontal?h:w;
    const count=Math.min(25,cross),lines=[];
    let max=0;
    for(let t=0;t<count;t++){
      const offset=Math.floor((t+.5)*cross/count);
      const row=new Int32Array(length);
      let ink=0,p=4*(y*width+x+offset*(horizontal?width:1));
      for(let i=0;i<length;i++,p+=horizontal?4:4*width){
        const c=row[i]=data[p+3]<128?-1:data[p]<<16|data[p+1]<<8|data[p+2];
        if(c>=0&&!paper(c))ink++;
      }
      max=Math.max(ink,max);
      lines.push({row,ink});
    }
    const use=lines.filter(line=>line.ink>=max*.65);
    const runs=[],points=[];
    let steps=0,soft=0,steady=0,previous=-1;
    for(let i=0;i<length;i++){
      const samples=[];
      for(const {row} of use)if(row[i]>=0)samples.push(row[i]);
      if(samples.length<.4*use.length)continue;
      const c=representative(samples);
      if(samples.filter(v=>delta(c,v)<=12).length<use.length*.4)continue;
      if(extended)points.push({i,c});
      const last=runs.at(-1);
      // 小尺寸的漸層也可能每步相差十餘個色碼。連續數步等量改變時先視為漸層。
      if(last&&last.end===i){
        if(previous>=0&&delta(c,last.last)>5&&steadyStep(previous,last.last,c))steady++;
        previous=last.last;
      }else previous=-1;
      // 雪白與紙白相鄰時，保留可分辨的微小亮度階差。
      if(!last||last.end!==i||delta(c,last.first)>(paper(c)&&paper(last.first)?6:12)){
        if(last&&last.end===i){
          steps++;
          if(delta(c,last.last)<=8)soft++;
        }
        runs.push({first:c,last:c,end:i+1,samples:[c]});
      }else{
        last.end++;last.last=c;last.samples.push(c);
      }
    }

    // 漸層會反覆離開同一色群，卻看不到色塊間的跳變。
    const path=extended?clean(points):[];
    const gradient=soft>=4&&soft>=steps*.65||steady>=4&&steady>=length*.5||gradual(path);
    const blocks=runs.map(r=>({color:representative(r.samples),size:r.samples.length}));
    const widths=blocks.filter(b=>!paper(b.color)).map(b=>b.size).sort((a,b)=>b-a);
    const typical=widths[widths.length>>2]||1;
    // 重複出現的黑框與白底通常是分隔線。若其中一段特別寬，仍保留該色塊。
    const margins=new Map();
    for(const {color,size} of blocks)if(paper(color)){
      const [longest,second]=margins.get(color)||[0,0];
      margins.set(color,[Math.max(longest,size),Math.max(second,Math.min(size,longest))]);
    }
    const colors=[];
    let covered=0;
    for(const {color,size} of blocks){
      // 成片白色可以是山頂，過窄的黑白線及色塊間的小雜點才捨棄。
      const margin=margins.get(color);
      if(margin&&size<margin[1]*1.5)continue;
      const fraction=margin||size<=2 ? .32 : .10;
      if(size<typical*fraction)continue;
      if(colors.length===0||delta(color,colors.at(-1))>12)colors.push(color);
      covered+=size;
    }
    const score=colors.length<2&&!gradient?0:Math.max(covered,gradient?path.length:0)*use.length/count;
    return {axis,score,gradient,colors:colors.map(hex),path};
  }

  function select(pixels,box,extended){
    const {width,height,data}=pixels||{},{x,y,w,h,axis='auto'}=box||{};
    if(![width,height,x,y,w,h].every(Number.isInteger)||width<1||height<1||width>8192||height>8192||
       width*height>16777216||!(data instanceof Uint8ClampedArray)||data.length!==4*width*height||
       x<0||y<0||w<1||h<1||x+w>width||y+h>height||!['auto','x','y'].includes(axis))
      throw Error('請在原圖範圍內框選橫向或縱向圖例。');
    const scans=(axis==='auto'?['x','y']:[axis]).map(a=>scan(pixels,box,a,extended)).sort((a,b)=>b.score-a.score);
    if(!scans[0].score&&extended)
      throw Error('找不到色差足夠的圖例，請確認方向並框選完整漸層或至少兩個色塊。');
    if(!scans[0].score||scans[1]?.score>=scans[0].score*.95)
      throw Error('無法辨識圖例方向，請沿色帶框選至少兩個色塊，或手動選擇方向。');
    return scans[0];
  }

  function extract(pixels,box,extended=false){
    const {axis:direction,gradient,colors}=select(pixels,box,extended);
    if(gradient)return {axis:direction,gradient,colors:[]};
    if(colors.length>32)throw Error('圖例超過 32 層，請縮小框選範圍並避開文字。');
    if(new Set(colors).size!==colors.length)throw Error('圖例中有重複顏色，請避開文字和分隔線，或改用手動取色。');
    return {axis:direction,gradient,colors};
  }
  const detect=(pixels,box)=>extract(pixels,box,true);

  // 以色帶上的位置內插各通道，優先保留誤差最大的轉折。每段的長度可以不同。
  function ramp(pixels,box){
    const {axis,path}=select(pixels,box,true);
    const first=path[0],last=path.at(-1);
    if(path.length<2||!path.some(p=>delta(first.c,p.c)>=8))
      throw Error('漸層色差不足，請沿色帶框選不同的起點和終點。');
    const span=last.i-first.i;
    for(let j=1;j<path.length;j++){
      const a=path[j-1],b=path[j],gap=b.i-a.i;
      // 短色帶可能每格相差數十色碼，若相鄰點也等量變化仍視為連續。
      if(gap>Math.max(5,span*.1)||delta(a.c,b.c)>24*gap&&path.length>2&&
         !steadyStep(path[j-2]?.c,a.c,b.c)&&!steadyStep(a.c,b.c,path[j+1]?.c))
        throw Error('色帶中間有斷層，請只框選一條連續漸層，分開處理陸高和水深。');
    }
    const indices=[0,path.length-1];
    while(indices.length<12){
      let error=4,at,index;
      for(let j=1;j<indices.length;j++){
        const left=indices[j-1],right=indices[j],a=path[left],b=path[right];
        for(let k=left+1;k<right;k++){
          const p=path[k],t=(p.i-a.i)/(b.i-a.i);
          for(const channel of channels){
            const d=Math.abs(channel(p.c)-((1-t)*channel(a.c)+t*channel(b.c)));
            if(d>error){error=d;at=j;index=k;}
          }
        }
      }
      if(!index)break;
      indices.splice(at,0,index);
    }
    // 緩慢變色時相鄰像素可能相同。只有繞過其他顏色又回到原色才代表多種刻度。
    const stops=indices.map(i=>path[i]),seen=new Map();
    for(const {i,c} of path){
      if(seen.has(c)&&stops.some(s=>s.i>seen.get(c)&&s.i<i&&delta(c,s.c)>8))
        throw Error('漸層折返到重複顏色，請縮小範圍或調整色票，避免同色有多種高度。');
      seen.set(c,i);
    }
    if(new Set(stops.map(p=>p.c)).size!==stops.length)
      throw Error('漸層錨點有重複顏色，請避開兩端多餘的單色色塊。');
    return {axis,stops:stops.map(p=>({color:hex(p.c),t:(p.i-first.i)/span}))};
  }

  // 藍至青色優先參考三層海深。其餘色相參考綠、黃、褐、白陸高。
  function reference(c,palette){
    const r=red(c),g=green(c),b=blue(c);
    const water=b-r>=22&&b>=g-6&&g>=r-8;
    let rank=-1,best=Infinity;
    for(const [i,band] of palette.entries()){
      if((band.type==='water')!==water)continue;
      const v=rgb(band.color);
      const distance=(r-red(v))**2+(g-green(v))**2+(b-blue(v))**2;
      if(distance<best){best=distance;rank=i;}
    }
    return rank;
  }
  function estimate(colors,{ordered=false}={}){
    if(!Array.isArray(colors)||!colors.length||colors.length>32||
       !colors.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)))
      throw Error('請提供 1 至 32 個有效色票。');
    const palette=MapLab.altimetry.standard(),rows=[];
    for(const s of colors){
      const c=rgb(s);
      const rank=reference(c,palette),type=palette[rank].type;
      if(!ordered&&rows.some(r=>r.type===type&&delta(c,r.c)<=14))continue;
      if(rows.some(r=>r.c===c))throw Error('圖例包含重複顏色，請先合併相同色票。');
      rows.push({c,rank,type});
    }
    const compare=(a,b)=>a.rank-b.rank||(light(a.c)-light(b.c))*(a.rank===7||a.rank===8?-1:1);
    if(!ordered)rows.sort(compare);
    for(const type of ['land','water']){
      const group=rows.filter(r=>r.type===type);
      // 實際圖例以排列順序為準，只推測方向。沒有圖例時依標準色票排序。
      let direction=0;
      for(let i=0;i<group.length;i++)for(let k=0;k<i;k++)direction+=Math.sign(compare(group[i],group[k]));
      if(direction<0)group.reverse();
      const ranks=group.map(r=>r.rank).sort((a,b)=>a-b);
      for(let i=0;i<group.length;){
        let end=i+1;
        while(end<group.length&&ranks[end]===ranks[i])end++;
        // 多列落在同一標準色階時均分該段，避免重疊。水深按深至淺分配。
        const {min,max}=palette[ranks[i]],at=k=>Math.round(min+(max-min)*k/(end-i));
        for(let j=i;j<end;j++){
          const k=type==='land'?j-i:end-1-j;
          group[j].band={color:hex(group[j].c),type,min:at(k),max:at(k+1)};
        }
        i=end;
      }
    }
    return rows.map(r=>r.band);
  }
  return {extract,estimate,detect,ramp};
})();
