'use strict';
// G55。固定 2A 的雙岸設定，檢查整條生成路徑、重算隔離與測點，不需要圖片檔。
const assert=require('node:assert/strict');
const {generate}=require('./terrain66.cjs');
const {terrain,contour}=MapLab;
const source=require('../docs/strait-divisions.json');
const original=structuredClone(source);
const save=r=>generate.snapshot(r,r.pick);
const run=(input,previous)=>generate.run(input,previous);
const fields=['land','types','before','walk','water','z','rain','down','filled','q','wet'];
const maps=v=>[...fields.map(k=>v[k]),v.climate.temperature,v.climate.humidity,v.climate.bank,
  v.area.field,v.area.lock,v.data.tiles,v.data.plants];
function same(a,b){
  assert.deepEqual(a.data.map,b.data.map);
  assert.deepEqual(a.data.ice,b.data.ice);
  assert.deepEqual(a.passes,b.passes);
  assert.deepEqual(a.survey.summary,b.survey.summary);
  const values=maps(b);
  maps(a).forEach((f,i)=>assert(f.every((x,j)=>x===values[i][j]),fields[i]||'ecology '+i));
}
function unchanged(r,n,k){
  const a=r.pick,b=n.pick,labels=r.divisions.labels;
  assert.deepEqual(a.data.map,b.data.map);
  assert.deepEqual(a.land,b.land);
  const values=maps(b);
  maps(a).forEach((f,i)=>assert(f.every((x,j)=>labels[j]===k||x===values[i][j]),'跨陸塊改動 '+(fields[i]||i)));
  const ice=v=>Array.from(v.data.ice).filter(i=>labels[i]!==k);
  assert.deepEqual(ice(a),ice(b));
  assert.deepEqual(a.passes.filter(i=>labels[i]!==k),b.passes.filter(i=>labels[i]!==k));
  assert(r.pick.data.tiles.some((x,i)=>x!==b.data.tiles[i]||a.data.plants[i]!==b.data.plants[i]));
}
function replay(r){
  const before=save(r),plain=JSON.parse(JSON.stringify(before)),{result,selected}=generate.restore(plain);
  assert.deepEqual(before,save(result));
  same(r.pick,selected);
  assert.deepEqual(r.divisions.zones,result.divisions.zones);
  assert.equal(selected,result.pick);
}
function paths(r,k){
  const {pick:v,b:{w},divisions:plan}=r;
  const a=v.survey.inspect(k),s=a.summary;
  assert.equal(a,v.survey.inspect(k));
  assert.equal(s.size,plan.sizes[k]);
  assert.equal(s.soil+s.coast+s.hills+s.mountains+s.rivers+s.lakes,s.size);
  assert(a.passes.every(i=>plan.labels[i]===k&&v.before[i]));
  for(const [route,mask] of [[a.road,v.walk],[a.ship,v.t.sea]]){
    const {cells,ends,steps,width,unavailable}=route;
    if(unavailable){assert.deepEqual(ends,[-1,-1]);assert.equal(steps,null);continue;}
    assert(ends[0]!==ends[1]&&ends.every(i=>mask[i]));
    if(route===a.ship)assert(ends.every(i=>!v.land[i]&&[i-w,i+w,i-1,i+1].some(j=>plan.labels[j]===k&&v.walk[j]&&Math.abs(i%w-j%w)<=1)));
    else assert(ends.every(i=>plan.labels[i]===k));
    if(steps===null){
      assert.equal(width,0);
      assert.equal(MapLab.routes.path(mask,w,...ends),null);
      if(route===a.road)assert(plan.labels[route.block]===k&&!v.walk[route.block]);
      continue;
    }
    assert.equal(steps,cells.length-1);
    assert(width>=1&&width<=16);
    assert.deepEqual([cells[0],cells.at(-1)],ends);
    assert(cells.every((i,p)=>mask[i]&&(!p||Math.abs(i%w-cells[p-1]%w)+Math.abs(Math.floor(i/w)-Math.floor(cells[p-1]/w))===1)));
  }
  return a;
}

