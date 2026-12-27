'use strict'
// 與組合背景運算使用相同 TypeScript 模組，從原地格獨立核對結果。
const assert=require('node:assert/strict')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {engine} from './engine'
    export {merge} from './batch/mergeTerrain'
    export {mergePlan,complete,material} from './batch/mergeSpec'
    export {composite,fresh,reader,count} from './editor/model'
    export {plain,getMask,setMask,setCell} from './editor/area'
    export {marquee} from './editor/selection'`},
  platform:'node',format:'cjs',bundle:true,write:false,
})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {engine,merge,mergePlan,complete,material,composite,fresh,reader,count,plain,getMask,setCell,marquee}=bundle.exports
const seed='航道與丘陵'
const settings={...engine.generate.defaults,seed,width:2,height:2,count:1}
const base=engine.generate.run(settings).pick
const candidate=(name,w,h,bg)=>({id:name,name,sheet:fresh(name,w,h,bg),base,settings})
const target=candidate('底圖',128,128,5),donor=candidate('來源',64,64,6)
const box=(w,x,y,r,t)=>marquee(w,{x,y},{x:r,y:t})
const idx=(x,y)=>y*128+x
const old=reader(target.sheet,base)
const original=mergePlan(seed)
const run=(o={},t={},state=target,from=donor)=>merge({target:material(state),donor:material(from,true),
  plan:{...original,fusion:'strict',...o,transform:{...original.transform,x:32,y:42,...t}}})
const after=(r,s=target.sheet)=>reader(complete(s,r,'成果',0),base)

// 跨尺寸、跨圖塊、90 度旋轉及鏡射。預覽不變更任何來源或底圖物件。
const rock={...plain(9),z:11200,wet:0,ice:true}
const wet={...plain(3),z:320,wet:1}
const grass={...plain(5),z:1400,wet:0,plant:true}
setCell(donor.sheet.layers[0],12+12*64,64,rock)
setCell(donor.sheet.layers[0],13+12*64,64,wet)
setCell(donor.sheet.layers[0],14+12*64,64,grass)
donor.sheet.selection=box(64,12,12,14,12)
const a=structuredClone(target.sheet),b=structuredClone(donor.sheet)
const placed=run()
assert.equal(count(placed.changed),3)
const transferred=after(placed)
assert.deepEqual(transferred(idx(32,42)),rock)
assert.deepEqual(transferred(idx(33,42)),wet)
assert.deepEqual(transferred(idx(34,42)),grass)
const saved=complete(target.sheet,placed,'融合',10)
assert.equal(saved.layers.length,2)
assert.equal(saved.layers[1],target.sheet.layers[0])
assert.equal(saved.zones[0].fields,10)
assert.equal(count(saved.zones[0].mask),3)
assert.equal(count(saved.trace),3)
const right=after(run({},{angle:90,x:62,y:64}))
assert.deepEqual(right(idx(63,65)),rock)
assert.deepEqual(right(idx(63,64)),wet)
assert.deepEqual(right(idx(63,63)),grass)
const flipped=after(run({},{flipX:true}))
assert.deepEqual(flipped(idx(34,42)),rock)
assert.equal(count(run({},{scale:200}).changed),12)
assert.equal(count(run({},{mode:'water'}).changed),1)
assert.equal(count(run({},{mode:'land'}).changed),2)
assert.equal(run({},{x:-1}).clipped,1)
assert.throws(()=>run({},{x:-250}),/底圖外/)
assert.throws(()=>run({mode:'fields'},{fields:0}),/要取用或重建/)
assert.throws(()=>run({mode:'fields',rebuild:8},{fields:8}),/要取用或重建/)
assert.deepEqual(target.sheet,a)
assert.deepEqual(donor.sheet,b)

// 保護是硬限制，解除一般手繪保留仍不可越過保護區、圖層群組或舊版工坊鎖。
const guarded=candidate('保護',128,128,5)
const zone=(x,fields,generation)=>({name:'區域',mask:box(128,x,42,x,42),fields,generation,manual:!generation,enabled:true})
guarded.sheet.zones=[zone(32,8,true),zone(33,16,false)]
guarded.oldLocks=box(128,34,42,34,42)
assert.equal(count(run({preserve:false},{},guarded).blocked),3)
assert.equal(count(run({preserve:false},{},guarded).changed),0)
guarded.sheet.zones=[]
guarded.oldLocks=undefined
setCell(guarded.sheet.layers[0],idx(32,42),128,plain(4))
assert.equal(count(run({},{},guarded).changed),2)
assert.equal(count(run({preserve:false},{},guarded).changed),3)
guarded.sheet.layers[0].parent='group'
guarded.sheet.layers.unshift({...guarded.sheet.layers[0],id:'group',kind:'group',parent:null,tiles:{},locked:true})
assert.equal(count(run({preserve:false},{},guarded).changed),2)
assert.equal(count(run({mode:'fields'},{fields:64}).changed),1)
assert.deepEqual(after(run({mode:'fields'},{fields:64}))(idx(34,42)),{...plain(5),plant:true})
assert(run({mode:'fields'},{fields:8}).incompatible>0)

// 全張未羽化地形在相同尺寸下沒有接縫，預設融合必須等同於嚴格移植。
const same=candidate('同格距',128,128,6)
same.sheet.selection=box(128,0,0,127,127)
const center={x:0,y:0}
assert.deepEqual(run({fusion:'blend'},center,target,same).layer,run({},center,target,same).layer)

// 預設只處理內側接縫。需授權的格數必須等於實際改寫的外部地格數。
donor.sheet.selection=box(64,2,2,61,61)
for(let x=3;x<=60;x++)for(let y=30;y<=34;y++)setCell(donor.sheet.layers[0],x+64*y,64,{...rock,ice:false})
for(let y=2;y<=61;y++)setCell(donor.sheet.layers[0],50+64*y,64,{...wet,z:500-y})
const fully=run({fusion:'blend'})
assert.equal(fully.outside,0)
assert.deepEqual(after(fully)(idx(60,72)),{...rock,ice:false})
assert.notDeepEqual(fully.layer,run().layer)
const cases=[
  run({fusion:'link'}),
  run({fusion:'nature'}),
  run({mode:'guide'}),
  run({mode:'fields',rebuild:224},{fields:10}),
  run({fusion:'blend',widen:true}),
]
for(const [k,r] of cases.entries()){
  let changes=0,outside=0
  const read=after(r)
  for(let i=0;i<128*128;i++){
    if(!getMask(r.changed,i,128)){assert.deepEqual(read(i),old(i));continue}
    assert.notDeepEqual(read(i),old(i))
    changes++
    if(!getMask(r.mask,i,128))outside++
  }
  assert.equal(r.outside,outside)
  assert(changes>0)
  if(k===2||k===3)assert.equal(outside,0)
  else assert(outside>0)
}
assert.deepEqual(cases[2],run({mode:'guide'}))
assert.notDeepEqual(cases[2].layer,fully.layer)
// 只把生態交回生成系統時，移植的主脊高程和山地級別必須完全不變。
const eco=after(cases[3])
for(let x=3;x<=60;x++)if(x!==50){
  const c=eco(idx(x+30,72))
  assert.equal(c.z,rock.z)
  assert.equal(c.ink,rock.ink)
}
const fixed=candidate('保留',128,128,5)
fixed.sheet.zones=[{...zone(0,255,true),mask:box(128,27,38,61,99)}]
for(const fusion of ['link','nature']){
  const applied=run({fusion},{},fixed)
  for(let y=38;y<=99;y++)for(let x=27;x<=61;x++)assert(!getMask(applied.changed,idx(x,y),128))
}
if(process.env.STUDIO_SHOTS){
  const {PNG}=require('pngjs')
  function picture(name,s){
    const data=composite(s,base.data),{w,h}=data
    const image=new PNG({width:w,height:h})
    const colors=data.map.map(code=>parseInt(engine.palette.info(code).color.slice(1)+'ff',16))
    for(let i=0;i<w*h;i++)image.data.writeUInt32BE(data.ice.has(i)?0xfcfdfdff:colors[data.tiles[i]],4*((h-1-Math.floor(i/w))*w+i%w))
    require('node:fs').writeFileSync(path.join(process.env.STUDIO_SHOTS,'merge-'+name+'.png'),PNG.sync.write(image))
  }
  const real=candidate('連島',128,128,0)
  picture('source',donor.sheet)
  picture('original',real.sheet)
  for(const fusion of ['strict','blend','link','nature']){
    const r=run({fusion},{},real)
    picture(fusion,complete(real.sheet,r,'成果',0))
  }
}
console.log('5G 組合 PASS 分項、移植、引導重建、四種融合、變形、區外授權、分層保護及來源唯讀')
