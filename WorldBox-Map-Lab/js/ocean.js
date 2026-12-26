'use strict';
// 水深只由海陸、高程和自己的種子推算。海陸遮罩維持原值，遊戲地格最後再分三級。
MapLab.ocean=(()=>{
  const {clamp,distance,noise,random}=MapLab.core;
  const defaults=()=>({version:1,mode:'auto',shallow:50,shelf:50,variation:65,relief:60,
    link:50,complexity:45,offshore:12,seed:0});
  function validate(input){
    const out=defaults(),keys=Object.keys(out),bad=()=>{throw Error('海底地形的版本、模式、種子或參數無效。');};
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||
      input.version!==1||!['auto','natural','faithful','mixed','legacy'].includes(input.mode))bad();
    for(const key of keys){
      if(!Object.hasOwn(input,key))bad();
      const v=input[key];
      if(key!=='version'&&key!=='mode'&&(!Number.isInteger(v)||v<0||v>(key==='seed'?0xffffffff:100)))bad();
      out[key]=v;
    }
    return out;
  }

  // 可分離的平方歐氏距離轉換。先逐行找同欄最近的陸格，再求每列拋物線的下包絡。
  // 每個候選最多進出堆疊一次，同時記錄最近岸點，供陸地坡度延伸至海底。
  function nearest(w,h,land){
    const root=new Int32Array(w*h).fill(-1),d=new Float32Array(w*h);
    for(let i=0;i<land.length;i++)root[i]=land[i]?i:i>=w?root[i-w]:-1;
    for(let i=land.length-w-1;i>=0;i--){
      const a=root[i],b=root[i+w];
      if(b>=0&&(a<0||b-i<i-a))root[i]=b;
    }
    const q=new Int32Array(w),height=new Float64Array(w),cut=new Float64Array(w);
    for(let row=0;row<land.length;row+=w){
      let k=-1;
      for(let x=0;x<w;x++){
        const i=row+x,a=root[i];
        if(a<0)continue;
        const f=((a-i)/w)**2+x*x;
        let start=-Infinity;
        while(k>=0){
          start=(f-height[k])/(2*(x-q[k]));
          if(start>cut[k])break;
          k--;
        }
        k++;q[k]=x;cut[k]=start;height[k]=f;
      }
      if(k<0){d.fill(Infinity,row,row+w);continue;}
      // 先保存各拋物線的岸點，避免覆寫同一列仍在使用的候選。
      for(let j=0;j<=k;j++)height[j]=root[row+q[j]];
      for(let x=0,j=0;x<w;x++){
        while(j<k&&cut[j+1]<=x)j++;
        const a=height[j];root[row+x]=a;
        d[row+x]=Math.sqrt((q[j]-x)**2+((a-row-q[j])/w)**2);
      }
    }
    return {d,root};
  }
  // 唯有四向連到圖框的水域有外洋地貌。湖泊和狹窄的內陸水道另算。
  function oceanMask(w,h,land){
    const sea=new Uint8Array(w*h),queue=new Int32Array(w*h);
    let count=0;
    function visit(i){if(!land[i]&&!sea[i]){sea[i]=1;queue[count++]=i;}}
    for(let x=0;x<w;x++){visit(x);visit((h-1)*w+x);}
    for(let i=0;i<w*h;i+=w){visit(i);visit(i+w-1);}
    for(let j=0;j<count;j++){
      const i=queue[j];
      if(i%w)visit(i-1);
      if((i+1)%w)visit(i+1);
      if(i>=w)visit(i-w);
      if(i<land.length-w)visit(i+w);
    }
    return sea;
  }
  const smooth=t=>t*t*(3-2*t);
  // 半島末端的陸地集中在一側，外緣陸棚得以順著岬角向外延伸。
  // 用兩個半徑估算後方陸高，較高且陡的地形擁有較窄的陸棚。
  function shoreScale({w,h,land,z},root,range,o){
    const s=Math.min(w,h),cache=new Float32Array(w*h),field=new Float32Array(w*h);
    const rays=[];
    for(let j=0;j<12;j++){
      const a=j*Math.PI/6,dx=Math.cos(a),dy=Math.sin(a);
      for(const r of [.015,.038])rays.push([Math.round(dx*s*r),Math.round(dy*s*r),dx,dy]);
    }
    for(let i=0;i<land.length;i++)if(!land[i]&&range[i]<s*.24){
      const anchor=root[i];
      if(!cache[anchor]){
        const x=anchor%w,y=Math.floor(anchor/w);
        let total=0,count=0,alt=0,a=0,b=0;
        for(const [u,v,dx,dy] of rays){
          if(x+u<0||x+u>=w||y+v<0||y+v>=h)continue;
          total++;
          const j=anchor+u+v*w;
          if(land[j]){count++;a+=dx;b+=dy;if(z)alt+=z[j];}
        }
        const cover=count/Math.max(1,total);
        const cape=clamp((.48-cover)*3.2)*clamp(Math.hypot(a,b)/3);
        const steep=z?clamp(((alt+z[anchor])/(count+1)-750)/5200):.21;
        // 孤島只有一兩個測值，無法據以推定一整面海底斷崖。
        const slope=o.relief*.01*(.185-.89*steep)*clamp(count/5);
        cache[anchor]=1+slope+.34*cape-.065*clamp(1-8*cover);
      }
      field[i]=cache[anchor];
    }
    // 岸點切換時平滑比例。陸格及外洋不參與平均。
    const r=Math.max(1,Math.round(.007*s));
    function blur(src,dst,rows,columns,stride,step){
      for(let row=0;row<rows;row++){
        const start=row*stride;
        let total=0,n=0;
        for(let x=-r;x<columns;x++){
          if(x+r<columns){
            const v=src[start+(x+r)*step];if(v){total+=v;n++;}
          }
          if(x>r){
            const v=src[start+(x-r-1)*step];if(v){total-=v;n--;}
          }
          if(x>=0)dst[start+x*step]=n?total/n:0;
        }
      }
    }
    blur(field,cache,h,w,w,1);blur(cache,field,w,h,1,w);
    return field;
  }

  // 同一水格的兩側都有近岸，才加寬當地的陸棚。這能連接島鏈，也能讓
  // 海灣比朝向外海的一側淺，不必生硬地取兩邊最近岸點的較小值。
  function facingShores(w,h,d,s){
    const probes=[],radius=.067*s;
    for(let j=0;j<6;j++){
      const a=j*Math.PI/6,x=Math.round(radius*Math.cos(a)),y=Math.round(radius*Math.sin(a));
      probes.push([x+y*w,Math.abs(x),Math.abs(y)]);
    }
    return (i,x,y)=>{
      // 探針長度最多比理論半徑多一格。超過這段距離，兩端都不可能夠近。
      if(d[i]>1.8*radius+1)return 0;
      const roomX=Math.min(x,w-x-1),roomY=Math.min(y,h-y-1);
      let span=0;
      for(const [offset,dx,dy] of probes){
        if(dx>roomX||dy>roomY)continue;
        const gap=Math.max(d[i-offset],d[i+offset]);
        // 兩端都要比中心更近岸，沿單一直岸平行取樣不算對岸。
        const support=clamp((.80-gap/radius)*1.9)*clamp((d[i]-gap)*3/radius);
        const fade=clamp(Math.min(roomX-dx+1,roomY-dy+1)*4/radius);
        const sq=support*support;
        span+=sq*sq*fade;
      }
      return smooth(clamp(Math.sqrt(Math.sqrt(span))));
    };
  }

  // 陸棚必須接岸。遠洋地貌可保留成片淺灘，排除等深線分出的孤立斑點。
  // 四向洪泛重用已不需要的岸點與坡度暫存。
  function trimBanks(depth,d,w,h,queue,visited,sea){
    visited.fill(0);
    const minimum=Math.max(5,Math.round(.00012*Math.min(w,h)**2));
    for(let start=0;start<depth.length;start++)if(!visited[start]&&depth[start]&&depth[start]<=2000){
      let linked=false,bank=false,tail=1;
      queue[0]=start;visited[start]=1;
      function reach(i){
        if(depth[i]&&depth[i]<=2000&&!visited[i]){visited[i]=1;queue[tail++]=i;}
      }
      for(let j=0;j<tail;j++){
        const i=queue[j];
        if(d[i]<=1)linked=true;
        if(sea[i]===2)bank=true;
        if(i%w)reach(i-1);
        if((i+1)%w)reach(i+1);
        if(i>=w)reach(i-w);
        if(i<depth.length-w)reach(i+w);
      }
      if(!linked&&(!bank||tail<minimum)){
        for(let j=0;j<tail;j++){
          const i=queue[j];
          depth[i]=2001+Math.round((2000-depth[i])*.2);
        }
      }
    }
  }
  // 以少數位置生成連續地貌。海山、海槽、海台與海嶺不在每格各自抽樣。
  function offshore(output,w,h,d,sea,key,level,complexity){
    if(!level)return;
    const s=Math.min(w,h),count=Math.max(1,Math.round(level*.18*w*h/(s*s)));
    const rng=random(key+8191),centers=[];
    for(let j=0;j<count;j++){
      let site=-1;
      for(let trial=0;trial<24;trial++){
        const i=Math.floor(rng()*d.length);
        if(!sea[i]||d[i]<.138*s)continue;
        const x=i%w,y=Math.floor(i/w),margin=Math.min(x,y,w-x-1,h-y-1);
        if(margin<.047*s||centers.some(([u,v])=>(x-u)**2+(y-v)**2<(.118*s)**2))continue;
        site=i;centers.push([x,y]);break;
      }
      if(site<0)continue;
      const x=site%w,y=Math.floor(site/w),kind=j%4;
      const a=rng()*Math.PI,co=Math.cos(a),si=Math.sin(a),k=key+211*j+1024;
      const length=s*[.063,.163,.091,.141][kind]*(.87+.4*rng());
      const width=s*[.036,.03,.056,.027][kind]*(.81+.4*rng());
      const floor=[78,8900,1040,1470][kind],r=Math.ceil(1.45*Math.max(width,length));
      for(let v=Math.max(0,y-r);v<=Math.min(h-1,y+r);v++)for(let u=Math.max(0,x-r);u<=Math.min(w-1,x+r);u++){
        const i=u+v*w;
        if(!sea[i]||d[i]<.09*s)continue;
        const along=((u-x)*co+(v-y)*si)/length,across=((v-y)*co-(u-x)*si)/width;
        if(Math.abs(along)>1.25||Math.abs(across)>1.72)continue;
        const axis=.48*noise(k,along*2,1)+.19*noise(k+1,along*5,2);
        const profile=Math.sqrt(along**2+(across-axis)**2)+.13*noise(k+2,along*3,across*2)+
          complexity*.13*noise(k+3,along*8,across*5);
        const center=kind===2 ? .52 : kind===0 ? .17 : .09;
        const mass=smooth(clamp((1-profile)/(1-center)))*smooth(clamp((d[i]/s-.09)*22));
        const bottom=floor*(1+.19*noise(k+4,along*6,across*3));
        const value=Math.round(output[i]+mass*(bottom-output[i]));
        // 標示真正隆起的遠洋淺灘，避免開啟此功能也放行岸邊脫落的近海斑塊。
        if(output[i]>2000&&value<=2000)sea[i]=2;
        output[i]=value;
      }
    }
  }
  // 只清除量化後沒有同類支撐的孤點。直接鄰岸的水格持續維持淺水。
  function tidy(depth,d,w,h){
    const corrections=[];
    for(let i=w+1;i<depth.length-w-1;i++){
      if(i%w===0||(i+1)%w===0||d[i]<=1)continue;
      const value=depth[i],low=value<=200?1:value<=2000?201:2001,high=low===1?200:low===201?2000:65535;
      if((depth[i-1]>=low&&depth[i-1]<=high)||(depth[i+1]>=low&&depth[i+1]<=high)||
        (depth[i-w]>=low&&depth[i-w]<=high)||(depth[i+w]>=low&&depth[i+w]<=high))continue;
      const neighbors=[];
      for(const off of [-w-1,-w,-w+1,-1,1,w-1,w,w+1])if(depth[i+off])neighbors.push(depth[i+off]);
      if(neighbors.length>=5){
        neighbors.sort((a,b)=>a-b);
        corrections.push([i,neighbors[neighbors.length>>1]]);
      }
    }
    for(const [i,value] of corrections)depth[i]=value;
  }

  function seabed(grid,o){
    const {w,h,land,seed=0}=grid,s=Math.min(w,h),output=new Uint16Array(w*h);
    const {d,root}=nearest(w,h,land),sea=oceanMask(w,h,land);
    const coast=shoreScale(grid,root,d,o),facing=facingShores(w,h,d,s);
    const k=(seed^Math.imul(o.seed,0x9e3779b9))>>>0;
    const shallow=.016*s*(.3+.014*o.shallow),shelf=.044*s*(.38+.0124*o.shelf);
    const variation=o.variation*.01,complexity=o.complexity*.01,frequency=4.5+8*complexity;
    // 斜向取樣避免將長直海岸鎖在同一條雜訊軸。內外兩條等深線有相同
    // 的大尺度坡度，各自保留次級的沙洲與陸棚缺口。
    for(let i=0;i<output.length;i++)if(!land[i]){
      const x=i%w,y=Math.floor(i/w),t=d[i],u=(x*.863+y*.505)/s,v=(y*.863-x*.505)/s;
      const basin=noise(k+3,u*4.3,v*4.3);
      const abyss=3240+variation*910*basin;
      if(t>=s*.24){output[i]=Math.round(sea[i]?2000+abyss:1550);continue;}
      const link=o.link&&o.link*.01*facing(i,x,y);
      const a=u*frequency,b=v*frequency;
      const bank=.48*basin+.73*noise(k,a,b)+(.15+.18*complexity)*noise(k+1,a*2.7,b*2.7);
      const inner=bank+.45*noise(k+2,a*1.7,b*1.7);
      const outer=bank+.46*noise(k+4,a*1.3,b*1.3);
      const width=Math.max(1,shallow*coast[i]*clamp(1+variation*inner,.38,2.1)*(1+.74*link));
      const edge=Math.max(width+1,Math.min(s*.21,shelf*coast[i]*clamp(1+variation*outer,.42,2.1)*(1+1.34*link)));
      let value;
      if(t<=width)value=200*(t/width)**1.38;
      else if(!sea[i])value=200+1350*smooth(clamp((t-width)/(s*.075)));
      else if(t<=edge)value=200+1800*((t-width)/(edge-width))**1.35;
      else value=2000+abyss*(1-Math.exp((edge-t)/(s*.074))*smooth(clamp((.24-t/s)*14)));
      output[i]=Math.max(1,Math.round(value));
    }
    offshore(output,w,h,d,sea,k,o.offshore,complexity);
    tidy(output,d,w,h);
    trimBanks(output,d,w,h,root,coast,sea);
    return output;
  }
  function build(grid,options=defaults()){
    const {w,h,land,z,known,depth}=grid,o=validate(options),n=w*h;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||land?.length!==n||
      [z,known,depth].some(layer=>layer!=null&&layer.length!==n))throw Error('海底地形的尺寸與圖層不符。');
    const {mode}=o,hasEvidence=known&&depth;
    if(mode==='legacy'||mode==='faithful'){
      const d=distance(land.map(v=>1-v),w,h),s=Math.min(w,h);
      for(let i=0;i<n;i++)if(!land[i])d[i]=mode==='faithful'&&hasEvidence&&known[i]?depth[i]:
        d[i]>s*.044?3000:d[i]>s*.016?1000:100;
      return d;
    }
    // 全圖已有水深時沿用所有已知水格，略過距離場與海底建模。
    if(mode==='auto'&&hasEvidence&&land.every((v,i)=>v||known[i]))
      return Uint16Array.from(depth,(v,i)=>land[i]?0:v);
    const result=seabed(grid,o);
    if(mode!=='natural'&&hasEvidence)for(let i=0;i<n;i++)if(!land[i]&&known[i]){
      result[i]=mode==='mixed'?Math.round(.7*depth[i]+.3*result[i]):depth[i];
    }
    return result;
  }
  return {defaults,validate,build};
})();