const prev=generate.restore(source).result;
assert.deepEqual(save(prev),source);
// 同一雙岸範例分別驗證經典山系及多樣山系。
const revision=process.argv.includes('--classic')?1:2;
const locked=run(contour.start(prev.c,revision),prev);
assert(!locked.c.contour.water&&!locked.c.contour.release);
assert(!locked.pick.wet.some(Boolean));
assert(locked.pick.survey.summary.mountains>0);
assert.deepEqual(locked.pick.land,prev.pick.land);
assert.deepEqual(locked.divisions.zones,prev.divisions.zones);
assert.equal(locked.divisions.labels,prev.divisions.labels);
assert.notEqual(locked.divisions.zones,prev.divisions.zones);
assert.deepEqual(save(run(contour.stop(locked.c))),source);
assert.equal(locked.pick.survey.summary.size,prev.pick.t.landTotal);
replay(locked);
const wet={...locked.c,contour:{...locked.c.contour,water:true,release:true}};
const base=run(wet,locked),p=base.pick,f=base.c.contour;
const expected=structuredClone(require('../docs/strait-contour.json'));
if(revision===2){expected.settings.contour.reliefVersion=2;expected.stages.contourRelief=2;}
assert.deepEqual(save(base),expected);
assert.equal(locked.pick.z,p.z);
assert.notEqual(locked.pick.wet,p.wet);
assert.deepEqual(base.c.terrain,prev.c.terrain);
assert.equal(p.survey.summary.plants,p.data.plantCount);
assert(p.survey.summary.rivers>0&&p.survey.summary.lakes>0);
assert(p.land.every((x,i)=>x===prev.pick.land[i]&&(!p.wet[i]||x)&&(x||p.types[i]===prev.pick.types[i])));
assert(p.z.some((v,i)=>v!==prev.pick.z[i]));
assert(p.down.some((j,i)=>j>=0&&base.divisions.zones[i]!==base.divisions.zones[j]));
const [a,b]=base.divisions.order,key=base.divisions.get(a).key;
assert.equal(key,0);
const left=paths(base,a),right=paths(base,b);
assert.equal(left.road.reason,'河湖');
assert(left.ship.steps>0&&right.road.steps>0&&right.ship.steps>0);
assert.throws(()=>p.survey.inspect(0),/選取/);
replay(base);
for(const part of [...contour.parts,'all']){
  const old=save(base),local=run(contour.roll(base.c,part,key),base);
  assert.deepEqual(save(base),old);
  assert.deepEqual(local.c.contour.salts,f.salts);
  assert.equal(local.c.contour.local.length,1);
  assert.equal(local.c.seed,wet.seed);
  unchanged(base,local,a);
  replay(local);
  const top=['ridge','all'].includes(part);
  assert.equal(local.pick.z===p.z,!top);
  assert.equal(local.pick.q===p.q,!top&&part!=='river');
  if(part==='plant'){
    assert.equal(local.pick.climate,p.climate);
    assert.equal(local.pick.t,p.t);
    assert.equal(local.pick.area.field,p.area.field);
    assert.notEqual(local.pick.area.warnings,p.area.warnings);
    assert.deepEqual(local.pick.data.tiles,p.data.tiles);
    assert.deepEqual(local.pick.data.ice,p.data.ice);
  }
  if(part==='river')assert(local.pick.wet.some((x,i)=>x!==p.wet[i]));
  const reset=run(contour.reset(local.c,key),local);
  same(p,reset.pick);
  assert.deepEqual(save(reset),old);
}
const other=base.divisions.get(b).key;
const twice=contour.roll(contour.roll(base.c,'plant',other),'ridge',key);
assert.deepEqual(twice,contour.roll(contour.roll(base.c,'ridge',key),'plant',other));
const globalRun=run(contour.roll(twice,'climate'),base);
assert.equal(globalRun.c.contour.salts.climate,1);
assert.deepEqual(globalRun.c.contour.local.map(x=>x.key),[key,other]);
replay(globalRun);
same(p,run(contour.reset(globalRun.c),globalRun).pick);
const split=run({...wet,divisions:[{key,count:9},{key:other,count:3}]},base);
unchanged(base,split,a);
replay(split);
const auto=run({...wet,divisions:[]},split);
replay(auto);
assert.deepEqual(auto.divisions.zones,auto.divisions.natural);
const bOnly=run({...wet,divisions:[{key:other,count:9}]},auto);
unchanged(auto,bOnly,b);
replay(bOnly);
const climate=run({...wet,latitude:'polar',environment:{...wet.environment,heat:16}},base);
assert.equal(climate.pick.z,p.z);
assert.equal(climate.pick.q,p.q);
assert.notDeepEqual(climate.pick.climate.temperature,p.climate.temperature);
replay(climate);
const zones=run({...wet,environment:{...wet.environment,mode:'ratio',zones:[{id:8,x:16,y:147,r:125}]}},base);
assert.equal(zones.pick.climate,p.climate);
assert.notEqual(zones.pick.area.field,p.area.field);
replay(zones);
const bare=run({...zones.c,environment:{...zones.c.environment,vegetation:0,snow:0}},zones);
assert.equal(bare.pick.area.field,zones.pick.area.field);
assert(!bare.pick.data.plantCount&&!bare.pick.data.ice.size);
replay(bare);
const renew=run({...bare.c,environment:{...bare.c.environment,biomeSeed:33122,transition:57}},bare);
assert.notEqual(renew.pick.area.field,bare.pick.area.field);
replay(renew);
const wind=run({...wet,environment:{...wet.environment,wind:'S'}},base);
assert.equal(wind.pick.z,p.z);
assert.notEqual(wind.pick.q,p.q);
assert(wind.pick.rain.some((x,i)=>x!==p.rain[i]));
const mix=run({...wet,contour:{...f,mix:[34,17,23,1,2],spread:99}},base);
assert.notEqual(mix.pick.z,p.z);
assert.notEqual(mix.pick.q,p.q);
replay(mix);
const changedSeed=run({...wet,seed:'雙岸海峽 2'},base);
assert(changedSeed.pick.z.some((x,i)=>p.z[i]!==x));
assert.deepEqual(changedSeed.pick.land,p.land);
assert.deepEqual(save(run(contour.stop(changedSeed.c))),source);
// 變更鎖定或水深也可從舊快取重新計算，局部鎖定不許用整圖開關解除。
const grid=terrain.unpack(base.c.terrain);
const lockedCells=grid.locked.map((x,i)=>+(p.wet[i]&&i%2===0));
const depth=grid.land.map(x=>x?0:1);
const partial=run({...wet,terrain:terrain.pack({...grid,locked:lockedCells,depth:Uint16Array.from(depth)}),
  contour:{...f,release:false}},base);
