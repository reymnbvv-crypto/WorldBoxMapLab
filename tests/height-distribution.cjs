'use strict';
// G69。直接給定生成後的陸高，無須生成世界。
const assert=require('node:assert/strict');
global.MapLab={};
require('../WorldBox-Map-Lab/js/height-distribution.js');
const {summarize}=MapLab.heightDistribution;
const source={
  land:Uint8Array.from([0,1,1,1,1,1,1,1,1,1,1]),
  wet:Uint8Array.from([0,1,1,0,0,0,0,0,0,0,0]),
  terrain:{alt:{
    quality:Uint8Array.from([0,100,0,39,40,100,100,100,100,100,100]),
    heights:Float64Array.from([-800,-12,0,199.9,200,500,1000,2000,4000,6000,6380])
  }}
};
const config={unit:'m',ceiling:6000};
const m=summarize(source,config);
assert.equal(m.total,10);
assert.equal(m.estimated,1);
assert.equal(m.over,1);
assert.deepEqual(m.bins.map(b=>b.count),[1,2,1,1,1,1,3]);
assert.equal(m.bins[1].share,20);
assert.equal(m.bins.at(-1).share,30);
assert.equal(summarize(source,config,{low:true,strength:72}).estimated,2);
assert.equal(summarize(source,config,{low:true,strength:0}).estimated,1);

const relative={unit:'relative',ceiling:2};
const alt={quality:new Uint8Array(7).fill(100),heights:Float64Array.from([0,.4,.8,1.2,1.6,2,2.01])};
const land=new Uint8Array(7).fill(1);
const r=summarize({land,terrain:{alt}},relative);
assert.deepEqual(r.bins.map(b=>b.count),[1,1,1,1,3]);
assert.equal(r.bins.at(-1).label,'≥ 80%');
assert.equal(r.over,1);
land.fill(0);
const sea=summarize({land,terrain:{alt}},relative);
assert.equal(sea.total,0);
assert(sea.bins.every(b=>b.count===0&&b.share===0));
console.log('G69 PASS 高度分布、原始陸格、負海拔、補值、相對高度與換算上限');
