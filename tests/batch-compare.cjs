'use strict'
// 實際地格、原點平移、手繪高程、八項差異及反向比較均以相同的世界驗證。
const assert=require('node:assert/strict')
const {Canvas}=require('@napi-rs/canvas')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {engine} from './engine'
    export {fresh,extend,inks} from './editor/model'
    export {setCell,plain} from './editor/area'
    export {layers,frame,drawSurface,diffImage,different} from './batch/compare'`},
  bundle:true,write:false,platform:'node',format:'cjs',
})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module','OffscreenCanvas'])(bundle,Canvas)
const {engine,fresh,extend,inks,setCell,plain,layers,frame,drawSurface,diffImage,different}=bundle.exports
const w=128,h=128,sheet=fresh('地格比較',w,h,5),base={data:{w,h,map:[]}}
const before={sheet,base},next=fresh('山峰',w,h,5),after={sheet:next,base}
const point=(x,y)=>y*w+x
setCell(next.layers[0],point(30,11),w,{...plain(9),z:13000,ice:true})
setCell(next.layers[0],point(42,9),w,{...plain(5),plant:true})
setCell(next.layers[0],point(67,51),w,{...plain(5),z:1300})
const read=(image,x,y)=>Array.from(image.getContext('2d').getImageData(x,image.height-1-y,1,1).data)
const a=drawSurface(before,'terrain'),b=drawSurface(after,'terrain')
assert.deepEqual(read(a,30,11),[126,175,70,255])
assert.deepEqual(read(b,30,11),[252,253,253,255])
const aligned=frame([sheet,next]).offsets
const diff=(mask,left=before,right=after)=>diffImage(left,right,aligned,mask).diff.changed
assert.equal(diff(255),3)
assert.equal(diff(2),2)
assert.equal(diff(8),1)
assert.equal(diff(64),1)
assert.equal(diff(128),1)
assert.equal(diff(1),0)
for(const bit of [1,2,4,8,16,32,64,128,255])assert.equal(diff(bit),diff(bit,after,before))
const river={...plain(3),wet:1}
assert.equal(different(river,plain(5),1),false)
assert.equal(different(river,plain(5),16),true)
assert.equal(different(plain(3),plain(2),4),true)
assert.equal(different(plain(5),plain(6),32),false)
assert.equal(different(plain(5),plain(inks.indexOf('soil_low:desert_low')),32),true)
const expanded=extend(next,1,1,1,1,1)
expanded.origin={x:64,y:64,w,h,seed:'岸'}
const f=frame([next,expanded])
assert.deepEqual(f.offsets,[{x:64,y:64},{x:0,y:0}])
assert.equal(f.w,256);assert.equal(f.h,256)
const grown={sheet:expanded,base}
const d=diffImage(after,grown,f.offsets,255)
assert.deepEqual(d.diff,{changed:0,overlap:w*h,onlyA:0,onlyB:256*256-w*h})
const mirror=diffImage(grown,after,frame([expanded,next]).offsets,255)
assert.equal(mirror.diff.changed,0)
assert.equal(mirror.diff.onlyA,d.diff.onlyB)
const other=fresh('不同原點',320,128,1)
const mixed=frame([expanded,other])
assert.equal(mixed.shifted,false)
assert.deepEqual(mixed.offsets,[{x:0,y:0},{x:0,y:0}])
assert.equal(mixed.w,320);assert.equal(mixed.h,256)
const untouched=JSON.stringify(next)
for(const id of Object.keys(layers)){
  const img=drawSurface(grown,id)
  assert.equal(img.width,256);assert.equal(img.height,256)
}
assert.equal(JSON.stringify(next),untouched)
const world=engine.generate.run({...engine.generate.defaults,width:2,height:2,seed:'候選比較 5G'})
const candidate={sheet:fresh('預覽',w,h),base:world.pick}
const pixels=img=>img.getContext('2d').getImageData(0,0,w,h).data
assert.deepEqual(pixels(drawSurface(candidate,'terrain')),pixels(engine.view.render(world,world.pick,'terrain')))
console.log('5G 比較通過，實際地格及凍結旗標、八項差異、河湖與海岸分離、四邊擴圖原點及來源唯讀')
