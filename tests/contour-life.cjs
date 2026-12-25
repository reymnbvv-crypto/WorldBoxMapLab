'use strict';
// G54。只用合成格網。--large 另驗證 23 × 13 的 612,352 座單格島。
const assert=require('node:assert/strict');
require('./terrain66.cjs');
const {biomes,contour,core,divisions,ecology,generate,terrain,world}=MapLab;
const seed='G54 對角雙陸',w=128,h=128,n=w*h,key=64*w+64;
const land=Uint8Array.from({length:n},(_,i)=>(i%w<64)===(i<64*w));
const rules=[{key:0,count:3},{key,count:2}],plan=divisions.build({w,h,land},seed,rules);
const c={...generate.defaults,width:w/64,height:h/64,seed,land:50,latitude:'world',
  terrain:terrain.pack({w,h,land}),divisions:rules};
const stages={terrain:1,latitude:1},original={land,z:Uint16Array.from(land,t=>t*2700),
  types:Uint8Array.from(land,t=>t*5),rain:new Float32Array(n).fill(1),
  wet:new Uint8Array(n),protect:new Uint8Array(n)};
original.z[n-1]=13000;original.types[n-1]=8;
function build(environment={},v=original,reroll=''){
  function stream(label,part,zone=0){
    const extra=label===1&&(reroll===part||reroll===part+zone);
    return core.seed(c,[label,part,zone,extra]);
  }
  const b={w,h,s:w,stages,contour:{plan,seed:stream}};
  return ecology.build({...c,environment:{...c.environment,...environment}},b,v,generate.codes,'G54');
}
function isolated(a,b){
  assert.deepEqual(a.data.map,b.data.map);
  for(const [group,fields] of [['climate',['temperature','humidity','bank']],['area',['field','lock']],['data',['tiles','plants']]]){
    for(const field of fields){
      const left=a[group][field],right=b[group][field];
      const i=left.findIndex((v,i)=>plan.labels[i]!==1&&v!==right[i]);
      assert.equal(i,-1,group+'.'+field+' 跨陸塊影響 '+i);
    }
  }
  const ice=t=>[...t.data.ice].filter(i=>plan.labels[i]!==1);
  assert.deepEqual(ice(a),ice(b));
}
function local(){
  const base=build(),{data}=base;
  assert.equal(data.map.length,53);
  assert(data.ice.has(n-1)&&data.plantCount>0);
  ecology.validateTiles(data,generate.codes);
  assert.equal(ecology.buildings(data).length,data.plantCount);
  const decoded=world.decode({saveVersion:17,width:2,height:2,tileMap:data.map,
    ...world.encode(data),frozen_tiles:[...data.ice]});
  assert.deepEqual(decoded.tiles,data.tiles);
  assert.deepEqual(decoded.ice,data.ice);
  assert.deepEqual(build(),base);
  for(const reroll of ['climate','climate2','plant','plant2']){
    const next=build({},original,reroll);
    isolated(base,next);
    if(reroll.startsWith('plant')){
      assert.deepEqual(next.climate,base.climate);
      assert.deepEqual(next.area,base.area);
      assert(!next.data.plants.every((v,i)=>v===data.plants[i]));
    }else{
      for(const field of ['temperature','humidity'])assert(next.climate[field].some((v,i)=>v!==base.climate[field][i]));
    }
  }
  for(const [param,field] of [['climateSeed','temperature'],['biomeSeed','field'],['plantSeed','plants']]){
    const group={temperature:'climate',field:'area',plants:'data'}[field],next=build({[param]:1});
    assert(next[group][field].some((v,i)=>v!==base[group][field][i]),param);
  }
  // 前方一格退出植被抽樣，不可改變其後地格的亂數。
  const v=structuredClone(original),first=data.plants.indexOf(1);
  v.protect[first]=1;
  const expected=data.plants.slice();expected[first]=0;
  assert.deepEqual(build({},v).data.plants,expected);
  // B 角落的兩個鄰格各一票，若把對角相接的 A 也算進去，草原就會被改成稀樹草原。
  const corner=structuredClone(original);
  corner.types[key+w+1]=6;
  const custom={mode:'custom',weights:biomes.rows.map((_,i)=>+(i===0)),
    zones:[{x:66,y:64,r:1,id:1},{x:64,y:66,r:1,id:2},{x:63,y:63,r:1,id:1}]};
  const cells=build(custom,corner).area.field;
  assert.deepEqual([cells[key],cells[key+1],cells[key+w],cells[key-w-1]],[0,1,2,1]);
  const altered=structuredClone(original);
  for(let i=0;i<n;i++)if(plan.labels[i]===1){
    if(i%w===63){altered.types[i]=2;altered.wet[i]=1;}
    else if(i%w<18){altered.types[i]=7;altered.z[i]=9000;}
    altered.rain[i]=2;
  }
  for(const mode of ['natural','custom','ratio']){
    const a=build({mode}),b=build({mode},altered);
    isolated(a,b);
    if(mode==='natural')continue;
    // 核心中心在 A 最靠近 B 的一格，半徑跨過海峽。
    const core=build({mode,zones:[{x:63,y:63,r:6,id:4}]});
    isolated(a,core);
    assert.equal(core.area.field[63*w+63],4);
    assert.equal(core.area.lock[63*w+63],1);
    assert.equal(core.data.plants[63*w+63],0);
    assert(core.vegetation.missing.has(biomes.codes[4][1]));
    if(mode==='ratio'){
      assert(core.area.warnings.some(s=>s.includes('配額')));
      const goals=biomes.shares(4096,c.environment.weights),other=biomes.shares(4095,c.environment.weights);
      assert.deepEqual(a.area.counts,goals.map((v,i)=>v+other[i]));
      assert.deepEqual(a.area.counts,a.area.goals);
    }
  }
}
function integrated(){
  const config=contour.start({...c,environment:{...c.environment,mode:'ratio'}}),base=generate.run(config);
  for(const part of ['ridge','river','climate','plant','all']){
    const changed=generate.run(contour.roll(base.c,part,0),base);
    isolated(base.pick,changed.pick);
    const snapshot=JSON.parse(JSON.stringify(generate.snapshot(changed,changed.pick)));
    assert.equal(snapshot.stages.contourLife,1);
    const replay=generate.restore(snapshot).result.pick;
    for(const group of ['data','climate','area'])assert.deepEqual(replay[group],changed.pick[group]);
  }
  isolated(base.pick,generate.run({...config,divisions:[{key:0,count:6},rules[1]]},base).pick);
}
// 即使 A 從密植變成全禁植，B 仍須完全保留原本分額與座標。
function dense(){
  const w=1024,h=640,n=w*h;
  const land=Uint8Array.from({length:n},(_,i)=>i%w!==w/2);
  const plan=divisions.build({w,h,land},seed),b={w,h,s:h,contour:contour.runtime(contour.start(c),plan)};
  const v={types:Uint8Array.from(land,x=>x*5),protect:new Uint8Array(n)};
  const climate={temperature:new Float32Array(n).fill(.5),humidity:new Float32Array(n).fill(1)};
  const area={field:Uint8Array.from(land,x=>x?0:255),warnings:[]};
  const run=()=>ecology.populate({...c,environment:{...c.environment,vegetation:100}},b,v,climate,area);
  const dense=run();
  assert.equal(dense.count,180000);
  for(let i=0;i<n;i++)if(plan.labels[i]===1)v.protect[i]=1;
  const sparse=run();
  assert(sparse.count>0&&sparse.count<180000);
  assert(sparse.plants.every((v,i)=>v===(plan.labels[i]===1?0:dense.plants[i])));
}
function islands(large=false){
  const w=large?23*64:128,h=large?13*64:128,n=w*h;
  const land=Uint8Array.from({length:n},(_,i)=>(i+Math.floor(i/w))%2);
  const plan=divisions.build({w,h,land},seed),b={w,h,s:h,stages,contour:contour.runtime(contour.start(c),plan)};
  const v={land,types:Uint8Array.from(land,x=>x*5),z:Uint16Array.from(land,x=>x*2800),
    rain:new Float32Array(n).fill(1),wet:new Uint8Array(n),protect:new Uint8Array(n)};
  const start=performance.now();
  const paint=weights=>ecology.build({...c,environment:{...c.environment,mode:'ratio',weights,transition:0}},b,v,generate.codes,'G54');
  const result=paint(c.environment.weights.map((_,i)=>+(i===0)));
  assert.equal(plan.order.length,n/2);
  assert.equal(result.area.counts[0],n/2);
  assert(result.data.tiles.every((t,i)=>t===(land[i]?5:0)));
  assert(result.data.plantCount>0&&result.data.plantCount<=180000);
  const half=paint(c.environment.weights.map((_,i)=>+(i<2)));
  const [first,second]=half.area.counts;
  assert.equal(first+second,n/2);
  assert(Math.abs(first-second)<n*.02);
  assert.deepEqual(half.area.counts,half.area.goals);
  const weights=c.environment.weights;
  const mixed=paint(weights);
  const sum=weights.reduce((a,b)=>a+b,0);
  assert.deepEqual(mixed.area.counts,mixed.area.goals);
  mixed.area.counts.forEach((count,i)=>{
    assert(Math.abs(count*2/n-weights[i]/sum)<.02);
    if(!weights[i])assert.equal(count,0);
  });
  console.log('G54',plan.order.length,'座單格島，等比例',first,second,'，三組耗時',Math.round(performance.now()-start),'ms');
}
local();integrated();dense();islands();
if(process.argv.includes('--large'))islands(true);
console.log('G54 PASS 輪廓生態、分區與陸塊重算、配額、凍結、植被上限、地格往返');
