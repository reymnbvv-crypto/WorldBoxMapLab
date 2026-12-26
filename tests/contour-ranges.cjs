'use strict';
// G58。由問題示意圖的近似海岸重建，非玩家原始設定。固定 6 × 4、東亞型、自動一區。
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {generate}=require('./terrain66.cjs');
const {core,terrain,contour,contourRelief,divisions}=MapLab;
const example=require('../docs/peninsula.json');
const fresh=generate.restore(example).result;
const {w,h}=fresh.b,plan=fresh.divisions,k=plan.order[0],mass=plan.get(k);
const cape=i=>plan.labels[i]===k&&i%w>=93&&i>=120*w&&i<216*w;
const pixels=Array.from(plan.cells).filter(cape);
const mask=v=>v.types.map((t,i)=>+(cape(i)&&t>=7));
const save=r=>generate.snapshot(r,r.pick);
const switchTo=(r,revision)=>generate.run({...r.c,contour:contour.withRelief(r.c.contour,revision)},r);
function digest(v){
  const hash=createHash('sha256');
  for(const a of [v.z,v.types,v.wet,v.data.tiles,v.data.plants,Uint32Array.from(v.data.ice)])hash.update(a);
  return hash.digest('hex');
}
assert.equal(fresh.c.seed,'圖片世界 131G75D');
assert.deepEqual([w,h,plan.order.length,mass.count,pixels.length],[384,256,2,1,1927]);
assert.equal(pixels.filter(i=>plan.lines[i]).length,125);
assert(pixels.every(i=>plan.lines[i]!==2)&&mass.axis.tips.some(cape));
assert.equal(example.stages.contourRelief,2);
const old=switchTo(fresh,1);
assert(!Object.hasOwn(old.c.contour,'reliefVersion'));
assert.equal(old.b.stages.contourRelief,1);
// 由修改前的 12f725a 產生，包含高程、河湖、遊戲地格、植被和冰雪。
assert.equal(digest(old.pick),'ad7ef9f66b6a6b024ee7e374990061ac7c7ea3ded9702c8e6243cabea8860802');
assert(!mask(old.pick).some(Boolean));
assert(core.groups(mask(fresh.pick),w,h).max>50);
const upgraded=switchTo(old,2);
assert.equal(upgraded.divisions.lines,plan.lines);
assert.deepEqual(save(upgraded),example);
assert.equal(digest(upgraded.pick),digest(fresh.pick));
assert.notEqual(upgraded.pick.z,old.pick.z);
assert.equal(digest(generate.restore(save(old),upgraded).selected),digest(old.pick));
for(const [value,stage] of [[2,1],[undefined,2],[1,1],[3,3],[null,1],['2',2]]){
  const broken=structuredClone(example);
  if(value===undefined)delete broken.settings.contour.reliefVersion;
  else broken.settings.contour.reliefVersion=value;
  broken.stages.contourRelief=stage;
  assert.throws(()=>generate.restore(broken,old),/不相容|輪廓生成設定/);
}

// 只移除藍色骨架，保留主軸、原分區與種子，檢查它對半島山脈的直接影響。
function heights(c,plan){
  const {surface,inland}=terrain.resolve(c.terrain);
  const b={w,h,s:Math.min(w,h),contour:contour.runtime(c,plan)};
  return contourRelief.build(c,b,surface,inland).z;
}
const lines=plan.lines.map((v,i)=>plan.labels[i]!==k||v===2||i===mass.axis.from||i===mass.axis.to?v:0);
const trimmed={...plan,lines};
assert.deepEqual(heights(old.c,trimmed),old.pick.z);
const control=heights(fresh.c,trimmed);
assert(pixels.filter(i=>fresh.pick.types[i]>=7&&control[i]<=7100).length>50);

// 同一陸塊按「山脈與平原」20 次，獨立核對實際地格和另一座島的所有地表。
function trials(start){
  let r=start,mountain=0,far=0,hilly=0,plain=0;
  const other=Array.from(plan.cells).filter(i=>plan.labels[i]!==k);
  for(let j=1;j<=20;j++){
    r=generate.run(contour.roll(r.c,'ridge',mass.key),r);
    const a=start.pick,b=r.pick;
    assert.equal(r.divisions.lines,plan.lines);
    assert.deepEqual(r.divisions.zones,plan.zones);
    assert.deepEqual(b.land,a.land);
    assert(other.every(i=>a.z[i]===b.z[i]&&a.wet[i]===b.wet[i]&&a.q[i]===b.q[i]&&
      a.data.tiles[i]===b.data.tiles[i]&&a.data.plants[i]===b.data.plants[i]&&a.data.ice.has(i)===b.data.ice.has(i)));
    const mountains=mask(b);
    if(core.groups(mountains,w,h).max>=12)mountain++;
    if(!mountains.some(Boolean)){
      if(pixels.some(i=>b.types[i]===6))hilly++;
      else plain++;
    }
    if(pixels.some(i=>i%w>=114&&mountains[i]))far++;
  }
  const reloaded=generate.restore(save(r));
  assert.equal(digest(reloaded.selected),digest(r.pick));
  assert.equal(digest(generate.run(contour.reset(r.c,mass.key),r).pick),digest(start.pick));
  return {mountain,far,hilly,plain};
}
const legacy=trials(old),modern=trials(fresh);
assert.equal(legacy.plain,20);
assert(modern.mountain>=8&&modern.far>=6&&modern.hilly>0&&modern.plain>=2);

// 主軸止於西側，東邊有寬 45 格的半島，經骨架修剪後連藍色分支也沒有。
// 單一腹地不應永久壟斷山群，同一位置亦須有保留平原的機會。
function shelf(radius){
  const land=Uint8Array.from({length:w*h},(_,i)=>+(i%w<82||i%w<164&&Math.abs(Math.floor(i/w)-132)<radius));
  const c=contour.start({...generate.defaults,width:w/64,height:h/64,seed:'半島對照 半島'+radius,
    terrain:terrain.pack({w,h,land}),divisions:[]});
  return {c,shape:divisions.build({w,h,land},c.seed)};
}
const {c,shape}=shelf(23);
assert.equal(shape.get(1).count,1);
assert(shape.lines.every((v,i)=>!v||i%w<60));
let inland=c,independent=0;
for(let j=0;j<16;j++){
  const z=heights(inland,shape);
  const high=z.map((v,i)=>+(i%w>=110&&v>7100));
  if(core.groups(high,w,h).max>=20)independent++;
  inland=contour.roll(inland,'ridge',0);
}
assert(independent>=2&&independent<=14);

// 狹長的岬角即使開最高山勢，也不應被脊線封住。
for(const radius of [1,2,3]){
  const {c,shape}=shelf(radius);
  for(let j=0;j<5;j++){
    const mix=[0,1,2,3,4].map(n=>100*+(j===n));
    const z=heights({...c,contour:{...c.contour,relief:100,mix}},shape);
    assert(z.every((v,i)=>i%w<110||v<=7100));
  }
}
console.log('G58 PASS 大型半島 20 次重算',legacy,modern,'無骨架半島 16 次中有',independent,'次形成連片山地');
