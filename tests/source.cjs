'use strict';
// G43. Hand-authored tile grids, independent of the random coast planner.
const assert=require('node:assert/strict');
const {generate}=require('./terrain66.cjs');
const {equivalent}=require('./traffic68.cjs');
const {terrain,core}=MapLab;
const w=128,h=128,n=w*h,at=(x,y)=>y*w+x;
const u8=()=>new Uint8Array(n),u16=()=>new Uint16Array(n);
const base={...generate.defaults,width:2,height:2,seed:'晨星 5',density:0};
const run=(grid,extra={},cache)=>generate.run({...base,terrain:terrain.pack({w,h,...grid}),...extra},cache);
const clone=x=>JSON.parse(JSON.stringify(x));

// The western half reaches three borders. One summit, one below-spill basin,
// one strip of measured seafloor. The view must not leak its backing bytes.
const land=new Uint8Array(n+2).fill(255).subarray(1,n+1);
const z=u16(),depth=u16(),locked=u8(),confidence=u8(),river=u8(),biome=u8();
const peak=at(9,0),pit=at(31,64);
for(let i=0;i<n;i++){
  land[i]=+(i%w<64);
  z[i]=land[i]*2000;
}
z[peak]=0x3456;z[pit]=0;
depth.set([0,200,201,2000,2001,65535],64);
locked[peak]=1;confidence[peak]=100;river[at(61,48)]=1;biome[at(2,3)]=23;
const grid={w,h,land,z,depth,locked,confidence,river,biome,minZ:z.slice(),maxZ:z.slice()};
const input=terrain.pack(grid);
assert.equal(Buffer.from(input.layers.land,'base64').length,n);
assert.equal(Buffer.from(input.layers.z,'base64').readUInt16LE(peak*2),0x3456);
assert.deepEqual(terrain.unpack(clone(input)),grid);
const first=generate.run({...base,terrain:input}),v=first.pick;
assert.equal(first.list.length,1);
assert.equal(v.id,'natural');
assert.equal(v.score,null);
assert.deepEqual(v.terrain,grid);
assert.equal(v.land,v.terrain.land);
assert.equal(v.z,v.terrain.z);
assert.equal(v.t.landTotal,n/2);
assert.equal(v.t.oceanCount,1);
assert.deepEqual([...v.types.slice(64,70)],[2,2,1,1,0,0]);
assert.equal(v.types[peak],8);
assert.equal(v.wet[pit],2);
assert.equal(v.z[pit],0);
assert.equal(v.types[pit],2);
const saved=clone(generate.snapshot(first,v));
assert.equal(saved.stages.terrain,1);
assert(!Object.hasOwn(saved.settings,'divisions')&&!Object.hasOwn(saved.stages,'divisions'));
// G49。河湖前的地格仍屬同一塊陸地。分區設定不允許未標版或暗中落回隨機世界。
assert.equal(first.divisions.labels[pit],1);
first.divisions.set(1,4);
const edited=generate.snapshot(first,v);
assert.deepEqual(edited.settings.divisions,[{key:0,count:4}]);
assert.equal(edited.stages.divisions,1);
const copy=generate.restore(clone(edited),first);
equivalent(first,copy.result);
assert.deepEqual(copy.result.divisions.zones,first.divisions.zones);
assert.deepEqual(copy.result.divisions.get(1).regions,first.divisions.get(1).regions);
assert.throws(()=>generate.restore({...saved,stages:edited.stages}),/版本/);
assert.throws(()=>generate.restore({...edited,stages:saved.stages}),/版本/);
assert.throws(()=>generate.run({...generate.defaults,divisions:[]}),/外部地形/);
edited.settings.divisions[0].count=16;
assert.equal(first.divisions.get(1).count,4);
first.divisions.set(1,null);
assert.deepEqual(generate.snapshot(first,v),saved);
assert(!('style' in saved.settings||'land' in saved.settings));
assert.deepEqual(saved.settings.terrain,input);
const replay=generate.restore(clone(saved),first);
equivalent(first,replay.result);
assert.deepEqual(replay.selected.terrain,grid);
// Neither caller mutation nor a returned snapshot may edit the next replay.
input.layers.land='';input.w=0;terrain.unpack(saved.settings.terrain).land.fill(1);
generate.snapshot(first,v).settings.terrain.layers.z='';
assert.deepEqual(generate.snapshot(first,v),saved);
const dry=run({...grid,locked:locked.map((a,i)=>i===pit?1:a)},{},first);
assert.equal(dry.pick.wet[pit],0);
assert.deepEqual(dry.pick.z,z);
assert.equal(v.wet[pit],2);
equivalent(run(grid,{land:10}),run(grid,{land:95}));
const moved=run({land,z:z.map((a,i)=>i===peak?2000:a)},{},first);
assert.equal(moved.pick.types[peak],4);
assert.equal(v.types[peak],8);

