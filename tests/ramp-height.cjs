'use strict';
// G72。共用一張 2 × 2 區塊的已知格網。陸地與水深刻度方向相反，色票交錯排列。
const assert=require('node:assert/strict');
const {generate}=require('./terrain66.cjs');
const {terrain,elevation,divisions,contour,heightPlan,heightRelief}=MapLab;
const w=128,h=128,n=w*h;
const row=(color,min,type='land',max=min)=>({color,type,min,max});
const palette=[row('#134087',3000,'water'),row('#31884A',-100),row('#7DD5F2',0,'water'),
  row('#AFC534',900),row('#000000',0,'ignore'),row('#FFFFFF',6000)];
const bands={kind:'bands',unit:'m',low:0,high:6000,reverse:false,palette,ceiling:6000,mountain:50,plateau:70};
const ramps={land:true,water:true},config={...bands,ramps};
assert.deepEqual(elevation.rampTable(config),{
  land:[{id:2,position:0},{id:4,position:32768},{id:6,position:65535}],
  water:[{id:1,position:0},{id:3,position:65535}]
});
const land=Uint8Array.from({length:n},(_,i)=>+(i%w<96));
const input={...generate.defaults,width:2,height:2,seed:'漸層校準 072',
  terrain:terrain.pack({w,h,land}),divisions:[],hydrology:{water:false,lakes:40}};
const {surface,inland}=terrain.resolve(input.terrain);
const quality=new Uint8Array(n).fill(100);
const positions=new Uint16Array(n+2).fill(65535).subarray(1,n+1);
const values=Uint8Array.from(land,t=>t?4:1);
for(let i=0;i<n;i++)positions[i]=land[i]?32768:0;
// 16384 正好等距，49152 則更近上限。水深刻度按降序內插。
positions.set([0,16384,16385,32768,49151,49152,65535,0x1234]);
values.set([2,2,4,4,4,6,6,2]);
positions.set([0,21845,43690,65535],96);
values.set([1,1,3,3],96);
const grid={values,quality,positions};
const copy=structuredClone(config),packed=elevation.pack(grid,copy);
copy.ramps.water=false;
assert.deepEqual(packed.config,config);
assert.equal(packed.version,2);
assert.equal(Buffer.from(packed.positions,'base64').readUInt16LE(14),0x1234);
const ref=elevation.reference(packed,surface);
assert.deepEqual(ref.alt.positions,positions);
assert.deepEqual([...ref.alt.heights.slice(0,4)],[-100,400,400+1000/32768,900]);
assert(Math.abs(ref.alt.heights[5]-(900+5100*16384/32767))<1e-9);
assert.equal(ref.alt.heights[6],6000);
assert.deepEqual([...ref.depth.slice(96,100)],[3000,2000,1000,0]);
assert.deepEqual([...ref.alt.heights.slice(96,100)],[-3000,-2000,-1000,0]);
const coast=elevation.reference({...packed,config:{...config,depth:'coast'}},surface);
assert.equal(coast.depth[96],100);
assert(!coast.alt.quality[96]&&coast.alt.quality[95]);
assert.deepEqual(coast.alt.positions,positions);
const marked=structuredClone(config);
marked.palette[3]=row('#AFC534',1200.25);
const edited=elevation.reference({...packed,config:marked},surface);
assert.equal(edited.alt.heights[1],550.125);
assert.equal(edited.alt.heights[3],1200.25);
const relative={...config,unit:'relative',ceiling:1,
  palette:palette.map(r=>({...r,min:r.min/6000,max:r.max/6000}))};
const scaled=elevation.reference({...packed,config:relative},surface);
assert.deepEqual(scaled.z,ref.z);
assert.deepEqual(scaled.depth,ref.depth);
const missing=elevation.pack({values:values.with(0,0),quality:quality.with(0,0),positions},config);
const filled=elevation.reference(missing,surface);
assert.equal(filled.alt.quality[0],0);
assert.equal(filled.alt.heights[0],ref.alt.heights[1]);

