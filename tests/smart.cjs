'use strict'
// 使用 Studio 真實的圖層合成、地格與引擎。逐格驗證辨識結果與工程座標。
const assert=require('node:assert/strict')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {recognise} from './editor/smart'
    export {parseAnchor,titles} from './editor/smartTypes'
    export {fresh,count,extend,inks} from './editor/model'
    export {crop} from './editor/crop'
    export {initialPath} from './editor/path'
    export {resizeSheet} from './rebuild/resize'
    export {getMask,plain,setCell} from './editor/area'`},
  bundle:true,write:false,platform:'node',format:'cjs',
})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {recognise,parseAnchor,titles,fresh,count,extend,inks,crop,initialPath,resizeSheet,getMask,plain,setCell}=bundle.exports
const w=128,h=128,base={data:{map:[],w,h}}
let sheet=fresh('河谷',w,h,1)
const written=new Set()
function put(x,y,ink,properties={}){
  setCell(sheet.layers[0],x+y*w,w,{...plain(ink),...properties})
}
function rect(x,y,width,height,ink,properties={}){
  for(let j=y;j<y+height;j++)for(let i=x;i<x+width;i++)put(i,j,ink,properties)
}
const at=(r,x,y)=>getMask(r.mask,x+y*w,w)
function pick(kind,x,y,sensitivity=50){
  const r=recognise({sheet,base,query:{x,y,kind,sensitivity}})
  assert.match(r.detail,/已知|推估/)
  assert(count(r.mask)>0)
  written.add(r.anchor.kind)
  return r
}
function size(kind,x,y,sensitivity){return count(pick(kind,x,y,sensitivity).mask)}
rect(2,2,50,60,5)
rect(52,24,18,1,5)
rect(70,15,20,20,5)
rect(65,20,1,1,3,{wet:2})
rect(17,36,3,3,3,{wet:2})
rect(20,50,4,4,3,{wet:1})
const before=JSON.stringify(sheet)
assert.equal(pick('auto',10,10).anchor.kind,'continent')
assert.equal(size('continent',10,10),3418)
assert.equal(size('lake',18,37),9)
assert.equal(pick('auto',20,50).anchor.kind,'river')
assert(at(pick('mainland',10,10),35,14))
assert(!at(pick('mainland',10,10),75,20))
assert(at(pick('peninsula',80,18),79,16))
assert(!at(pick('peninsula',80,18),10,27))
assert.equal(JSON.stringify(sheet),before)
assert.throws(()=>pick('continent',60,60),/陸地/)

rect(61,90,3,3,5);rect(70,90,3,3,5);rect(79,90,3,3,5)
const one=pick('auto',62,91)
assert.equal(one.anchor.kind,'island')
assert.equal(count(one.mask),9)
assert.equal(size('islands',62,91,0),9)
assert.equal(size('islands',62,91,35),18)
assert.equal(size('archipelago',62,91,35),27)
assert.equal(size('coast',62,90),8)
assert(size('shore',62,90)>9)
rect(61,85,3,4,2)
assert.equal(size('shelf',62,87),12)
rect(6,9,28,21,1);rect(0,16,8,1,1)
assert(at(pick('inland',24,20),15,20))
assert(!at(pick('inland',24,20),125,55))
assert(!at(pick('bay',24,20),125,55))
assert(!at(pick('sea',125,55),24,20))

sheet=fresh('山勢',w,h,5)
rect(30,30,55,3,8)
rect(56,32,3,18,7)
put(45,31,9)
assert.equal(size('range',45,31),55*3+3*17)
assert.equal(pick('auto',45,31).anchor.kind,'range')
assert(size('peak',45,31)<size('range',45,31))
assert(at(pick('ridge',45,31),45,31))
assert(at(pick('spur',57,48),57,48))
assert(at(pick('foot',45,31),45,29))
assert(!at(pick('foot',45,31),45,31))
rect(40,80,30,27,6)
rect(45,85,9,12,5)
assert(at(pick('plateau',42,90),43,96))
assert(at(pick('plain',10,10),100,100))
assert.equal(size('basin',48,89),9*12)
rect(70,30,1,3,5)
put(70,31,6)
assert(at(pick('pass',70,31),70,31))
assert(at(pick('valley',70,30),70,30))

sheet=fresh('植被',w,h,1)
rect(7,7,7,7,5)
rect(10,7,4,7,6)
put(10,10,6,{plant:true});put(11,10,6,{plant:true})
assert.equal(size('biome',7,7),49)
put(9,10,5,{plant:true})
assert.equal(size('vegetation',10,10),3)
assert.equal(size('forest',10,10,0),2)
assert(size('forest',10,10,50)>2)
put(10,10,6,{ice:true});put(11,10,6,{ice:true})
assert.equal(size('ice',10,10),2)
rect(18,7,5,5,inks.indexOf('soil_low:desert_low'))
assert.equal(size('dry',19,9),25)

sheet=fresh('河網',w,h,5)
for(let y=5;y<100;y++)put(64,y,3,{wet:1,z:50*y})
for(let x=65;x<90;x++)put(x,50,3,{wet:1,z:2500+50*(x-64)})
const original=JSON.stringify(sheet)
assert.equal(size('river',82,50),120)
assert.equal(size('trunk',82,50),95)
assert.equal(size('branch',82,50),25)
assert.equal(size('segment',82,50),26)
assert.equal(size('up',64,50),75)
assert.equal(size('down',64,50),46)
assert(at(pick('up',64,50),89,50))
assert(!at(pick('up',64,50),64,49))
assert(at(pick('down',82,50),64,5))
assert(!at(pick('down',82,50),64,99))
assert(size('catchment',64,50)>120)
assert(size('watershed',64,50)<size('catchment',64,50))
assert(size('catchment',61,60)>120)
assert.equal(JSON.stringify(sheet),original)
// 可見路徑的流向優先。反轉後，河源成為河口。
const p=initialPath('river')
p.nodes=[{x:64,y:99,parent:-1},{x:64,y:50,parent:0},{x:64,y:5,parent:1},{x:89,y:50,parent:1}].map(n=>({...n,width:1,ink:3,pass:0}))
p.reverse=true
sheet.layers[0].path=p
assert.match(pick('down',64,50).detail,/已知/)
assert(at(pick('down',64,50),64,99))
assert(!at(pick('down',64,50),64,5))
assert.equal(size('trunk',82,50),95)
sheet.layers[0].visible=false
assert.throws(()=>pick('river',64,50),/河道/)
sheet.layers[0].visible=true
const river=pick('river',64,50)
sheet.named=[{name:'河道',mask:river.mask,anchor:river.anchor}]
const extended=extend(sheet,0,0,1,1,1)
assert.deepEqual(extended.named[0].anchor,{...river.anchor,x:128,y:114})
assert.deepEqual(crop(extended,{x:64,y:64,w,h},0).named[0].anchor,river.anchor)
assert.equal(crop(sheet,{x:64,y:60,w:64,h:64},0).named[0].anchor,undefined)
const scaled=resizeSheet(sheet,256,256,'scale',0,0)
assert.deepEqual(scaled.named[0].anchor,{...river.anchor,x:129,y:101})
assert.deepEqual(parseAnchor(river.anchor,w,h),river.anchor)
for(const bad of [{x:-1},{y:h},{sensitivity:101},{kind:'__proto__'},{kind:['island']},{kind:'auto'}])
  assert.throws(()=>parseAnchor({...river.anchor,...bad},w,h),/動態選區/)
assert.deepEqual([...written].sort(),Object.keys(titles).sort())
console.log('Smart selection PASS',written.size,'種地理辨識、地圖唯讀、路徑流向、動態選區座標與格式驗證')
