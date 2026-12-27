'use strict'
// 在 node studio/scripts/prepare.mjs（或 npm run build）後執行，使用與 Studio 相同的引擎。
const assert=require('node:assert/strict')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {engine} from './engine'
    export {initialPath} from './editor/path'
    export {initial} from './editor/nature/recipe'
    export {getMask,plain,readLayer,setCell,setMask} from './editor/area'
    export {fresh,reader} from './editor/model'
    export {resizeSheet} from './rebuild/resize'
    export {finishLayers} from './rebuild/layers'
    export {layout} from './rebuild/layout'
    export {controlsOf,initialPlan} from './rebuild/plan'
    export {rebuild} from './rebuild/generate'
    export {assess} from './rebuild/score'`},
  platform:'node',format:'cjs',bundle:true,write:false,
})
const bundle={}
// 僅載入上列本機模組，測試不讀外部輸入、不產生網站資源。
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {engine,initialPath,initial,getMask,plain,readLayer,setCell,setMask,
  fresh,reader,resizeSheet,finishLayers,assess}=bundle.exports

const w=128,h=128
const c={...engine.generate.defaults,width:2,height:2,seed:'Strait 5E',focus:1,count:1,density:0}
function world(elevation) {
  const z=Uint16Array.from({length:w*h},(_,i)=>elevation(i%w,Math.floor(i/w)))
  const land=Uint8Array.from(z,v=>+!!v)
  const terrain=engine.terrain.pack({w,h,land,z})
  return engine.generate.run({...c,terrain})
}
const sea=open=>world((x,y)=>x<10||x>116||y<10||y>116||Math.hypot(x-64,y-64)<22||
  open&&x<64&&Math.abs(y-64)<3?0:900)
const a=sea(false),b=sea(true)
const style={...c.style,sea:true,plain:true,basin:true,mix:[0,0,0,100,0]}
const report=assess({...c,style},b.b,b.pick)
assert.equal(report.scores.length,5)
assert(report.scores.every(v=>v===null||Number.isInteger(v)&&v>=0&&v<=100))
assert(!report.reasons.some(t=>t.includes('內海')))
assert(report.reasons.some(t=>t.includes('盆地')))
assert.deepEqual(b.pick.reasons,[])
const failed=assess({...c,count:2,strict:true,style:{...style,weights:[0,0,0,0,0]}},a.b,a.pick)
assert.equal(failed.score,null)
assert(failed.reasons.some(t=>t.includes('主要大陸')))
assert(failed.reasons.some(t=>t.includes('內海')))
const bowl=world((x,y)=>{
  const r=Math.hypot(x-64,y-64)
  return r>57?0:r>20&&r<32&&(x<64||Math.abs(y-64)>4)?5500:1200-x*4
})
assert(!assess({...c,style},bowl.b,bowl.pick).reasons.some(t=>t.includes('盆地')))

// 西側通道打開後，手繪山脈的下方會變成海水。包含一格保護及另一個鎖定群組。
const s=fresh('測試',w,h),i=64*w+16,top=s.layers[0],peak={...plain(8),z:12040,ice:true}
const group={...top,id:'g',kind:'group',locked:true,tiles:{}}
const member={...top,id:'m',parent:'g',tiles:{}}
s.layers.push(group,member)
for(const j of [i,i+1,i+2])setCell(j===i+2?member:top,j,w,peak)
s.selection={}
for(let j=i;j<i+4;j++)setMask(s.selection,j,w)
s.zones=[{mask:{},name:'固定',enabled:true,generation:true,manual:false,fields:255}]
setMask(s.zones[0].mask,i+1,w)
const original=structuredClone(s)
for(const policy of ['keep','terrain','rebuild'])for(const target of ['base','layer']){
  const {sheet,conflicts}=finishLayers(s,a.pick,b.pick,policy,target,true)
  const read=reader(sheet,target==='base'?b.pick:a.pick)
  assert.equal(conflicts,3)
  assert.equal(read(i).ink===8,policy!=='rebuild')
  assert.deepEqual(read(i+1),peak)
  assert.deepEqual(read(i+2),peak)
  assert(read(i+3).ink<=3)
  assert(read(i+4).ink>3)
  if(target==='layer')assert.deepEqual(sheet.layers.slice(1),s.layers)
  else assert.equal(reader(sheet,b.pick,true)(i).ink>3,policy==='terrain')
}
assert.deepEqual(s,original)

// 圖層、遮罩、控制點與相依配方必須落在同一個新座標。
s.retained={...top,id:'retained'}
top.path={...initialPath('mountain'),nodes:[16,17].map((x,k)=>({x,y:64,parent:k-1,width:5,ink:8,pass:0}))}
const recipe=initial(s,top,c.seed)
setMask(recipe.guides[1],i+1,w,101)
s.layers.unshift({...top,id:'new',path:undefined,recipe})
for(const [width,height,method,dx,dy,x,y] of [[256,192,'scale',0,0,35,96],[128,128,'frame',-7,9,10,73]]){
  const shifted=resizeSheet(s,width,height,method,dx,dy),j=y*width+x
  assert.deepEqual(readLayer(shifted.retained,j,width),peak)
  assert.deepEqual(readLayer(shifted.layers[1],j,width),peak)
  const node=shifted.layers[1].path.nodes[1]
  assert.deepEqual([node.x,node.y],[x,y])
  assert.equal(getMask(shifted.layers[0].recipe.guides[1],j,width),101)
  assert.equal(getMask(shifted.zones[0].mask,j,width),255)
  assert.equal(getMask(shifted.selection,j,width),255)
}
console.log('PASS 世界重建五軸評分、內海與排水盆地、手繪衝突、分層保護、局部生成與尺寸轉換')

const {layout,controlsOf,initialPlan,rebuild}=bundle.exports
const {generate,terrain,elevation,heightPlan}=engine
// 海峽兩岸分別改陸地率、主陸數、邊界。右下角的一座島連同周邊水域全程保留。
const reference=generate.run(c).pick.land
const coast=Uint8Array.from({length:w*h},(_,i)=>+(Math.hypot(i%w-56,Math.floor(i/w)-63)<48||
  Math.hypot(i%w-114,Math.floor(i/w)-16)<6))
const fixed=coast.map((_,i)=>+(i%w>103&&Math.floor(i/w)<30))
const shape=patch=>{
  const {land}=layout({...c,...patch},coast,fixed,reference,Object.keys(patch),'guided')
  for(let j=0;j<fixed.length;j++)if(fixed[j])assert.equal(land[j],coast[j])
  return engine.core.groups(land,w,h)
}
assert(Math.abs(shape({land:60}).total-.6*w*h)<w*h*.01)
assert.equal(shape({count:2}).counts[1],2)
assert.equal(shape({count:3}).counts[1],3)
const border=layout({...c,boundary:'ocean'},new Uint8Array(w*h).fill(1),new Uint8Array(w*h),
  reference,['boundary'],'guided').land
assert(border.every((t,i)=>!t||i%w&&i%w<w-1&&i>=w&&i<w*(h-1)))
const cfg={kind:'gray',unit:'m',low:0,high:5100,reverse:false,palette:[],ceiling:6000,mountain:50,plateau:70}
const values=coast.map((t,i)=>t?40+Math.floor(i/w):0)
const gray={...c,terrain:terrain.pack({w,h,land:coast}),divisions:[],hydrology:{water:true,lakes:50},
  elevation:elevation.pack({values,quality:new Uint8Array(w*h).fill(100)},cfg)}
const generateCurrent=(result,sheet,patch={},options={})=>{
  const current=result.pick,snapshot=generate.snapshot(result,current)
  const baseline=controlsOf({result,snapshot},sheet)
  const plan={...initialPlan(snapshot.settings,sheet),...options}
  const trial=rebuild({kind:'rebuild',previous:snapshot.settings,current,sheet,baseline,
    settings:{...baseline,...patch},variant:snapshot.variant,plan})
  const next=generate.restore(generate.snapshot(trial.result,trial.selected)).selected
  assert.deepEqual(next.data.tiles,trial.selected.data.tiles)
  assert.deepEqual(next.z,trial.selected.z)
  return trial
}
for(const input of [gray,heightPlan.configure(gray,{...heightPlan.defaults(cfg),error:50})]){
  const old=generate.run(input)
  const wind=generateCurrent(old,null,{environment:{...c.environment,wind:'E'}})
  assert.equal(wind.review.plan.mode,input.heightPlan?'guided':'faithful')
  assert.deepEqual(wind.selected.land,old.pick.land)
  assert.deepEqual(wind.selected.z,old.pick.z)
  assert.deepEqual(wind.result.c.elevation,old.c.elevation)
  assert.notDeepEqual(wind.selected.rain,old.pick.rain)
  const open=generateCurrent(old,null,{relief:96},{mode:'guided',keep:1})
  assert.deepEqual(open.selected.land,old.pick.land)
  assert.notDeepEqual(open.selected.z,old.pick.z)
}
const base=generate.run(engine.contour.start({...c,terrain:gray.terrain,divisions:[]}))
const protectedMap=fresh('鎖島',w,h)
const island={name:'右下島',mask:{},manual:false,generation:true,fields:255,enabled:true}
protectedMap.zones=[island]
for(let j=0;j<fixed.length;j++)if(fixed[j])setMask(island.mask,j,w)
const changed=generateCurrent(base,protectedMap,{land:65,relief:80,islandCount:2},{keep:0})
assert.notDeepEqual(changed.selected.land,coast)
const oldRead=reader(protectedMap,base.pick),newRead=reader(changed.review.sheet,changed.selected)
for(let j=0;j<fixed.length;j++)if(fixed[j])assert.deepEqual(newRead(j),oldRead(j))
const selected=structuredClone(protectedMap)
selected.selection=island.mask
const local=generateCurrent(base,selected,{land:30},{keep:0})
assert.equal(local.review.plan.target,'layer')
assert.equal(local.review.changed,0)
const expanded=generateCurrent(base,protectedMap,{width:3},{method:'frame',dx:23})
assert.equal(expanded.selected.data.w,192)
assert(expanded.selected.land.every((t,i)=>t===(coast[Math.floor(i/192)*w+i%192-23]&&i%192>=23&&i%192<w+23?1:0)))
const rec=expanded.result.c.rebuild
assert(rec.height&&rec.fixed)
assert.throws(()=>generate.run({...expanded.result.c,rebuild:{...rec,fixed:undefined}}))
assert.throws(()=>generate.run({...expanded.result.c,rebuild:{...rec,controls:{...rec.controls,rebuild:rec}}}))
assert.doesNotThrow(()=>generate.run(engine.contour.stop(expanded.result.c)))
console.log('PASS 生成輪廓、大陸數、固定海島、灰階忠實及約束高度、選區外保留、擴圖重播、格式拒絕')