// 約束依各格內插高度展開，混用離散陸高和漸層水深時則保留陸高區間。
const plan=divisions.build(surface,input.seed,input.divisions);
function constrained(source,error=0){
  const c=heightPlan.model(heightPlan.configure({...input,elevation:source},
    {...heightPlan.defaults(source.config),error}));
  const b={w,h,s:w,contour:contour.runtime(c,plan)};
  return heightRelief.build(c,b,elevation.reference(source,surface),inland).surface;
}
const fixed=constrained(packed),relaxed=constrained(packed,180);
assert.deepEqual(fixed.z,ref.z);
assert.deepEqual(fixed.alt.heights,ref.alt.heights);
assert(!fixed.alt.movable.some(Boolean));
assert(relaxed.z.some((v,i)=>v!==ref.z[i]));
assert.deepEqual(relaxed.depth,ref.depth);
assert.deepEqual(relaxed.alt.positions,positions);
for(let i=0;i<n;i++)if(land[i]){
  const {heights,lower,upper}=relaxed.alt;
  assert.equal(lower[i],ref.alt.heights[i]-180);
  assert.equal(upper[i],ref.alt.heights[i]+180);
  assert(heights[i]>=lower[i]&&heights[i]<=upper[i]);
}
const mixed=structuredClone(config);
mixed.ramps.land=false;
mixed.palette[3]=row('#AFC534',700,'land',1100);
const waterOnly=positions.map((p,i)=>land[i]?0:p);
const limited=constrained(elevation.pack({...grid,positions:waterOnly},mixed));
assert.deepEqual([limited.alt.lower[3],limited.alt.upper[3]],[700,1100]);
assert.deepEqual(limited.depth,ref.depth);
const dry={...config,ramps:{land:true,water:false}};
const landOnly=positions.map((p,i)=>land[i]?p:0);
const dryRef=elevation.reference(elevation.pack({...grid,positions:landOnly},dry),surface);
assert.equal(dryRef.alt.heights[1],400);
assert.equal(dryRef.depth[97],3000);

// 版本、位置與色票不得各自矛盾。
const old=elevation.pack({values,quality},bands);
assert.equal(old.version,1);
assert(!Object.hasOwn(old,'positions'));
assert.throws(()=>elevation.pack(grid,bands),/位置/);
assert.throws(()=>elevation.pack(grid,mixed),/位置/);
for(const p of [undefined,values,positions.slice(1),positions.with(2,16384)])
  assert.throws(()=>elevation.pack({...grid,positions:p},config),/位置/);
assert.throws(()=>elevation.pack({...grid,values:values.with(1,0),quality:quality.with(1,0)},config),/位置/);
for(const bad of [{version:1},{positions:''},{positions:packed.positions.slice(2)},{config:bands}])
  assert.throws(()=>elevation.reference({...packed,...bad},surface));
for(const r of [null,{land:true},{land:true,water:0},{land:false,water:false}])
  assert.throws(()=>elevation.settings({...config,ramps:r}),/連續/);
for(const invalid of [palette.slice(0,2),mixed.palette,palette.with(3,row('#00FF00',6000)),
  palette.with(3,row('#00FF00',6200))])
  assert.throws(()=>elevation.settings({...config,palette:invalid}),/連續/);

// 只改位置，不換色票、海陸或校準，重播時也不能沿用舊高度。
const result=generate.run({...input,elevation:packed});
const json=JSON.parse(JSON.stringify(generate.snapshot(result,result.pick)));
assert.equal(json.stages.elevation,2);
assert.deepEqual(json.settings.elevation,packed);
assert.throws(()=>generate.restore({...json,stages:{...json.stages,elevation:1}}),/版本/);
json.settings.elevation.positions=elevation.pack({...grid,positions:positions.with(1,8192)},config).positions;
const changed=generate.restore(json,result).selected;
assert.equal(changed.terrain.alt.heights[1],150);
assert.notEqual(changed.z[1],result.pick.z[1]);
console.log('G72 PASS 漸層位置與刻度、海陸混合、重校、高度約束、版本檢查及快取隔離');
