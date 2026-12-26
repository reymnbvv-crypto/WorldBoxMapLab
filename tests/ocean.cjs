'use strict';
// G79。一格孤島、雙島、陡崖與低地、半島、群島和封閉湖。所有列從南到北。
const assert=require('node:assert/strict');
global.MapLab={};
for(const name of ['core','ocean'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {core,ocean}=MapLab,options=ocean.defaults();
const build=(grid,changes={})=>ocean.build(grid,{...options,...changes});
assert.deepEqual(ocean.validate(options),options);
assert.notEqual(ocean.validate(options),options);
for(const bad of [{version:2},{mode:'none'},{seed:0x100000000},{seed:-1},{seed:'0'},{offshore:1.5},
  {shallow:101},{variation:-1},{relief:null},{shelf:Infinity},{link:'10'},{complexity:false},{extra:1}])
  assert.throws(()=>ocean.validate({...options,...bad}),/海底地形/);
for(const bad of [null,[],{version:1},undefined])assert.throws(()=>ocean.validate(bad));
const w=256,h=256,mid=128*w+128,land=new Uint8Array(w*h),single={w,h,land};
land[mid]=1;
const calm={variation:0,relief:0,link:0,offshore:0};
const round=build(single,calm),legacy=build(single,{mode:'legacy'});
// 半徑 10 的 6-8-10 三角形，傳統距岸的斜向距離會變成 14。
assert.equal(round[mid+10],round[mid+6*w+8]);
assert.equal(round[mid+10],round[mid-8*w-6]);
assert(round[mid+10]<=2000);
assert.equal(legacy[mid+10],1000);
assert.equal(legacy[mid+6*w+8],3000);
assert.equal(round[mid],0);
assert(round[mid+1]>0&&round[mid+1]<=200);
assert.throws(()=>build({...single,z:new Uint16Array(3)}),/尺寸/);
const twins={w,h,land:new Uint8Array(w*h)};
twins.land[mid-17]=twins.land[mid+17]=1;
const split=build(twins,calm),linked=build(twins,{...calm,link:100});
assert(split[mid]>2000&&linked[mid]<=2000);
assert.equal(core.groups(split.map(v=>+(v<=2000)),w,h).sizes.length,3);
assert.equal(core.groups(linked.map(v=>+(v<=2000)),w,h).sizes.length,2);
assert.equal(linked.filter(v=>v===0).length,2);
assert.deepEqual(build(twins,{...calm,link:100}),linked);

// 僅可信水格套用圖例，不能讓自動補值被誤當原始證據。保留 0 m 和最大可讀水深。
const known=new Uint8Array(w*h),depth=new Uint16Array(w*h).fill(50);
for(const [j,m] of [0,200,201,2000,2001,65535].entries()){
  known[mid+1+j]=85;depth[mid+1+j]=m;
}
const source={...single,depth,known},evidence=depth.slice();
const inferred=build(single),natural=build(source,{mode:'natural'});
assert.deepEqual(natural,inferred);
assert.deepEqual(build({...single,depth}),inferred);
assert.deepEqual(build(source,{mode:'legacy'}),legacy);
const auto=build(source),mixed=build(source,{mode:'mixed'}),faithful=build(source,{mode:'faithful'});
for(let i=0;i<w*h;i++){
  assert.equal(auto[i],known[i]?depth[i]:inferred[i]);
  assert.equal(mixed[i],known[i]?Math.round(.7*depth[i]+.3*inferred[i]):inferred[i]);
  assert.equal(faithful[i],known[i]?depth[i]:legacy[i]);
}
assert.deepEqual(depth,evidence);
assert.deepEqual(build({...source,known:known.map(()=>1)}),depth.map((v,i)=>land[i]?0:v));

function coast(){
  const w=512,h=320,land=new Uint8Array(w*h),z=new Uint16Array(w*h);
  for(let i=0;i<land.length;i++){
    const x=i%w,y=Math.floor(i/w);
    if(x<58||Math.hypot(x-135,y-245)<=1||Math.hypot((x-208)/56,(y-131)/28)<1||
      Math.hypot((x-394)/65,(y-243)/63)<1&&Math.hypot((x-402)/44,(y-247)/38)>1||
      Math.hypot(x-335,y-112)<8||Math.hypot(x-365,y-123)<5||Math.hypot(x-400,y-132)<7||
      Math.hypot(x-427,y-130)<6||x<145&&y>54+.15*x&&y<83+.06*x){
      land[i]=1;z[i]=y>=150?9500:1000;
    }
  }
  return {w,h,land,z,seed:384};
}
const map=coast(),original=structuredClone(map),started=performance.now();
const sea=build(map),elapsed=Math.round(performance.now()-started);
const old=build(map,{mode:'legacy'}),band=d=>d===0?0:d<=200?1:d<=2000?2:3;
assert.deepEqual(map,original);
assert(sea instanceof Uint16Array&&sea.every((d,i)=>map.land[i]?d===0:d>0));
const lakeCenter=247*map.w+402;
assert(old[lakeCenter]>2000&&sea[lakeCenter]<=2000);
// 半島旁的島與四座小島各有共同陸棚。停用遠洋地貌時，每片陸棚都應接岸。
const shelves=core.groups(build(map,{offshore:0}).map(d=>+(d<=2000)),map.w,map.h);
const at=(x,y)=>shelves.labels[y*map.w+x];
assert.equal(at(135,85),at(208,131));
assert.equal(at(335,112),at(365,123));
assert.equal(at(365,123),at(400,132));
assert.equal(at(400,132),at(427,130));
const attached=new Set();
for(let i=0;i<map.land.length;i++)if(map.land[i])attached.add(shelves.labels[i]);
assert.equal(attached.size,shelves.sizes.length-1);
const widths=(depth,limit)=>{
  const samples=[];
  for(let y=166;y<310;y++){
    let x=58;
    while(x<map.w&&depth[y*map.w+x]&&depth[y*map.w+x]<=limit)x++;
    samples.push(x-58);
  }
  return [Math.min(...samples),Math.max(...samples)];
};
const shelf=widths(sea,2000),shallows=widths(sea,200);
assert.deepEqual(widths(old,2000),[14,14]);assert.deepEqual(widths(old,200),[5,5]);
assert(shelf[1]-shelf[0]>=3&&shallows[1]>shallows[0]);
const flat=widths(build(map,{relief:0}),2000);
assert(flat[0]>shelf[0]&&flat[1]>shelf[1]);
const count=(d,limit)=>d.reduce((n,v)=>n+(v>0&&v<=limit),0);
assert(count(build(map,{shallow:80}),200)>count(sea,200));
assert(count(build(map,{shelf:80}),2000)>count(sea,2000));
assert.notDeepEqual(build(map,{seed:4294967295}),sea);
assert.notDeepEqual(build(map,{complexity:5}),sea);
let isolated=0,lakeDeep=0;
for(let y=1;y<map.h-1;y++)for(let x=1;x<map.w-1;x++){
  const i=y*map.w+x;
  if(sea[i]&&[i-1,i+1,i-map.w,i+map.w].every(j=>band(sea[j])!==band(sea[i])))isolated++;
  if(Math.hypot((x-402)/44,(y-247)/38)<1&&sea[i]>2000)lakeDeep++;
}
assert.equal(isolated,0);assert.equal(lakeDeep,0);
// 遠洋關閉時，無陸地就不應出現淺灘。有海台時仍然全是水域。
const open={w,h,land:new Uint8Array(w*h)};
const empty=build(open,{offshore:0}),banks=build(open),busy=build(open,{offshore:100});
assert(empty.every(d=>d>2000));
assert(banks.every(d=>d>0)&&banks.some(d=>d<200)&&banks.some(d=>d>7200));
assert(count(banks,2000)<w*h*.025&&count(busy,2000)>count(banks,2000));
assert(build({...open,land:open.land.map(()=>1)}).every(d=>d===0));
console.log('G79 PASS 5 ocean modes, coast width',shallows,shelf,'isolated tiles',isolated,
  'twin midpoint',split[mid],linked[mid],'offshore',count(banks,2000),count(busy,2000),'512×320',elapsed+'ms');
