'use strict';
// G49a。直接輸入四向陸地，獨立驗證細化、主軸與半島候選。
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
global.MapLab={};
require('../WorldBox-Map-Lab/js/core.js');
require('../WorldBox-Map-Lab/js/spine.js');
const {core,spine}=MapLab;
function check(w,h,draw,name=''){
  const land=typeof draw==='function'?Uint8Array.from({length:w*h},(_,i)=>+!!draw(i%w,Math.floor(i/w))):draw;
  const {labels,sizes}=core.groups(land,w,h),room=core.coastDistance(land,w,h);
  for(let i=0;i<room.length;i++){
    const x=i%w,y=Math.floor(i/w);
    room[i]=Math.min(room[i],x+1,w-x,y+1,h-y);
  }
  const input={w,h,land,labels,sizes,room},saved=structuredClone(input);
  const start=performance.now(),result=spine.trace(input),ms=Math.round(performance.now()-start);
  const {lines,axes}=result;
  assert.deepEqual(input,saved);
  assert(lines instanceof Uint8Array&&lines.length===w*h);
  assert(axes instanceof Map);
  assert.equal(axes.size,sizes.filter(n=>n>=32).length);
  const drawn=core.groups(lines,w,h),trunks=new Uint8Array(lines.length);
  assert.equal(drawn.sizes.length-1,axes.size);
  let tips=0;
  for(const [id,{length,from,to,tips:ends}] of axes){
    assert(sizes[id]>=32&&length>=2&&length<=sizes[id]);
    assert.equal(labels[from],id);
    assert.equal(labels[to],id);
    assert(lines[from]>=2&&lines[to]>=2&&from!==to);
    assert(Array.isArray(ends)&&new Set(ends).size===ends.length);
    for(const i of ends){
      assert.equal(lines[i],3);
      assert.equal(labels[i],id);
      const x=i%w;
      assert.equal(+(x>0&&!!lines[i-1])+(x<w-1&&!!lines[i+1])+!!lines[i-w]+!!lines[i+w],1);
    }
    tips+=ends.length;
    trunks[from]=trunks[to]=1;
  }
  assert.equal(lines.reduce((n,x)=>n+(x===3),0),tips);
  for(let i=0;i<lines.length;i++)if(lines[i]){
    assert(land[i]&&lines[i]<=3&&axes.has(labels[i]));
    if(lines[i]===2)trunks[i]=1;
  }
  const axis=core.groups(trunks,w,h);
  assert.equal(axis.sizes.length-1,axes.size);
  for(const {length,from,to} of axes.values()){
    assert.equal(axis.labels[from],axis.labels[to]);
    assert.equal(axis.sizes[axis.labels[from]],length);
  }
  if(name)console.log('G49a',name,axes.size,'axes',drawn.total,'cells',tips,'tips',ms,'ms');
  return {...result,input};
}

assert.equal(check(32,32,()=>false).axes.size,0);
assert.equal(check(32,32,(x,y)=>(x+y)%2).axes.size,0);
const one=check(1,43,()=>true);
assert.equal(one.axes.get(1).length,43);
assert(one.lines.every(t=>t===2));
const two=check(64,3,(x,y)=>!y&&x<31||y===2&&x>=32);
assert(!two.axes.has(1));
assert.equal(two.axes.get(2).length,32);
for(const [w,h] of [[128,128],[192,64],[64,192]]){
  const box=check(w,h,()=>true);
  assert.equal(box.axes.get(1).tips.length,0);
  assert(box.axes.get(1).length>=Math.min(w,h)*.4);
}
const neck=check(129,71,(x,y)=>x<58||x>=71||y===35);
for(let x=58;x<71;x++)assert.equal(neck.lines[35*129+x],2);
const bay=check(60,39,(x,y)=>x<5||x>=55||y<5).axes.get(1);
assert(bay.from>=30*60&&bay.to>=30*60&&bay.length>105);

// 一格環及厚環中央的湖均保持封閉，主軸以外的弧段不可被當成毛枝。
for(const width of [1,7]){
  const w=49,h=47;
  const ring=check(w,h,(x,y)=>Math.min(x,w-1-x,y,h-1-y)<width);
  assert.equal(ring.axes.get(1).tips.length,0);
  assert(ring.lines.includes(1));
  const water=core.groups(ring.lines.map(t=>+!t),w,h);
  const mid=water.labels[23*w+24];
  assert(mid);
  for(let x=0;x<w;x++)assert(water.labels[x]!==mid&&water.labels[46*w+x]!==mid);
  for(let y=0;y<h;y++)assert(water.labels[y*w]!==mid&&water.labels[y*w+w-1]!==mid);
}
const body=(x,y)=>x>=10&&x<70&&y>=10&&y<70;
const fork=check(120,120,(x,y)=>body(x,y)||x>=70&&x<109&&Math.abs(y-24)<=1||
  x>=70&&x<106&&Math.abs(y-54)<=1||x>=35&&x<=39&&y>=70&&y<107);
const main=fork.axes.get(1);
assert.equal(main.tips.length,3);
assert(main.tips.includes(main.from)&&main.tips.includes(main.to));
assert.deepEqual(spine.trace(fork.input),{lines:fork.lines,axes:fork.axes});
const clipped=check(120,82,(x,y)=>body(x,y)||x>=70&&Math.abs(y-24)<=1);
assert.equal(clipped.axes.get(1).tips.length,0);
const teeth=check(100,62,(x,y)=>x>8&&x<89&&(y>=8&&y<=48||x%5===2&&y>=49&&y<=50));
assert.equal(teeth.axes.get(1).tips.length,0);
assert(!teeth.lines.includes(1));
const random=core.random(4901);
for(let i=0;i<32;i++)check(56,48,()=>random()<(i+1)/33);
console.log('G49a PASS land-only connected skeleton, axes, narrow bridge, bays, loops, tips and pruning');

if(process.argv.includes('--large')){
  const w=1472,h=832;
  check(w,h,()=>true,'full');
  check(w,h,(x,y)=>(x+y)%2,'dust');
  const snake=check(w,h,(x,y)=>y%2===0||y<h-1&&x===(y%4===1?w-1:0),'snake');
  assert.equal(snake.axes.get(1).length,(w+1)*h/2-1);
}
const samples=process.argv.indexOf('--samples');
if(samples>=0){
  const root=process.argv[samples+1];
  for(const name of ['coast','coast-north','coast-strait','sketch','sketch-filled','sketch-ink',
    'silhouette','silhouette-loop','silhouette-tree']){
    const {w,h,layers}=JSON.parse(fs.readFileSync(path.join(root,name,'settings.json'))).settings.terrain;
    check(w,h,Uint8Array.from(Buffer.from(layers.land,'base64')),name);
  }
}
