'use strict';
// G73。只讀取已知的圖例像素，不生成世界。
const assert=require('node:assert/strict');
global.MapLab={};
for(const name of ['altimetry','legend'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {extract,detect,ramp}=MapLab.legend;
const channels=c=>c.slice(1).match(/../g).map(k=>parseInt(k,16));
function fade(a,b,n){
  const start=channels(a),end=channels(b);
  return Array.from({length:n+1},(_,i)=>start.map((v,k)=>Math.round(v+(end[k]-v)*i/n)));
}
function draw(line,vertical=false,frame=false){
  const margin=frame?2:0,across=frame?19:8,length=line.length+2*margin;
  const w=vertical?across:length,h=vertical?length:across;
  const width=w+4,height=h+5,x=2,y=3,data=new Uint8ClampedArray(4*width*height);
  for(let i=0;i<length;i++)for(let j=0;j<across;j++){
    const k=4*((y+(vertical?i:j))*width+x+(vertical?j:i));
    let c=line[i-margin];
    if(frame){
      const d=Math.min(j,across-1-j,i,length-1-i);
      if(d===0)c=[255,255,255];
      else if(d===1||i===27||i===28||i===143||j<6&&i%8===0)c=[0,0,0];
      else if(j===8)c=c.map(v=>v+3);
      else if(j===9||i===93)continue;
    }
    if(c)data.set([...c,255],k);
  }
  return [{width,height,data},{x,y,w,h,axis:'auto'}];
}

const colors=['#106030','#E0D060','#902010','#FFFDF4'];
const strip=[...fade(colors[0],colors[1],40),...fade(colors[1],colors[2],80).slice(1),
  ...fade(colors[2],colors[3],80).slice(1)];
for(const vertical of [false,true]){
  const axis=vertical?'y':'x',data=draw(vertical?strip.toReversed():strip,vertical,vertical);
  const copy=structuredClone(data);
  assert.deepEqual(detect(...data),{axis,gradient:true,colors:[]});
  const positions=vertical?[0,.4,.8,1]:[0,.2,.6,1];
  const stops=(vertical?colors.toReversed():colors).map((color,i)=>({color,t:positions[i]}));
  assert.deepEqual(ramp(...data),{axis,stops});
  assert.deepEqual(ramp(data[0],{...data[1],axis}),{axis,stops});
  assert.deepEqual(data,copy);
}

// 即使多個像素具有相同色碼，緩慢變化的長色帶也能保留兩端。
for(const [a,b,n] of [['#124490','#1F5EB2',2048],['#000000','#FFFFFF',8],['#174A8B','#80D4E8',255]]){
  const data=draw(fade(a,b,n));
  assert(detect(...data).gradient);
  assert.deepEqual(ramp(...data).stops,[{color:a,t:0},{color:b,t:1}]);
}
const curved=Array.from({length:401},(_,i)=>[i*.56,80+120*Math.sin(i*Math.PI/400),245-i*.42]);
const sampled=ramp(...draw(curved)).stops;
assert(sampled.length>2&&sampled.length<=12);
assert(sampled.every((s,i)=>!i||s.t>sampled[i-1].t));

// 短色帶上明顯的色差仍可來自連續內插。
for(const [steps,anchors] of [[6,MapLab.altimetry.standard().slice(3).map(r=>r.color)],
  [24,['#000000','#004DD8','#5F92F2','#00D6D6','#C3F0F0']]]){
  const line=anchors.slice(1).flatMap((c,i)=>fade(anchors[i],c,steps).slice(i?1:0));
  const data=draw(line);
  assert(detect(...data).gradient);
  assert.deepEqual(ramp(...data).stops.map(s=>s.color),anchors);
}

const discrete=draw(MapLab.altimetry.standard().flatMap(r=>Array(18).fill(channels(r.color))));
assert.deepEqual(detect(...discrete),extract(...discrete));
assert.throws(()=>ramp(...discrete),/斷層/);
const water=fade('#174A8B','#80D4E8',150);
assert.throws(()=>ramp(...draw([...water,...water.toReversed().slice(1)])),/重複/);
assert.throws(()=>ramp(...draw([...water,...Array(80).fill(null),...strip])),/斷層/);
const single=draw(Array(120).fill([20,45,87]));
assert.throws(()=>ramp(...single),/色差|方向/);
assert.throws(()=>ramp(single[0],{...single[1],w:9999}),/範圍/);
assert.throws(()=>ramp(single[0],{...single[1],axis:'z'}),/範圍/);
console.log('G73 PASS 連續圖例、原位刻度、反向與雜線、長緩過渡、曲線、離散與同色折返');
