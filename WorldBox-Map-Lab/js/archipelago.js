'use strict';
// Pick a few separated coastal neighbourhoods. A submerged continuation of
// a headland may emerge several times, with changing strike, width and spacing.
MapLab.archipelago=(()=>{
  const {seed,random,noise,clamp,coastDistance,groups}=MapLab.core;
  function place(c,b,land,shelfSeed=0){
    const {w,h,s,budget,fixed,gate}=b,n=w*h,level=c.islands/100;
    const key=seed({...c,shelfSeed},'shelf')+seed(c,'coast'),rand=random(key);
    const label=groups(land,w,h),large=label.sizes.map(x=>x>=.1*label.total);
    const offshore=coastDistance(land.map(x=>1-x),w,h);
    const inland=coastDistance(land,w,h);
    const sites=[],chosen=[],art=new Uint8Array(n),keep=new Uint8Array(n);
    b.islet=art;
    function avoid(i,radius){
      const x=i%w,y=Math.floor(i/w);
      for(let v=Math.max(0,y-radius);v<=Math.min(h-1,y+radius);v++)
        for(let u=Math.max(0,x-radius);u<=Math.min(w-1,x+radius);u++)keep[v*w+u]=1;
    }
    if(gate.inner){
      for(const f of b.basinSea.gates)for(let z=0;z<=f.end;z++)avoid(f.line(z),Math.ceil(Math.max(f.W,c.channel)*.5)+2);
    }else for(const i of gate.points)avoid(i,4);
    const inner=b.basinSea?.mask;
    const step=Math.max(1,Math.floor(s/172)),R=Math.max(4,.022*s);
    // Opposite a large mass the distance gradient indicates a cape's direction.
    for(let y=2;y<h-2&&level;y+=step)for(let x=2;x<w-2;x+=step){
      const i=y*w+x,d=offshore[i],small=!!inner?.[i];
      if(keep[i]||d<R*1.48||d>R*(small?4.2:7)||rand()>.19||(!small&&fixed[i]))continue;
      let ax=0,ay=0,hits=0;
      for(let q=0;q<16;q++){
        const a=q*Math.PI/8,dx=Math.cos(a),dy=Math.sin(a);
        const X=Math.round(x+dx*d*1.55),Y=Math.round(y+dy*d*1.55);
        if(X<0||X>=w||Y<0||Y>=h)continue;
        const j=Y*w+X;
        if(large[label.labels[j]]){hits++;ax-=dx;ay-=dy;}
      }
      if(!hits||hits>10)continue;
      const cape=hits<5&&Math.hypot(ax,ay)>1;
      const shelf=noise(key+1,x*8/s,y*8/s);
      const weight=rand()+.18*cape+.27*shelf-.15*Math.abs(d/R-2.8)+.3*small;
      sites.push({x,y,angle:Math.atan2(ay,ax),small,cape,weight,d});
    }
    if(level)for(const f of b.big||[]){
      // The main island's end can break into successively smaller companions.
      for(const sign of [-1,1]){
        if(rand()>level*.8)continue;
        const length=f.major*1.2+R*1.9;
        const x=Math.round(f.x+sign*length*f.co),y=Math.round(f.y+sign*length*f.si);
        const i=y*w+x;
        if(x<3||x>=w-3||y<3||y>=h-3||offshore[i]<R*1.4||keep[i]||fixed[i])continue;
        sites.push({x,y,angle:f.angle+(sign<0?Math.PI:0),small:false,cape:true,weight:1.48+rand()*.2,d:offshore[i]});
      }
    }
    sites.sort((a,b)=>b.weight-a.weight);
    const profile=random(seed(c,'shelf-size')),size=.53+.6*profile(),abundance=.36+.95*profile();
    const target=Math.round(level*(2.3+rand()*3.7)*Math.sqrt(n)/s*(.58+.52*b.plans[0].coast)*abundance);
    const allowance=Math.floor(budget*level*.036*clamp((99-c.land)/30)*Math.min(1,abundance));
    let area=0;
    for(const site of sites){
      if(chosen.length>=target||area>=allowance)break;
      if(chosen.some(o=>Math.hypot(o.x-site.x,o.y-site.y)<s*(site.small?.16:.26)))continue;
      let {x,y,angle,small,cape,d}=site;
      if(small&&chosen.filter(a=>a.small).length>=Math.ceil(target*.4))continue;
      if(!cape&&rand()<.64)angle+=(rand()<.5?-1:1)*1.42;
      let radius=Math.min(d*.52,R*size*(.65+.92*rand())*(small?.76:1),Math.sqrt(allowance-area)*.47);
      if(b.stages.islands>=2){
        // Follow small gaps in a rocky shelf while leaving open coasts quiet.
        const strike=site.angle+.48*noise(key+53,x*5/s,y*5/s);
        if(cape)angle=strike;
        radius*=.93+.12*clamp(noise(key+14,x*6/s,y*6/s)+.5);
      }
      const arc=(rand()-.5)*.95,members=1+Math.floor((.5+level)*(rand()*3.7));
      let added=false;
      for(let l=0;l<members&&radius>=1.2;l++){
        const a=angle+(rand()-.5)*.95,co=Math.cos(a),si=Math.sin(a),aspect=1.13+.78*rand();
        const extent=Math.ceil(radius*aspect*1.4),local=[];
        let blocked=false;
        for(let v=Math.floor(y)-extent;v<=y+extent;v++)for(let u=Math.floor(x)-extent;u<=x+extent;u++){
          const dx=(u-x)/radius,dy=(v-y)/radius;
          const along=dx*co+dy*si,across=dy*co-dx*si;
          const value=Math.hypot(along/aspect,across+.17*Math.sin(along*3))+
            .23*noise(key+2,dx*1.9+u/s,dy*1.9+v/s)+.1*noise(key+3,u*56/s,v*56/s);
          if(value>1)continue;
          const i=v*w+u;
          if(u<2||u>=w-2||v<2||v>=h-2||keep[i]||offshore[i]<2.8||b.excluded[i]===2||
             fixed[i]===2&&!inner?.[i]){blocked=true;continue;}
          local.push(i);
        }
        if(!blocked&&local.length>=4&&area+local.length<=allowance){
          added=true;area+=local.length;
          for(const i of local){land[i]=1;art[i]=1;avoid(i,2);}
        }
        const reach=radius*(2.9+rand()*1.76);
        x+=Math.cos(angle)*reach;y+=Math.sin(angle)*reach;angle+=arc;
        radius*=.39+.47*rand();
      }
      if(added)chosen.push(site);
    }
    b.clusters=chosen;b.added=area;
    if(shelfSeed)return;
    // Debit new islands against broad, unprotected shores. Leave narrow
    // isthmuses, the crop, gates and river-independent parts of the base intact.
    const debt=label.total+area-budget;
    if(debt<=0)return;
    const candidates=[];
    const test=Math.max(3,Math.round(.029*s));
    for(let i=w+1;i<n-w-1;i++){
      if(inland[i]!==1||fixed[i]||keep[i]||!large[label.labels[i]])continue;
      const x=i%w,y=Math.floor(i/w);
      if(x<test||y<test||x>=w-test||y>=h-test)continue;
      if(Math.max(inland[i-test],inland[i+test],inland[i-w*test],inland[i+w*test])<test*.93)continue;
      candidates.push({i,weight:noise(key+7,x*11/s,y*11/s)});
    }
    candidates.sort((a,b)=>b.weight-a.weight);
    for(const {i} of candidates.slice(0,debt)){
      if(land[i-1]&&land[i+1]||land[i-w]&&land[i+w])continue;
      land[i]=0;
    }
  }
  return {place};
})();
