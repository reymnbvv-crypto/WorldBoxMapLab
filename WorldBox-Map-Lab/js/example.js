'use strict';
// 固定的原創示意島嶼，只供未選檔時練習平移、縮放和查詢，不含遊戲存檔。
MapLab.example=()=>{
  const w=320,h=208;
  const map=['deep_ocean','close_ocean','shallow_waters','sand','soil_low:grass_low','soil_high:grass_high',
    'soil_low:jungle_low','soil_high:jungle_high','hills','mountains','summit','soil_low:savanna_low'];
  const colors=['#10517c','#147ba0','#36b9bc','#f6d68b','#a2cd68','#68b95c','#348958','#22624c','#ac966d','#75665a','#f1efd8','#deaa57'];
  const p=new Uint16Array(w*h);
  const hash=(x,y)=>{let n=Math.imul(x,320513)+Math.imul(y,43261);n=Math.imul(n^(n>>>13),1812433253);return ((n^(n>>>16))>>>0)/4294967296;};
  const put=(x,y,t)=>{if(x>=0&&y>=0&&x<w&&y<h)p[x+y*w]=t;};
  function shape(points,t,rough=0) {
    const xs=points.map(v=>v[0]),ys=points.map(v=>v[1]);
    const left=Math.min(...xs)-6,right=Math.max(...xs)+6,bottom=Math.max(...ys)+6;
    for(let y=Math.min(...ys)-6;y<=bottom;y++) for(let x=left;x<=right;x++){
      let inside=false;
      const u=x+rough*(1.6*Math.cos(y*.5)+Math.sin(x*.6+y*.4)+hash(x,y)*2-1);
      const v=y+rough*(1.5*Math.sin(x*.42)+Math.sin(y*.6-x*.5)+hash(y,x)*2-1);
      for(let i=0,j=points.length-1;i<points.length;j=i++){
        const [a,b]=points[j],[c,d]=points[i];
        if((b>v)!==(d>v) && u<(c-a)*(v-b)/(d-b)+a)inside=!inside;
      }
      if(inside)put(x,y,t);
    }
  }
  const island=pts=>shape(pts,4,1.2);
  island([[23,72],[37,57],[52,59],[58,45],[80,42],[85,30],[108,25],[127,30],[139,19],[167,28],[170,41],[187,46],[184,62],[166,64],[163,76],[187,82],[199,98],[189,111],[172,108],[157,127],[143,129],[131,151],[113,157],[104,173],[74,171],[62,157],[64,141],[44,130],[37,115],[52,98],[35,91],[47,77]]);
  island([[166,164],[186,151],[193,135],[207,128],[225,129],[229,115],[250,106],[269,110],[274,126],[293,142],[284,156],[265,156],[258,171],[242,177],[225,170],[209,185],[183,181]]);
  island([[208,56],[220,43],[217,33],[240,23],[259,34],[275,34],[289,55],[275,61],[272,78],[256,90],[240,78],[225,74]]);
  for(const [x,y,s] of [[36,150,8],[24,163,5],[52,36,6],[197,30,5],[172,136,6],[159,149,4],[203,83,4],[218,97,6],[299,88,4],[288,99,6],[112,184,4],[264,180,5],[79,18,4],[30,104,4]]){
    island([[x-s,y],[x,y-s],[x+s,y-1],[x+s*.6,y+s],[x-3,y+s*.7]].map(a=>a.map(Math.round)));
  }
  // 像素畫的淺灘、砂岩和植被色塊
  const coast=new Uint8Array(w*h);
  for(let i=0;i<p.length;i++)coast[i]=p[i]?0:80;
  for(let i=w+1;i<p.length;i++)coast[i]=Math.min(coast[i],coast[i-1]+3,coast[i-w]+3,coast[i-w-1]+4,coast[i-w+1]+4);
  for(let i=p.length-w-2;i>=0;i--)coast[i]=Math.min(coast[i],coast[i+1]+3,coast[i+w]+3,coast[i+w+1]+4,coast[i+w-1]+4);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=x+w*y,r=hash(x,y);
    if(!p[i]){
      const d=coast[i]+r*3+1.8*Math.sin(x*.31+y*.25);
      p[i]=d<13?2:d<33?1:0;
      if(d>38 && r<.005){ p[i]=1; p[i-1]=1; }
    }else{
      const band=Math.sin(x*.16+y*.13)+Math.cos(y*.29-x*.05)+Math.sin(x*.06-y*.18)+.7*Math.sin(x*.56+y*.1)+r;
      p[i]=band>2.15?6:band>.15?5:4;
      if((x>219&&y>100||x<97&&y>130) && band<.7)p[i]=11;
      if(p[i]===6&&r<.32)p[i]=7;
      if(coast[i-1]||coast[i+1]||coast[i+w]||coast[i-w]||coast[i+2]||coast[i+w*2])p[i]=3;
    }
  }
  function peak(x,y,s){
    const poly=(pts,t)=>shape(pts.map(([a,b])=>[x+Math.round(a*s),y+Math.round(b*s)]),t);
    poly([[-10,1],[-6,-3],[0,-13],[8,-3],[11,0],[4,3],[-4,3]],9);
    poly([[-9,0],[0,-12],[1,-6],[-2,-2],[-3,1],[-5,0]],8);
    poly([[-5,-5],[0,-13],[5,-6],[2,-7],[1,-5],[-1,-8]],10);
  }
  for(const peakData of [[77,82,.68],[88,78,.83],[96,69,.72],[108,65,1.23],[119,61,.7],[133,55,1],[130,65,.65],[105,74,.7],[90,129,.7],[102,134,.95],[113,139,.6],[243,57,.8],[253,62,1.1],[239,67,.56],[228,152,.66],[243,147,1.1],[253,142,.74],[213,159,.8]])peak(...peakData);
  function river(points){
    for(let j=1;j<points.length;j++){
      const [a,b]=points[j-1],[c,d]=points[j];
      for(let i=0;i<40;i++){
        const x=Math.round(a+(c-a)*i/40),y=Math.round(b+(d-b)*i/40);
        put(x,y,1);put(x+1,y,2);
      }
    }
  }
  river([[109,76],[111,81],[125,84],[129,93],[123,99],[126,109],[141,112],[151,106],[161,110],[174,112]]);
  river([[84,86],[79,95],[82,102],[78,109],[64,110],[59,117],[51,120],[39,117]]);
  river([[229,157],[220,147],[212,145],[207,137],[197,136],[192,130]]);
  const tiles=new Uint16Array(w*h);
  for(let y=0;y<h;y++) tiles.set(p.subarray(y*w,(y+1)*w),(h-y-1)*w);
  return {...MapLab.world.measure(w,h,map,tiles),name:'翠灣群島',colors,demo:true,ice:new Set()};
};
