'use strict';
MapLab.raster=(()=>{
  // 先分別計算兩軸與每格重疊的長度，包含不滿一格的留白和裁切。
  // 延伸模式中只有首尾兩個像素可向外延伸。補海區域不產生樣本。
  function axis(size,count,start,span,stride,extend){
    const rows=[];
    const clamp=i=>Math.max(0,Math.min(size-1,i));
    for(let t=0;t<count;t++){
      const first=clamp(Math.floor((t-start)*size/span));
      const last=clamp(Math.ceil((t+1-start)*size/span)-1);
      const samples=[];
      for(let i=first;i<=last;i++){
        const from=extend&&!i?t:Math.max(t,start+span*i/size);
        const to=extend&&i===size-1?t+1:Math.min(t+1,start+span*(i+1)/size);
        if(to>from)samples.push({index:i*stride,weight:to-from});
      }
      rows.push(samples);
    }
    return rows;
  }

  // 每個四向相連陸塊逐列送出區段 [x0,x1)。只複製一份遮罩，佇列
  // 保留待展開的區段起點，避免為大圖的每個像素配置標籤和佇列。
  function regions(land,width,run,finish){
    const pending=new Uint8Array(land),queue=[];
    let head,tail;
    function seeds(lo,hi){
      let prev=0;
      for(let i=lo;i<hi;i++){
        if(pending[i]&&!prev)queue[tail++]=i;
        prev=pending[i];
      }
    }
    for(let i=0;i<pending.length;i++)if(pending[i]){
      head=0;tail=1;queue[0]=i;
      while(head<tail){
        const p=queue[head++];
        if(!pending[p])continue;
        const row=p-p%width;
        let lo=p,hi=p+1;
        while(lo>row&&pending[lo-1])lo--;
        while(hi<row+width&&pending[hi])hi++;
        pending.fill(0,lo,hi);
        run(lo-row,hi-row,row/width);
        if(row)seeds(lo-width,hi-width);
        if(row+width<pending.length)seeds(lo+width,hi+width);
        if(head>=4096&&head*2>=tail){
          queue.copyWithin(0,head,tail);tail-=head;head=0;
        }
      }
      finish();
    }
  }

  // 對完全消失的原圖陸塊，僅在實際投影範圍內選一格，避免連到
  // 鄰島或陸岸。若多座小島只能投到同一格，保留先遇到的陸塊。
  function preserve(source,result,f){
    const {w,h,land,confidence}=result;
    const area=new Float64Array(w*h),touched=new Uint32Array(w*h);
    let count=0,represented=false;
    function project(x0,x1,row){
      if(represented)return;
      const left=Math.max(0,f.x+f.width*x0/source.width);
      const right=Math.min(w,f.x+f.width*x1/source.width);
      const top=Math.max(0,f.y+f.height*row/source.height);
      const bottom=Math.min(h,f.y+f.height*(row+1)/source.height);
      if(left>=right||top>=bottom)return;
      for(let y=Math.floor(top);y<bottom;y++){
        const height=Math.min(bottom,y+1)-Math.max(top,y);
        for(let x=Math.floor(left);x<right;x++){
          const overlap=(Math.min(right,x+1)-Math.max(left,x))*height;
          if(overlap<1e-12)continue;
          const i=(h-1-y)*w+x;
          if(land[i]){represented=true;return;}
          if(!area[i])touched[count++]=i;
          area[i]+=overlap;
        }
      }
    }
    function finish(){
      let best=-1,largest=0;
      for(let j=0;j<count;j++){
        const i=touched[j],x=i%w;
        if(!represented&&area[i]>largest&&!(x&&land[i-1])&&!(x<w-1&&land[i+1])&&!land[i-w]&&!land[i+w]){
          best=i;largest=area[i];
        }
        area[i]=0;
      }
      if(best>=0){land[best]=1;confidence[best]=0;result.added++;}
      count=0;represented=false;
    }
    regions(source.land,source.width,project,finish);
  }

  // 簡化僅移除不到四格的孤島。緊貼地圖邊界或原圖邊界的陸塊
  // 可能是大陸的一角，即使只有一格也保留。
  function simplify(result,f){
    const {w,h,land,confidence}=result;
    // 原圖外框落在兩格之間時，取至少有半格位於圖內的首尾格。
    const left=Math.max(0,Math.ceil(f.x-.5)),right=Math.min(w,Math.floor(f.x+f.width+.5));
    const top=Math.max(0,Math.ceil(f.y-.5)),bottom=Math.min(h,Math.floor(f.y+f.height+.5));
    const cells=[];
    let keep=false;
    regions(land,w,(x0,x1,y)=>{
      const row=h-1-y;
      if(keep||x0<=left||x1>=right||row<=top||row+1>=bottom||cells.length+x1-x0>=4){keep=true;return;}
      for(let x=x0;x<x1;x++)cells.push(y*w+x);
    },()=>{
      if(!keep)for(const i of cells){land[i]=0;confidence[i]=0;result.removed++;}
      cells.length=0;keep=false;
    });
  }

  // 各段色票可能代表不同高差。縮圖時平均物理高度，隨後還原成圖例位置，
  // 讓玩家之後仍能重校刻度。單一像素和同色區直接保留原始的位置碼。
  function heightAt(stops,p){
    const last=stops.length-1,j=Math.min(last-1,Math.floor(p*last/65535));
    const a=stops[j],b=stops[j+1];
    return p===b.position?b.height:a.height+(b.height-a.height)*((p-a.position)/(b.position-a.position));
  }
  function average(stops,height,t,positions,values){
    let lo=0,hi=stops.length-1;
    const up=stops[lo].height<stops[hi].height;
    while(hi-lo>1){
      const j=(lo+hi)>>1;
      if(up?height<stops[j].height:height>stops[j].height)hi=j;
      else lo=j;
    }
    const a=stops[lo],b=stops[hi];
    const f=Math.min(1,Math.max(0,(height-a.height)/(b.height-a.height)));
    const p=Math.round(a.position+(b.position-a.position)*f);
    positions[t]=p;
    values[t]=p-a.position<=b.position-p?a.id:b.id;
  }
  // 先決定海陸與小島去留，才從相同座標的同類樣本取高度。不混入海水、
  // 透明和補海像素。離散色階採覆蓋面積最大的圖例，兩層等大時保留為未知。
  function heights(source,result,cols,rows,frame){
    const {land,w,h}=result,n=w*h,gray=source.kind==='gray';
    const values=new Uint8Array(n),quality=new Uint8Array(n),unknown=new Uint8Array(n);
    if(!gray)result.ambiguous=new Uint8Array(n);
    if(source.positions)result.positions=new Uint16Array(n);
    const areas=new Float64Array(256),scores=new Float64Array(256),used=new Uint8Array(256);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const col=cols[x],row=rows[y],t=(h-1-y)*w+x;
      const stops=source.rampStops?.[land[t]];
      let weight=0,sum=0,score=0,count=0,missing=0,tied=0,mixed=false;
      for(let a=0;a<row.length;a++)for(let b=0;b<col.length;b++){
        const i=row[a].index+col[b].index;
        if(source.land[i]!==land[t])continue;
        const q=source.quality[i];
        if(!q){
          missing|=source.unknown[i];
          if(source.ambiguous?.[i])tied=1;
          continue;
        }
        const area=row[a].weight*col[b].weight,v=source.values[i];
        if(gray){
          weight+=area;sum+=v*area;score+=q*area;
        }else if(stops){
          const p=source.positions[i];
          if(!weight){result.positions[t]=p;values[t]=v;}
          else if(!mixed&&p!==result.positions[t]){
            mixed=true;
            sum=heightAt(stops,result.positions[t])*weight;
          }
          if(mixed)sum+=heightAt(stops,p)*area;
          weight+=area;score+=q*area;
        }else{
          if(!areas[v])used[count++]=v;
          areas[v]+=area;scores[v]+=q*area;
        }
      }
      if(gray&&weight)values[t]=Math.round(sum/weight);
      if(mixed)average(stops,sum/weight,t,result.positions,values);
      if(count){
        let best=0,second=0;
        for(let j=0;j<count;j++){
          const v=used[j],area=areas[v];
          if(area>weight){second=weight;weight=area;best=v;score=scores[v];}
          else if(area>second)second=area;
          areas[v]=scores[v]=0;
        }
        if(weight-second<1e-10){score=0;missing=tied=1;}
        else values[t]=best;
      }
      // 地格仍無法決定色帶時，才標示同類像素歧義或主色面積平手。
      if(!score){
        unknown[t]=missing;
        if(!gray&&missing)result.ambiguous[t]=tied;
        continue;
      }
      // 原圖以外的延邊與只占少量面積的島嶼都給予低可信度。
      if(frame.pad==='extend'){
        const dx=Math.max(0,Math.min(x+1,frame.x+frame.width)-Math.max(x,frame.x));
        const dy=Math.max(0,Math.min(y+1,frame.y+frame.height)-Math.max(y,frame.y));
        score*=.25+.75*dx*dy;
      }
      quality[t]=Math.max(1,Math.min(100,Math.round(score)));
    }
    Object.assign(result,{values,quality,unknown});
  }

  function grid(source,w,h,frame,policy='faithful'){
    const {width,height}=source||{};
    if(![width,height,w,h].every(n=>Number.isInteger(n)&&n>0)||
      width>8192||height>8192||width*height>16777216||w>23*64||h>23*64||w*h>299*64*64)
      throw Error('圖片或地格尺寸超出範圍。');
    if(![source.land,source.coverage,source.confidence].every(a=>a instanceof Uint8Array&&a.length===width*height))
      throw Error('圖片辨識圖層格式錯誤。');
    if(source.values&&(!['gray','bands'].includes(source.kind)||
      source.ambiguous!==undefined&&(!(source.ambiguous instanceof Uint8Array)||source.ambiguous.length!==width*height)||
      (source.positions!==undefined||source.rampStops!==undefined)&&
        (source.kind!=='bands'||!(source.positions instanceof Uint16Array)||source.positions.length!==width*height||
          !Array.isArray(source.rampStops)||source.rampStops.length!==2||
          source.rampStops.some(group=>group!==null&&(!Array.isArray(group)||group.length<2||group.length>32)))||
      ![source.values,source.quality,source.unknown]
      .every(a=>a instanceof Uint8Array&&a.length===width*height)))
      throw Error('圖片高度圖層格式錯誤。');
    if(!frame||![frame.x,frame.y,frame.width,frame.height].every(Number.isFinite)||frame.width<=0||frame.height<=0||
      !['sea','extend'].includes(frame.pad)||!['faithful','preserve','simplify'].includes(policy))
      throw Error('圖片位置、大小或島嶼處理方式無效。');
    const extend=frame.pad==='extend';
    const cols=axis(width,w,frame.x,frame.width,1,extend);
    const rows=axis(height,h,frame.y,frame.height,width,extend);
    const land=new Uint8Array(w*h),confidence=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const col=cols[x],row=rows[y];
      let cover=0,uncertain=0;
      for(let a=0;a<row.length;a++)for(let b=0;b<col.length;b++){
        const i=row[a].index+col[b].index,area=row[a].weight*col[b].weight;
        cover+=area*source.coverage[i];
        uncertain+=area*(100-source.confidence[i]);
      }
      // 原圖左上 → 工坊左下。補海覆蓋率為零，可信度為 100。
      const t=(h-1-y)*w+x;
      land[t]=+(cover>=127.5-1e-8);
      confidence[t]=Math.round(Math.min(100-uncertain,100*Math.abs(cover/127.5-1)));
    }
    const result={w,h,land,confidence,added:0,removed:0};
    if(policy==='preserve')preserve(source,result,frame);
    if(policy==='simplify')simplify(result,frame);
    if(source.values)heights(source,result,cols,rows,frame);
    return result;
  }
  return {grid};
})();
