'use strict';
// G65。兩張 2 × 2 區塊的合成來源共用一條窄海峽。兩岸僅對角相接，首格包括索引 0。
const assert=require('node:assert/strict');
const {generate}=require('./terrain66.cjs');
const {terrain,elevation,heightPlan,divisions,contour,heightRelief}=MapLab;
const w=128,h=128,n=w*h,top=16640,at=(x,y)=>y*w+x;
const land=Uint8Array.from({length:n},(_,i)=>+(i%w!==(i<64*w?64:63)));
const quality=new Uint8Array(n).fill(100);
const base={...generate.defaults,width:2,height:2,seed:'高度雙岸 065',density:90,
  terrain:terrain.pack({w,h,land}),divisions:[{key:0,count:3}],
  hydrology:{water:true,lakes:50}};
const gray={kind:'gray',unit:'m',low:0,high:5100,reverse:false,palette:[],ceiling:6000,mountain:50,plateau:70};
const raw=Uint8Array.from(land,(t,i)=>t?40+Math.floor(i/w):0);
const ramp=config=>({...base,elevation:elevation.pack({values:raw,quality},config)});
const source=ramp(gray);
const bounded=(c,options={})=>heightPlan.configure(c,{...heightPlan.defaults(c.elevation.config),...options});
const {surface,inland}=terrain.resolve(base.terrain);
const plan=divisions.build(surface,base.seed,base.divisions);
assert.equal(plan.order.length,2);

// 只檢查高度層時，不建立河湖、氣候與地格。
function shape(input){
  const c=heightPlan.model(input),b={w,h,s:w,contour:contour.runtime(c,plan)};
  const ref=elevation.resolve(c.elevation,surface);
  const {surface:result}=heightRelief.build(c,b,ref,inland);
  // 單點圖例直接以指定值對照，避免把忠實模式的 Float32 捨入視為輸入誤差。
  const {palette}=c.elevation.config;
  assert(result.alt.reference.every((value,i)=>{
    const row=palette[ref.alt.values[i]-1];
    return value===(row&&row.min===row.max?row.min:ref.alt.heights[i]);
  }));
  assert.deepEqual(result.depth,ref.depth);
  assert.deepEqual(result.land,land);
  return result;
}
const fixed=shape(bounded(source));
assert(!fixed.alt.movable.some(Boolean));
assert.deepEqual(fixed.z,elevation.resolve(source.elevation,surface).z);
assert(fixed.alt.heights.every((v,i)=>v===fixed.alt.reference[i]));
function checkRamp(input,unit,error,expected){
  const {alt,z}=shape(bounded(input,{unit,error}));
  const {ceiling}=input.elevation.config;
  assert(z.some((v,i)=>land[i]&&v!==Math.round(alt.reference[i]*top/ceiling)));
  for(let i=0;i<n;i++)if(land[i]){
    const lo=alt.reference[i]-expected,hi=alt.reference[i]+expected;
    assert(Math.abs(alt.lower[i]-lo)<1e-7&&Math.abs(alt.upper[i]-hi)<1e-7);
    const fromGrid=z[i]*ceiling/top;
    assert(alt.heights[i]>=lo&&alt.heights[i]<=hi&&fromGrid>=lo&&fromGrid<=hi);
  }
}
checkRamp(source,'m',150,150);
checkRamp(ramp({...gray,unit:'relative',high:.5,ceiling:.8}),'percent',5,.04);

