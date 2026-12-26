'use strict';
// 圖片水深來源。只對格網取樣與校準，不必另建完整世界。
const assert=require('node:assert/strict');
global.MapLab={};
for(const name of ['core','altimetry','raster','elevation','palette','biomes','view'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {altimetry,raster,elevation}=MapLab;
const w=128,h=128,palette=altimetry.standard();
const config={kind:'bands',unit:'m',low:0,high:6000,reverse:false,ceiling:6000,
  mountain:50,plateau:70,palette};
const pixels={width:w,height:h,data:new Uint8ClampedArray(w*h*4)};
const rgb=palette.map(row=>row.color.slice(1).match(/../g).map(v=>parseInt(v,16)));
function scan(water){
  for(let i=0;i<w*h;i++){
    const x=i%w,id=x<64?water(x):x<96?3:4;
    pixels.data.set([...rgb[id],255],4*i);
  }
  const src=altimetry.read(pixels,{altitude:{kind:'bands',mask:'legend',palette,tolerance:0}});
  return raster.grid({...src,width:w,height:h},w,h,{x:0,y:0,width:w,height:h,pad:'sea'});
}
const single=scan(()=>0),multiple=scan(x=>Math.floor(x/24));
assert.equal(altimetry.waterBands(single),1);
assert.equal(altimetry.waterBands(multiple),3);
assert.deepEqual(single.land,multiple.land);
const sample={values:new Uint8Array(1000).fill(1),quality:new Uint8Array(1000).fill(100),land:new Uint8Array(1000)};
sample.values.fill(2,0,9);
assert.equal(altimetry.waterBands(sample),1);
sample.values[9]=2;
assert.equal(altimetry.waterBands(sample),2);
sample.quality[9]=39;
assert.equal(altimetry.waterBands(sample),1);
sample.quality.fill(0);
assert.equal(altimetry.waterBands(sample),0);

const surface={w,h,land:single.land,z:new Uint16Array(w*h)};
const auto=elevation.pack(single,{...config,depth:'coast'});
const before=JSON.stringify(auto),shore=elevation.resolve(JSON.parse(before),surface);
assert.deepEqual([...shore.depth.slice(57,65)],[3000,3000,1000,1000,1000,100,100,0]);
assert(shore.alt.quality.every((q,i)=>q===(single.land[i]?100:0)));
assert.deepEqual(shore.alt.values,single.values);
const display={...shore.alt,land:single.land};
assert.deepEqual(MapLab.view.samples(auto.config,display,'evidence')(0),rgb[0]);
assert.deepEqual(MapLab.view.samples(auto.config,display,'quality')(0),[20,49,80]);
assert(shore.depth.every((v,i)=>single.land[i]||shore.alt.heights[i]===-v));
assert.equal(JSON.stringify(auto),before);
const old=elevation.pack(single,config);
assert(!Object.hasOwn(old.config,'depth'));
assert.equal(auto.values,old.values);
assert.equal(auto.quality,old.quality);
const legacy=elevation.resolve(old,surface);
assert(legacy.depth.every((v,i)=>v===(single.land[i]?0:6501)));
assert.deepEqual(legacy.z,shore.z);
const layers=elevation.pack(multiple,config);
const source=elevation.resolve(layers,surface);
assert(source.depth[12]>2000&&source.depth[36]>200&&source.depth[36]<=2000&&source.depth[52]<=200);
const forced=elevation.resolve({...layers,config:auto.config},surface);
assert.deepEqual(forced.depth,shore.depth);
assert.deepEqual(forced.z,source.z);
assert.deepEqual(elevation.resolve(layers,surface),source);
assert.throws(()=>elevation.settings({...config,depth:'auto'}),/水深/);
assert.throws(()=>elevation.settings({...auto.config,kind:'gray',palette:[]}),/水深/);
console.log('PASS 單色海洋、分層水深、距岸推估及舊版設定重建');
