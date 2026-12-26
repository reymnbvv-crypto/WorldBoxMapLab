'use strict';
// G61。人工指定來源格網，驗證校準、內插、地格分類與忠實還原的整合。
const assert=require('node:assert/strict');
const {generate}=require('./terrain66.cjs');
require('../WorldBox-Map-Lab/js/elevation.js');
const {terrain,elevation,contour}=MapLab;
const w=128,h=128,n=w*h,at=(x,y)=>y*w+x;
const bytes=v=>new Uint8Array(n).fill(v);
const gray={kind:'gray',unit:'m',low:0,high:5100,reverse:false,palette:[],ceiling:6000,mountain:50,plateau:70};
const row=(color,min,max,type='land')=>({color,type,min,max});
const bands={...gray,kind:'bands',palette:[
  row('#FFFF00',0,200),row('#339933',200,500),row('#AA7700',500,1000),
  row('#3333CC',200,200,'water'),row('#1234CC',201,201,'water'),
  row('#1223CC',2000,2000,'water'),row('#1122CC',2001,2001,'water'),
  row('#AA0000',3456.01,3456.02),row('#FFFFFF',0,0,'ignore')
]};
const surface=land=>terrain.resolve(terrain.pack({w,h,land})).surface;
const source=(values,quality=bytes(100),config=gray)=>elevation.pack({values,quality},config);
const read=(land,values,quality,config)=>elevation.resolve(source(values,quality,config),surface(land));
const clone=x=>JSON.parse(JSON.stringify(x));

// 黑、白、反向、貼框平地。相對單位不改變標尺的比例。
const all=bytes(1),ramp=Uint8Array.from(all,(_,i)=>i%256);
for(const reverse of [false,true]){
  const r=read(all,ramp,bytes(100),{...gray,reverse});
  assert(r.alt.heights.every((v,i)=>v===(reverse?255-ramp[i]:ramp[i])*20));
  assert(r.z.every((v,i)=>v===Math.round(r.alt.heights[i]/6000*16640)));
  assert.deepEqual(r.alt.values,ramp);
}
const flat=read(all,bytes(255));
assert(flat.alt.slope.every(v=>v===0)&&flat.alt.types.every(v=>v===5));
// 高地緩坡的每格高度差 100 m。保留高原時應有連續土壤，工作高度保持一致。
const terrace=Uint8Array.from(all,(_,i)=>100+5*(i%16));
const gentle=read(all,terrace),hilly=read(all,terrace,bytes(100),{...gray,plateau:0});
assert.equal(gentle.alt.types[4],5);
assert.equal(hilly.alt.types[4],6);
assert.deepEqual(gentle.z,hilly.z);
const zero=read(all,bytes(0));
assert(zero.alt.types.every(v=>v===4)&&zero.alt.quality.every(v=>v===100));
const relative=read(all,bytes(255),bytes(100),{...gray,unit:'relative',high:1,ceiling:1});
assert(relative.z.every(v=>v===16640)&&relative.alt.types.every(v=>v===5));

// 面積大的高原和一格寬的山脊同高，兩者不受海岸和圖框干擾。
const land=Uint8Array.from(all,(_,i)=>+(i%w<99||i%w>=104));
const raw=Uint8Array.from(land,(t,i)=>{
  const x=i%w,y=Math.floor(i/w);
  return t?(x<38||x===67?190:Math.round(16+y/4)):0;
});
const high=at(12,64),peak=at(67,64),pit=at(68,64);
const ground=read(land,raw);
assert.equal(ground.z[high],ground.z[peak]);
assert.equal(ground.alt.heights[high],3800);
assert(ground.alt.types[high]===5&&ground.alt.types[peak]>=7&&ground.alt.types[pit]<7);
assert(ground.alt.slope[high]===0&&ground.alt.slope[peak]===100);
const stricter=read(land,raw,bytes(100),{...gray,plateau:0});
assert.deepEqual(stricter.z,ground.z);
assert(stricter.alt.types[high]>=7);
const fewer=read(land,raw,bytes(100),{...gray,mountain:0});
const more=read(land,raw,bytes(100),{...gray,mountain:100});
assert(more.alt.types.some((v,i)=>v>fewer.alt.types[i]));
assert(more.alt.types.every((v,i)=>v>=fewer.alt.types[i]));