// 彩圖包含固定峰谷、缺值、低可信格，以及介於兩個工作高程刻度間的極窄色帶。
const row=(color,min,max=min,type='land')=>({color,min,max,type});
const config={...gray,kind:'bands',palette:[
  row('#155388',450,600,'water'),row('#49A149',250,800),row('#D29440',1350,3400),
  row('#FFFFFF',4800),row('#84CE40',200),row('#A3662B',3456.01,3456.02)
]};
const values=Uint8Array.from(land,(t,i)=>t?(i%64<26?2:3):1);
const low=at(15,20),thin=at(29,10),missing=at(36,80);
for(let y=0;y<h;y++){
  values[at(44,y)]=values[at(108,y)]=4;
  values[at(45,y)]=values[at(109,y)]=5;
}
for(let y=78;y<=82;y++)for(let x=34;x<=38;x++)values[at(x,y)]=quality[at(x,y)]=0;
values[thin]=6;values[low]=4;quality[low]=39;
const bands={...base,elevation:elevation.pack({values,quality},config)};
const relaxed=shape(bounded(bands,{error:200,low:true,fill:'free'}));
assert.deepEqual(relaxed.alt.quality,quality);
assert.deepEqual(relaxed.alt.values,values);
assert(relaxed.alt.movable[low]&&relaxed.alt.movable[missing]);
const high=at(44,80);
assert.deepEqual([relaxed.alt.lower[high],relaxed.alt.upper[high]],[4600,5000]);
assert.deepEqual([relaxed.alt.lower[thin],relaxed.alt.upper[thin]],[3256.01,3656.02]);
// 同一張圖加上小數定高點。只把信度 1～39 視為缺值，40 仍須遵守原色帶。
const edge=at(19,20),marked={values:values.slice(),quality:quality.slice()};
marked.quality[edge]=40;marked.values[edge]=7;
const decimal={...config,palette:[...config.palette,row('#7D4483',1234.56)]};
const nearest=shape(bounded({...bands,elevation:elevation.pack(marked,decimal)},{fill:'nearest',low:true}));
assert.equal(nearest.alt.heights[missing],nearest.alt.reference[missing]);
assert.equal(nearest.alt.movable[missing],0);
assert.equal(nearest.alt.reference[low],4800);
assert(nearest.alt.heights[low]>=250&&nearest.alt.heights[low]<=800);
assert.equal(nearest.alt.heights[edge],1234.56);
assert.equal(nearest.z[edge],Math.round(1234.56*top/config.ceiling));
assert.deepEqual(nearest.alt.quality,marked.quality);
assert.deepEqual(nearest.alt.values,marked.values);

function strict(v){
  const {alt}=v.terrain;
  assert.deepEqual(alt.values,values);assert.deepEqual(alt.quality,quality);
  assert.equal(alt.unrepresentable,1);
  assert.equal(alt.movable[thin],0);
  assert.equal(alt.movable[low],0);
  assert(v.passes.every(i=>v.walk[i]));
  for(let i=0;i<n;i++)if(land[i]){
    assert(Number.isFinite(alt.heights[i]));
    if(!quality[i])continue;
    const {min,max}=config.palette[values[i]-1];
    assert(alt.heights[i]>=min&&alt.heights[i]<=max,'色帶越界 '+i);
    if(min===max){
      assert.equal(alt.movable[i],0);
      assert.equal(v.z[i],Math.round(min*top/config.ceiling));
    }else if(i!==thin){
      const height=v.z[i]*config.ceiling/top;
      assert(height>=min&&height<=max,'工作高程越界 '+i);
    }
  }
}
const save=r=>generate.snapshot(r,r.pick);
const tile=(v,i)=>v.data.map[v.data.tiles[i]];
const water=['rain','down','q','filled','wet'];
function compare(a,b,exclude){
  const x=a.pick,y=b.pick,labels=a.divisions.labels;
  assert.equal(a.c.seed,b.c.seed);
  assert.deepEqual(a.c.elevation,b.c.elevation);
  assert.deepEqual(a.divisions.zones,b.divisions.zones);
  assert.deepEqual(x.land,y.land);
  assert.deepEqual(x.terrain.depth,y.terrain.depth);
  const keep=i=>labels[i]!==exclude;
  for(const name of ['z',...water,'types','walk'])assert(x[name].every((v,i)=>!keep(i)||v===y[name][i]),name);
  assert.deepEqual(x.passes.filter(keep),y.passes.filter(keep));
  for(let i=0;i<n;i++)if(keep(i)){
    assert.equal(x.terrain.alt.heights[i],y.terrain.alt.heights[i]);
    assert.equal(x.climate.temperature[i],y.climate.temperature[i]);
    assert.equal(x.climate.humidity[i],y.climate.humidity[i]);
    assert.equal(tile(x,i),tile(y,i));
    assert.equal(x.data.plants[i],y.data.plants[i]);
    assert.equal(x.data.ice.has(i),y.data.ice.has(i));
  }
}
const original=generate.run(bands),saved=save(original);
assert(!Object.hasOwn(saved.settings,'heightPlan'));
assert.throws(()=>heightPlan.roll(original.c,'ridge',0));
const faithful=generate.run(heightPlan.roll(original.c,'all',0),original);
compare(original,faithful,plan.labels[0]);
assert.deepEqual(original.pick.z,faithful.pick.z);
assert.notDeepEqual(original.pick.rain,faithful.pick.rain);
assert.deepEqual(heightPlan.reset(faithful.c,0),original.c);
assert.deepEqual(save(original),saved);

