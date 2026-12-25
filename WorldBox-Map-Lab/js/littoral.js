'use strict';
// Coastlines for 0.6.5. The rectangular layout provides anchors and area budgets only.
MapLab.littoral=(()=>{
  const {clamp,noise,seed,random,groups,coastDistance}=MapLab.core;
  const version='0.6.5';
  function base(c,regions,quantile){
    const w=c.width*64,h=c.height*64,n=w*h,s=Math.min(w,h),plans=MapLab.styles.regions(c,regions);
    const b={w,h,s,regions,plans,modern:true},g=MapLab.coast.gate(c,b);
    const k=seed(c,'layout'),rng=random(k+4821),warp=c.shape/100,arms=c.arms/100;
    const field=new Float32Array(n).fill(-3),rival=field.slice(),skeleton=field.slice(),owner=new Uint8Array(n);
    const branches=regions.map((r,j)=>{
      const p=plans[j],limbs=[];
      // A few asymmetric projecting headlands instead of a ring of identical bumps.
      for(let q=0;q<4+p.b*3+p.e*2;q++){
        const a=(q*2.4+rng()*1.2+p.phase),dx=Math.cos(a),dy=Math.sin(a);
        const reach=(.66+.47*rng())*(.85+.18*p.b);
        limbs.push([dx,dy,reach,.10+.17*rng(),.32*rng()-.16]);
      }
      return limbs;
    });
    for(let j=0;j<regions.length;j++){
      const r=regions[j],p=plans[j],L=Math.max(r.a,r.b),S=Math.min(r.a,r.b);
      const head=arms*p.coast,angle=r.angle*(.32+.6*S/L),ca=Math.cos(angle),sa=Math.sin(angle);
      const x0=Math.max(2,Math.floor(r.x-r.a*1.65)),x1=Math.min(w-2,Math.ceil(r.x+r.a*1.65));
      const y0=Math.max(2,Math.floor(r.y-r.b*1.65)),y1=Math.min(h-2,Math.ceil(r.y+r.b*1.65));
      const tag=k+j*177;
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const i=y*w+x,X=x/S,Y=y/S;
        const u=(x-r.x)/r.a,v=(y-r.y)/r.b;
        const a=p.vertical?v:u,d=p.vertical?u:v;
        // Bow the long axis, displace it across scales, and taper the two flanks differently.
        const bend=warp*(.235*Math.sin(3.6*a+p.phase)+.08*Math.sin(6*a-p.phase));
        const t=a+warp*S/L*(.26*noise(tag,X*1.86,Y*1.86)+.098*noise(tag+1,X*4.7,Y*4.7));
        const z=d+bend+warp*(.3*noise(tag+2,X*1.92,Y*1.92)+.084*noise(tag+3,X*5,Y*5));
        const U=ca*t+sa*z*S/L,V=(ca*z-sa*t)/(1+.21*t*p.flip*warp+.084*Math.cos(t*6+p.phase));
        const body=1-Math.hypot(U/.99,V/(.745+.12*p.a-.09*p.b));
        skeleton[i]=Math.max(skeleton[i],body);
        let shape=body;
        for(const [dx,dy,reach,radius,lean] of branches[j]){
          const along=U*dx+V*dy,side=U*dy-V*dx;
          if(along<.18||along>reach+.18)continue;
          const width=radius*(1.42-.74*along/reach);
          const edge=.25*(1-Math.hypot(Math.max(0,along-reach+.17)/.18,
            (side-lean*Math.sin(5*along+p.phase))/width));
          shape=Math.max(shape,edge-(.94-head)*.48);
        }
        const bays=.23*noise(tag+4,2.6*X,2.6*Y)+.136*noise(tag+5,5.5*X,5.5*Y)+.062*noise(tag+6,12*X,12*Y);
        shape+=head*bays;
        if(p.b>.02)shape-=p.b*arms*.38*clamp((Math.abs(V)-.18)*2.4)*(.5+.5*Math.cos(14*U+3*V+p.phase))**3;
        if(g.inner&&j===c.focus-1){
          const envelope=Math.hypot(a/.78,(p.side*d-.29)/.54);
          shape=Math.max(shape,.96-.85*envelope+.07*noise(k+13,X*4,Y*4)+.036*noise(k+14,X*9,Y*9));
        }
        if(p.d>.30||(c.style.basin&&j===c.focus-1)){
          const pocket=Math.hypot((a*p.flip+.39)/.35,(d*p.side+.14)/.43);
          shape=Math.max(shape,.54-.46*pocket+.045*noise(k+15,X*6,Y*6));
        }
        if(shape>field[i]){rival[i]=field[i];field[i]=shape;owner[i]=j+1;}
        else if(shape>rival[i])rival[i]=shape;
      }
    }
    // A narrow water divide follows actual competing headlands. Keep detail noise
    // from reconnecting the two shores at a single pixel.
    const divide=new Uint8Array(n).fill(1),limit=new Float32Array(n);
    if(regions.length>1)for(let i=w;i<n-w;i++)if(owner[i]){
      if([i-1,i+1,i-w,i+w].some(j=>owner[j]&&owner[j]!==owner[i]))divide[i]=0;
    }
    const gap=coastDistance(divide,w,h);
    b.divide=divide;
    for(let i=0;i<n;i++){
      const x=i%w,y=Math.floor(i/w),X=x/s,Y=y/s;
      const edge=Math.min(x,y,w-1-x,h-1-y);
      // Where competing lobes meet, reserve a winding and locally widening sea.
      const sea=Math.min((field[i]-rival[i]-.095-.07*noise(k+71,X*8,Y*8))*1.54,
        (gap[i]/s-.012-.008*noise(k+74,X*17,Y*17))*18);
      const rim=(edge/s-.051-.032*warp*noise(k+72,X*7,Y*7)-.011*noise(k+73,X*21,Y*21))*6.6;
      limit[i]=edge<2||!divide[i]?-3:Math.min(sea,rim);
      field[i]=Math.min(field[i],limit[i]);
      skeleton[i]=Math.min(skeleton[i],limit[i]);
    }
    // Use the reference bank texture to budget the sea. Rerolling detail reuses this outline.
    const allowed=variant({...c,detail:55,coastSeed:0},b,new Uint8Array(n).fill(1),'natural').land;
    const budget=n*c.land/100*1.045;
    let extra=0;
    for(let pass=0;pass<3;pass++){
      const trial=quantile(field,budget+extra);
      extra=0;
      for(let i=0;i<n;i++)if(trial[i]&&!allowed[i])extra++;
    }
    b.skeleton=Uint8Array.from(quantile(skeleton,budget+extra));
    b.outline=Uint8Array.from(quantile(field,budget+extra));
    for(let i=0;i<n;i++)if(limit[i]===-3)b.skeleton[i]=b.outline[i]=0;
    return b;
  }

  function detail(c,b,uniform){
    const {outline,w,h,s}=b,mask=outline.slice();
    if(!c.detail)return mask;
    const inside=coastDistance(outline,w,h),outside=coastDistance(outline.map(t=>1-t),w,h);
    const k=seed(c,'coast'),amp=Math.max(3,s*.054)*c.detail/100;
    for(let i=0;i<mask.length;i++){
      const d=inside[i]-outside[i]+(outline[i]?-.5:.5);
      if(Math.abs(d)>amp*2.25)continue;
      const x=i%w,y=Math.floor(i/w);
      if(x<2||x>=w-2||y<2||y>=h-2||!b.divide[i])continue;
      const X=x*12/s,Y=y*12/s;
      const texture=uniform?1:clamp(.84+.57*noise(k+8,X*.54,Y*.54),.45,1.29);
      const a=X+.4*noise(k+9,X*2,Y*2),q=Y+.4*noise(k+10,X*2,Y*2);
      const perturb=.92*noise(k,a,q)+.46*noise(k+1,X*2.7,Y*2.7)+.26*noise(k+2,X*6,Y*6)
        +.17*noise(k+3,X*13,Y*13)+.17*noise(k+4,X*8.8,Y*8.8);
      mask[i]=+(d+amp*texture*perturb*(1-Math.abs(d)/(amp*2.25))>0);
    }
    const g=groups(mask,w,h);
    for(let i=0;i<mask.length;i++)if(mask[i]&&g.sizes[g.labels[i]]<Math.max(4,mask.length/56000))mask[i]=0;
    return mask;
  }

  // A swept square guarantees the requested clearance even while the centreline turns.
  function sweep(b,g,land,protect,axis,start,end,width,offset,fringe,kind){
    const lo=-Math.floor(width/2),hi=lo+width-1;
    const at=axis==='t'?(a,d)=>g.at(a,d):(a,d)=>g.at(d,a);
    const side=Math.floor((axis==='t'?g.span:g.length)-1.5);
    const across=at(0,1)-at(0,0),along=at(1,0)-at(0,0);
    const center=at(0,0);
    // Move the square inwards at world edges. Avoid wrapping across rows on small maps.
    function bound(d,step){
      const axis=Math.abs(step)===1,origin=axis?center%b.w:Math.floor(center/b.w),size=axis?b.w:b.h;
      const k=step>0?origin:size-1-origin;
      return clamp(d,-k-lo,size-1-k-hi);
    }
    let previous=0;
    for(let a=start;a<=end;a++){
      const mid=bound(Math.round(offset(a)),across),radius=fringe(a),base=bound(a,along);
      const left=Math.max(-side,mid+lo-Math.round(radius[0])),right=Math.min(side,mid+hi+Math.round(radius[1]));
      for(let d=left;d<=right;d++)land[at(a,d)]=+(kind===1);
      if(a===start)previous=mid;
      for(let u=lo;u<=hi;u++)for(let d=lo+Math.min(mid,previous);d<=hi+Math.max(mid,previous);d++){
        const i=at(base+u,d);land[i]=+(kind===1);protect[i]=kind;
      }
      previous=mid;
    }
  }
  function variant(c,b,shore,id,reference){
    const land=shore.slice(),protect=new Uint8Array(land.length),g=MapLab.coast.gate(c,b);
    const {at,A,B,span:S,length:L,inner,north,south}=g;
    const plan=b.plans[c.focus-1],k=seed(c,'layout')+923,phase=plan.phase;
    const shoreKey=seed(c,'coast')+842,detail=c.detail/100;
    const join=id==='bridge',cut=id==='channel';
    const open=inner&&!join&&(plan.main===3||c.style.sea);
    const bound=Math.floor(L-.99),end=Math.floor(S-1.25),depth=c.depth/100;
    const centre=z=>{
      const t=z/(z>0?north:-south);
      return S*Math.sin(Math.PI*clamp(t,-1,1))*(.11*Math.cos(phase+2*t)+.062*noise(k,t*4,2)
        +.055*Math.sin(7*t+phase)+.037*detail*noise(shoreKey,t*11,4));
    };
    if(inner){
      const rad=L*(.36+.15*plan.m+.064*depth),wide=S*(.222+.046*depth);
      const rand=random(k+7),side=rand()<.5?-1:1,tilt=(rand()-.5)*.46;
      const islands=[];
      if(c.arms&&wide>12)for(let i=0;i<Math.ceil(c.arms/24);i++){
        islands.push([side*(.24+.112*i),tilt-.14+.095*i+.10*rand(),wide*(.068+.137*rand())]);
      }
      for(let z=1;z<=end;z++)for(let t=-bound;t<=bound;t++){
        const x=t/rad,y=(z-north)/wide;
        if(Math.abs(x)>1.24||Math.abs(y)>1.6)continue;
        const u=x+.081*noise(k,x*4,y*2),v=y+tilt*x+.18*Math.sin(4.2*x+phase)+.092*noise(k+1,x*5,y*3);
        const f=.16*noise(k+3,x*3,y*2)+.098*noise(k+4,x*7,y*4)+.055*noise(k+5,x*16,y*8)
          +detail*(.095*noise(shoreKey+1,x*17,y*9)+.049*noise(shoreKey+2,x*34,y*18));
        if(Math.hypot(u,v)>1+f)continue;
        if(Math.abs(t)>c.channel&&islands.some(([a,d,r])=>Math.hypot((x-a)*rad,(y-d)*wide*1.36)<r*(1+.32*noise(k+8,x*22,y*12))))continue;
        land[at(t,z)]=0;
      }
    }
    if(c.bay!=='none'||cut||inner){
      // Opposed bays have separate banks. Their tips taper into the protected corridor.
      for(let z=-end;z<=(inner?north:end);z++){
        if(inner&&z>0&&!cut&&!open)continue;
        const side=z>0?north:-south,f=Math.abs(z)/side;
        const gap=join?Math.max((c.bridge+2)*.5,(1-depth)*S*.56):(cut||open?0:(1-depth)*S*.56);
        if(Math.abs(z)<=gap)continue;
        const u=(Math.abs(z)-gap)/side,spout=cut||open;
        const reach=spout?S*(.032+.18*u**1.3):S*.168*u**.75;
        const mid=centre(z)+S*.061*noise(k+11,z/S*5,7)*clamp(f);
        const bank=n=>Math.max(1,reach*(.91+.36*noise(k+n,z/S*6,3)+.21*noise(k+n+1,z/S*18,2))
          +S*.022*detail*noise(shoreKey+n,z/S*22,7));
        const l=Math.max(-bound,Math.round(mid-bank(15))),r=Math.min(bound,Math.round(mid+bank(17)));
        for(let t=l;t<=r;t++)land[at(t,z)]=0;
      }
    }
    if(cut||open){
      const expand=(z,n)=>Math.max(.2,S*((.014+.024*Math.abs(z/B))*(1+.62*noise(k+n,9*z/S,1))
        +.019*detail*noise(shoreKey+n,27*z/S,5)));
      const extend=cut&&!inner&&c.bay==='none';
      sweep(b,g,land,protect,'z',extend?-end:south,extend?end:north,cut?c.channel:Math.max(2,Math.round(.038*S)),
        centre,z=>[expand(z,20),expand(z,21)],2);
    }
    if(join){
      const curve=(t,bias)=>{
        const arc=Math.sin(Math.PI*t/A);
        return S*(.067*Math.sin(5*t/A+phase)+.043*noise(k+3,t*4/A,2)+bias*arc)*arc;
      };
      // Keep both abutments and the crossing fixed. Prefer a bend that avoids
      // severing an established catchment. Q is independent of river display options.
      let best=Infinity,shift=0;
      if(reference){
        const radius=Math.ceil(c.bridge/2),scale=150*(b.s/256)**1.2;
        for(const bias of [0,-.067,.067,-.135,.135]){
          let cost=A*Math.abs(bias);
          for(let t=-A;t<=A;t++){
            const offset=Math.round(curve(t,bias));
            for(let z=offset-radius;z<=offset+radius;z++){
              const i=at(t,z);
              if(!reference.land[i])cost+=.03;
              else if(reference.q[i]>scale)cost+=Math.log2(1+reference.q[i]/scale);
            }
          }
          if(cost<best){best=cost;shift=bias;}
        }
      }
      const route=t=>curve(t,shift);
      const bank=(t,d)=>S*(.022+.104*(t/A)**2)*(.91+.57*noise(k+d,t*7/A,3));
      sweep(b,g,land,protect,'t',-A,A,c.bridge,route,t=>[bank(t,25),bank(t,28)],1);
    }
    return {id,land,protect,points:g.points,vertical:g.vertical};
  }
  // Probe inland along the depth gradient. Cliffs narrow the shelf.
  function shelfWidth(b,offshore,z,i){
    const {w,h,s}=b,u=i%w,v=Math.floor(i/w),r=Math.ceil(offshore[i]+Math.max(3,s*.024));
    const dx=u>0&&u<w-1?offshore[i-1]-offshore[i+1]:0;
    const dy=v>0&&v<h-1?offshore[i-w]-offshore[i+w]:0;
    const len=Math.hypot(dx,dy)||1;
    const a=clamp(Math.round(u+r*dx/len),0,w-1)+w*clamp(Math.round(v+r*dy/len),0,h-1);
    return b.islet[a]?1.14:1.08-.57*clamp((z[a]-1100)/5100);
  }
  function shelfField(b,land,offshore,z){
    const {w,h,s}=b,r=Math.floor(s*.00375);
    if(!r)return null;
    // On a broad shelf a one-tile change of normal can switch between a
    // cliff and a valley. Average the *width* before quantizing water depth.
    const field=new Float32Array(land.length).fill(1),tmp=new Float32Array(land.length);
    for(let i=0;i<land.length;i++)if(!land[i]&&offshore[i]<=.1*s)field[i]=shelfWidth(b,offshore,z,i);
    function smooth(input,output,rows,n,step,stride){
      for(let y=0;y<rows;y++){
        const start=y*stride;
        let sum=0;
        for(let d=-r;d<=r;d++)sum+=input[start+Math.max(0,d)*step];
        for(let x=0;x<n;x++){
          output[start+x*step]=sum/(2*r+1);
          sum+=input[start+Math.min(n-1,x+r+1)*step]-input[start+Math.max(0,x-r)*step];
        }
      }
    }
    smooth(field,tmp,h,w,1,w);
    smooth(tmp,field,w,h,w,1);
    return field;
  }
  // The game sees discrete depth bands. Give each headland its own shelf width,
  // replacing the uniform diamond-shaped offshore buffer around small islands.
  function bands(c,b,land,inland,z){
    const {w,h,s}=b,k=seed(c,'coast')+818;
    const offshore=coastDistance(land.map(t=>1-t),w,h),types=new Uint8Array(land.length);
    const slopes=b.atlas?shelfField(b,land,offshore,z):null;
    for(let i=0;i<types.length;i++){
      if(offshore[i]>.093*s||inland[i]>Math.max(2,.014*s))continue;
      const x=i%w*11/s,y=Math.floor(i/w)*11/s;
      const bank=.6*noise(k,x,y)+.31*noise(k+1,x*2.4,y*2.4)+.12*noise(k+2,x*6,y*6);
      if(!land[i]){
        const d=offshore[i]/s;
        const spread=b.atlas?slopes?.[i]??shelfWidth(b,offshore,z,i):1;
        const shallow=.016*(1+.75*bank+.22*noise(k+3,x*3,y*3))*spread;
        const shelf=.044*(1+.71*bank+.24*noise(k+4,x*1.45,y*1.45))*spread;
        types[i]=d<=shallow?2:d<=Math.max(shallow+.004,shelf)?1:0;
      }else if(inland[i]<=Math.max(1,s*.0065)*(1+bank)&&z[i]<910+460*bank)types[i]=3;
    }
    return types;
  }
  return {version,base,detail,variant,bands};
})();
