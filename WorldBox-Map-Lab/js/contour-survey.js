'use strict';
// 圖片世界沒有隨機構圖使用的固定隘口。從實際地格選取測點，只觀察，不開挖通道。
MapLab.contourSurvey=(()=>{
  function build(b,v){
    const {w,h,contour:{plan}}=b,{cells,start,labels,zones,room}=plan;
    const {types,land,before,walk,wet,t}=v;
    function summarize(lo,hi){
      let soil=0,hills=0,mountains=0,rivers=0,lakes=0,coast=0,plants=0,ports=0;
      for(let j=lo;j<hi;j++){
        const i=cells[j];
        if(wet[i]===1)rivers++;
        else if(wet[i]===2)lakes++;
        else if(types[i]>=7)mountains++;
        else if(types[i]===6)hills++;
        else if(types[i]===3)coast++;
        else soil++;
        if(v.data.plants[i])plants++;
        if(t.port.ports[i])ports++;
      }
      return {size:hi-lo,soil,hills,mountains,rivers,lakes,coast,plants,ports};
    }
    const d=(a,b)=>(a%w-b%w)**2+(Math.floor(a/w)-Math.floor(b/w))**2;
    function farthest(indices,ref){
      let pick=-1,best=-1;
      for(const i of indices)if(i>=0&&d(i,ref)>best){best=d(i,ref);pick=i;}
      return pick;
    }
    function points(k){
      const m=plan.get(k),centers=m.regions.map(()=>-1),cost=m.regions.map(()=>Infinity);
      const extent=Math.max(2,m.cores[0].radius*.35);
      for(let p=start[k];p<start[k+1];p++){
        const i=cells[p],z=zones[i]-1;
        if(!walk[i])continue;
        const penalty=types[i]===3||types[i]===6?extent**2:0;
        const x=d(i,m.regions[z].center)+penalty;
        if(x<cost[z]){centers[z]=i;cost[z]=x;}
      }
      const inside=centers.filter(i=>i>=0);
      if(inside.length>=2){
        const a=farthest(inside,inside[0]);
        return [a,farthest(inside,a)];
      }
      // 單區也能測量。避免拿最尖的兩個岬角代表整片內陸。
      function far(ref){
        let best=-1,point=-1;
        for(let p=start[k];p<start[k+1];p++){
          const i=cells[p];
          if(!walk[i])continue;
          const score=d(i,ref)*(.18+Math.min(1,room[i]/extent))*(types[i]===3 ? .5 : 1);
          if(score>best){point=i;best=score;}
        }
        return point;
      }
      if(!inside.length)return [-1,-1];
      const a=far(inside[0]),e=far(a);
      return a===e?[-1,-1]:[a,e];
    }
    const none=()=>({steps:null,width:0,cells:[],unavailable:true});
    function measure(mask,a,b){
      if(a<0||b<0||a===b)return none();
      const path=MapLab.routes.path(mask,w,a,b);
      return path?{...path,width:MapLab.routes.width(mask,w,a,b)}:{steps:null,width:0,cells:[]};
    }
    function road(k){
      const [a,e]=points(k),route=measure(walk,a,e);
      if(route.steps==null&&!route.unavailable){
        const dry=MapLab.routes.path(before,w,a,e);
        const path=dry||MapLab.routes.path(land,w,a,e);
        route.reason=dry?'河湖':'山地';
        route.block=path?.cells.find(i=>dry?wet[i]:!before[i]);
      }
      return {...route,ends:[a,e]};
    }
    // 以這塊陸地相隔最遠的兩處通海岸格為端點，測量水路。封閉湖岸不可替代外海航線。
    function ship(k){
      const candidates=[];
      for(let p=start[k];p<start[k+1];p++){
        const i=cells[p],x=i%w;
        if(!t.port.ports[i]||!walk[i])continue;
        for(const j of [x?i-1:-1,x<w-1?i+1:-1,i-w,i+w]){
          if(!land[j]&&t.sea[j]){candidates.push(j);break;}
        }
      }
      if(candidates.length<2)return {...none(),ends:[-1,-1]};
      const a=farthest(candidates,candidates[0]),e=farthest(candidates,a);
      return {...measure(t.sea,a,e),ends:a===e?[-1,-1]:[a,e]};
    }
    let last;
    function inspect(k){
      if(last?.label===k)return last;
      if(!k||!plan.sizes[k])throw Error('請先選取要檢查的陸塊。');
      const passes=v.passes.filter(i=>labels[i]===k);
      const summary=summarize(start[k],start[k+1]);
      last={label:k,summary,passes,road:road(k),ship:ship(k)};
      return last;
    }
    return {summary:summarize(0,cells.length),inspect};
  }
  return {build};
})();
