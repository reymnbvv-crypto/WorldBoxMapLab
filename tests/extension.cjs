'use strict'
// 在 studio/scripts/prepare.mjs 產生引擎後執行。使用和背景工作執行緒相同的地格模組。
const assert=require('node:assert/strict')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {engine} from './engine'
    export {composite,count,fresh,reader} from './editor/model'
    export {getMask,plain,setCell,setMask} from './editor/area'
    export {defaultsExtension,extension,styles} from './geo/extend'`},
  platform:'node',format:'cjs',bundle:true,write:false,
})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {engine,composite,count,fresh,reader,getMask,plain,setCell,setMask,
  defaultsExtension,extension,styles}=bundle.exports

// 僅在指定輸出目錄時擷取生成結果。座標與顏色採用 v17 存檔預覽規則。
function picture(name,data){
  if(!process.env.STUDIO_SHOTS)return
  const {PNG}=require('pngjs'),{w,h}=data
  const image=new PNG({width:w,height:h})
  const colors=data.map.map(code=>parseInt(engine.palette.info(code).color.slice(1)+'ff',16))
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    image.data.writeUInt32BE(data.ice.has(i)?0xfcfdfdff:colors[data.tiles[i]],4*((h-1-y)*w+x))
  }
  require('node:fs').writeFileSync(path.join(process.env.STUDIO_SHOTS,'extend-'+name+'.png'),PNG.sync.write(image))
}

const w=128,h=128
const c={...engine.generate.defaults,width:2,height:2,seed:'Harbour 5F',focus:1,count:1,density:0}
const z=Uint16Array.from({length:w*h},(_,i)=>{
  const x=i%w,y=Math.floor(i/w)
  if(y<16+7*Math.sin(x/19)||y>113-6*Math.sin(x/30))return 0
  return Math.round(1150+9700*Math.exp(-(((y-84-6*Math.sin(x/21))/6)**2)))
})
const terrain=engine.terrain.pack({w,h,land:Uint8Array.from(z,n=>+!!n),z})
const base=engine.generate.run({...c,terrain}).pick
const old=fresh('西港',w,h)
for(let x=0;x<w;x++){
  setCell(old.layers[0],w*46+x,w,{...plain(3),z:1000-x*4,wet:1})
  setCell(old.layers[0],w*62+x,w,{...plain(3),z:460+x*4,wet:1})
}
old.layers[0].locked=true
const snapshot=structuredClone(old)
const params={...defaultsExtension(old,c.seed),edges:[1,2,1,1]}
const source=reader(old,base),output=extension(old,base,c,params)
const {sheet,changed}=output,dest=reader(sheet,base)
const at=(x,y)=>dest((y+64)*sheet.w+x+64)
assert.deepEqual(old,snapshot)
assert.deepEqual(sheet.origin,{x:64,y:64,w,h,seed:c.seed})
assert.equal(count(changed),sheet.w*sheet.h-w*h)
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  assert.deepEqual(at(x,y),source(y*w+x))
  assert.equal(getMask(changed,(y+64)*sheet.w+x+64,sheet.w),0)
}
assert.equal(at(w,46).wet,1)
assert.equal(at(w,62).wet,1)
assert(at(w,82).z>7000)
assert.equal(at(w,4).z,null)
assert.equal(at(-1,46).wet,1)
assert.equal(at(-1,62).wet,1)
// 河床沿向東流出的河道下降，向西流入的河道則逐步上升；轉彎處每列須四向連通。
for(const [initial,upstream] of [[46,false],[62,true]]){
  let row=initial,bed=at(w-1,row).z
  for(let d=0;d<8;d++){
    const next=at(w+d,row)
    assert.equal(next.wet,1)
    assert(upstream?next.z>=bed:next.z<=bed)
    bed=next.z
    if(at(w+d,row+1).wet)row++
    else if(at(w+d,row-1).wet)row--
  }
}
assert.deepEqual(output,extension(old,base,c,params))
const extra=extension(sheet,base,c,{...defaultsExtension(sheet,'reseed'),edges:[0,0,1,1]})
assert.deepEqual(extra.sheet.origin,{x:128,y:128,w,h,seed:c.seed})
assert.notEqual(extra.sheet.active,sheet.active)
picture('source',composite(old,base.data))
picture('auto',composite(sheet,base.data))
const coverage={}
for(const style of Object.keys(styles)){
  const result=style==='auto'?sheet:extension(old,base,c,{...params,style}).sheet
  const data=composite(result,base.data)
  picture(style,data)
  coverage[style]=data.tiles.reduce((n,id)=>n+!['deep_ocean','close_ocean','shallow_waters'].includes(data.map[id]),0)
}
assert(coverage.land>coverage.auto&&coverage.auto>coverage.ocean)
assert(coverage.continent>coverage.ocean&&coverage.islands>coverage.ocean)
console.log('5F 延伸地格',coverage)

// 邊界融合不應影響授權寬度以外的原世界。完整連動需尊重保護、手繪與工坊舊鎖。
const coast=fresh('鎖定海灣',w,h,5)
const environment={...c.environment,weights:c.environment.weights.map((_,k)=>+(k===3)),vegetation:0}
const changedClimate={...c,environment}
const i=w*66+124,mask={},locks={}
setMask(mask,i,w)
setMask(locks,i-w,w)
coast.zones=[{name:'保留群系',mask,enabled:true,fields:32,generation:true,manual:false}]
setCell(coast.layers[0],i+w,w,plain(6))
setCell(coast.layers[0],i+2*w,w,plain(62))
setCell(coast.layers[0],i+3*w,w,plain(7))
const fullOptions={...params,edges:[0,1,0,1],blend:'link',band:12}
const linked=extension(coast,base,changedClimate,fullOptions,undefined,locks)
const seam=extension(coast,base,changedClimate,{...fullOptions,blend:'seam'},undefined,locks)
const from=reader(coast,base)
for(const result of [linked,seam]){
  const after=reader(result.sheet,base)
  for(const j of [i,i-w,i+w,i+2*w,i+3*w]){
    const k=Math.floor(j/w)*result.sheet.w+j%w+64
    assert.deepEqual(after(k),from(j))
    assert.equal(getMask(result.changed,k,result.sheet.w),0)
  }
  assert(getMask(result.blocked,66*result.sheet.w+124+64,result.sheet.w))
  assert(getMask(result.changed,70*result.sheet.w+124+64,result.sheet.w))
}
assert.equal(getMask(seam.changed,65*seam.sheet.w+64+64,seam.sheet.w),0)
assert(getMask(linked.changed,65*linked.sheet.w+64+64,linked.sheet.w))
assert.throws(()=>extension(coast,base,c,{...params,edges:[0,0,0,0]}),/至少/)
assert.throws(()=>extension(coast,base,c,{...params,seed:'a\u202Eb'}),/種子/)

// 同時測試原版生成底圖及四邊全部開放的生命分布。
const full=engine.generate.defaults,world=engine.generate.run(full).pick
const original=fresh('海岸',world.data.w,world.data.h)
const project=extension(original,world,full,{...defaultsExtension(original,full.seed),edges:[1,2,1,2]})
const expanded=composite(project.sheet,world.data)
assert(expanded.plantCount>world.data.plantCount)
picture('real',expanded)
picture('real-source',world.data)

// 尺寸上限驗證可另行執行。寬 127 區塊、長 16 區塊的舊海洋只增加一欄。
if(process.env.CHECK_LARGE){
  const large=fresh('海洋',127*64,16*64,1)
  const start=performance.now()
  const added=extension(large,base,c,{...defaultsExtension(large,c.seed),style:'land'})
  assert.equal(added.sheet.w*added.sheet.h,2048*4096)
  assert.equal(Object.keys(added.sheet.layers[0].tiles).length,16)
  assert.equal(count(added.changed),16*4096)
  assert.throws(()=>extension(added.sheet,base,c,params),/2,048/)
  console.log('5F 擴圖至 2,048 區塊，新增 16 區塊',Math.round(performance.now()-start),'ms')
}
