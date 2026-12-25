'use strict';
// G46. 數值已知的原圖，免用瀏覽器及圖片解碼器。
const assert=require('node:assert/strict');
global.MapLab={};
require('../WorldBox-Map-Lab/js/raster.js');
const {grid}=MapLab.raster;
const frame=(width,height,x=0,y=0,pad='sea')=>({x,y,width,height,pad});
function source(width,height,test){
  const land=new Uint8Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)land[y*width+x]=+!!test(x,y);
  return {width,height,land,coverage:land.map(t=>255*t),confidence:new Uint8Array(land.length).fill(100)};
}

// 16∶9 圖片完整置中，上下各留 16 格。西半部與北岸相連。
const wide=source(160,90,(x,y)=>x<80||y<45);
const fit=grid(wide,512,320,frame(512,288,0,16));
const stretch=grid(wide,512,320,frame(512,320));
const ext=grid(wide,512,320,frame(512,288,0,16,'extend'));
assert(fit.land.every((v,i)=>v===+(i>=16*512&&i<304*512&&(i%512<256||i>=160*512))));
assert(ext.land.every((v,i)=>v===+(i%512<256||i>=160*512)));
assert.deepEqual(stretch,ext);
assert(fit.confidence.every(v=>v===100));

// 左右各裁 5%，裁掉的島不因保留模式重新出現。
const crop=source(160,90,(x,y)=>x<8||x>=152||x===125&&y===12);
const kept=grid(crop,144,90,frame(160,90,-8),'preserve');
assert.equal(kept.added,0);
assert.deepEqual(kept.land.reduce((a,t,i)=>t?[...a,i]:a,[]),[77*144+117]);

// 逐格獨立檢查任意小數位置、非等比縮放與兩種留白。來源保持不變。
const small=source(5,3,()=>0);
for(let i=0;i<15;i++){
  small.coverage[i]=(37*i+3)%256;
  small.land[i]=+(small.coverage[i]>=128);
  small.confidence[i]=7*i;
}
const copy=structuredClone(small);
for(const pad of ['sea','extend'])for(const box of [
  frame(6.8,2.4,-1.6,2.2),frame(2.1,11,.45,-8.1),frame(.2,.5,2.7,.6),frame(5,3,12,-7)
]){
  const f={...box,pad},r=grid(small,4,6,f);
  const overlap=(tile,start,size,pixel,n)=>{
    const a=pad==='extend'&&!pixel?-Infinity:start+size*pixel/n;
    const b=pad==='extend'&&pixel===n-1?Infinity:start+size*(pixel+1)/n;
    return Math.max(0,Math.min(tile+1,b)-Math.max(tile,a));
  };
  for(let y=0;y<6;y++)for(let x=0;x<4;x++){
    let area=0,confidence=100;
    for(let k=0;k<15;k++){
      const w=overlap(x,f.x,f.width,k%5,5)*overlap(y,f.y,f.height,Math.floor(k/5),3);
      area+=small.coverage[k]*w;
      confidence-=(100-small.confidence[k])*w;
    }
    const t=(5-y)*4+x;
    assert.equal(r.land[t],+(area>=127.5-1e-8));
    assert.equal(r.confidence[t],Math.round(Math.min(confidence,100*Math.abs(area/127.5-1))));
  }
}
assert.deepEqual(small,copy);
const half=grid(source(2,1,x=>!x),1,1,frame(1,1));
assert.equal(half.land[0],1);
assert.equal(half.confidence[0],0);

// 一格寬的海峽與陸橋、貼邊大陸、已存在的一格島不應被保留模式改寫。
const channel=source(18,16,(x,y)=>x<12&&x!==6||x===15&&y===4);
const bridge=source(18,16,(x,y)=>x<6||y===9||x>11);
for(const s of [channel,bridge]){
  const actual=grid(s,18,16,frame(18,16),'preserve');
  assert.equal(actual.added,0);
  assert(actual.land.every((t,i)=>t===s.land[(15-Math.floor(i/18))*18+i%18]));
}

// 小島跨兩格，取覆蓋較大的一格。多島落同一格或相鄰格時不連成陸橋。
const islands=source(32,24,(x,y)=>x<4||y===8&&x>=15&&x<=17||
  y===12&&[5,25,27,30].includes(x));
const normal=grid(islands,8,6,frame(8,6));
const rescued=grid(islands,8,6,frame(8,6),'preserve');
assert.equal(normal.land.reduce((n,t)=>n+t,0),6);
assert.equal(rescued.added,2);
assert.equal(rescued.land[3*8+4],1);
assert.equal(rescued.land[2*8+6],1);
assert(rescued.confidence.every((c,i)=>rescued.land[i]===normal.land[i]?c===normal.confidence[i]:c===0));
assert.deepEqual(normal,grid(islands,8,6,frame(8,6)));

// 簡化只刪除三格以下的獨立島，保留貼原圖或地圖邊界的陸塊。
const specks=source(16,12,(x,y)=>y===1&&x===0||y===4&&x===15||y===8&&x===5||
  y===2&&x>=2&&x<4||y===6&&x>=7&&x<10||x===12&&y>=2&&y<6);
for(const box of [frame(16,12),frame(16,12,2,2),frame(16,12,1.8,2.2),frame(16,12,2.2,1.8)]){
  const r=grid(specks,20,16,box,'simplify');
  assert.equal(r.removed,6);
  assert.equal(r.land.reduce((n,t)=>n+t,0),6);
  assert.equal(r.confidence.reduce((n,t)=>n+!t,0),6);
}
assert.throws(()=>grid(wide,0,4,frame(4,4)),/尺寸/);
assert.throws(()=>grid(wide,4,4,frame(4,Infinity)),/大小/);
assert.throws(()=>grid({...wide,land:new Uint8Array(0)},4,4,frame(4,4)),/圖層/);
assert.throws(()=>grid(wide,4,4,frame(4,4),'other'),/島嶼/);
console.log('G46 PASS raster coverage, orientation, aspect, crop, extend, island policies and confidence');

if(process.argv.includes('--large')){
  for(const [width,height,w,h] of [[4096,4096,1472,832],[8192,2048,832,1472]]){
    const s=source(width,height,(x,y)=>x<width/2&&y<height/2||x===width*.75&&y===height*.75);
    const begin=performance.now();
    const r=grid(s,w,h,frame(w,h),'preserve');
    assert.equal(r.added,1);
    assert(r.land.every((v,i)=>v===+(i%w<w/2&&i>=w*h/2||i===(h/4-1)*w+w*.75)));
    console.log('G46 PASS',width,height,'to',w,h,'preserve',Math.round(performance.now()-begin),'ms');
  }
}
