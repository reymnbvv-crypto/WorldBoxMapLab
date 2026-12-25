'use strict';
// G31. Check the displayed catchments by following each tile downstream,
// independently of the upstream accumulation used in morphology.js.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {cfg,version,prior,out,summary}=require('./terrain69.cjs');
const {checkMap,checkFlow}=require('./terrain66.cjs');
const {equivalent,readings}=require('./traffic68.cjs');
const {generate,morphology}=MapLab;
const count=checkFlow(),measure=morphology.measure;
let checks=0;
morphology.measure=(b,v,flow)=>{
  const f=measure(b,v,flow);
  if(!b.stages?.composition)return f;
  const {sequence,down}=flow,terminal=new Int32Array(v.land.length),totals=new Map();
  for(const i of sequence){
    const j=terminal[i]=down[i]===-1?i:terminal[down[i]];
    if(v.wet[j]===1&&!flow.omitted[j]&&flow.q[j]>=v.threshold)
      totals.set(j,(totals.get(j)||0)+1);
  }
  assert.equal(f.catchment,Math.max(0,...totals.values()));
  if(f.catchment)assert.equal(totals.get(f.mouthAt),f.catchment);
  else assert.equal(f.mouthAt,-1);
  for(const [n,i,axis] of [[f.diagonal,f.diagonalAt,false],[f.straight,f.riverAt,true]]){
    if(!n){assert.equal(i,-1);continue;}
    const step=down[i]-i;
    assert.equal([1,b.w].includes(Math.abs(step)),axis);
    for(let a=i,k=0;k<n;k++,a+=step)assert.equal(down[a],a+step);
  }
  checks++;return f;
};
const rows=[];
for(const key of 'ABCE')for(const land of [48,95]){
  const c=cfg(key,{count:1,land,seed:land===48?'北海 12':'晨星 731',boundary:'extend'});
  const free=generate.run(c),fixed=generate.run({...c,lock:'land'},free);
  equivalent(free,fixed);assert.deepEqual(readings(free),readings(fixed));
  checkMap(free);checkMap(fixed);
  const changed=generate.run({...c,mode:'land',style:{...c.style,weights:[10,60,10,10,10]}},free);
  assert.equal(changed.list[0].data,free.list[0].data);
  rows.push({key,land,free:summary(free),lock:fixed.pick.id});
}
for(const [key,opts,style] of [
  ['C',{width:4,height:7,count:3,focus:2},{basin:true,spread:0}],
  ['D',{seaLayout:'shared'},{main:'D',mix:[0,0,70,30,0],sea:true}],
  ['A',{land:95,count:1},{plain:true}],
  ['E',{width:2,height:2,land:10,count:5,density:0,relief:0},{}],
  ['B',{width:10,height:6,seed:'長灣 77',bay:'double',lock:'water'},{}]
]){
  const c=cfg(key,opts,style),r=generate.run(c);
  checkMap(r);
  if(!c.density)assert(r.list.every(v=>!v.form.catchment&&!v.form.segments));
  const snap=generate.snapshot(r,r.pick);
  assert.equal(snap.settings.version,version);
  assert.throws(()=>generate.restore({...snap,stages:{...snap.stages,composition:0}}));
  const legacy=generate.run({...c,version:prior});
  const restored=generate.restore(snap,legacy);
  equivalent(restored.result,r);assert.deepEqual(r.pick.form,restored.selected.form);
  const reroll=generate.run({...c,ridgeSeed:211},r);
  assert.equal(reroll.b, r.b);assert.notEqual(reroll.model,r.model);
  assert.deepEqual(reroll.shore,r.shore);
  rows.push({key,opts,style,current:summary(r),pick:r.pick.id,errors:r.pick.reasons});
}
if(process.argv.includes('--stage')){
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'G31.json'),JSON.stringify({version,rows,checks,drains:count()},null,2)+'\n');
}
console.log('G31 PASS',rows.length,'cases',checks,'catchment checks',count(),'drainage solutions');
