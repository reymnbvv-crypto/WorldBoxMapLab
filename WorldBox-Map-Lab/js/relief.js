'use strict';
MapLab.relief=(()=>{
  const {seed,random,noise,clamp,coastDistance}=MapLab.core;
  function model(c,b){
    if(b.modern)return MapLab.ridges.model(c,b);
    const {w,h,s,regions}=b,k=seed(c,'ridge'),rand=random(k);
    const ridge=new Float32Array(w*h),floor=new Float32Array(w*h),passes=[];
    // Rasterise the distance to a chain of short, tapered ridge segments.
    function stroke([ax,ay],[bx,by],radius,height){
      const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy||1;
      const left=Math.max(0,Math.floor(Math.min(ax,bx)-radius)),right=Math.min(w-1,Math.ceil(Math.max(ax,bx)+radius));
      const bot=Math.max(0,Math.floor(Math.min(ay,by)-radius)),top=Math.min(h-1,Math.ceil(Math.max(ay,by)+radius));
      for(let y=bot;y<=top;y++)for(let x=left;x<=right;x++){
        const t=clamp(((x-ax)*dx+(y-ay)*dy)/l);
        const r=Math.hypot(x-ax-dx*t,y-ay-dy*t)/radius;
        const i=y*w+x;
        ridge[i]=Math.max(ridge[i],height*Math.max(0,1-r)**1.35);
      }
    }
    for(const r of regions){
      const size=Math.min(r.a,r.b),vertical=r.b>r.a;
      const rad=Math.max(4,size*.17),pos=(u,v)=>[r.x+r.a*(vertical?v:u),r.y+r.b*(vertical?u:v)];
      const phase=rand()*6,sign=rand()>.5?1:-1,segments=26;
      const nodes=[];
      for(let j=0;j<=segments;j++){
        const t=j/segments,u=(t-.5)*1.46,v=sign*(.26+.15*Math.sin(phase+7*t)+.09*noise(k,t*11,r.x)+.07*(rand()-.5));
        const p=pos(u,v);nodes.push(p);
        if(!j)continue;
        const strength=(.84+.32*rand())*Math.min(1,j/4,(segments+1-j)/4);
        stroke(nodes[j-1],p,rad,strength);
        if(j%5===2){
          let a=p;
          const side=rand()<.6?1:-1;
          for(let z=1;z<=6;z++){
            const next=pos(u+z*.019+.04*rand(),v+z*.056*side*sign+.038*rand());
            stroke(a,next,rad*(1-z*.075),strength*(1-z*.105));a=next;
          }
        }
      }
      for(let j=1;j<=c.passes;j++){
        const p=nodes[Math.round(segments*j/(c.passes+1))];passes.push(p);
        // Lower the whole saddle and its approaches, not just the summit pixel.
        for(let y=Math.max(0,Math.floor(p[1]-rad));y<Math.min(h,p[1]+rad);y++)
          for(let x=Math.max(0,Math.floor(p[0]-rad));x<Math.min(w,p[0]+rad);x++){
            ridge[y*w+x]*=clamp(.06+1.45*(Math.hypot(x-p[0],y-p[1])/rad)**2);
          }
      }
      const [ax,ay]=pos(rand()*.54-.27,-sign*.31);
      for(let y=Math.max(0,Math.floor(ay-size*.42));y<Math.min(h,ay+size*.42);y++)
        for(let x=Math.max(0,Math.floor(ax-size*.42));x<Math.min(w,ax+size*.42);x++){
          floor[y*w+x]-=.13*clamp(1-(Math.hypot(x-ax,y-ay)/(size*.42))**2)**2;
        }
    }
    for(let i=0;i<w*h;i++){
      const x=i%w*9/s,y=Math.floor(i/w)*9/s;
      floor[i]+=.155+.105*noise(k+1,x,y)+.044*noise(k+2,x*3,y*3)+.021*noise(k+3,x*7,y*7)+.01*noise(k+5,x*14,y*14);
      ridge[i]*=c.relief/75*(1+.17*noise(k+4,x*6,y*6));
    }
    const result={ridge,floor,passes};
    return c.style?MapLab.styles.sculpt(c,b,result):result;
  }
  function heights(b,model,v){
    if(b.modern)return MapLab.ridges.heights(b,model,v);
    const {land,protect}=v,{w,h,s}=b,{ridge,floor}=model;
    const inland=coastDistance(land,w,h),z=new Uint16Array(land.length);
    const approach=v.id==='bridge'?coastDistance(protect.map(a=>+(a!==1)),w,h):null;
    for(let i=0;i<land.length;i++)if(land[i]){
      const coast=clamp(inland[i]/(s*.045)),saddle=approach?clamp(.24+.76*(approach[i]/(s*.055))**1.4):1;
      const e=floor[i]*(.48+.52*coast)+.115*Math.sqrt(inland[i]/(.2*s))+ridge[i]*coast*saddle;
      z[i]=Math.round(10000*clamp(e*Math.min(1,inland[i]/3),.002,protect[i]===1?.54:1.6));
    }
    return {inland,z};
  }
  return {model,heights};
})();