// A one-cell sea channel, enclosed lake and one-cell island survive a mask-only replay.
const mask=Uint8Array.from({length:n},(_,i)=>+(i%w!==61&&i%w<108));
mask[at(28,65)]=0;mask[at(123,9)]=1;
const basic=run({land:mask},{},moved);
assert.deepEqual(basic.pick.land,mask);
assert.equal(basic.pick.t.counts[1],2);
assert.equal(basic.pick.t.islands,1);
assert.equal(basic.pick.t.oceanCount,2);
assert(!basic.pick.t.sea[at(28,65)]&&basic.pick.t.sea[at(61,47)]);
assert(basic.pick.z.every((e,i)=>mask[i]?e>=300&&e<=3000:e===0));
const only=clone(generate.snapshot(basic,basic.pick));
assert.deepEqual(Object.keys(only.settings.terrain.layers),['land']);
equivalent(basic,generate.restore(only).result);
const bounds=run({land,minZ:Uint16Array.from(land,t=>t*4700),maxZ:Uint16Array.from(land,t=>t*5200)});
assert(bounds.pick.z.every((e,i)=>land[i]?e>=4700&&e<=5200:e===0));
assert(!Object.hasOwn(bounds.c.terrain.layers,'z'));
for(const fill of [0,1]){
  const r=run({land:u8().fill(fill)},{density:100});
  assert.equal(r.pick.t.landTotal,n*fill);
  assert.equal(r.pick.data.water,n*(1-fill));
  assert(!r.pick.wet.some(Boolean));
  assert(r.pick.q.every(Number.isFinite));
}
const original=generate.run(base);
assert.equal(original.list.length,3);
for(const variant of original.list){
  assert.deepEqual(terrain.unpack(terrain.pack(variant.terrain)),variant.terrain);
  assert.equal(variant.terrain.land,variant.land);
  assert.equal(variant.terrain.z,variant.z);
}
equivalent(original,generate.run(base,first));
equivalent(first,generate.restore(saved,original).result);
assert(!Object.hasOwn(generate.snapshot(original,original.pick).stages,'terrain'));

// Reject incompatible inputs before using cached data or accepting a new world.
for(const invalid of [
  {},{w,h},{w:129,h,land},{w:64,h,land},{w:23*64,h:14*64,land},
  {w,h,land:[]},{w,h,land:u16()},{w,h,land:land.subarray(1)},
  {w,h,land:u8().fill(2)},{...grid,z:u8()},{...grid,z:u16().fill(16641)},
  {w,h,land,minZ:z},{w,h,land,maxZ:z},{w,h,land,minZ:z,maxZ:u16()},
  {...grid,minZ:u16(),maxZ:u16()},{w,h,land,depth:u16().fill(1)},
  {w,h,land,z:u16().fill(2)},{w,h,land,river:u8().fill(1)},
  {...grid,confidence:u8().fill(101)},{...grid,biome:u8().fill(24)},
  {...grid,locked:u8().fill(2)},{...grid,other:land}
])assert.throws(()=>terrain.pack(invalid),/地形|區塊|尺寸|高度/);
const good=saved.settings.terrain;
for(const bad of [null,{...good,version:2},{...good,w:192},{...good,extra:1},
  ...[null,[],{},'bad',{unknown:true}, {land:good.layers.land.slice(4)},
    {land:'!'+good.layers.land.slice(1)},{land:Buffer.alloc(n,2).toString('base64')}].map(layers=>({...good,layers}))
])assert.throws(()=>generate.run({...base,terrain:bad},first),/地形/);
for(const bad of [{version:'0.6.10'},{adjust:{}},{lock:'land'},{strict:true},{width:3},{boundary:'extend'},{islandCount:1}])
  assert.throws(()=>generate.run({...saved.settings,...bad},first),/地形/);
for(const bad of [
  {...saved,settings:base},{...saved,variant:'bridge'},
  ...[{}, {...saved.stages,terrain:0},{...saved.stages,adjust:1}].map(stages=>({...saved,stages}))
])assert.throws(()=>generate.restore(bad,original),/版本/);
assert.equal(core.groups(v.land,w,h).total,n/2);
console.log('G43 PASS terrain v1, 9 layers, bounds, depth, locks, edges, islands, replay and source isolation');

if(process.argv.includes('--large')){
  // Worst-case encoded size, without depending on data compressibility.
  const w=23*64,h=13*64,land=Uint8Array.from({length:w*h},(_,i)=>+(i%w<w*.54));
  const z=Uint16Array.from(land,t=>t*2500),depth=Uint16Array.from(land,t=>t?0:5000);
  const all={w,h,land,z,depth,minZ:z,maxZ:z,locked:land,river:land,biome:land,confidence:land.map(()=>100)};
  const r=generate.run({...generate.defaults,width:23,height:13,terrain:terrain.pack(all)});
  const json=JSON.stringify(generate.snapshot(r,r.pick),null,2);
  assert(Buffer.byteLength(json)<terrain.fileLimit);
  const {result,selected}=generate.restore(JSON.parse(json));
  assert.deepEqual(selected.terrain,all);
  equivalent(r,result);
  console.log('G43 PASS',w*h,'tiles, 9 arrays,',Buffer.byteLength(json),'bytes with indentation');
}
