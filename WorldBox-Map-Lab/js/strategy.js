'use strict';
MapLab.strategy=(()=>{
  const {clamp,groups,distance}=MapLab.core,{path}=MapLab.routes;
  const mean=(arr,otherwise=0)=>arr.length?arr.reduce((a,b)=>a+b,0)/arr.length:otherwise;
  const dist=(i,j,w)=>Math.hypot(i%w-j%w,Math.floor(i/w)-Math.floor(j/w));
  // Contract thin necks, then grow each core back onto its plain. No hill or water crossings.
  function plains(b,v){
    const {w,h,s}=b,n=w*h;
    const soil=v.types.map(t=>+(t===4||t===5)),space=distance(soil,w,h,true);
    const width=Math.max(2,Math.round(s*.017)),g=groups(space.map(x=>+(x>=width)),w,h);
    const queue=new Int32Array(n),seeds=[],size=g.sizes.slice();
    let tail=0,total=0;
    for(let i=0;i<n;i++){
      if(soil[i])total++;
      const label=g.labels[i];
      if(!label)continue;
      queue[tail++]=i;
      if(seeds[label]==null||space[i]>space[seeds[label]])seeds[label]=i;
    }
    for(let j=0;j<tail;j++){
      const i=queue[j],k=g.labels[i];
      for(const d of [-1,1,-w,w]){
        const q=i+d;
        if(soil[q]&&!g.labels[q]&&Math.abs(q%w-i%w)<=1){g.labels[q]=k;size[k]++;queue[tail++]=q;}
      }
    }
    const parts=size.slice(1).map((area,k)=>({area,i:seeds[k+1],width:space[seeds[k+1]]})).sort((a,b)=>b.area-a.area);
    const share=(parts[0]?.area||0)/Math.max(total,1);
    return {parts,total,share,wide:tail/Math.max(1,total),medium:parts.filter(t=>t.area>=total*.042&&t.area<=total*.42).length};
  }
  // Choose common probes on the unmodified map. Compare neighbours on each original landmass.
  function probes(b,v,plain){
    const {w,h,s}=b,land=groups(v.land,w,h),centers=[],pairs=[];
    for(const p of plain.parts){
      if(centers.length>=8||p.area<plain.total*.018)break;
      centers.push({...p,mass:land.labels[p.i]});
    }
    const space=distance(v.walk,w,h,true);
    for(let round=0;round<2&&centers.length<8;round++){
      let best=0,i=-1;
      for(let x=0;x<space.length;x++)if(space[x]>=Math.max(3,s*.018)){
        const near=centers.filter(p=>p.mass===land.labels[x]);
        if(!near.length||near.length>2)continue;
        const d=Math.min(...near.map(p=>dist(x,p.i,w)));
        if(d>s*.17&&d*space[x]>best){best=d*space[x];i=x;}
      }
      if(i<0)break;
      centers.push({i,mass:land.labels[i],area:0});
    }
    centers.forEach((p,j)=>{
      const prev=centers.map((q,l)=>({l,d:dist(q.i,p.i,w),mass:q.mass}))
        .filter(t=>t.l<j&&t.mass===p.mass).sort((a,b)=>a.d-b.d);
      if(prev.length)pairs.push([prev[0].l,j]);
    });
    return {centers,pairs};
  }
  // Temporarily close the narrowest interior cross-section of one representative route.
  function closePass(v,b,r){
    if(!r||r.cells.length<12)return null;
    const {w,h,s}=b,room=distance(v.walk,w,h,true);
    const trim=Math.floor(.2*r.cells.length);
    let at=trim;
    for(let i=trim+1;i<r.cells.length-trim;i++)if(room[r.cells[i]]<room[r.cells[at]])at=i;
    const pos=r.cells[at],step=r.cells[at]-r.cells[at-1],across=Math.abs(step)===1?w:1;
    const mask=v.walk.slice(),blocked=[pos];mask[pos]=0;
    for(const sign of [-1,1])for(let i=pos+sign*across;mask[i]&&(across===w||Math.floor(i/w)===Math.floor(pos/w));i+=sign*across){
      if(blocked.length>=Math.max(5,s*.07))return null;
      blocked.push(i);mask[i]=0;
    }
    const alt=path(mask,w,r.cells[0],r.cells.at(-1));
    return {pos,span:blocked.length,steps:r.steps,alternate:alt?.steps??null,blocked};
  }
  function landRoutes(b,v,common){
    const {w}=b,{centers,pairs}=common;
    const links=pairs.map(([a,d],j)=>{
      const x=centers[a].i,y=centers[d].i;
      const pre=path(v.before,w,x,y),route=path(v.walk,w,x,y);
      return {a,d,pre:pre?.steps??null,route,invalid:!v.walk[x]||!v.walk[y],
        ...(common.comparable?{comparable:common.comparable[j]}:{})};
    });
    const connected=links.filter(l=>l.route),lost=links.filter(l=>l.pre!=null&&!l.route&&!(common.comparable&&l.invalid)).length;
    let pass=null;
    for(const l of connected.filter(l=>l.comparable!==false).sort((a,b)=>b.route.steps-a.route.steps).slice(0,3)){
      const test=closePass(v,b,l.route);
      if(test&&(!pass||test.alternate===null||test.alternate/test.steps>pass.alternate/pass.steps)){
        pass={...test,a:l.a,d:l.d};if(test.alternate===null)break;
      }
    }
    return {centers,links,pass,lost,connected:connected.length,...(common.comparable?{
      invalid:links.filter(l=>l.invalid).length,comparable:common.comparable.filter(Boolean).length}:{})};
  }
  function seaCheck(c,b,v){
    const g=MapLab.coast.gate(c,b);
    if(!g.inner)return null;
    const [,,inside,outside]=v.points;
    const mask=v.land.map(t=>1-t),{w,h}=b;
    const mouth=mask[inside]&&mask[outside]&&!!path(mask,w,inside,outside)&&!!path(mask,w,outside,0);
    // Exclude rivers from the outlet test. Close the waist only, not the entire map.
    for(let u=-Math.floor(g.length*.32);u<=Math.floor(g.length*.32);u++)mask[g.at(u,0)]=0;
    const closed=groups(mask,w,h),id=closed.labels[inside];
    const enclosed=!!id&&id!==closed.labels[0]&&id!==closed.labels[outside];
    const area=enclosed?closed.sizes[id]:0;
    const minimum=Math.ceil(.12*g.length*g.span);
    return {mouth,enclosed,area,minimum,valid:!!(mouth&&area>=minimum)};
  }
  // Trace drainage while priority-flood arrays are still available. Only keep summaries.
  function drainage(b,v,flow,wet,model){
    const {w,h}=b,{down,sequence,filled}=flow,chain=new Uint32Array(w*h);
    let longest=0,river=0,breaks=0;
    for(const i of sequence)if(wet[i]===1&&!flow.omitted?.[i]&&(!b.modern||flow.q[i]>=v.threshold)){
      const j=down[i];
      chain[i]=1+(j>=0?chain[j]:0);
      longest=Math.max(longest,chain[i]);river++;
      if(j>=0&&(!wet[j]||filled[i]<filled[j]))breaks++;
    }
    const basins=model.basins.map(({i,x,y,radius,region})=>{
      let low=i,soil=0,samples=0,rim=0;
      const r=Math.floor(radius);
      for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
        if(dx*dx+dy*dy>r*r)continue;
        const t=i+dx+dy*w;samples++;
        if(b.atlas&&(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h))continue;
        if(!v.walk[t]||v.types[t]===6)continue;
        soil++;if(!v.walk[low]||v.z[t]<v.z[low])low=t;
      }
      for(let a=0;a<12;a++){
        let raised=false;
        for(let d=r;d<=2.4*r;d++){
          const X=Math.round(x+d*Math.cos(a*Math.PI/6)),Y=Math.round(y+d*Math.sin(a*Math.PI/6));
          if(X<0||Y<0||X>=w||Y>=h)break;
          const j=Y*w+X;
          if(!v.land[j])break;
          if(v.z[j]>v.z[low]+1250){raised=true;break;}
        }
        if(raised)rim++;
      }
      let end=low,steps=0,expected=0,visible=0;
      while(down[end]>=0&&steps<w*h){
        end=down[end];steps++;
        if(b.modern&&flow.q[end]>=v.threshold){
          expected++;
          if(wet[end]&&!flow.omitted?.[end])visible++;
        }
      }
      const valid=soil>=samples*.4&&rim>=6&&steps>=r&&down[end]===-1;
      return {low,region,soil,rim,end,steps,valid,...(b.modern?{expected,visible}:{})};
    });
    return {longest,river,breaks,basins};
  }
  function analyse(c,b,list,seaOverride){
    const stats=list.map(v=>plains(b,v)),common=probes(b,list[0],stats[0]);
    const stable=b.stages?.regions>=3;
    if(stable)MapLab.probes.stabilize(b,list,common);
    for(const [index,v] of list.entries()){
      const p=stats[index],network=landRoutes(b,v,common);
      // 外部海岸沒有隨機構圖的預設隘口，可傳入從實際地格辨識的內海。
      const sea=seaOverride!==undefined?seaOverride:b.atlas?v.t.inland:seaCheck(c,b,v);
      const {t,drain}=v,{pass}=network;
      const links=stable?network.links.filter(l=>l.comparable):network.links;
      const connected=links.filter(l=>l.route).length;
      const basin=drain.basins.some(x=>x.valid&&x.region===c.focus-1);
      const outlet=drain.basins.find(x=>x.region===c.focus-1);
      // A long river on another landmass cannot replace a suppressed basin outlet.
      const channel=outlet?.expected?outlet.visible/outlet.expected:1;
      if(!b.atlas&&c.style.sea&&!sea?.valid)v.reasons.push('指定內海未通外海或未形成可辨識的內海');
      if(c.style.plain&&(p.share<.25||p.total<b.w*b.h*.07))v.reasons.push('最大腹地未達土壤的 25% 或全圖土壤不足 7%');
      if(c.style.basin&&!basin)v.reasons.push('指定區域缺少具備腹地、環山與排水出口的盆地');
      const roads=links.length?connected/links.length:stable&&network.links.length?t.reach||0:0,harbor=t.port.coverage||0;
      const roadValue=r=>r?.steps!=null?.55+.45/r.stretch:0;
      const baseLand=.28*(t.reach||0)+.47*mean(links.map(l=>roadValue(l.route)),t.reach||0);
      const land=stable&&t.road.invalid?baseLand/.75:baseLand+.25*roadValue(t.road);
      const baseWater=.38*(t.open||0)+.31*clamp(harbor*1.8);
      const skipShip=stable&&(t.ship.invalid||t.ship.unavailable||t.ship.local);
      const water=skipShip?(t.open==null?null:baseWater/.69):baseWater+.31*roadValue(t.ship);
      const access=pass?pass.alternate===null?.62:clamp((pass.alternate/pass.steps-1)*2.5):0;
      const lost=stable?links.filter(l=>l.pre!=null&&!l.route).length:network.lost;
      const strategic=links.length?.48*roads+.34*access+.18*(1-lost/links.length):null;
      const continuity=1-clamp((drain.breaks+v.suppressed)/Math.max(1,drain.river+v.suppressed));
      const integrity=.55*continuity+.30*(1-clamp(12*v.edits/v.land.length))+.15*(1-clamp((t.shards??t.islands)*.013));
      let nature=v.form ? .48*integrity+.52*v.form.quality : integrity;
      const matches=[
        .52*clamp(p.share*1.75)+.28*p.wide+.20*roads,
        .44*clamp(p.medium/4)+.30*clamp(harbor*1.55)+.26*roads,
        .30*+basin+.25*clamp(p.share*2)+.25*channel*clamp(drain.longest/(b.s*.35))+.2*roads,
        .36*+(sea?.enclosed||0)+.32*+(sea?.mouth||0)+.2*clamp(harbor*1.65)+.12*roads,
        .6*continuity+.4*+(v.id==='natural')
      ];
      if(b.atlas){
        matches[1]=clamp(matches[1]*.72+.28*clamp(t.capes/3)-(c.bay==='none'&&t.neck?.18:0));
        matches[3]=.72*matches[3]+.14*(sea?.coastalReach||0)+.14*clamp((sea?.exits[0].width||0)/c.channel);
        if(b.stages.scoring>=4){
          // Small chains and empty coasts are both legitimate. A planned
          // large island is measured individually, never by island count.
          const intact=mean(t.big.map(p=>p.intact&&p.sea ? .65+.35*Number(p.range):0),1);
          const usable=mean(t.big.map(p=>p.intact&&p.sea?
            .67*clamp(p.patch/(p.area*.4))+.33*Number(p.port):0),1);
          if(t.big.length){
            nature=.9*nature+.1*intact;
            if(c.islandPlain)for(let k=0;k<4;k++)matches[k]=.91*matches[k]+.09*usable;
          }
          // Use all independent mouths. Crowding the second passage must
          // remain visible even when the first one is very wide.
          if(sea){
            const passage=mean(sea.exits.map(e=>e.valid?clamp(e.width/c.channel):0),0);
            matches[3]=.86*matches[3]+.14*passage;
          }
          matches[4]=.82*matches[4]+.18*v.form.quality;
        }
        if(index){
          const raw=list[0];
          v.identical=!v.edits&&v.data.ice.size===raw.data.ice.size&&v.data.tiles.every((id,i)=>
            v.data.map[id]===raw.data.map[raw.data.tiles[i]]&&v.data.ice.has(i)===raw.data.ice.has(i));
        }
      }
      const style=MapLab.styles.factors(c.style).reduce((s,x,i)=>s+x*matches[i],0);
      const fit=.6*style+.4*matches[MapLab.styles.lead(c.style)];
      const scores=[fit,land,water,strategic,nature].map(x=>x==null?null:Math.round(100*clamp(x)));
      v.analysis={network,sea,basin,plain:p,scores};
    }
  }
  function rank(c,list){
    const weights=MapLab.styles.priorities(c.style).slice();
    if(c.mode==='land')weights[1]*=3;
    if(c.mode==='water')weights[2]*=3;
    const ranked=list.map(v=>{
      const {scores}=v.analysis;
      const total=weights.reduce((s,x,i)=>s+(scores[i]==null?0:x),0);
      const avg=total?weights.reduce((s,x,i)=>s+x*(scores[i]||0),0)/total:null;
      const cost=Math.abs(v.t.counts[1]-c.count)*5+Math.abs(v.ratio*100-c.land)*.45;
      return {...v,score:avg==null?null:Math.round(Math.max(0,avg-cost)*10)/10,penalty:cost};
    });
    const eligible=ranked.filter(v=>!v.reasons.length&&(!v.identical||ranked[0].reasons.length));
    const fixed=c.mode==='natural'&&eligible.find(v=>v.id==='natural');
    const pick=fixed||eligible.slice().sort((a,b)=>(b.score??-1)-(a.score??-1))[0]||
      ranked.find(v=>v.id===({land:'bridge',water:'channel',split:'channel'}[c.lock]||'natural'));
    return {list:ranked,pick};
  }
  return {drainage,plains,analyse,rank,closePass};
})();
