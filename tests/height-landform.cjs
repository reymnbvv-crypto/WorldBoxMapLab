'use strict';
// G66。只做高度校準與地格分類，兩岸隔著一格寬的海峽。
const assert=require('node:assert/strict');
require('./terrain66.cjs');
const {terrain,elevation}=MapLab;
const w=128,h=128,n=w*h,at=(x,y)=>y*w+x;
const west=i=>i%w<(i<64*w?96:95);
const land=Uint8Array.from({length:n},(_,i)=>+(i%w!==(i<64*w?96:95)));
const {surface}=terrain.resolve(terrain.pack({w,h,land}));
const quality=new Uint8Array(n).fill(100),values=new Uint8Array(n).fill(32);
const classic={kind:'gray',unit:'m',low:0,high:5100,reverse:false,palette:[],ceiling:6000,mountain:50,plateau:70};
const config={...classic,landform:2};
const read=c=>elevation.resolve(elevation.pack({values,quality},c),surface);

// 同為 4,000 公尺。西側是寬闊的高原，中間是寬 7 格的平頂山脊。
// 脊上保留一格寬的低鞍部及一個四面環山的深凹地。
for(let y=8;y<120;y++){
  for(let x=6;x<44;x++)values[at(x,y)]=200;
  for(let x=57;x<=63;x++)values[at(x,y)]=y===64?64:200;
  for(let x=90;x<=95;x++)if(land[at(x,y)])values[at(x,y)]=175;
}
values[at(60,96)]=48;
const ridge=at(60,32),plain=at(24,32),old=read(classic);
assert.equal(old.z[plain],old.z[ridge]);
assert(old.alt.types[ridge]<7&&old.alt.types[at(57,32)]>=7,'經典版的脊頂和外緣應重現舊判定');

const next=read(config),{types}=next.alt;
assert.deepEqual(next.z,old.z);
assert.deepEqual(next.alt.heights,old.alt.heights);
assert.deepEqual(next.land,land);
assert.deepEqual(next.depth,old.depth);
assert.deepEqual(next.alt.slope,old.alt.slope);
const walk=i=>types[i]>=3&&types[i]<7;
for(let y=20;y<=44;y++){
  assert(types[at(60,y)]>=7,'平頂山脊中斷於 Y '+y);
  assert(walk(at(24,y)),'高原腹地被封住於 Y '+y);
}
for(let x=0;x<=44;x++)assert(walk(at(x,32)),'高原邊緣被圍成山牆');
for(let x=55;x<=65;x++)assert(walk(at(x,64)),'山口被填平於 X '+x);
assert(walk(at(60,96)),'深凹地被填平');
for(const y of [56,72,88,104])assert(types[at(60,y)]>=7,'山口或凹地旁的山脊消失');

// 東岸改成高地。海峽在中央轉折，對角接觸的兩岸仍應各自判斷。
for(let i=0;i<n;i++)if(land[i]&&!west(i))values[i]=240;
const changed=read(config);
assert(changed.z[at(100,64)]>next.z[at(100,64)]);
for(let i=0;i<n;i++)if(west(i)){
  assert.equal(changed.alt.types[i],types[i]);
  assert.equal(changed.alt.slope[i],next.alt.slope[i]);
}

// 同樣下降 1,050 工作刻度，前段只有一格，後段長七格。僅前段可接續。
const z=new Uint16Array(n).fill(1800);
for(let y=0;y<h;y++)for(let x=58;x<=62;x++){
  z[at(x,y)]=y===40||y>=80&&y<=86?4050:5100;
}
const narrow=at(60,40),label=cuts=>elevation.classify(surface,z,quality,config,cuts).types;
const linked=label();
for(let y=30;y<50;y++)assert(linked[at(60,y)]>=7,'短缺口沒有接續');
assert(linked[at(60,83)]<7,'把長谷地連成山');
const pass=label([{i:narrow,left:3,right:3,step:1,cross:w}]);
for(let x=57;x<=63;x++)assert(pass[at(x,40)]<7,'重接時堵住已開山口');
assert(pass[narrow-w]>=7&&pass[narrow+w]>=7);
quality[narrow]=0;
assert(label()[narrow]<7,'跨過未知高度補山');
for(const landform of [0,3,'2',null])assert.throws(()=>elevation.settings({...classic,landform}));
console.log('G66 PASS 平頂山脊、高原腹地、短缺口、山口與凹地、缺值與跨海隔離及判定版本');
