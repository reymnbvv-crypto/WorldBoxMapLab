'use strict';
// G60。原始像素皆由程式指定，獨立檢查取樣和海陸，無須檔案或遊戲環境。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
global.MapLab={};
for(const name of ['segment','raster','altimetry'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {altimetry,segment,raster}=MapLab;
const base={mode:'alpha',target:'light',threshold:128,color:[0,0,0],tolerance:20,
  denoise:0,gap:0,holes:'keep',holeArea:16};
const gray={kind:'gray',mask:'all',threshold:8,reverse:false};
const palette=altimetry.standard(),bands={kind:'bands',mask:'legend',tolerance:0,palette};
const shade=(v,alpha=255)=>[v,v,v,alpha];
const color=(hex,alpha=255)=>[...hex.slice(1).match(/../g).map(v=>parseInt(v,16)),alpha];
const swatch=i=>color(palette[i-1].color);
const image=(width,rgba)=>({width,height:rgba.length/width,data:new Uint8ClampedArray(rgba.flat())});
const row=rgba=>image(rgba.length,rgba);
const box=(width,height=1,x=0,y=0,pad='sea')=>({width,height,x,y,pad});
const read=(input,altitude,opts=base)=>({...altimetry.read(input,{...opts,altitude}),width:input.width,height:input.height});
function sample(pixels,config,w=pixels.width,h=pixels.height,frame=box(w,h),policy,opts){
  const src=read(pixels,config,opts),result=raster.grid(src,w,h,frame,policy);
  assert(result.quality.every((q,i)=>q<=100&&(q?result.unknown[i]===0:result.values[i]===0)));
  if(config.kind==='bands')assert(result.values.every((v,i)=>!v||
    config.palette[v-1].type===(result.land[i]?'land':'water')));
  return result;
}

// 校準與反向都在灰碼取樣之後。只在以高度判斷海陸時先套用方向。
const grid=image(2,[shade(0),shade(8),shade(9),shade(255)]),copy=structuredClone(grid);
const full=sample(grid,gray),split=sample(grid,{...gray,mask:'threshold'});
assert.deepEqual([...full.values],[9,255,0,8]);
assert(full.land.every(Boolean)&&full.quality.every(q=>q===100));
assert.deepEqual([...split.land],[1,1,0,0]);
assert.deepEqual(full.values,split.values);
const inverted=sample(grid,{...gray,mask:'threshold',threshold:246,reverse:true});
assert.deepEqual([...inverted.land],[0,0,1,1]);
assert.deepEqual(inverted.values,full.values);
assert.deepEqual(grid,copy);
const shades=row(Array.from({length:256},(_,i)=>shade(i)));
assert.deepEqual([...sample(shades,gray).values],Array.from({length:256},(_,i)=>i));
const alpha=sample(row([shade(60,0),shade(60,127),shade(60,128),shade(0)]),gray);
assert.deepEqual([...alpha.land],[0,0,1,1]);
assert.deepEqual([...alpha.quality],[0,0,50,100]);
assert(!alpha.unknown.some(Boolean));
const masked=sample(grid,{...gray,mask:'existing'},2,2,box(2,2),'faithful',{...base,mode:'color'});
assert.deepEqual([...masked.land],[0,1,0,0]);
assert.deepEqual(masked.values,full.values);
const lake=image(3,Array.from({length:9},(_,i)=>shade(i===4?255:60)));
const repaired=sample(lake,{...gray,mask:'existing'},3,3,box(3,3),'faithful',
  {...base,mode:'color',target:'dark',holes:'all'});
assert.deepEqual([repaired.land[4],repaired.values[4],repaired.unknown[4]],[1,0,1]);

// 兩種地表各自平均，裁切、延伸、補海共用原圖座標。海格也能帶灰碼。
const shore=row([shade(1),shade(7),shade(16),shade(88),shade(255)]);
const fromGray={...gray,mask:'threshold'};
assert.deepEqual([...sample(shore,fromGray,2).values],[4,Math.round((16*.5+88+255)/2.5)]);
const blend=sample(row([shade(8),shade(255)]),fromGray,1);
assert.equal(blend.land[0],1);assert.equal(blend.values[0],255);
assert.equal(blend.quality[0],50);
const fit=sample(grid,gray,2,4,box(2,2,0,1));
assert.deepEqual([...fit.values],[0,0,9,255,0,8,0,0]);
assert.deepEqual([...fit.quality],[0,0,100,100,100,100,0,0]);
assert(!fit.unknown.some(Boolean));
const ext=sample(grid,gray,2,4,box(2,2,0,1,'extend'));
assert.deepEqual([...ext.values],[9,255,9,255,0,8,0,8]);
assert.deepEqual([...ext.quality],[25,25,100,100,100,100,25,25]);
assert.deepEqual([...sample(shore,gray,3,1,box(5,1,-1)).values],[7,16,88]);

// 十色標準圖例，主色統計分母排除透明。交換色票順序不依明暗猜高度。
const legend=row(palette.map(b=>color(b.color))),known=sample(legend,bands);
assert.deepEqual([...known.values],[1,2,3,4,5,6,7,8,9,10]);
assert.deepEqual([...known.land],[0,0,0,1,1,1,1,1,1,1]);
assert(known.quality.every(q=>q===100));
assert.deepEqual([...sample(legend,{...bands,palette:[...palette].reverse()}).values],[10,9,8,7,6,5,4,3,2,1]);
assert.notEqual(altimetry.standard()[1],palette[1]);
assert.deepEqual(altimetry.suggest(row([swatch(5),swatch(7),swatch(5),shade(200,0)])),[
  {color:palette[4].color,share:2/3},{color:palette[6].color,share:1/3}
]);
assert.deepEqual(altimetry.suggest(row([shade(0,0)])),[]);
assert.deepEqual(altimetry.suggest(row([shade(8),shade(12),shade(12),shade(12),shade(9)])),
  [{color:'#0C0C0C',share:1}]);
assert.equal(altimetry.suggest(legend).length,10);
const mix=sample(row([swatch(2),swatch(4),swatch(8),swatch(8)]),bands,1);
assert.deepEqual([mix.land[0],mix.values[0],mix.quality[0]],[1,8,50]);
const tie=sample(row([swatch(4),swatch(8)]),bands,1);
assert.deepEqual([tie.values[0],tie.quality[0],tie.unknown[0]],[0,0,1]);
const water=sample(row([swatch(3),swatch(3),swatch(9)]),bands,1);
assert.deepEqual([water.land[0],water.values[0]],[0,3]);

// 文字只推估海陸，忽略色和透明區切斷傳播，不得冒充有效高度。
const text=shade(0),ignore={color:'#ffffff',type:'ignore',min:0,max:0};
const labelled=row([swatch(3),text,text,text,shade(255),text,text,text,swatch(9),shade(0,0)]);
const custom={...bands,palette:[...palette,ignore]};
const marks=sample(labelled,custom);
assert.deepEqual([...marks.land],   [0,0,0,0,0,1,1,1,1,0]);
assert.deepEqual([...marks.values], [3,0,0,0,0,0,0,0,9,0]);
assert.deepEqual([...marks.unknown],[0,1,1,1,0,1,1,1,0,0]);
assert.deepEqual([...marks.confidence],[100,0,0,0,100,0,0,0,100,100]);
const own=sample(labelled,{...custom,mask:'existing'});
assert.deepEqual([...own.land],[1,1,1,1,1,1,1,1,1,0]);
assert.deepEqual([...own.unknown],[1,1,1,1,0,1,1,1,0,0]);
assert.deepEqual([...own.values],[0,0,0,0,0,0,0,0,9,0]);
const near={...bands,tolerance:10,palette:[
  {...palette[6],color:'#202020'},{...palette[7],color:'#2a2a2a'}
]};
const adjusted=sample(row([21,22,32,33,37,42,44,53].map(i=>shade(i))),near);
assert.deepEqual([...adjusted.values],[0,1,1,1,0,2,2,0]);
assert(adjusted.quality[1]>0&&adjusted.quality[1]<adjusted.quality[3]&&adjusted.quality[3]<100);
assert.deepEqual([...adjusted.unknown],[1,0,0,0,1,0,0,1]);
assert.equal(sample(row([swatch(2)]),{...bands,palette:[palette[1],palette[1]]}).unknown[0],1);

// 小島救回後要從原先投影中的陸地讀值，移除時也不得把陸高留在水格。
const island=image(9,Array.from({length:81},(_,i)=>swatch(i===40?6:1)));
const preserved=sample(island,bands,3,3,box(3,3),'preserve');
assert.equal(preserved.added,1);assert.equal(preserved.values[4],6);
assert(preserved.quality[4]>0&&preserved.quality[4]<20);
const cleaned=sample(island,bands,9,9,box(9,9),'simplify');
assert.equal(cleaned.removed,1);assert.equal(cleaned.quality[40],0);
assert.throws(()=>read(grid,{...gray,mask:'legend'}),/辨識/);
assert.throws(()=>read(grid,{...gray,threshold:-1}),/門檻/);
for(const p of [[],[null],Array(33).fill(palette[0]),[{...palette[0],color:'#fff'}]])
  assert.throws(()=>read(legend,{...bands,palette:p}),/圖例/);
assert.throws(()=>read({...grid,data:new Uint8Array(1)},gray),/像素/);
assert.throws(()=>raster.grid({...read(grid,gray),quality:new Uint8Array(1)},2,2,box(2,2)),/高度圖層/);

// 模擬無 Worker 的 file: 與 Worker 的可轉移陣列。重用同一張圖並反覆切換
// 圖例、取景與舊版辨識，切換模式和轉移輸出皆不能污染快取。
const script=name=>fs.readFileSync(path.join(__dirname,'../WorldBox-Map-Lab/js',name),'utf8');
const offline={MapLab,document:{currentScript:{src:'image.js'}},location:{protocol:'file:'}};
vm.runInNewContext(script('image.js'),offline);
const engine=MapLab.image.engine(legend);
const worker=vm.createContext({Uint8ClampedArray,Uint8Array});
worker.self=worker;
let response;
worker.postMessage=(result,buffers)=>{response=structuredClone(result,{transfer:buffers});};
worker.importScripts=(...names)=>{for(const file of names)vm.runInContext(script(file),worker);};
vm.runInContext(script('image.js'),worker);
for(const [i,config] of [bands,bands,custom,gray,null,bands].entries()){
  const options=config?{...base,altitude:config}:base;
  const params={w:10,h:1,frame:box(10,1,i===1?-2:0),options};
  let local;
  engine.run(params,out=>{local=structuredClone(out);});
  worker.onmessage({data:{params,pixels:i?undefined:legend}});
  assert(!local.error,local.error);
  assert.deepEqual(response,local);
  if(!config){
    assert(!Object.hasOwn(local.grid,'quality'));
    assert.deepEqual(local.grid.land,segment.read(legend,base).land);
  }else if(config===bands&&i!==1)assert.deepEqual(local.grid.values,known.values);
}
engine.close();
console.log('G60 PASS 灰碼、色票、水深來源、未知像素、面積取樣、保留小島、離線及 Worker 重播');

if(process.argv.includes('--large')){
  const width=4096,height=4096,data=new Uint8ClampedArray(width*height*4),pixels={width,height,data};
  const a=swatch(3),b=swatch(9);
  for(let i=0;i<data.length;i+=4)data.set(i%16384<8192?a:b,i);
  const start=performance.now();
  const big=sample(pixels,bands,1472,832);
  assert(big.values.every((v,i)=>v===(i%1472<736?3:9)));
  assert(big.quality.every(q=>q===100));
  console.log('G60 PASS',width*height,'像素 →',big.values.length,'格，',Math.round(performance.now()-start),'ms');
}
