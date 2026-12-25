'use strict';
// G35. Cache boundaries, gates, land budget, proportional sizing, climate.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {cfg,version,out}=require('./terrain610.cjs');
const {checkMap,checkFlow}=require('./terrain66.cjs');
const {equivalent,readings}=require('./traffic68.cjs');
const {generate,insular,core}=MapLab;
const count=checkFlow(),rows=[];
function run(c,cache){
  const r=generate.run(c,cache);
  checkMap(r);
  for(const v of r.list){
    for(const p of v.t.big||[]){
      assert(v.land[p.anchor]&&v.land[p.i]);
      if(p.intact&&p.sea)assert(p.gap>=1);
    }
    if(r.b.bigMask)assert(!v.protect.some((t,i)=>t&&r.b.bigMask[i]));
  }
  rows.push({seed:c.seed,key:c.style.mix.indexOf(100),count:c.islandCount,scale:c.islandScale,latitude:c.latitude,
    lock:c.lock,land:c.land,selected:r.pick.id,errors:r.pick.reasons,big:r.pick.t.big});
  return r;
}
const c=cfg('B',{islandCount:1,islandScale:'regular',islands:0});
for(const invalid of [{islandCount:-2},{islandCount:5},{islandCount:1.5},{islandPlain:1},{islandRange:'x'},
  {islandScale:'constructor'},{latitude:'northwest'}])assert.throws(()=>generate.run({...c,...invalid}));
const base=run(c),a=base.list[0],empty=run({...c,islandCount:0},base);
assert.equal(empty.b.big.length,0);assert(!base.b.islet.some(Boolean));
for(const islandCount of [1,2,3,4]){
  const r=islandCount===1?base:run({...c,islandCount},base),v=r.list[0];
  assert.equal(v.t.big.length,islandCount);
  assert(v.t.big.every(p=>p.intact&&p.range&&p.port&&p.sea));
  assert.equal(v.t.landTotal,empty.list[0].t.landTotal);
}
for(const islandScale of Object.keys(insular.bands)){
  const r=run({...c,islandScale},base);
  assert.equal(r.list[0].t.big.length,1);
  assert(r.list[0].t.big[0].range&&r.list[0].t.big[0].size===islandScale);
}
const rough=run({...c,islandPlain:false},base);
assert.deepEqual(a.land,rough.list[0].land);assert.notDeepEqual(a.z,rough.list[0].z);
const blocked=run(cfg('A',{land:95,count:1,islandCount:4,islandScale:'giant'}));
assert(blocked.list.every(v=>v.reasons.some(s=>s.includes('0 / 4'))));
const temps={};
for(const latitude of ['world','tropic','north','south','polar']){
  const option={...c,latitude},r=run(option,base),v=r.list[0];
  const t=v.climate.temperature,n=t.length/4;
  assert.equal(v.z,a.z);assert.equal(v.q,a.q);assert.equal(v.types,a.types);
  const avg=x=>x.reduce((a,b)=>a+b)/x.length;
  temps[latitude]=[avg(t.slice(0,n)),avg(t.slice(-n))];
  equivalent(r,run(option));
}
assert(temps.north[0]>temps.north[1]&&temps.south[0]<temps.south[1]);
assert(temps.tropic.every((t,i)=>t>temps.world[i]&&t>temps.polar[i]));
const reroll=run({...c,coastSeed:83},base);
assert.notEqual(reroll.model,base.model);assert.equal(reroll.b.draft||reroll.b.outline,base.b.draft||base.b.outline);
equivalent(reroll,run(reroll.c));equivalent(base,run(c));
const rank=run({...c,style:{...c.style,weights:[35,20,15,20,10]}},base);
assert.equal(a.data,rank.list[0].data);
const density=run({...c,density:85,riverWidth:4},base);
assert.deepEqual(a.land,density.list[0].land);assert.deepEqual(a.q,density.list[0].q);
const snap=generate.snapshot(base,base.list[1]);
for(const key of ['islands','latitude','scoring','shoreline'])assert.throws(()=>generate.restore({...snap,stages:{...snap.stages,[key]:0}}));
const old=run({...c,version:'0.6.9'},base);
for(const k of Object.keys(insular.defaults))assert(!Object.hasOwn(old.c,k));
equivalent(generate.restore(snap,old).result,base);
const locked=run({...c,lock:'land'},base);
equivalent(base,locked);assert.deepEqual(readings(base),readings(locked));
for(const lock of ['water','split']){
  const r=run({...c,lock,channel:9,bay:'double'},base),v=r.list[2];
  assert.equal(v.t.big.length,1);assert(!v.reasons.length);
  const p=v.t.big[0],g=core.groups(v.land,r.b.w,r.b.h);
  assert.equal(p.ratio,g.sizes[g.labels[p.i]]/g.sizes[g.labels[p.anchor]]);
  assert(p.range&&p.intact);assert(v.t.ship.width>=9);
}
if(process.argv.includes('--stage')){
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'G35.json'),JSON.stringify({version,temps,drains:count(),rows},null,2)+'\n');
}
console.log('G35 PASS',rows.length,count(),temps);
