'use strict';
// G41. A new island adds land. A river reroll may change runoff but not
// elevation, rain or any of the three pre-drainage land masks.
const assert=require('node:assert/strict');
const {generate,checkFlow,checkMap,config}=require('./terrain66.cjs');
const {equivalent}=require('./traffic68.cjs');
const {adjust,core}=MapLab;
const drains=checkFlow();
const run=(c,old)=>{
  const r=generate.run(c,old);
  checkMap(r);
  return r;
};
const a=run(generate.defaults);
const point={x:222,y:193,r:25,seed:234};
const one=run(adjust.add(a,point),a);
assert.deepEqual(generate.snapshot(one,one.list[1]),require('../docs/island-edit.json'));
assert.equal(one.b.manual.length,1);
const footprint=one.b.manualMask;
const area=footprint.reduce((sum,x)=>sum+x,0);
assert.equal(area,one.b.manual[0].body.length);
assert(footprint[point.y*a.b.w+point.x]);
assert.deepEqual(one.b.skeleton,a.b.skeleton);
assert.deepEqual(one.b.outline,a.b.outline);
for(const [j,v] of one.list.entries()){
  const old=a.list[j],g=core.groups(v.land,a.b.w,a.b.h);
  assert.equal(g.sizes[g.labels[one.b.manual[0].i]],area);
  assert(v.land.every((x,i)=>x===(old.land[i]|footprint[i])));
  assert.deepEqual(v.protect,old.protect);
  assert(v.rain.some((value,i)=>old.land[i]&&old.rain[i]!==value));
  assert(v.climate.humidity.some((value,i)=>old.land[i]&&old.climate.humidity[i]!==value));
  assert(v.types.some((t,i)=>footprint[i]&&t>=4));
  assert(v.types.some((t,i)=>t===2&&old.types[i]===0));
}
const two=run(adjust.add(one,{x:238,y:114,r:12,seed:394}),one);
assert.equal(two.b.manual.length,2);
assert.deepEqual(two.b.manual[0].body,one.b.manual[0].body);
assert.equal(one.b.manual.length,1);
assert.throws(()=>run(adjust.add(one,point),one),/太靠近/);
for(const bad of [{x:-1},{x:1},{x:5000},{y:1.5},{r:0},{r:1000},{seed:-1},{seed:'1'}])
  assert.throws(()=>run(adjust.add(a,{...point,...bad}),a),/島嶼/);
assert.throws(()=>run(adjust.add(a,{...point,x:101,y:134}),a),/陸地|通道/);
const snapshot=generate.snapshot(two,two.list[2]);
assert.equal(snapshot.stages.adjust,1);
assert(!Object.hasOwn(generate.snapshot(a,a.pick).stages,'adjust'));
assert.throws(()=>generate.restore({...snapshot,stages:{...snapshot.stages,adjust:0}}),/版本/);
assert.throws(()=>run({...two.c,version:'0.6.10'}),/版本/);
assert.throws(()=>run({...two.c,adjust:{...two.c.adjust,riverSeed:-1}}),/種子/);
assert.throws(()=>run({...two.c,adjust:{...two.c.adjust,islands:Array(33).fill(point)}}),/島嶼/);
const decoded=generate.restore(JSON.parse(JSON.stringify(snapshot)));
assert.equal(decoded.selected.id,'channel');
equivalent(decoded.result,two);
const reroll=(r,part)=>run(adjust.reroll(r,part,11111),r);
const river=reroll(two,'river'),ridge=reroll(two,'ridge'),eco=reroll(two,'climate'),plants=reroll(two,'plant');
for(const [j,v] of two.list.entries()){
  const flow=river.list[j],mountains=ridge.list[j],climate=eco.list[j],vegetation=plants.list[j];
  for(const next of [flow,mountains,climate,vegetation]){
    assert.deepEqual(next.land,v.land);assert.deepEqual(next.protect,v.protect);
  }
  assert.notDeepEqual(mountains.z,v.z);
  assert.deepEqual(flow.z,v.z);assert.deepEqual(flow.rain,v.rain);
  assert.notDeepEqual(flow.q,v.q);assert.notDeepEqual(flow.wet,v.wet);
  assert.equal(climate.q,v.q);assert.equal(climate.types,v.types);
  assert.notDeepEqual(climate.climate.temperature,v.climate.temperature);
  assert.equal(vegetation.climate,v.climate);
  for(const k of ['map','tiles','ice'])assert.deepEqual(vegetation.data[k],v.data[k]);
  assert.notDeepEqual(vegetation.data.plants,v.data.plants);
}
equivalent(run(river.c),river);
const shelf=reroll(a,'shelf'),coast=reroll(a,'coast');
assert.deepEqual(coast.b.skeleton,a.b.skeleton);
assert.notDeepEqual(coast.shore,a.shore);
assert.notDeepEqual(shelf.b.islet,a.b.islet);
assert.deepEqual(shelf.b.bigMask,a.b.bigMask);
assert(shelf.shore.every((x,i)=>x===a.shore[i]||shelf.b.islet[i]||a.b.islet[i]));
equivalent(run(shelf.c),shelf);
equivalent(run(a.c),a);
for(const key of ['A','B','D','E','mix']){
  const c=config(key==='mix'?'B':key,{version:'0.6.11',width:4,height:4},key==='mix'?{mix:[20,40,0,25,15]}:{});
  const original=run(c),updated=reroll(original,'river');
  for(const [j,v] of updated.list.entries()){
    assert.deepEqual(v.z,original.list[j].z);
    assert.deepEqual(v.land,original.list[j].land);
  }
}
console.log('G41 PASS 6 rerolls, 2 islands, 3 variants, 5 styles and mix,',drains(),'drainage checks');
