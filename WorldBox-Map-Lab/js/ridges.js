'use strict';
MapLab.ridges=(()=>{
  const {clamp,noise,seed,random,coastDistance}=MapLab.core;
  // A wide asymmetric foot and a much narrower spine share a curved centreline.
  // Take maxima at junctions so a fork does not turn into a raised disk.
  function stroke(b,model,[x,y,a],[X,Y,d],radius,lean,apron){
    const {w,h}=b,{ridge,crest}=model,dx=X-x,dy=Y-y,len=dx*dx+dy*dy||1;
    const rim=radius*apron*(1+Math.abs(lean));
    const x0=Math.max(0,Math.floor(Math.min(x,X)-rim)),x1=Math.min(w-1,Math.ceil(Math.max(x,X)+rim));
    const y0=Math.max(0,Math.floor(Math.min(y,Y)-rim)),y1=Math.min(h-1,Math.ceil(Math.max(y,Y)+rim));
    for(let v=y0;v<=y1;v++)for(let u=x0;u<=x1;u++){
      const t=clamp(((u-x)*dx+(v-y)*dy)/len),i=v*w+u;
      const r=Math.sqrt((u-x-dx*t)**2+(v-y-dy*t)**2)/radius;
      if(r>apron*(1+Math.abs(lean)))continue;
      const side=(u-x)*dy>(v-y)*dx?1+lean:1-lean;
      const peak=clamp(1-r/.85),slope=clamp(1-r/(apron*side));
      const power=a+(d-a)*t;
      ridge[i]=Math.max(ridge[i],power*(.51*peak**1.32+.49*slope**1.54));
      crest[i]=Math.max(crest[i],power*clamp(1-r/.52));
    }
  }
  function model(c,b){
    const {w,h,s,regions,plans}=b,n=w*h,k=seed(c,'ridge'),legacy=random(k+57);
    const ridge=new Float32Array(n),floor=new Float32Array(n),crest=new Float32Array(n);
    const runoff=new Float32Array(n).fill(1),basins=[],passes=[];
    const grade=new Float32Array(n).fill(2),coastal=new Float32Array(n);
    const result={ridge,floor,crest,passes,basins,runoff,grade,coastal},amp=c.relief/75;
    const detail=b.stages?.composition?clamp((s-320)/430):0;
    for(let i=0;i<n;i++){
      const x=i%w*8/s,y=Math.floor(i/w)*8/s;
      coastal[i]=1+.32*noise(k+8,x*2.35,y*2.35)+.16*noise(k+9,x*5.2,y*5.2);
      floor[i]=.149+.091*noise(k+1,x,y)+.04*noise(k+2,x*2.6,y*2.6)+
        .018*noise(k+3,x*6,y*6)+.008*noise(k+5,x*15,y*15);
    }
    for(const [j,r] of regions.entries()){
      const p=plans[j],L=Math.max(r.a,r.b),S=Math.min(r.a,r.b);
      const rng=p.form?random(k+57+7919*j):legacy;
      const C=b.atlas?p.highland:c.style.basin&&j===c.focus-1?1:p.d;
      const axes=(u,v)=>b.atlas?MapLab.atlas.project(r,u*p.flip,v*p.side):
        p.vertical?[r.x+v*S*p.side,r.y+u*L*p.flip]:[r.x+u*L*p.flip,r.y+v*S*p.side];
      const bx=b.atlas?p.valleyX:-.39,by=b.atlas?p.valleyY:-.14;
      const main=Math.max(2.4,S*(.057+.014*rng())*clamp((L/S)**.27,1,1.32)),key=k+7919*j;
      const f=p.form,phase=p.phase;
      const relief=amp*(.83+.17*p.mountain)*(b.atlas?1-.105*p.a:1)*(f?1+p.e*(f.relief-1):1);
      const sway=(t,f)=>Math.sin(t*f+phase)*.085+.052*noise(key+17,t*6,2);
      // A spine forks first into spurs, then into short foothills. Endpoints taper.
      function range(line,radius,power,branches,primary=false){
        const id=Math.floor(rng()*1e7),points=[],lean=.52*rng()-.26;
        const count=Math.max(8,Math.ceil(Math.hypot(...line(0).map((v,i)=>v-line(1)[i]))/Math.max(1.5,radius*(.52-detail*.27))));
        for(let l=0;l<=count;l++){
          const t=l/count,[x,y]=line(t),jitter=radius*clamp(6*t)*clamp(6-6*t);
          let m=.95+.20*noise(id,t*8,2)+.125*noise(id+1,t*19,7)+.072*noise(id+2,t*45,1);
          if(f){
            const saddle=primary?clamp(1-Math.abs(t-f.gap)/(.05+.06*f.fold)):0;
            const crest=noise(id+13,t*count*.29,5);
            m=(m+.23*crest+.083*noise(id+14,t*count*.76,2))*(1-.77*saddle**1.45);
          }
          const node=[x+jitter*(.85*noise(id+3,t*8,2)+.27*noise(id+4,t*24,3)),
            y+jitter*(.85*noise(id+5,t*9,9)+.28*noise(id+6,t*24,5)),
            power*m*(primary?clamp(t*6):1)*clamp((1-t)*(primary?6:2.04))];
          // Wide ranges have enough room for shorter offsets and saddles
          // within each segment. Keep both ends attached to their parent.
          if(detail&&radius>5){
            const shift=detail*jitter*clamp((radius-5)/7);
            node[0]+=.36*shift*noise(id+20,t*count*.23,1);
            node[1]+=.36*shift*noise(id+21,t*count*.23,1);
            node[2]*=1+detail*.35*noise(id+22,t*count*.14,1);
          }
          points.push(node);
          if(l){
            const bulge=.25*noise(id+7,t*4,5)+.12*noise(id+8,t*11,3);
            const flank=lean+.16*noise(id+9,t*5,2);
            const apron=(2.76-.38*C)+.54*noise(id+10,t*5,8)+(f ? .45*noise(id+11,t*17,2):0);
            stroke(b,result,points[l-1],node,radius*(1+bulge),flank,apron);
          }
        }
        for(let m=0;m<branches;m++){
          const q=clamp((m+.45+.43*rng())/branches,.12,.83),at=Math.round(q*count);
          const [x,y]=points[at],left=points[at-1],right=points[at+1];
          const angle=Math.atan2(right[1]-left[1],right[0]-left[0])+
            (m%2?1:-1)*(.69+1.05*rng())+(rng()<.31?Math.PI:0);
          const dx=Math.cos(angle),dy=Math.sin(angle),reach=(2.6+4.7*rng())*radius,bow=rng()*.66-.33;
          range(t=>[x+reach*(dx*t-dy*bow*Math.sin(t*3)),y+reach*(dy*t+dx*bow*Math.sin(t*3))],
            radius*.63,power*(.73+.23*rng())*(f?clamp(points[at][2]/Math.max(power,.01)+.14,.59,1.09):1),primary&&m%2===0?2:0);
        }
        if(primary)for(let a=1;a<=c.passes;a++){
          const fraction=b.atlas?(a+.52*(rng()-.5))/(c.passes+1):a/(c.passes+1);
          const [x,y]=points[Math.round(count*fraction)];
          passes.push([x,y,Math.max(2.5,radius*1.45)]);
        }
      }
      const tilt=(rng()-.5)*.68,offset=.24+.13*rng();
      range(t=>{
        const u=(t-.5)*(b.atlas?1.74+.52*p.e:1.6);
        const across=offset+tilt*u+sway(t,8)+.17*p.a-.66*p.m+.13*p.e*Math.sin(4*t)
          +(.15*Math.sin(11*t+phase)+.12*noise(key+16,t*4,3))*clamp(L/S-1);
        const spine=(b.atlas?bx+.31:-.065)+.165*u+.115*Math.sin(4.6*t+phase);
        return axes(u*(1-C)+C*(spine+(f?f.tilt*.46*u:0)),(f?MapLab.landforms.spine(p,t,u,across):across)*(1-C)+C*u);
      },main,1.19,Math.max(6,Math.ceil((9*L/S)**.8+2)),true);
      if(f&&f.fold>.44){
        // A staggered flank, with a low longitudinal valley between ranges.
        const start=f.gap-.29,side=f.flank;
        range(t=>{
          const q=start+.61*t,u=(q-.5)*1.74;
          const delta=side*(.16+.11*t+.06*Math.sin(6*t+phase));
          const edge=MapLab.landforms.spine(p,q,u,offset+tilt*u+sway(q,8)+.17*p.a-.66*p.m);
          return axes((1-C)*u+C*(bx+.31+delta*S/L+.17*u),(1-C)*(edge+delta)+C*u);
        },main*.61,.83,4);
      }
      const breakAt=.15+.5*rng();
      if(C>.28){
        // Two unequal border ranges around an open downstream valley.
        for(const sign of [-1,1]){
          const open=f&&f.flank===sign?f.opening:0;
          range(t=>axes((b.atlas?bx+.27:-.12)-.66*t-open*.29*(1-t),
            by+sign*(.31+.06*t+.073*Math.sin(6*t+phase)+.15*open)+sway(t,5)*.5),
            main*.87,.97-.3*open,5);
        }
        range(t=>axes(bx-.25+.068*Math.sin(t*4+phase),by+.30-.63*t),main*.76,f ? .88-.29*f.opening:.85,3);
      }else{
        const flanks=b.atlas&&p.spurs===1?[p.flip]:[-1,1];
        for(const sign of flanks){
          const start=sign*(.04+.22*rng()),tilt=.18+rng()*.26;
          range(t=>axes(start+sign*t*(.45+.18*breakAt),
            -.54+.12*p.b+.94*p.m+tilt*t*sign+sway(t,7)),
            main*.82,.9+.15*p.b,4);
        }
      }
      if(b.atlas)for(const f of p.limbs){
        if(rng()>.22-.16*p.a+.5*p.b+.17*p.e)continue;
        // Carry foothills down selected peninsulas, leaving a sheltered flank.
        range(t=>f.line(.06+t*.77),Math.min(.89*main,f.radius*.47),.69+.25*rng(),2,true);
      }
      const [cx,cy]=axes(bx,by),x=clamp(Math.round(cx),0,w-1),y=clamp(Math.round(cy),0,h-1),radius=Math.max(3,S*.14);
      if(C>.28)basins.push({i:y*w+x,x,y,radius,region:j});
      const dx=b.atlas?L*1.6:r.a,dy=b.atlas?L*1.6:r.b;
      for(let v=Math.max(0,Math.floor(r.y-dy));v<Math.min(h,r.y+dy);v++)
        for(let u=Math.max(0,Math.floor(r.x-dx));u<Math.min(w,r.x+dx);u++){
          const i=v*w+u;
          if(b.atlas&&b.owner[i]!==j)continue;
          const x=b.atlas?((u-r.x)*r.cos+(v-r.y)*r.sin)/L:(u-r.x)/r.a;
          const y=b.atlas?((v-r.y)*r.cos-(u-r.x)*r.sin)/S:(v-r.y)/r.b;
          const l=(p.vertical?y:x)*p.flip,t=(p.vertical?x:y)*p.side;
          const edge=clamp(5*((b.atlas?1.28:1)-Math.max(Math.abs(x),Math.abs(y))));
          let plain=p.plain*clamp(1.34-Math.hypot((l-(p.flatX||0))*1.53,(t-(p.flatY||0))*2.12))*(1-C);
          if(f&&p.a)plain=MapLab.landforms.plain(p,l,t,plain);
          runoff[i]=1+edge*(p.runoff*(1-(b.atlas?.48:.31)*p.a*plain)-1);
          floor[i]=floor[i]*(1-.49*plain)+.057*plain;
          ridge[i]*=1-.86*plain;
          if(f){
            // Follow one gradually sloping foreland, with lower runoff
            // towards its centre. Don't cut a river through every plain.
            floor[i]+=p.a*plain*(.013-.043*clamp(l,-1,1));
            const low=clamp((.68-t*f.flank-l*f.tilt)*1.25);
            floor[i]+=p.e*edge*(.044-.083*low);
            runoff[i]*=1+edge*p.e*(.54*low-.25);
            // Erode small valleys into opposing slopes, sparing the crest.
            if(ridge[i]>.04){
              const foot=clamp(1-crest[i]*2.6);
              const ravine=clamp(.56+1.55*noise(key+81,l*L/main*.91,t*S/main*.91));
              ridge[i]*=1+foot*(.079-.27*ravine**2);
            }
          }
          if(C){
            const distance=f?Math.hypot((l-bx)*L/(1.08+.19*f.opening),(t-by-f.sweep*(l-bx))*S):Math.hypot(u-cx,v-cy);
            const d=distance/radius*(.95+.14*noise(key+14,l*8,t*8)+.074*Math.cos(19*t+phase));
            const reach=(l-bx)*L/S;
            const center=f?MapLab.landforms.valley(p,l,reach,phase,key):by+(p.valleySlope||0)*(l-bx)+.068*Math.sin(reach*8+phase)-.036*Math.sin(phase)
              +.05*noise(key+11,reach*10,6)+.023*Math.sin(reach*23+phase)+.012*noise(key+12,reach*32,0);
            const valley=f?MapLab.landforms.widen(p,reach,t-center):clamp(1-Math.abs(t-center)/.15)*clamp((l-bx+.12)*10);
            const hollow=Math.max(clamp((1.72-d)*1.14),valley);
            const plateau=.221*clamp(-l*3+.25)*(.92+.21*noise(key+13,l*6,t*5));
            const rim=.134*clamp(1-Math.abs(d-1.95)/.72)*(.8+.49*noise(key+18,l*5,t*6))
              *(f?1-.86*f.opening*clamp((t-by)*f.flank*6):1);
            floor[i]+=C*edge*(amp*(plateau+rim)*(1-hollow)-hollow*(floor[i]-.094+.072*l));
            // The outlet is graded in absolute height, including the later inland lift.
            // A lateral falloff confines incision to a winding valley, leaving the rim intact.
            if(C>.28){
              const side=Math.max(0,Math.abs(t-center)-1.2/S),back=Math.min(0,reach);
              grade[i]=.194-.116*(l-bx)+.26*((side/.1)**1.64+(back/.14)**2)+.009*noise(key+20,reach*15,t*16);
              floor[i]+=hollow*(.04*noise(key+19,l*9,t*12)+.023*noise(key+20,l*21,t*20));
            }
            ridge[i]*=1-C*hollow*.97;
            runoff[i]+=C*edge*(.44*plateau+.28*valley);
          }
          ridge[i]*=1+edge*(relief-1);
        }
    }
    for(const [x,y,r] of passes){
      for(let v=Math.max(0,Math.floor(y-r));v<Math.min(h,y+r);v++)
        for(let u=Math.max(0,Math.floor(x-r));u<Math.min(w,x+r);u++){
          const i=v*w+u,m=clamp(.05+((x-u)**2+(y-v)**2)/(r*r));
          ridge[i]*=m;floor[i]*=.63+.37*m;
        }
    }
    for(let i=0;i<n;i++){
      if(!amp)ridge[i]=0;
      else{
        const rough=noise(k+4,i%w*64/s,Math.floor(i/w)*64/s);
        ridge[i]*=.99+.13*rough;
        if(detail&&ridge[i]>.04){
          const x=i%w/12,y=Math.floor(i/w)/12;
          const rill=clamp(1-3.4*Math.abs(noise(k+28,x+.46*noise(k+29,x,y),y)));
          ridge[i]*=1-detail*(.08+.25*clamp(1-crest[i]*2))*rill*rill;
        }
        if(b.stages?.composition&&crest[i]>.2)crest[i]*=.83+.21*rough;
      }
    }
    if(b.stages?.islands>=2)MapLab.insular.elevation(c,b,result);
    if(b.manual)MapLab.insular.elevation(c,b,result,b.manual,b.manualMask);
    return result;
  }
  function heights(b,model,v){
    const {land,protect}=v,{w,h,s}=b,{ridge,floor,crest,grade,coastal}=model;
    const inland=coastDistance(land,w,h),z=new Uint16Array(land.length);
    const approach=v.id==='bridge'?coastDistance(protect.map(a=>+(a!==1)),w,h):null;
    for(let i=0;i<land.length;i++)if(land[i]){
      const coast=clamp(inland[i]*coastal[i]/(s*.044)),saddle=approach?clamp(.16+.84*(approach[i]/(s*.047))**1.42):1;
      let e=floor[i]*(.47+.53*coast)+.12*Math.sqrt(inland[i]/(.2*s))+ridge[i]*coast*saddle;
      if(b.atlas){
        const interior=clamp((b.landGoal-62)/32);
        // A broad continental interior can be almost level. Keep a weak
        // regional fall but don't turn every distant tile into a hill.
        const rise=.12*Math.sqrt(inland[i]/(.2*s));
        e+=.19*Math.tanh(rise/.19)-rise+interior*(.049*clamp(inland[i]/s)-.28*(floor[i]-.15))+
          (b.islet[i] ? .16*clamp((inland[i]-1)/(.025*s)):0);
      }
      // Plateaus can be high. Summit tiles require a distinct crest.
      if(b.bigMask?.[i]||b.manualMask?.[i]){
        const f=b.manualMask?.[i]?b.manual[b.manualMask[i]-1]:b.big[b.bigMask[i]-1];
        const beach=clamp(inland[i]/Math.max(2,.33*f.minor));
        e=floor[i]*(.33+.67*beach)+.084*clamp(inland[i]/f.minor)+ridge[i]*beach*saddle;
      }
      const cap=protect[i]===1?.54:1.014+.65*clamp((crest[i]-.52)*2);
      z[i]=Math.round(10000*clamp(Math.min(e,grade[i])*Math.min(1,inland[i]/3),.002,cap));
    }
    // A summit also needs a drop on opposite sides of at least one cross-section.
    // Use the same untouched surface for each test, regardless of scan direction.
    const heights=z.slice(),r=Math.max(2,Math.round(s*.019)),d=Math.max(1,Math.round(r*Math.SQRT1_2));
    const axes=[[r,0],[0,r],[d,d],[d,-d]];
    for(let i=0;i<z.length;i++)if(z[i]>10300){
      const x=i%w;
      let drop=0;
      for(const [dx,dy] of axes){
        if(x<dx||x+dx>=w)continue;
        const step=dy*w+dx;
        if(b.atlas&&(i<Math.abs(step)||i+Math.abs(step)>=z.length))continue;
        drop=Math.max(drop,z[i]-Math.max(heights[i-step]||0,heights[i+step]||0));
      }
      if(drop<1240)z[i]=9850+Math.round(drop*.35);
    }
    return {inland,z};
  }
  return {model,heights};
})();
