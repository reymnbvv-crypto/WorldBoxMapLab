'use strict';
// G76. Workshop island geometry independent of world generation and the browser.
const assert=require('node:assert/strict');
global.MapLab={};
require('../WorldBox-Map-Lab/js/core.js');
require('../WorldBox-Map-Lab/js/islands.js');
const {islands,core}=MapLab;
const b={w:384,h:256};
const spec={x:192,y:128,r:12,seed:234,angle:45,type:'arc'};
const generate=(...groups)=>islands.build(b,groups);
function check(groups){
  const valid=islands.validate(groups,b.w,b.h),forms=generate(...valid);
  assert.deepEqual(forms,generate(...JSON.parse(JSON.stringify(groups))));
  const mask=new Uint8Array(b.w*b.h),moat=new Uint8Array(mask.length);
  assert.equal(forms.length,valid.reduce((n,g)=>n+g.count+g.companions,0));
  for(const f of forms){
    const g=valid[f.group];assert.equal(f.locked,g.locked);
    assert.equal(f.body.length,f.heights.length);
    assert(f.body.includes(f.y*b.w+f.x));
    assert(f.heights.every(z=>Number.isFinite(z)&&z>0&&z<=1));
    for(const i of f.body){
      assert(i>=b.w&&i<(b.h-1)*b.w&&i%b.w>0&&i%b.w<b.w-1);
      assert(!mask[i]&&!moat[i]);mask[i]=1;
    }
    for(const i of f.body)for(let dy=-g.gap;dy<=g.gap;dy++)
      for(let dx=-g.gap;dx<=g.gap;dx++)moat[i+dy*b.w+dx]=1;
  }
  assert.equal(core.groups(mask,b.w,b.h).sizes.length-1,forms.length);
  return forms;
}
for(const type of Object.keys(islands.patterns))check([{...spec,type}]);
const arc={...spec,r:6,x:222,y:193,count:3,companions:4,gap:2};
const before=check([arc]),after=check([{...arc,companionSeed:11}]);
assert.deepEqual(before.slice(0,3),after.slice(0,3));
assert.notDeepEqual(before.slice(3),after.slice(3));
const moved=check([{...arc,x:arc.x-32,y:arc.y-11}]);
for(const [j,f] of before.entries()){
  assert.deepEqual(moved[j].body,f.body.map(i=>i-32-11*b.w));
  assert.deepEqual(moved[j].heights,f.heights);
}
const single={...spec,type:'single',x:60,y:60,area:500,shape:'bent',terrain:'plain',locked:true};
const [plain,...others]=check([single,arc]);
assert.equal(plain.body.length,500);
assert.deepEqual(others.map(f=>({...f,group:0})),before);
const [mountain]=check([{...single,terrain:'mountain'}]);
assert.deepEqual(mountain.body,plain.body);
assert(Math.max(...mountain.heights)>.75&&Math.max(...plain.heights)<.25);
assert.throws(()=>generate(single,single),/其他島嶼/);
assert.throws(()=>generate({...single,x:0}),/邊界/);
for(const bad of [{seed:'12'},{rough:-1},{gap:0},{type:'toString'},{angle:360},{count:13},
  {terrain:'unknown'},{area:500},{r:500},{locked:1},{companions:25},{foo:'extra'},{x:3.5}])
  assert.throws(()=>generate({...spec,...bad}));
assert.throws(()=>generate(...Array(33).fill(single)));
console.log('Island studio PASS 9 layouts, exact area, editable terrain, group translation, spacing, locks, companion reroll and validation');
