'use strict';
// Regional geometry shared by the land field, relief and catchment model.
// l follows the long axis downstream, t points towards the chosen flank.
MapLab.landforms=(()=>{
  const {random,seed,clamp,noise}=MapLab.core;
  function plan(c,p,r,j){
    const rng=random(seed(c,'landforms')+j*2411),signed=()=>2*rng()-1;
    const span=Math.sqrt(clamp(c.land/48,.25,1.35));
    const f=p.form={
      offset:.34*signed(),swing:.44*signed(),taper:.26*signed(),
      spacing:.69+.52*rng(),cluster:.19*signed(),slant:.61*signed(),
      tilt:.42*signed(),gap:.27+.46*rng(),fold:.29+.65*rng(),
      flank:signed()<0?1:-1,opening:.12+.81*rng(),sweep:.32*signed(),
      floodplain:.19+.25*rng(),fork:.18+.64*rng(),span,
      // A broad second lowland, an incised reach or a single open trough.
      pocket:rng()<.48&&r.b>35 ? .42+.29*rng():0,
      relief:clamp(.26+1.28*rng(),.28,1.23),lobes:[]
    };
    if(p.basin){
      p.valleyX=clamp(p.valleyX+.12*signed(),-.54,-.22)*Math.min(span,1);
      p.valleyY*=.76;
      p.valleySlope=f.sweep;
    }
    p.flatX+=.28*p.a*f.taper;
    p.flatY+=.61*p.a*f.offset;
    // Alternate overlapping centres. Even a pronounced secondary lobe
    // participates in the original regional land budget.
    if(p.e>0){
      const n=2+Math.floor(3*rng());
      for(let i=0;i<n;i++)f.lobes.push({
        l:span*((i+.24+.52*rng())/n-.5)*1.67,t:span*(.22+.39*rng())*f.flank*(i%2?1:-1),
        length:span*(.36+.33*rng()),width:span*(.38+.44*rng()),weight:.81+.31*rng()
      });
    }
  }
  function mass(p,l,t,base,warp){
    const f=p.form,x=clamp(l,-1,1),span=f.span;
    // Downstream fans can lie on either side of the plateau. The plain
    // axis and the highland valley are also used in the height field.
    const tilt=f.offset+f.tilt*x;
    const mid=p.a*(p.flatY+f.tilt*x)+p.d*(p.valleyY+f.sweep*(x-p.valleyX))
      +p.b*(f.cluster-.21+f.slant*x*.51)+p.e*tilt;
    const spread=.85+.1*p.a-.3*p.b+p.d*(.23*x+.12*f.opening)+p.a*f.taper*x;
    const u=l-(.14*p.d+f.swing*(.46*p.a+.59*p.b+.65*p.e))*span;
    const y=t-mid*span;
    const width=spread*(1+.12*Math.cos(4.2*x+p.phase));
    let body=1-Math.hypot(u/(.92+.17*p.b),y/width);
    if(p.e){
      let cluster=body-.13;
      for(const a of f.lobes){
        const d=Math.hypot((l-a.l)/a.length,(t-a.t)/a.width);
        cluster=Math.max(cluster,a.weight-.79*d);
      }
      body+=p.e*(cluster-body);
    }
    return base+(body-base)*(.62+.27*warp)*(1-p.m);
  }
  // Offset adjacent ridges at a saddle. Branches can rise on either side
  // of it, while individual peaks and foothills keep separate widths.
  function spine(p,t,u,across){
    const f=p.form,g=Math.tanh((t-f.gap)*11);
    return across+f.swing*(.37+p.e*.61)+u*f.tilt*(.4+p.e)+g*f.flank*.13*f.fold
      +p.a*(.07+p.flatY*.6)+p.b*(f.slant*u*.31-.21);
  }
  function plain(p,l,t,base){
    const f=p.form,x=l-p.flatX;
    const trough=p.flatY+x*f.tilt+.09*Math.sin(x*5+p.phase);
    const side=Math.abs(t-trough);
    const fan=clamp(1.22-Math.hypot(x*1.08,side/(f.floodplain+.22+.12*clamp(x))));
    const join=clamp(1.07-Math.hypot((x+.28)*1.9,(t-trough+.61*x*f.flank)/.32));
    return Math.max(base,p.a*clamp(p.plain+.18)*clamp(Math.max(fan,join*f.fork*1.45)));
  }
  // A laterally shifting valley narrows through the mountain front, then
  // opens out again downstream. The second pocket shares the same grade.
  function valley(p,l,reach,phase,key){
    const f=p.form;
    return p.valleyY+p.valleySlope*(l-p.valleyX)+
      (.052+.094*f.opening)*Math.sin(reach*4.8+phase)*clamp(reach*4)+
      .046*Math.sin(reach*11+phase)+.058*noise(key+11,reach*8,6)+
      .014*noise(key+12,reach*27,0);
  }
  function widen(p,reach,side){
    const f=p.form;
    const gap=1-.48*clamp(1-Math.abs(reach-.37)/.22);
    const radius=(.115+.157*f.opening)*gap+.12*clamp(reach-.72);
    const second=f.pocket?clamp(1.36-Math.hypot((reach-f.pocket-.22)/.21,side/.22)):0;
    return Math.max(second,clamp(1-Math.abs(side)/radius)*clamp(1+reach*6));
  }
  // Optional oblique arm opening into an existing bowl. Shore protection
  // and outlet tests still operate on the resulting connected component.
  function inlet(c,site,wide){
    const rand=random(seed(c,'sea-arm')),L=site.scale;
    const sign=rand()<.5?1:-1,side=rand()<.5?1:-1;
    const angle=side*(.6+.85*rand()),co=Math.cos(angle),si=Math.sin(angle);
    const length=L*(.42+.25*rand()),width=wide*(.42+.26*rand());
    if(L<20||rand()>.61)return null;
    return (u,v)=>{
      const x=(u*sign-.27)*L,y=v*wide;
      return Math.hypot((co*x+si*y)/length-.63,(co*y-si*x)/width);
    };
  }
  return {plan,mass,spine,plain,valley,widen,inlet};
})();