// 海拔為負的陸盆、零高度陸格與海深由遮罩分開。未知水深應可重新校準。
const coast=all.slice(),codes=bytes(0);
coast[0]=coast[1]=coast[2]=0;
codes.set([0,50,255,0,50]);
const sea=read(coast,codes,bytes(100),{...gray,low:-1000,high:4100});
assert.deepEqual([...sea.depth.slice(0,5)],[1000,0,100,0,0]);
assert.deepEqual([...sea.alt.heights.slice(0,5)],[-1000,0,-100,-1000,0]);
assert.equal(sea.alt.quality[2],0);
assert.equal(sea.alt.values[2],255);
assert.deepEqual(sea.land,coast);
assert.equal(sea.z[3],0);
assert.equal(sea.z[4],0);
const unknownSea=read(bytes(0),bytes(0));
assert(unknownSea.depth.every(d=>d>2000)&&!unknownSea.alt.quality.some(Boolean));
assert.equal(read(bytes(0),bytes(0),bytes(100),{...gray,unit:'relative',low:-.5,high:1}).depth[0],3000);

// 以真實界線距離核對內插，無視色票亮度。單側和兩側缺界線均不跨海。
const bandsLand=Uint8Array.from(all,(_,i)=>+(i%w<90||i%w>93));
const indexes=Uint8Array.from(all,(_,i)=>{
  const x=i%w;
  return x<10?1:x<70?2:x<90?3:x<=93?x-86:2;
});
const colored=read(bandsLand,indexes,bytes(100),bands);
assert.deepEqual([...colored.depth.slice(90,94)],[200,201,2000,2001]);
assert.deepEqual([...colored.alt.heights.slice(90,94)],[-200,-201,-2000,-2001]);
for(let x=10;x<70;x++)assert.equal(colored.alt.heights[x],200+(x-9.5)*5);
assert(colored.alt.heights[9]>colored.alt.heights[0]);
assert(colored.alt.heights[70]<colored.alt.heights[89]);
assert.equal(colored.alt.heights[94],350);
assert.equal(colored.alt.heights[127],350);
assert(colored.alt.heights.every((v,i)=>{
  const {min,max}=bands.palette[indexes[i]-1];
  return min<=Math.abs(v)&&Math.abs(v)<=max;
}));
const narrow=read(all,bytes(8),bytes(100),bands);
assert(narrow.alt.heights.every(v=>v>=3456.01&&v<=3456.02));

// 未知陸格沿同島補值。整島未知時保留距岸坡度，包含隔海斜角接觸的情況。
const islands=bytes(0),valid=bytes(0),values=bytes(0);
for(let y=0;y<64;y++)for(let x=0;x<64;x++){
  islands[at(x,y)]=islands[at(x+64,y+64)]=1;
}
valid[0]=100;values[0]=8;
const patch=read(islands,values,valid,bands),base=surface(islands);
assert.equal(patch.alt.heights[at(63,63)],patch.alt.heights[0]);
assert.equal(patch.z[at(64,64)],base.z[at(64,64)]);
assert.deepEqual(patch.alt.quality,valid);
assert.deepEqual(patch.alt.values,values);
const empty=read(islands,bytes(0),bytes(0),bands);
assert.deepEqual(empty.z,base.z);
assert(empty.alt.heights.every(Number.isFinite));

// 輸入檢查、視圖位移和拷貝隔離。
const guard=new Uint8Array(n+2).fill(222),region=guard.subarray(1,n+1).fill(2);
const copy=structuredClone(bands),packed=source(region,bytes(100),copy);
copy.palette[1].min=-3;guard.fill(0);
assert.deepEqual(packed.config,bands);
assert(elevation.resolve(clone(packed),surface(all)).alt.values.every(v=>v===2));
for(const change of [{low:5100},{low:-Infinity},{ceiling:0},{plateau:101},{mountain:-1},{kind:'raw'},
  {extra:1},{unit:'ft'},{reverse:0},{palette:[bands.palette[0]]}])
  assert.throws(()=>source(raw,bytes(100),{...gray,...change}));
for(const palette of [[],[row('#334455',2,1)],[row('#AABBCC',0,1),row('#aabbcc',1,2)],
  [row('#AABBCC',-1,0,'water')],[row('red',1,2)],Array(33).fill(bands.palette[0])])
  assert.throws(()=>source(bytes(1),bytes(100),{...bands,palette}));
assert.throws(()=>source(raw,new Uint8Array(n-1)));
assert.throws(()=>source(raw,bytes(101)));
for(const id of [0,9,10])assert.throws(()=>source(bytes(id),bytes(100),bands));
assert.throws(()=>read(all,bytes(4),bytes(100),bands),/海陸/);
for(const change of [{version:2},{ignored:true},{quality:''},{values:packed.values.slice(0,-1)+'!'}])
  assert.throws(()=>elevation.resolve({...packed,...change},surface(all)));

// 真正的設定與地格。相同海岸不同高度來回重建，不得誤用前次水系和地格。
const save=r=>generate.snapshot(r,r.pick);
const input={...generate.defaults,width:w/64,height:h/64,seed:'高度還原 061',
  terrain:terrain.pack({w,h,land,confidence:bytes(100)}),divisions:[],elevation:source(raw),
  hydrology:{water:false,lakes:40}};