// 同一陸塊依序重抽四層，逐次確認上游和另一岸。最後一次無快取重建涵蓋所有計數。
const initial=generate.run(bounded(original.c),original),before=save(initial);
strict(initial.pick);
assert.deepEqual(initial.pick.terrain.alt.reference,original.pick.terrain.alt.heights);
assert(initial.pick.wet.some(Boolean)&&initial.pick.data.ice.size&&initial.pick.data.plantCount);
let latest=initial;
for(const part of ['ridge','river','climate','plant']){
  const next=generate.run(heightPlan.roll(latest.c,part,0),latest);
  compare(latest,next,plan.labels[0]);
  const a=latest.pick,b=next.pick;
  if(part==='ridge'){
    assert.notDeepEqual(a.z,b.z);
    strict(b);
  }else assert.deepEqual(a.z,b.z);
  if(part==='river')assert.notDeepEqual(a.rain,b.rain);
  if(part==='climate'||part==='plant')for(const name of water)assert.deepEqual(a[name],b[name]);
  if(part==='climate')assert.notDeepEqual(a.climate.temperature,b.climate.temperature);
  if(part==='plant'){
    assert.deepEqual(a.climate,b.climate);
    assert.deepEqual(a.data.ice,b.data.ice);
    assert(a.data.tiles.every((_,i)=>tile(a,i)===tile(b,i)));
    assert.notDeepEqual(a.data.plants,b.data.plants);
  }
  latest=next;
}
assert.deepEqual(before,save(initial));
const snap=save(latest),hp=snap.settings.heightPlan;
assert.deepEqual(hp.local,[{key:0,ridge:1,river:1,climate:1,plant:1}]);
assert.equal(snap.stages.heightPlan,1);
// 切回忠實模式清除山勢重抽，另外三層應保留，等同忠實的「全部重抽」。
assert.deepEqual(heightPlan.configure(latest.c,null),faithful.c);
const replay=generate.restore(JSON.parse(JSON.stringify(snap))).result;
assert.deepEqual(save(replay),snap);compare(latest,replay);
const reset=generate.run(heightPlan.reset(replay.c,0),replay);
assert.deepEqual(save(reset),before);compare(initial,reset);
const globalRoll=heightPlan.roll(latest.c,'climate');
assert.equal(globalRoll.heightPlan.salts.climate,1);
assert.deepEqual(globalRoll.heightPlan.local,hp.local);
assert.deepEqual(heightPlan.reset(globalRoll),initial.c);
assert.throws(()=>generate.restore({...snap,stages:{...snap.stages,heightPlan:2}}));
assert.throws(()=>generate.restore({...snap,stages:saved.stages}));
assert.throws(()=>heightPlan.configure(ramp({...gray,unit:'relative'}),hp.limits));
assert.throws(()=>generate.run({...generate.defaults,heightPlan:hp}));
function bad(patch){
  assert.throws(()=>generate.run({...latest.c,heightPlan:{...hp,...patch}}));
}
for(const patch of [{unit:'ft'},{error:-1},{unit:'percent',error:101},{fill:'unknown'},
  {low:1},{passes:6},{smooth:50.5},{continuity:101},{strength:-1},{scale:NaN}])
  bad({limits:{...hp.limits,...patch}});
const [left]=hp.local;
for(const patch of [{version:2},{limits:null},{local:[left,left]},{local:[{...left,key:1}]},
  {local:[{...left,key:64}]},{salts:{...hp.salts,plant:-1}},{extra:true}])bad(patch);
assert.deepEqual(save(latest),snap);
console.log('G65 PASS 灰階誤差、色帶與固定峰谷、缺值、忠實和約束重抽、跨島隔離、重播及設定驗證');
