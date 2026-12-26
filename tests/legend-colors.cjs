'use strict';
// G68。只比對色票、原圖取樣與地格，不生成世界。
const assert=require('node:assert/strict');
global.MapLab={};
for(const name of ['altimetry','raster'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {altimetry,raster}=MapLab;
const swatch=(color,type='land')=>({color,type,min:0,max:200});
const palette=[swatch('#202020','water'),swatch('#2A2A2A')];
const scan=(samples,settings={})=>{
  const data=new Uint8ClampedArray(samples.flatMap(v=>Array.isArray(v)?v:[v,v,v,255]));
  const pixels={width:samples.length,height:1,data};
  const altitude={kind:'bands',mask:'legend',palette,tolerance:10,...settings};
  return {...pixels,...altimetry.read(pixels,{altitude})};
};

// v0.13.1 的 RGB 灰色階。21、53 超出容差，37 在兩張色票的正中間。
const samples=[21,22,31,32,33,36,37,38,42,44,53],base=scan(samples);
assert.deepEqual([...base.values],[0,1,1,1,1,1,0,2,2,2,0]);
assert.deepEqual([...base.quality],[0,8,91,100,91,25,0,25,100,82,0]);
assert.deepEqual([...base.unknown],[1,0,0,0,0,0,1,0,0,0,1]);
assert.deepEqual([...base.ambiguous],[0,0,0,0,0,0,1,0,0,0,0]);
assert.deepEqual(scan(samples,{metric:'rgb',tolerances:[null,10]}),base);

// 個別容差 0 只接受原色，另一色仍可採用全域值。更接近已排除色時信度降低。
const local=scan([22,32,33,37,42,44,53],{tolerances:[0,null]});
assert.deepEqual([...local.values],[0,1,2,2,2,2,0]);
assert(local.quality[2]>0&&local.quality[2]<40);
assert(!local.ambiguous.some(Boolean));
const onlyLand=scan([32,37,42],{mask:'all'});
assert(onlyLand.land.every(Boolean));
assert.deepEqual([...onlyLand.unknown],[1,1,0]);
assert.deepEqual([...onlyLand.ambiguous],[0,1,0]);

// 中性灰 112 對應 OKLab 的 L 約 0.545，較接近白。100 的 L 約 0.503，視為歧義。
const contrast={palette:[swatch('#000000'),swatch('#FFFFFF')],tolerance:170};
assert.deepEqual([...scan([112,100],contrast).values],[1,1]);
const lab=scan([112,100,100],{...contrast,metric:'oklab'});
assert.deepEqual([...lab.values],[2,0,0]);
assert.deepEqual([...lab.ambiguous],[0,1,1]);
// 純綠到純紅的 OKLab 距離約 0.520，乘 255 介於 132 與 133。
const primary={palette:[swatch('#FF0000')],metric:'oklab'};
for(const radius of [132,133]){
  const result=scan([[0,255,0,255],[255,0,0,255]],{...primary,tolerances:[radius]});
  assert.deepEqual([...result.values],[+(radius===133),1]);
}

// 同類像素面積平手與無法分辨的像素均標為歧義，若有效樣本可決定主色則消除標記。
const land=[swatch('#202020'),swatch('#2A2A2A')];
const src=scan([32,42,37,37,37,42,21,53],{palette:land});
const frame={width:4,height:1,x:0,y:0,pad:'sea'};
const grid=raster.grid(src,4,1,frame);
assert.deepEqual([...grid.values],[0,0,2,0]);
assert.deepEqual([...grid.unknown],[1,1,0,1]);
assert.deepEqual([...grid.ambiguous],[1,1,0,0]);
assert.throws(()=>raster.grid({...src,ambiguous:new Uint8Array(1)},4,1,frame),/高度圖層/);

// 近色建議遵守兩列容差、同類限制與保守上限，不修改草稿或要求高度先填完。
const draft=[...land,swatch('#202020','water'),swatch('#FF0000'),{...land[0],max:NaN}];
const copy=structuredClone(draft);
assert.deepEqual(altimetry.similar(draft,{tolerance:255}),[[0,1],[0,4],[1,4]]);
assert.deepEqual(altimetry.similar(draft,{metric:'oklab',tolerance:0}),[[0,4]]);
assert.deepEqual(altimetry.similar(land,{tolerance:40,tolerances:[9,null]}),[]);
assert.deepEqual(draft,copy);
for(const tolerances of [null,[1],[0,256],[-1,2],[1,'5'],[0,1.5],[null,undefined]])
  assert.throws(()=>scan([32],{tolerances}),/容差/);
assert.throws(()=>scan([32],{metric:'other'}),/色差比對/);
console.log('G68 PASS RGB 與 OKLab、個別容差、近色建議、歧義像素及地格');