function same(a,b){
  assert.deepEqual(save(a),save(b));
  for(const field of ['terrain','land','z','types','walk','wet','q','rain','climate'])
    assert.deepEqual(a.pick[field],b.pick[field],field);
  for(const field of ['map','tiles','plants','ice'])
    assert.deepEqual(a.pick.data[field],b.pick.data[field],field);
  assert.deepEqual(a.divisions.zones,b.divisions.zones);
}
function replay(r,previous){
  const json=JSON.stringify(save(r),null,2);
  assert(Buffer.byteLength(json)<=terrain.fileLimit);
  same(r,generate.restore(JSON.parse(json),previous).result);
}
const first=generate.run(input),snapshot=clone(save(first));
assert(!contour.supports(first.c));
assert(first.pick.walk[high]&&!first.pick.walk[peak]);
assert.deepEqual(first.pick.z,ground.z);
assert(!first.pick.wet.some(Boolean));
assert.equal(snapshot.stages.elevation,1);
assert.equal(snapshot.stages.altitudeFlow,1);
assert(!Object.hasOwn(snapshot.settings.terrain.layers,'z'));
const inverted=generate.run({...input,elevation:source(raw,bytes(100),{...gray,reverse:true})},first);
assert.notDeepEqual(first.pick.z,inverted.pick.z);
assert.notDeepEqual(first.pick.data.tiles,inverted.pick.data.tiles);
replay(inverted);
replay(first,inverted);
same(first,generate.run(input,inverted));
const painted=generate.run({...input,terrain:terrain.pack({w,h,land:bandsLand}),
  elevation:source(indexes,bytes(100),bands)},first);
assert.deepEqual([...painted.pick.types.slice(90,94)],[2,1,1,0]);
assert.deepEqual(painted.pick.z,colored.z);
replay(painted);

const split=generate.run({...input,divisions:[{key:0,count:5}]},first);
assert.deepEqual(split.pick.z,first.pick.z);
assert.notDeepEqual(split.divisions.zones,first.divisions.zones);
const wet=generate.run({...split.c,hydrology:{water:true,lakes:60},density:100,rainSeed:17},split);
assert(wet.pick.wet.some(Boolean));
assert.deepEqual(wet.pick.land,land);
assert.deepEqual(wet.pick.z,first.pick.z);
const chilly=generate.run({...wet.c,environment:{...wet.c.environment,heat:10,vegetation:0}},wet);
assert.deepEqual(chilly.pick.z,wet.pick.z);
assert.deepEqual(chilly.pick.wet,wet.pick.wet);
assert.notDeepEqual(chilly.pick.climate.temperature,wet.pick.climate.temperature);
assert.equal(chilly.pick.data.plantCount,0);
replay(chilly,first);
assert.deepEqual(save(first),snapshot);
for(const k of ['elevation','altitudeFlow']){
  const bad=clone(snapshot);
  bad.stages[k]++;
  assert.throws(()=>generate.restore(bad),/版本/);
  delete bad.stages[k];
  assert.throws(()=>generate.restore(bad),/版本/);
}
for(const change of [{elevation:{...input.elevation,version:2}},{hydrology:{water:false,lakes:101}},
  {divisions:undefined},{contour:{}},{terrain:terrain.pack({w,h,land,z:ground.z})}])
  assert.throws(()=>generate.run({...input,...change},first));

// 最大區塊數。每列穿越三個色帶，包含精確的內插和可儲存的五個圖層。
const wide=23*64,tall=13*64,total=wide*tall;
const dry=new Uint8Array(total).fill(1),quality=new Uint8Array(total).fill(100);
const stripes=Uint8Array.from(dry,(_,i)=>i%wide<16?1:i%wide<wide-16?2:3);
const large={...input,width:23,height:13,
  terrain:terrain.pack({w:wide,h:tall,land:dry,locked:dry,confidence:quality}),
  elevation:source(stripes,quality,bands)};
const payload=JSON.stringify(large,null,2);
assert(Buffer.byteLength(payload)<terrain.fileLimit);
const restored=elevation.resolve(JSON.parse(payload).elevation,terrain.resolve(large.terrain).surface);
assert.equal(restored.z.length,1224704);
assert(restored.alt.heights.every((v,i)=>Number.isFinite(v)&&v===restored.alt.heights[i%wide]));
assert(restored.alt.heights[16]<restored.alt.heights[wide-17]);
if(process.argv.includes('--large'))replay(generate.run(large));
console.log('G61 PASS 灰階、分層設色、補值、坡脊與高原、設定重建、快取隔離及最大高度來源',Buffer.byteLength(payload),'bytes');