assert.equal(partial.pick.z,p.z);
assert.notEqual(partial.pick.wet,p.wet);
assert(lockedCells.some(Boolean)&&partial.pick.wet.every((x,i)=>!x||!lockedCells[i]));
assert(partial.pick.types.every((x,i)=>grid.land[i]||x===2));
assert.throws(()=>run({...partial.c,contour:f}),/鎖定/);
replay(partial);

// 來源限制與階段版本不可繞過。拒絕壞設定後，原圖仍能一字不變地重存。
const bad=patch=>assert.throws(()=>run({...wet,contour:{...f,...patch}},base));
for(const x of [{mix:[0,0,0,0,0]},{mix:[1,2]}, {passes:6},{spread:101},{relief:4.5},{lakes:-1},
  {water:1},{release:false},{origin:null},{salts:{...f.salts,plant:-1}},{local:[{key,...f.salts}]},
  {local:[{key:1,...f.salts,climate:1}]},{local:[twice.contour.local[0],twice.contour.local[0]]},
  {local:[{key:grid.land.indexOf(0),...f.salts,river:1}]},{unknown:0}])bad(x);
assert.throws(()=>run({...generate.defaults,contour:f}),/原始地形/);
assert.throws(()=>contour.roll(wet,'coast'),/輪廓/);
for(const height of [{z:p.z},{minZ:new Uint16Array(p.z.length),maxZ:p.z}]){
  const defined={...prev.c,terrain:terrain.pack({...grid,...height})};
  assert(!contour.supports(defined));
  assert.throws(()=>contour.start(defined),/指定高度/);
  assert.throws(()=>run({...defined,contour:locked.c.contour}),/指定高程/);
}
for(const stage of Object.keys(contour.revisions)){
  const snap=save(base);
  snap.stages[stage]++;
  assert.throws(()=>generate.restore(snap,base),/不相容/);
  delete snap.stages[stage];
  assert.throws(()=>generate.restore(snap,base),/不相容/);
  assert.throws(()=>generate.restore({...source,stages:{...source.stages,[stage]:1}}),/不相容/);
}
split.divisions.set(a,5);
assert.throws(()=>save(split),/分區/);
assert.deepEqual(save(prev),source);
assert.deepEqual(source,original);

const w=128,h=128;
function small(fn,options={}){
  const land=Uint8Array.from({length:w*h},(_,i)=>+fn(i%w,Math.floor(i/w)));
  const c=contour.start({...generate.defaults,width:2,height:2,terrain:terrain.pack({w,h,land}),...options});
  const r=run(c);
  replay(r);
  return r;
}
const ocean=small(()=>false);
assert.equal(ocean.pick.survey.summary.size,0);
assert.equal(ocean.divisions.order.length,0);
const dot=small((x,y)=>x===0&&y===0);
const single=paths(dot,1);
assert(single.road.unavailable&&single.ship.unavailable);
const full=small(()=>true);
assert(paths(full,1).ship.unavailable);
const cut=small(x=>x>=60&&x<68,{density:0});
assert.equal(paths(cut,1).ship.steps,null);
const loop=small((x,y)=>x<56||x>=72||y<56||y>=72,{density:0});
assert(paths(loop,1).ship.unavailable);
const two=small((x,y)=>x<64&&y<64||x>=64&&y>=64);
assert.equal(two.divisions.order.length,2);
unchanged(two,run(contour.roll(two.c,'all',0),two),1);
console.log('G55 PASS 山系版本',revision,'輪廓重播、局部與全圖重算、相依圖層、測點、局部鎖定及錯誤拒絕');
