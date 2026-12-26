'use strict';
// 高度圖的地格判定。只寫入類別，原圖、高度與排水面都維持原值。
MapLab.heightLandform=(()=>{
  const version=2,dx=[1,0,1,1],dy=[0,1,1,-1];
  // 分數以工作高程的刻度計，0 是山地門檻，保留一段可以接續的緩坡。
  const blocked=-32768,weak=-2600,pass=2;

  // 先橫後縱，只在連續陸段內平均，避免把海對岸的高山算進來。
  function average({w,h,land},field,radius){
    function line(start,length,step,source,out){
      const end=start+length*step;
      let left=start,right=start,sum=0;
      for(let i=start;i<end;i+=step){
        if(!land[i]){left=right=i+step;sum=0;continue;}
        if(left<i-radius*step){sum-=source[left];left+=step;}
        while(right<end&&right<=i+radius*step&&land[right]){
          sum+=source[right];right+=step;
        }
        out[i]=sum*step/(right-left);
      }
    }
    const tmp=new Float32Array(w*h),mean=new Float32Array(w*h);
    for(let i=0;i<w*h;i+=w)line(i,w,1,field,tmp);
    for(let i=0;i<w;i++)line(i,h,w,tmp,mean);
    return mean;
  }

  // 對向的坡降描述一條山脊的橫斷面。短距離找窄峰，長距離辨識寬稜。
  // 遇到海岸、缺值或更高的稜線就停止，不把另一側谷底當成自己的山腳。
  function profile({w,h,land},z,span,small){
    const wide=Math.max(7,Math.round(span/20));
    const mean=average({w,h,land},z,wide);
    const local=average({w,h,land},z,Math.max(1,Math.round(span/300)));
    const relief=new Float32Array(z.length),valley=new Uint8Array(z.length);
    const across=new Uint8Array(z.length);
    for(let i=0;i<z.length;i++)if(land[i]){
      const x=i%w,y=Math.floor(i/w),center=.45*z[i]+.55*local[i];
      let short=0,long=0,rise=0;
      for(let d=0;d<4;d++){
        const reach=d<2?wide:Math.round(wide/Math.SQRT2);
        let near=0,far=0,up=0;
        for(let side=-1;side<=1;side+=2){
          const a=dx[d]*side,b=dy[d]*side*w,step=a+b;
          const len=Math.min(reach,a<0?x:a>0?w-1-x:reach,b<0?y:b>0?h-1-y:reach);
          let close=0,drop=0,high=0;
          for(let t=1,j=i+step;t<=len;t++,j+=step){
            // 斜向不可跳過兩塊只在角落相接的陸地。
            if(!land[j]||d>=2&&!land[j-a]&&!land[j-b])break;
            const delta=center-(.35*z[j]+.65*local[j]);
            if(t<=small){
              high=Math.max(high,z[j]-z[i]);
              close=Math.max(close,delta);
            }
            if(delta < -1000)break;
            drop=Math.max(drop,delta);
          }
          if(side<0){near=close;far=drop;up=high;}
          else{
            short=Math.max(short,Math.min(near,close));
            const paired=Math.min(far,drop);
            if(paired>long){long=paired;across[i]=d;}
            rise=Math.max(rise,Math.min(up,high));
          }
        }
      }
      // 只有一側陡降的高原邊緣不該圍成一圈山牆。
      const above=Math.min(long,Math.max(0,center-mean[i]));
      relief[i]=Math.max(.85*short+.35*above,.68*long+.6*above);
      if(rise>1450&&local[i]-z[i]>360)valley[i]=1;
    }
    return {relief,valley,across};
  }

  // 高原保留只強烈作用於開闊平緩的陸地。山脊兩側均有落差時，
  // 即使脊頂的單格坡度很小，仍保留整條山帶的高度訊號。
  function ridges(grid,z,config,valley,relief,span){
    const {land}=grid,threshold=7100+(50-config.mountain)*48;
    const context=average(grid,relief,Math.max(1,Math.round(span/160)));
    const score=new Int16Array(z.length).fill(blocked);
    for(let i=0;i<land.length;i++)if(land[i]&&!valley[i]){
      const p=.45*relief[i]+.55*context[i];
      const plateau=config.plateau*160/(1+(p/1000)**2);
      const strength=z[i]+Math.min(4200,1.1*p)-plateau;
      score[i]=Math.round(strength-threshold);
    }
    return score;
  }

  // 只連接原先已辨識出的兩端。沿稜線容許短暫低於門檻，不跨過深谷、
  // 山口或兩條平行山脊間的槽地。新增的格子不會成為下一段的起點。
  function link({w,h},z,score,across,types,gap){
    const path=new Uint32Array(2*gap+1);
    for(let i=0;i<score.length;i++)if(score[i]>0){
      const x=i%w,y=Math.floor(i/w);
      for(let d=0;d<4;d++){
        const step=dx[d]+dy[d]*w;
        const reach=Math.min(gap+1,dx[d]?w-1-x:w,dy[d]<0?y:dy[d]?h-1-y:h);
        let count=0,low=Infinity;
        for(let t=1,j=i+step;t<=reach;t++,j+=step){
          if(score[j]<weak)break;
          if(d>=2){
            // 對角線補出可四向相連的階梯，兩個轉角都不可用時停止。
            const a=j-1,b=j-dy[d]*w;
            if(score[a]<=0&&score[b]<=0){
              const k=score[a]>=score[b]?a:b;
              if(score[k]<weak)break;
              path[count++]=k;low=Math.min(low,z[k]);
            }
          }
          if(score[j]>0){
            if(!count||(across[i]===d&&across[j]===d)||low<Math.min(z[i],z[j])-1200)break;
            for(let k=0;k<count;k++)types[path[k]]=7;
            break;
          }
          if(t<=gap){path[count++]=j;low=Math.min(low,z[j]);}
        }
      }
    }
  }

  // 小片非山地若被山地完全包圍，依最低外緣和內部最低點的落差判斷深度。
  // 接觸海岸、圖框、缺值、已開山口，或形成真正盆地時保留。
  function pockets({w,land},z,types,protectedCells,radius){
    const n=land.length,seen=new Uint8Array(n),queue=new Uint32Array(n);
    const limit=4*radius*radius;
    for(let i=0;i<n;i++)if(land[i]&&types[i]<7&&!seen[i]){
      let count=1,inside=true,rim=Infinity,low=z[i];
      queue[0]=i;seen[i]=1;
      for(let t=0;t<count;t++){
        const j=queue[t],x=j%w;
        if(!x||x===w-1||j<w||j>=n-w||protectedCells[j]===pass)inside=false;
        low=Math.min(low,z[j]);
        for(let d=0;d<4;d++){
          if(d===0&&!x||d===1&&x===w-1)continue;
          const k=j+(d===0?-1:d===1?1:d===2?-w:w);
          if(!land[k])inside=false;
          else if(types[k]>=7)rim=Math.min(rim,z[k]);
          else if(!seen[k]){queue[count++]=k;seen[k]=1;}
        }
      }
      if(inside&&count<=limit&&rim-low<=950){
        for(let k=0;k<count;k++)types[queue[k]]=7;
      }
    }
  }

  function apply({w,h,land},z,quality,config,types,cuts=[]){
    const span=Math.min(w,h),grid={w,h,land:land.map((v,i)=>v&&quality[i]?1:0)};
    const gap=Math.max(2,Math.round(span/80));
    const {relief,valley,across}=profile(grid,z,span,gap);
    const score=ridges(grid,z,config,valley,relief,span);
    // 約束模式只保護兩側都有山壁、兩端已有出口的狹道。
    for(const {i,step,cross,left,right} of cuts){
      if(score[i-cross]<=0||score[i+cross]<=0||score[i-step*left]>0||score[i+step*right]>0)continue;
      for(let t=-left;t<=right;t++){
        const j=i+t*step;
        valley[j]=pass;score[j]=blocked;
      }
    }
    for(let i=0;i<types.length;i++)if(score[i]>0)types[i]=score[i]>3200?8:7;
    link(grid,z,score,across,types,gap);
    pockets(grid,z,types,valley,gap);
  }
  return {version,average,apply};
})();
