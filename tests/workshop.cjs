'use strict';
// G75。雙岸、手動島嶼、海岸和局部重算交錯後，對照另一岸、原圖及 JSON 重播。
const assert=require('node:assert/strict');
const {generate}=require('./terrain66.cjs');
const {terrain,workshop,contour,core,elevation,islands}=MapLab;
const w=128,h=w,n=w*h,at=(x,y)=>y*w+x,west=at(18,64),east=at(108,64);
const land=Uint8Array.from({length:n},(_,i)=>+(i%w<44||i%w>=88));
const base={...generate.defaults,width:2,height:2,density:90,seed:'雙岸 075',
  terrain:terrain.pack({w,h,land}),divisions:[{key:0,count:2}]};
const source=generate.run(contour.start(base));
const group={...islands.defaults('single',75),x:65,y:62,r:7,terrain:'mountain'};
const coast={at:-1,strength:84,seed:731,shelf:0,shelfSeed:732,keepIslands:true};
const edit=(r,changes)=>generate.run({...r.c,workshop:{...(r.c.workshop||workshop.defaults()),...changes}},r);
const equal=(a,b,keys)=>{for(const key of keys)assert.deepEqual(a[key],b[key],key);};
const layers=['land','z','rain','q','wet','types','walk','water'];
function unchanged(a,b,where,keys=layers){
  for(const key of keys)assert(a[key].every((v,i)=>!where(i)||b[key][i]===v),'範圍外改變 '+key);
  assert(a.data.plants.every((v,i)=>!where(i)||b.data.plants[i]===v));
  assert(a.area.field.every((v,i)=>!where(i)||b.area.field[i]===v));
}
const built=edit(source,{groups:[group],coasts:[coast]});
const v=built.pick;
assert.equal(v.survey!==undefined,true);
assert(v.coastStats.added+v.coastStats.removed>20);
assert.equal(core.groups(v.land,w,h).sizes.length,4);
unchanged(source.pick,v,i=>i%w<32||i%w>=100);
assert(!('terrain' in built.c.workshop.origin));
assert.equal(built.divisions.sourceKey(built.divisions.labels[west]),0);
assert.equal(built.divisions.sourceKey(built.divisions.labels[at(65,62)]),-1);
assert.deepEqual(v.wet.filter((_,i)=>!!land[i]),source.pick.wet.filter((_,i)=>!!land[i]));
const partial=edit(built,{coasts:[coast,{...coast,at:west,seed:175}]});
unchanged(v,partial.pick,i=>i%w>=88);
assert.notDeepEqual(partial.pick.land,v.land);
const plants=edit(built,{rolls:[{at:west,plant:861}]});
equal(v,plants.pick,layers);
equal(v.data,plants.pick.data,['ice','tiles','map']);
assert.notDeepEqual(plants.pick.data.plants,v.data.plants);
unchanged(v,plants.pick,i=>i%w>=58);
const rain=edit(built,{rolls:[{at:west,rain:862}]});
equal(v,rain.pick,['land','z']);
assert.notDeepEqual(v.rain,rain.pick.rain);
unchanged(v,rain.pick,i=>i%w>=58);
const rivers=edit(built,{rolls:[{at:west,rain:862,river:342}]});
equal(rain.pick,rivers.pick,['land','z','rain']);
assert.notDeepEqual(rain.pick.wet,rivers.pick.wet);
const climate=edit(built,{rolls:[{at:east,climate:671}]});
equal(v,climate.pick,['land','z','rain','wet']);
assert.notDeepEqual(v.climate.temperature,climate.pick.climate.temperature);
const ridge=edit(built,{rolls:[{at:west,ridge:863}]});
assert.notDeepEqual(ridge.pick.z,v.z);
unchanged(v,ridge.pick,i=>i%w>=58);
const linked=edit(built,{linked:true});
assert.notEqual(linked.pick.rain[east],v.rain[east]);
assert.deepEqual(linked.pick.land,v.land);
const snap=JSON.parse(JSON.stringify(generate.snapshot(plants,plants.pick)));
const replay=generate.restore(snap).selected;
equal(plants.pick,replay,layers);
equal(plants.pick.data,replay.data,['ice','tiles','plants','map']);
equal(source.pick,generate.run(workshop.initial(plants.c)).pick,layers);
assert.deepEqual(source.pick.land,land);
delete snap.stages.workshop;
assert.throws(()=>generate.restore(snap),/階段版本/);
for(const change of [{rolls:[{at:west},{at:west}]},{version:2},{coasts:[{...coast,at:n}]},
  {groups:[{...group,x:10}]},{origin:{...built.c.workshop.origin,width:8}}]){
  assert.throws(()=>edit(built,change),/調整|島嶼|初始地圖/);
}

const gray={kind:'gray',unit:'m',low:0,high:5100,reverse:false,palette:[],ceiling:6000,mountain:50,plateau:70};
const height=generate.run({...base,hydrology:{water:false,lakes:40},
  elevation:elevation.pack({values:land.map(t=>t?90:0),quality:new Uint8Array(n).fill(100)},gray)});
const adjusted=edit(height,{coasts:[coast],groups:[group],rolls:[{at:-1,rain:874}]});
assert(!adjusted.pick.wet.some(Boolean));
assert.deepEqual(adjusted.c.elevation,height.c.elevation);
assert.deepEqual(Object.keys(adjusted.c.workshop.origin.elevation),['config']);
assert(height.pick.z.every((z,i)=>!land[i]||!adjusted.pick.land[i]||adjusted.pick.z[i]===z));
equal(generate.run(workshop.initial(adjusted.c)).pick,height.pick,layers);
console.log('G75 PASS 局部及連動重算、雙岸隔離、海岸與島嶼、忠實高度、初始圖及設定重播');
