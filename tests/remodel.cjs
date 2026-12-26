'use strict';
// G82。相同的雙岸與一條海峽，從輪廓、高度和舊版調整三條路徑進入重塑。
const assert=require('node:assert/strict');
const {generate}=require('./terrain66.cjs');
const {terrain,contour,workshop,remodel,ocean,elevation,heightPlan,core,islands}=MapLab;
const w=128,h=w,n=w*h,west=w*64+22;
const land=Uint8Array.from({length:n},(_,i)=>+(i%w<44||i%w>=88));
const base={...generate.defaults,width:2,height:2,density:90,seed:'雙岸 082',
  terrain:terrain.pack({w,h,land}),divisions:[{key:0,count:2}]};
const legacy=generate.run(contour.start(base));
const source=generate.run({...legacy.c,ocean:ocean.defaults()});
const shape={...remodel.defaults(),coast:96,interior:91,coastSeed:731,landSeed:732};
const guards=[{x:42,y:64,r:15},{x:96,y:100,r:12}];
const sea={...ocean.defaults(),mode:'natural',seed:833,shelf:64,variation:86};
const edit=(r,changes)=>generate.run({...r.c,workshop:{...workshop.defaults(),guards:[],reshapes:[],
  sea:null,...r.c.workshop,version:2,...changes}},r);
const layers=['land','z','rain','q','wet','walk','water'];
function equal(a,b,keys){for(const key of keys)assert.deepEqual(a[key],b[key],key);}
function unchanged(a,b,where){
  for(const key of [...layers,'types'])assert(a[key].every((v,i)=>!where(i)||b[key][i]===v),'保留區內改變 '+key);
  for(let i=0;i<n;i++)if(where(i)){
    assert.equal(a.data.map[a.data.tiles[i]],b.data.map[b.data.tiles[i]],'tile '+i);
    assert.equal(a.data.plants[i],b.data.plants[i]);
    assert.equal(a.data.ice.has(i),b.data.ice.has(i));
    assert.equal(a.area.field[i],b.area.field[i]);
  }
}
function replay(r){
  const snap=JSON.parse(JSON.stringify(generate.snapshot(r,r.pick)));
  const v=generate.restore(snap).selected;
  equal(v,r.pick,[...layers,'types']);equal(v.data,r.pick.data,['ice','tiles','plants','map']);
  if(r.pick.terrain.depth)equal(v.terrain,r.pick.terrain,['depth']);
  return snap;
}
const water=edit(legacy,{sea});
equal(legacy.pick,water.pick,layers);unchanged(legacy.pick,water.pick,i=>land[i]);
assert.notDeepEqual(water.pick.types,legacy.pick.types);
const oceanSnap=replay(water);
assert.equal(oceanSnap.stages.ocean,1);delete oceanSnap.stages.ocean;
assert.throws(()=>generate.restore(oceanSnap),/階段版本/);
const active=edit(source,{reshapes:[shape],guards,sea}),v=active.pick;
const fixed=remodel.mask({w,h},guards);
unchanged(source.pick,v,i=>fixed[i]);
assert(v.terrain.depth.every((d,i)=>!fixed[i]||d===source.pick.terrain.depth[i]));
assert.equal(core.groups(v.land,w,h).sizes.length,3);
assert.equal(active.divisions.sourceKey(active.divisions.labels[west]),0);
assert(v.remodelStats.added+v.remodelStats.removed>500&&v.remodelStats.changedWater>0);
assert(v.remodelStats.raised>1000&&v.remodelStats.lowered>1000);
assert.equal(v.remodelStats.protected,fixed.reduce((a,t)=>a+t,0));
const snap=replay(active);
assert.equal(snap.stages.workshop,2);assert.deepEqual(snap.settings.workshop.guards,guards);
const initial=generate.run(workshop.initial(active.c));
unchanged(source.pick,initial.pick,()=>true);
const repeat=edit(active,{sea:{...sea,seed:891}}),seaAgain=repeat.pick;
assert.equal(v.z,seaAgain.z);assert.equal(v.rain,seaAgain.rain);replay(repeat);
equal(v,seaAgain,layers);equal(v.data,seaAgain.data,['ice','plants']);
assert.notDeepEqual(v.terrain.depth,seaAgain.terrain.depth);
const landAgain=edit(active,{reshapes:[{...shape,landSeed:750}]}).pick;
assert.deepEqual(v.land,landAgain.land);assert.notDeepEqual(v.z,landAgain.z);
const local=edit(source,{reshapes:[{...shape,at:west}]}),a=local.pick;
unchanged(a,source.pick,i=>i%w>=88);
const full=edit(local,{chain:true}).pick;
assert.deepEqual(full.land,a.land);assert.notEqual(full.rain[100+w*64],a.rain[100+w*64]);
const coast=edit(source,{reshapes:[{...shape,interior:0}]}).pick;
assert(coast.z.every((z,i)=>!land[i]||!coast.land[i]||z===source.pick.z[i]));
const mountains=edit(source,{reshapes:[{...shape,coast:0,style:'A',water:'off'}]}).pick;
assert.deepEqual(mountains.land,land);assert.notDeepEqual(mountains.z,source.pick.z);
assert(!mountains.wet.some(Boolean));
const changed=edit(active,{rolls:[{at:-1,plant:45}]}).pick;
equal(changed,v,[...layers,'types']);assert.notDeepEqual(v.data.plants,changed.data.plants);
const rivers=edit(local,{rolls:[{at:west,river:76}]}).pick;
equal(rivers,a,['land','z','rain']);assert.notDeepEqual(a.wet,rivers.wet);
const group={...islands.defaults('single',75),x:65,y:62,r:7,terrain:'mountain'};
const prior=generate.run({...legacy.c,workshop:{...workshop.defaults(),groups:[group]}});
const after=edit(prior,{reshapes:[shape],sea});
unchanged(prior.pick,after.pick,i=>i%w>=56&&i%w<=74&&prior.pick.land[i]);replay(after);
const config={kind:'gray',unit:'m',low:0,high:5100,reverse:false,palette:[],ceiling:6000,mountain:50,plateau:70};
const gray={...base,hydrology:{water:false,lakes:40},ocean:ocean.defaults(),
  elevation:elevation.pack({values:land.map((t,i)=>t?65+Math.floor(i/w):0),quality:new Uint8Array(n).fill(100)},config)};
