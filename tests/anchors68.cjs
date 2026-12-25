'use strict';
// G25: deliberately separate an ambiguous endpoint from an actual cut.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {out,version,cfg,render,readings,equivalent}=require('./traffic68.cjs');
const {probes,generate,geography,core}=MapLab;
const stage=process.argv.includes('--stage');
const b={w:21,h:21,s:21},point=(x,y)=>x+21*y,mid=point(10,10);
const plain=()=>({walk:new Uint8Array(441).fill(1),types:new Uint8Array(441).fill(4)});
const anchors=()=>({centers:[{i:mid,area:90},{i:point(15,10),area:80}],pairs:[[0,1]]});
{
  const all=[plain(),plain(),plain()],a=anchors();
  all[1].walk[mid]=0;
  probes.stabilize(b,all,a);
  assert.equal(a.centers[0].origin,mid);
  assert.equal(a.centers[0].i,mid-21);
  assert.deepEqual(a.comparable,[true]);
}
{
  const all=[plain(),plain(),plain()],a=anchors();
  for(let j=10;j<441;j+=21)all[1].walk[j]=0;
  probes.stabilize(b,all,a);
  assert.equal(a.centers[0].i,mid);assert.deepEqual(a.comparable,[false]);
}
{
  // A centre that is still valid in a third map must not switch banks.
  const all=[plain(),plain(),plain()],a=anchors();
  all[1].walk[mid]=0;
  for(const i of [mid-21,mid+21,mid-1,mid+1])all[2].walk[i]=0;
  probes.stabilize(b,all,a);assert.deepEqual(a.comparable,[false]);
}
{
  const gate={x:10,y:10,u:1,v:0,points:[point(10,3),point(10,17),point(20,10),point(0,10)]};
  const maps=[plain(),plain(),plain()].map(v=>({...v,land:v.walk.slice()}));
  for(const m of maps)m.land[point(0,10)]=0;
  const c={bay:'none',lock:'land'},g={...b,gate},p=gate.points.slice(),t={};
  probes.water(c,g,maps,p);probes.ship(c,g,maps,p,maps[0],t);
  assert(t.ship.unavailable&&!t.ship.invalid);
  const d={...c,lock:'water'},q=gate.points.slice();
  probes.water(d,g,maps,q);assert.deepEqual(q,gate.points);
  probes.ship(d,g,maps,q,maps[0],t);assert(t.ship.invalid&&!t.ship.unavailable);
}
{
  // A second one-cell opening outside the planned mouth is a real bypass.
  const r=generate.run(cfg({key:'D',seed:'大潮 119',seaLayout:'single'})),v=r.list[0],s=v.t.inland;
  assert.equal(s.area,2874);assert.equal(s.exits[0].gap,147+44*384);
  const gate=r.b.basinSea.gates[0],land=v.land.slice();
  for(let x=0;x<=169;x++)land[65*384+x]=0;
  const t={violations:[]};
  geography.inspect(r.c,r.b,{...v,land},t);
  assert(!t.inland.enclosed&&!t.inland.valid);
  assert(!gate.plug.includes(s.exits[0].gap));
  const {labels}=core.groups(land.map(x=>1-x),384,256);
  assert(labels[65*384]&&labels[65*384]===labels[r.b.basinSea.inside]);
}
const street={count:1,seed:'北海 12'};
const cases=[
  {key:'A',count:1,land:95,boundary:'extend',seed:'晨星 731'},
  {key:'B',...street},{key:'C',...street},
  {key:'E',count:1,land:95,seed:'海嶺 2140'},
  {key:'B',count:1,land:95,seed:'旭日 102'},
  {key:'D',seed:'大潮 119',seaLayout:'single'}
];
const rows=cases.map((spec,i)=>{
  const c=cfg(spec),prev=generate.run({...c,version:'0.6.7'}),r=generate.run(c,prev);
  equivalent(prev,r);
  const [a,z]=r.list,summary=readings(r);
  const snap=generate.snapshot(r,z);
  assert.equal(snap.settings.version,version);
  assert.throws(()=>generate.restore({...snap,stages:{...snap.stages,traffic:2}}));
  const restored=generate.restore(snap);
  assert.deepEqual(readings(restored.result),summary);
  assert.deepEqual(render(restored.result,restored.selected),render(r,z));
  const rank=generate.run({...c,style:{...c.style,weights:[0,30,30,20,20]}},r);
  assert.equal(rank.list[1].data,z.data);assert.equal(rank.list[1].analysis,z.analysis);
  const net=summary.slice(0,2).map(x=>x.connected);
  if(i===0){
    const locked=generate.run({...c,lock:'land'},r);
    assert.deepEqual(readings(locked),summary);assert(z.t.ship.local&&z.t.ship.relocated);
    assert.equal(z.t.ship.steps,14);assert.equal(z.t.ship.width,3);
    assert.equal(z.analysis.scores[2],Math.round(100*(.38*z.t.open+.31*Math.min(1,z.t.port.coverage*1.8))/.69));
  }
  if(i===1){
    assert.deepEqual(net,[5,5]);assert.deepEqual(summary[1].moves,[{point:4,from:[137,113],to:[137,114]}]);
    assert.equal(prev.list[1].analysis.network.connected,3);
  }
  if(i===2){assert.deepEqual(net,[3,2]);assert(!summary[1].failed);}
  if(i===3)assert.deepEqual(net,[7,2]);
  if(i===4)assert.deepEqual(net,[2,3]);
  if(i===5)assert(a.t.inland.valid&&!prev.list[0].t.inland.valid&&!z.t.inland.valid);
  return {spec,prior:readings(prev),current:summary};
});
if(stage){
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'G25.json'),JSON.stringify({version,rows},null,2)+'\n');
}
console.log('G25 PASS: shared points, ambiguous splits, inactive water, real bypass, six replays, reranking');
