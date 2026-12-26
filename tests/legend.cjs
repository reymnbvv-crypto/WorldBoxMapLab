'use strict';
// G67。單一色條可橫放、直放或反轉，只測原圖的圖例與推估結果。
const assert=require('node:assert/strict');
global.MapLab={};
for(const name of ['altimetry','legend'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {extract,estimate}=MapLab.legend,standard=MapLab.altimetry.standard();
const colors=standard.map(r=>r.color);
const decode=s=>s.slice(1).match(/../g).map(c=>parseInt(c,16));
const strip=colors.flatMap(c=>Array(12).fill(decode(c)));
function draw(line,vertical=false,frame=false){
  const length=line.length,thickness=frame?24:8;
  const w=vertical?thickness:length,h=vertical?length:thickness,x=3,y=2;
  const width=x+w+3,height=y+h+2,data=new Uint8ClampedArray(4*width*height);
  for(let i=0;i<length;i++)for(let j=0;j<thickness;j++){
    const k=4*((y+(vertical?i:j))*width+x+(vertical?j:i));
    let color=line[i];
    if(frame){
      if(j<2||j>16)color=[255,255,255];
      if(j===2||j===16||!i||i%12===11||j>=14&&i%5===1)color=[0,0,0];
      if(j===6&&i%3)color=[41,41,41];
      if(j===4)color=color.map(v=>v+3);
    }
    if(color)data.set([...color,255],k);
  }
  return [{width,height,data},{x,y,w,h,axis:'auto'}];
}
const a=draw(strip),b=draw(strip.toReversed(),true,true);
const before=structuredClone(b);
assert.deepEqual(extract(...a),{axis:'x',gradient:false,colors});
assert.deepEqual(extract(...b),{axis:'y',gradient:false,colors:colors.toReversed()});
assert.deepEqual(b,before);
const white=Array(4).fill([255,255,255]);
const withGaps=colors.flatMap(c=>[...white,...Array(8).fill(decode(c))]);
assert.deepEqual(extract(...draw([...withGaps,...white])).colors,colors);
assert.deepEqual(extract(a[0],{...a[1],axis:'x',h:1}).colors,colors);
assert.throws(()=>extract(a[0],{...a[1],axis:'y'}),/方向/);
assert.throws(()=>extract(a[0],{...a[1],x:-1}),/範圍/);
assert.throws(()=>extract(...draw(Array(50).fill(null))),/色塊/);
assert.throws(()=>extract(...draw([...strip,...strip])),/重複/);
assert.throws(()=>extract(...draw([...strip,...strip,...strip,...strip])),/32/);
const ramp=Array.from({length:121},(_,i)=>[18+i*1.8,195-i,80+i]);
const continuous=extract(...draw(ramp,true));
assert.deepEqual(continuous,{axis:'y',gradient:true,colors:[]});
assert(extract(...draw(ramp.filter((_,i)=>i%8===0))).gradient);

// 沒有圖例時，主要顏色所占面積不決定高度。反向圖例保留原始色序。
assert.deepEqual(estimate(colors.toReversed()),standard);
assert.deepEqual(estimate(colors.toReversed(),{ordered:true}),standard.toReversed());
assert.deepEqual(estimate([...colors,'#174A8C']),standard);
assert.throws(()=>estimate([]),/色票/);
assert.throws(()=>estimate(['#008899','#008899'],{ordered:true}),/重複/);
const custom=estimate(['#FFFFFF','#27712F','#638C4A','#FFFF00','#443192','#3D9DF1','#C79F69']);
assert.equal(custom.filter(r=>r.type==='water').length,1);
assert.equal(custom[0].color,'#3D9DF1');
assert.equal(custom.at(-1).color,'#FFFFFF');
const land=custom.slice(1);
assert(land.every((r,i)=>r.min<r.max&&(!i||r.min>=land[i-1].max)));
console.log('G67 PASS 框選圖例、橫直反向、細線與刻度、漸層和重複色、無圖例推估');