const height=generate.run(gray),relief={...shape,coast:0};
const exact=edit(height,{reshapes:[relief]});
equal(exact.pick,height.pick,['z','wet','types']);
const loose=edit(height,{reshapes:[{...relief,limits:false,water:'on'}]});
assert.notDeepEqual(height.pick.z,loose.pick.z);assert(loose.pick.wet.some(Boolean));
assert.deepEqual(height.c.elevation,loose.c.elevation);replay(loose);
const limited=generate.run(heightPlan.configure(gray,{...heightPlan.defaults(config),unit:'m',error:150}));
const {alt}=edit(limited,{reshapes:[relief]}).pick.terrain;
assert(alt.heights.some((z,i)=>land[i]&&z!==alt.reference[i]));
assert(alt.heights.every((z,i)=>!land[i]||Math.abs(z-alt.reference[i])<=150.001));
for(const invalid of [{guards:[{x:-1,y:0,r:2}]},{guards:Array(33).fill(guards[0])},{chain:'yes'},
  {reshapes:[shape,shape]},{reshapes:[{...shape,landSeed:-1}]},{reshapes:[{...shape,style:'X'}]},
  {sea:{...sea,link:101}},{reshapes:[{...shape,coast:101}]}])assert.throws(()=>edit(active,invalid),/設定|調整|參數/);
console.log('G82 PASS 分層重抽、局部與連動、保護區、手動島嶼、水深獨立、標尺限制與設定重播');
