'use strict';
// G77．底圖含三格地峽、兩岸間的海峽、封閉湖、靠邊陸地和一座離島。
const assert=require('node:assert/strict');
global.MapLab={};
for(const mod of ['core','insular','naturalize'])require('../WorldBox-Map-Lab/js/'+mod+'.js');
const {run}=MapLab.naturalize,{groups,coastDistance}=MapLab.core;
const w=256,h=128,n=w*h;
const mask=f=>Uint8Array.from({length:n},(_,i)=>+f(i%w,Math.floor(i/w)));
const water=a=>a.map(v=>1-v);
const island=(x,y)=>x>=211&&x<223&&y>=35&&y<44;
const lake=(x,y)=>x>=15&&x<32&&y>=64&&y<76;
function source(gap){
  return mask((x,y)=>x<53&&y>=16&&y<=113&&!lake(x,y)||
    x>=53&&x<72&&y>=61&&y<61+gap||x>=72&&x<117-gap&&y>=12&&y<=119||
    x>=117&&x<189&&y>=8&&y<120||island(x,y));
}
const options={w,h,land:source(2),strength:100,shelf:83,seed:7856,shelfSeed:678};
for(const gap of [1,2,3])for(const rotate of [false,true]){
  const input=source(gap),W=rotate?h:w,H=rotate?w:h;
  const at=(x,y)=>rotate?x*h+y:y*w+x;
  const land=rotate?input.map((_,i)=>input[(i%h)*w+Math.floor(i/h)]):input.slice();
  const a=run({...options,w:W,h:H,land});
  assert(a.added>0&&a.removed>0&&a.islets>0,'未生成灣岬或伴島');
  const dry=groups(a.land,W,H),wet=groups(water(a.land),W,H);
  assert.equal(dry.sizes.length,4+a.islets);
  assert.equal(wet.sizes.length,3);
  assert.equal(wet.sizes[wet.labels[at(16,65)]],17*12);
  assert.equal(dry.sizes[dry.labels[at(214,38)]],12*9);
  assert.equal(dry.labels[at(28,50)],dry.labels[at(83,50)]);
  assert.notEqual(dry.labels[at(83,50)],dry.labels[at(153,50)]);
  assert.equal(wet.labels[at(116,4)],wet.labels[at(116,124)]);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=at(x,y);
    assert.equal(land[i],input[y*w+x],'覆寫來源');
    if(x<3||x>=w-3||y<3||y>=h-3||island(x,y)||lake(x,y)||
       x>=53&&x<72&&y>=60&&y<=61+gap||x>=116-gap&&x<=117&&y>=12&&y<=119){
      assert.equal(a.land[i],land[i],'改動通道、島嶼或湖泊 '+[gap,rotate,x,y]);
    }
  }
  // 伴島和大陸間、島與島間分別至少隔兩格水。高度只能落在新增伴島上。
  const coast=a.land.map((v,i)=>+(v&&!a.heights[i]));
  assert.equal(groups(coast,W,H).sizes.length,4);
  const off=coastDistance(water(coast),W,H);
  let cells=0;
  for(let i=0;i<n;i++){
    assert(a.heights[i]>=0&&a.heights[i]<=1);
    if(!a.heights[i])continue;
    cells++;
    assert(a.land[i]&&!land[i]&&off[i]>=3.5);
    for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
      const id=dry.labels[i+x+y*W];
      assert(!id||id===dry.labels[i]);
    }
  }
  assert.equal(cells,a.isletCells);
  assert.equal(dry.total,groups(land,W,H).total+a.added-a.removed+a.isletCells);
}

// 局部重算、保護圖層、個別種子與島嶼解鎖。
const scope=mask(x=>x>=154),protect=mask((x,y)=>x>=178&&y>=48&&y<=78);
const local=run({...options,scope,protect}),reroll=run({...options,scope,protect,shelfSeed:692});
assert.deepEqual(local,run({...options,scope,protect}));
assert(local.added+local.removed>0&&local.islets>0);
assert.notDeepEqual(local.land,reroll.land);
for(let i=0;i<n;i++){
  if(!scope[i]||protect[i])assert.equal(local.land[i],options.land[i]);
  assert.equal(!!local.land[i]&&!local.heights[i],!!reroll.land[i]&&!reroll.heights[i]);
}
const edit=run({...options,scope:mask(x=>x>=200),keepIslands:false,shelf:0});
assert(edit.added+edit.removed>0);
const shelf=run({...options,strength:0});
assert(shelf.islets>0&&!shelf.added&&!shelf.removed);
assert.deepEqual(shelf.land.map((v,i)=>+(v&&!shelf.heights[i])),options.land);
// 只保護東岸未放伴島的水面，不應連帶改變其他島群的輪廓或高度。
const buffer=mask((x,y)=>x>=197&&x<=201&&y>=20&&y<30);
assert.deepEqual(run({...options,strength:0,protect:buffer}),shelf);
assert.deepEqual(run({...options,shelf:0,strength:0}).land,options.land);

// 兩格鋸齒平滑，全海、全陸、單格離島不憑空擴張。
const stairs=mask((x,y)=>x<64+(Math.floor(y/2)%2)*2);
const smoothed=run({w,h,land:stairs,strength:15,seed:8434}).land;
const turns=a=>a.reduce((sum,v,i)=>sum+Number(i>=w&&v!==a[i-w]),0);
assert(turns(smoothed)<turns(stairs));
for(const land of [new Uint8Array(n),new Uint8Array(n).fill(1),mask((x,y)=>x===72&&y===48)]){
  assert.deepEqual(run({...options,land}).land,land);
}
assert.throws(()=>run({...options,scope:new Uint8Array(4)}),/尺寸/);
assert.throws(()=>run({...options,strength:101}),/強度/);
console.log('G77 PASS 海岸自然化、鋸齒、雙向 1 至 3 格地峽海峽、島湖保護、伴島間距與範圍');
