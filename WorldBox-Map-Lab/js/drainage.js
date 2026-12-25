'use strict';
MapLab.drainage=(()=>{
  const {clamp,noise,seed}=MapLab.core;
  // The terrain tops out at 16640. Reserve a separate flood level for the
  // dry divide. It never becomes a mountain or consumes the lake budget.
  const divide=65535;
  function pinched(i,j,w,barrier){
    const dx=j%w-i%w;
    return barrier[i]!==1&&barrier[j]!==1&&barrier[i+dx]===1&&barrier[j-dx]===1;
  }
  // Reuse the spill levels, but solve flat routing from ALL lower exits at once.
  // Each move on a plateau has a positive cost; the popped order is downstream first.
  function resolve(b,land,z,rain,runoff,flow,resistance,barrier){
    const {w}=b,{sequence:order,filled,down,q}=flow,n=land.length;
    const dist=new Float64Array(n).fill(Infinity),heap=new Int32Array(n),pos=new Int32Array(n).fill(-1);
    const dirs=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
    // Only consult settled downstream cells. A bend must still descend
    // or follow a positive-cost path to the outlet on the same flat.
    const runs=b.stages?.drainage>=4?new Uint16Array(n):null;
    const scale=Math.max(3.6,Math.sqrt(b.s)*.31);
    function turn(i,j){
      const k=down[j];
      if(k<0)return 1;
      if(j-i===k-j){
        const length=runs[j]/scale;
        return 1+Math.min(1.05,.18*length**3);
      }
      const x=j%w-i%w,y=k%w-j%w;
      const dot=x*y+((j-i-x)/w)*((k-j-y)/w);
      return dot<=0?1.64:1;
    }
    function record(i){
      const j=down[i];
      runs[i]=j<0?0:down[j]>=0&&j-i===down[j]-j?runs[j]+1:1;
    }
    let tail=0;
    function push(i){
      let p=pos[i]<0?tail++:pos[i];
      while(p){
        const up=(p-1)>>1,j=heap[up];
        if(dist[j]<=dist[i])break;
        heap[p]=j;pos[j]=p;p=up;
      }
      heap[p]=i;pos[i]=p;
    }
    function pop(){
      const i=heap[0],last=heap[--tail];
      let p=0;
      while(2*p+1<tail){
        let a=2*p+1;
        if(a+1<tail&&dist[heap[a+1]]<dist[heap[a]])a++;
        if(dist[last]<=dist[heap[a]])break;
        heap[p]=heap[a];pos[heap[p]]=p;p=a;
      }
      if(tail){heap[p]=last;pos[last]=p;}
      pos[i]=-2;
      return i;
    }
    for(let start=0;start<order.length;){
      const level=filled[order[start]];
      let end=start;
      do{end++;}while(end<order.length&&filled[order[end]]===level);
      // Set steepest descent first. Resistance has little influence on steep slopes.
      for(let t=start;t<end;t++){
        const i=order[t];q[i]=rain[i]*runoff[i];
        let best=0,parent=-2,same=false;
        if(down[i]===-1)parent=-1;
        for(let a=0;a<8;a++){
          const j=i+dirs[a];
          if(!land[j]||Math.abs(i%w-j%w)>1)continue;
          if(barrier&&a>=4&&pinched(i,j,w,barrier))continue;
          const dh=level-filled[j];
          if(!dh){same=true;continue;}
          if(parent===-1||dh<0)continue;
          const slope=dh*(a<4?1:Math.SQRT1_2);
          const bend=runs?1+(turn(i,j)-1)*150/(150+slope):1;
          const value=slope/((.83+resistance[j]*119/(148+slope))*bend);
          if(value>best){best=value;parent=j;}
        }
        down[i]=parent;
        if(parent!==-2){
          if(runs)record(i);
          dist[i]=0;
          if(same)push(i);
        }
      }
      // Every non-flat and outlet goes first. Unresolved cells follow in cost order.
      let out=start;
      for(let t=start;t<end;t++){
        const i=order[t];
        if(down[i]!==-2)order[out++]=i;
      }
      while(tail){
        const i=pop();
        if(dist[i]>0){
          order[out++]=i;
          if(runs)record(i);
        }
        for(let d=0;d<8;d++){
          const j=i+dirs[d];
          if(!land[j]||filled[j]!==level||pos[j]===-2||dist[j]===0||Math.abs(i%w-j%w)>1)continue;
          if(barrier&&d>=4&&pinched(i,j,w,barrier))continue;
          const valley=clamp(1+.00072*(z[j]-level),.52,1);
          const cost=.075+.46*(resistance[i]+resistance[j])*valley;
          const next=dist[i]+(d<4?1:1.33)*cost*(runs?turn(j,i):1);
          if(next<dist[j]){down[j]=i;dist[j]=next;push(j);}
        }
      }
      if(out!==end)throw Error('水流平坦區找不到出口。');
      start=end;
    }
    MapLab.hydro.accumulate(order,down,q);
    return flow;
  }

  // A slope truncated at the map edge may force every downstream step
  // onto the last row. Give runoff room to incise the lower part of the
  // adjacent bank. The erosion budget cannot tunnel through a high divide.
  function bank(b,v,z,flow,cut,size,key){
    const {w,h,s}=b,{down,q,filled}=flow;
    const radius=Math.max(3,s*.016);
    function erode(i,step,t){
      const j=down[i];
      if(j<0||Math.abs(i-j)!==(Math.abs(step)===1?w:1)||q[i]<24*size||
        v.protect[i]===1||filled[i]-z[i]>440)return;
      const power=clamp(Math.log2(q[i]/(24*size))/3);
      const reach=radius*clamp(.42+.65*noise(key+27,t/(radius*2.7),step),.09,1);
      for(let d=1;d<=radius+1;d++){
        const a=i+step*d;
        if(!v.land[a]||v.protect[a]||z[a]-z[i]>670*power)break;
        const depth=power*(320-240*((d-reach)/radius)**2);
        if(depth>0)cut[a]=Math.max(cut[a],Math.min(power*680/d**.48,z[a]-z[i]+depth));
      }
    }
    for(let x=0;x<w;x++){erode(x,w,x);erode(x+w*(h-1),-w,x);}
    for(let y=0;y<h;y++){erode(y*w,1,y);erode(y*w+w-1,-1,y);}
  }
  function route(c,b,v,z,rain,runoff){
    const {w,h,s}=b,{land,protect}=v,k=seed(c,'ridge')+3737;
    const resistance=new Float32Array(z.length),scale=Math.max(3.2,s*.022);
    for(let i=0;i<z.length;i++)if(land[i]){
      const x=i%w/scale,y=Math.floor(i/w)/scale;
      const a=x+.47*noise(k+1,x*.71,y*.71),d=y+.47*noise(k+2,x*.86,y*.86);
      let substrate=1.37*noise(k,a,d)+.74*noise(k+3,x*2.14,y*2.14);
      if(b.atlas){
        // Broad bends in lowlands. Only change the cost on the filled
        // surface, never reverse a downhill gradient.
        const low=clamp((4500-z[i])/3000);
        const swale=noise(k+7,a*.46+.62*noise(k+8,d*.39,a*.52),d*.46+.53*noise(k+9,a*.43,d*.5));
        substrate=substrate*(1-.25*low)+1.6*low*swale;
        // A clipped valley has fewer possible neighbours at the frame.
        // Discourage runs along the frame, while still allowing true shore outlets.
        const dx=i%w,dy=Math.floor(i/w),edge=Math.min(dx,dy,w-1-dx,h-1-dy);
        substrate+=2.8*clamp(1-edge/Math.max(3,.022*s))**2;
      }
      resistance[i]=Math.exp(substrate);
    }
    const barrier=b.stages?.drainage>=3&&v.id==='bridge'?protect:null;
    const survey=()=>{
      // Fill from real shores first. A catchment may only overtop the dry
      // divide if it has no other outlet. Road rainfall still reaches a bank.
      const bed=barrier?z.slice():z;
      if(barrier)for(let i=0;i<bed.length;i++)if(barrier[i]===1)bed[i]=divide;
      const flow=MapLab.hydro.drain(land,w,h,bed,rain,runoff,b.atlas);
      return resolve(b,land,bed,rain,runoff,flow,resistance,barrier);
    };
    // Incision is part of the terrain. River display density/width never change its input.
    const {sequence,q,down,filled}=survey(),cut=new Float32Array(z.length);
    const size=Math.max(.5,(s/256)**1.18),terrain=b.stages?.drainage>=4;
    if(terrain)bank(b,v,z,{down,q,filled},cut,size,k);
    for(const i of sequence){
      const j=down[i];
      if(j<0||q[i]<6*size||protect[i]===1||filled[i]-z[i]>440)continue;
      const run=clamp(Math.log2(q[i]/(6*size))/7),slope=clamp((z[i]-z[j])/700);
      const steep=clamp((z[i]-3500)/3800);
      const depth=run*(132+410*slope+114*steep)*(terrain?1+.43*steep:1);
      const spread=terrain?1+.82*run*(1-slope)*(1-steep):1;
      const r=Math.min(terrain?8:5,Math.max(1,Math.round((.75+run)*s/230*spread)));
      for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
        const a=i+dy*w+dx;
        if(!land[a]||protect[a]===1||Math.abs(a%w-i%w)>r)continue;
        const fall=clamp(1-(dx*dx+dy*dy)/((r+.34)**2));
        cut[a]=Math.max(cut[a],depth*fall*fall);
      }
    }
    for(const i of sequence)z[i]=Math.max(20,Math.round(z[i]-cut[i]));
    // Reroute on the finished surface. Do not feed the new route back into
    // the incision pass, which would alter elevations and mountain passes.
    if(c.adjust?.riverSeed){
      const river=seed({...c,riverSeed:c.adjust.riverSeed},'river');
      for(const i of sequence)
        resistance[i]*=Math.exp(2.1*noise(river,i%w/scale,Math.floor(i/w)/scale));
    }
    return survey();
  }
  // Flood levels are for routing. In an enclosed basin only the deepest
  // fraction has standing water. Flow and all tributary discharges are kept.
  function lakeDepth(b,z,{filled,sequence},riverSeed){
    // Vary the minimum standing depth within closed basins. The existing
    // lake area cap and the downhill spill levels remain in force.
    const minimum=riverSeed?440+Math.round(MapLab.core.random(riverSeed)()*340):440;
    const histogram=new Uint32Array(65536);
    const cap=Math.round(sequence.length*(.018-.011*clamp((b.landGoal-62)/30)));
    for(const i of sequence)if(filled[i]!==divide&&filled[i]-z[i]>minimum)histogram[filled[i]-z[i]]++;
    let sum=0;
    for(let d=histogram.length-1;d>minimum;d--){
      sum+=histogram[d];if(sum>cap)return d;
    }
    return minimum;
  }
  // In very dry *map budgets*, estimate how many tiles the default pen
  // would paint, including elbows. Calibrate source density independently
  // of the requested pen width and density. Never thin a downstream reach.
  function riverScale(b,z,flow,depth){
    if(b.landGoal<=72)return 1;
    const {q,sequence,down,filled}=flow;
    const standard=210*(b.s/320)**1.2,weights=new Float64Array(128);
    let lakes=0;
    for(const i of sequence){
      if(filled[i]===divide)continue;
      if(filled[i]-z[i]>depth){lakes++;continue;}
      if(q[i]<standard)continue;
      const step=Math.abs(i-down[i]);
      weights[Math.min(127,Math.floor(8*Math.log2(q[i]/standard)))]+=step>1&&step!==b.w?1.8:1;
    }
    const target=Math.max(.014*sequence.length,sequence.length-lakes-b.w*b.h*b.landGoal/100);
    let scale=1;
    for(let slot=0;slot<=34;slot++){
      let total=0;
      for(let j=slot;j<weights.length;j++)total+=weights[j]*(j-slot>=13?1.72:1);
      scale=2**(slot/8);
      if(total<=target)break;
    }
    return 1+(scale-1)*clamp((b.landGoal-72)/16);
  }
  return {route,lakeDepth,riverScale,divide};
})();
