'use strict';
// G71。只用已知像素，比對原圖位置碼與縮圖結果。
const assert=require('node:assert/strict');
global.MapLab={};
for(const name of ['altimetry','raster'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {altimetry,raster}=MapLab;
const point=(color,min,type='land')=>({color,min,max:min,type});
const water=point('#0000C8',300,'water'),ignore=point('#00C800',0,'ignore');
const ramp=[point('#000000',0),point('#646464',100),point('#C8C8C8',500)];
const palette=[ramp[0],water,ramp[1],ignore,ramp[2]],ramps={land:true,water:false};
function scan(pixels,options={}){
  const data=new Uint8ClampedArray(pixels.flatMap(c=>typeof c==='number'?[c,c,c,255]:[...c.slice(0,3),c[3]??255]));
  const image={width:pixels.length,height:1,data};
  const altitude={kind:'bands',mask:'legend',palette,ramps,tolerance:0,...options};
  return {...image,...altimetry.read(image,{altitude})};
}
const resize=(src,width=1)=>raster.grid(src,width,1,{x:0,y:0,width,height:1,pad:'sea'});
// 同類色票可以不相鄰。投影剛好在共同端點不算歧義，前兩個位置的中點取前列。
const sea=[0,0,200],gray=scan([0,50,100,150,200,sea,[0,200,0],[1,2,3],[200,200,200,0],150]);
assert.deepEqual([...gray.positions],[0,16384,32768,49152,65535,0,0,0,0,49152]);
assert.deepEqual([...gray.values],[1,1,3,5,5,2,0,0,0,5]);
assert.deepEqual([...gray.quality],[100,100,100,100,100,100,0,0,0,100]);
assert.deepEqual([...gray.unknown],[0,0,0,0,0,0,0,1,0,0]);
assert(!gray.ambiguous.some(Boolean));
assert.deepEqual(resize(gray,gray.width).positions,gray.positions);
const old=scan([0,50,100],{ramps:undefined});
assert(!('positions' in old)&&!('positions' in resize(old)));

// OKLab 中黑白軸的投影為線性亮度的立方根，和原 RGB 的中灰位置不同。
const grayScale=[point('#000000',1000),point('#FFFFFF',0)];
const lab=scan([0,128,255,128],{palette:grayScale,metric:'oklab'});
const mid=Math.round(65535*Math.cbrt(((128/255+.055)/1.055)**2.4));
assert.deepEqual([...lab.positions],[0,mid,65535,mid]);
assert.equal(scan([128],{palette:grayScale}).positions[0],128*257);
const endpoints=[point('#000000',0),point('#C80000',1)];
const local=scan([[25,6,0],[150,6,0],[150,0,0]],{palette:endpoints,tolerances:[0,12]});
assert.deepEqual([...local.unknown],[1,0,0]);
assert(local.quality[1]>0&&local.quality[1]<100);
assert.equal(local.quality[2],100);
assert.deepEqual(altimetry.similar([point('#000000',0),point('#010101',1)],{ramps}),[]);

// 轉折附近的 8 位元色，只有一段可能產生時仍應保留原高度。真正的重疊與第三色仍須提示。
const elbow=[point('#9F7B68',4800),point('#99482C',3600),point('#E99139',2400)];
const nearKnot=[[153,73,45],[154,73,44]];
const around=scan(nearKnot,{palette:elbow,tolerance:40});
assert.deepEqual([...around.unknown],[0,0]);
assert(around.positions[0]<32768&&around.positions[1]>32768);
assert.equal(scan([nearKnot[0]],{palette:[...elbow,point('#994B2D',1,'water')],tolerance:40}).ambiguous[0],1);
assert.equal(scan([nearKnot[0]],{palette:elbow,tolerance:0}).unknown[0],1);
const fold=[point('#000100',0),point('#646464',100),point('#000001',200)];
assert.equal(scan([70],{palette:fold,tolerance:40}).ambiguous[0],1);

// 同一位置落在兩個高度、或海陸色帶交叉，不應以列序決勝。
const crossed=[point('#000000',0),point('#C8C800',1),point('#00C800',2),point('#C80000',3)];
const x=scan([[100,100,0],[200,200,0],[100,100,1]],{palette:crossed,tolerance:20});
assert.deepEqual([...x.ambiguous],[1,0,1]);
assert.deepEqual([...x.unknown],[1,0,1]);
assert.deepEqual([...x.positions],[0,21845,0]);
const clash=scan([100],{palette:[ramp[0],ramp[2],point('#646464',1,'water')]});
assert.equal(clash.ambiguous[0],1);
assert.equal(resize(clash).ambiguous[0],1);
const both={land:true,water:true};
const mixed=[endpoints[0],point('#640064',1000,'water'),endpoints[1],point('#006464',0,'water')];
const test=scan([[100,0,0],[50,50,100],[100,0,50]],{palette:mixed,ramps:both});
assert.deepEqual([...test.positions],[32768,32768,0]);
assert.deepEqual([...test.values],[3,4,0]); // 最後一格不在同類折線上。
assert.deepEqual([...test.unknown],[0,0,1]);
const opposite=scan([[100,0,0],[50,50,100]],{palette:mixed,ramps:{land:false,water:true}});
assert.deepEqual([...opposite.positions],[0,32768]);
assert.deepEqual([...opposite.values],[0,4]);

// 0 與 500 等面積得到 250，位在第二段的 3/8。刻度不等距時不能直接平均位置。
const even=resize(scan([0,200,sea,sea]));
assert.equal(even.land[0],1);
assert.equal(even.positions[0],45056);
assert.equal(even.values[0],3);
assert.equal(even.quality[0],50);
const decreasing=[point('#000000',500),point('#646464',100),point('#C8C8C8',0)];
assert.equal(resize(scan([0,200],{palette:decreasing})).positions[0],20480);
const coastal=resize(scan([[100,0,0],[100,0,100],[0,100,100]],{palette:mixed,ramps:both}));
assert.equal(coastal.land[0],0);
assert.equal(coastal.positions[0],32768);
assert.equal(coastal.values[0],4);
const discrete=resize(scan([sea,[0,0,100]],{palette:[...palette,point('#000064',1000,'water')]}));
assert.equal(discrete.ambiguous[0],1);
assert.equal(discrete.positions[0],0);

assert.throws(()=>scan([0],{ramps:{land:false,water:false}}),/漸層/);
assert.throws(()=>scan([0],{ramps:both}),/至少/);
assert.throws(()=>scan([0],{palette:[ramp[0],ramp[2],ramp[1]]}),/刻度/);
assert.throws(()=>scan([0],{palette:[ramp[0],point('#000000',2)]}),/同色/);
assert.throws(()=>resize({...gray,positions:new Uint16Array(1)}),/高度圖層/);
assert.throws(()=>resize({...gray,rampStops:undefined}),/高度圖層/);
console.log('G71 PASS 連續與混合色帶、RGB 和 OKLab 投影、歧義色與分段校準取樣');
