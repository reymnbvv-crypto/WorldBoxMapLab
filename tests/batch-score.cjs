'use strict'
// 在同一張含海岸和手繪山牆的工程上開缺口。確認評分、必要條件和固定測點均讀取可見地格。
const assert=require('node:assert/strict')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({stdin:{resolveDir:path.join(studio,'src'),contents:`
  export {engine} from './engine'
  export {fresh,extend} from './editor/model'
  export {plain,setCell} from './editor/area'
  export {marquee} from './editor/selection'
  export {network,validNetwork,probe} from './batch/scoreRoutes'
  export * from './batch/score'`},
  platform:'node',format:'cjs',bundle:true,write:false})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {engine,fresh,extend,plain,setCell,marquee,network,validNetwork,probe,
  defaultConfig,analyseCandidate,ratings,evaluate,validSummary,validConfig,preferences}=bundle.exports
const settings={...engine.generate.defaults,seed:'固定山口 731',width:2,height:2}
const base=engine.generate.run(settings).pick
const w=128,h=128,x=63,y=48
const original=fresh('原始手繪',w,h,5)
for(let i=0;i<w;i++)for(let j=0;j<h;j++){
  if(j>=96)setCell(original.layers[0],j*w+i,w,plain(2))
  else if(i===x)setCell(original.layers[0],j*w+i,w,{...plain(8),z:8420})
}
const modified=structuredClone(original)
setCell(modified.layers[0],y*w+x,w,plain(5))
const start=JSON.stringify(original)
const make=sheet=>({sheet,base,settings})
const measure=(sheet,source=original)=>{
  const summary=analyseCandidate(make(sheet),make(source))
  assert(validSummary(summary),JSON.stringify({...summary,sample:undefined,navigation:undefined}))
  const clean=JSON.parse(JSON.stringify(summary))
  assert(validSummary(clean))
  assert.deepEqual(summary,clean)
  return summary
}
const wall=measure(original),gate=measure(modified)
assert.equal(start,JSON.stringify(original))
assert.equal(wall.land,96*w)
assert.equal(wall.soil,96*(w-1))
assert.equal(wall.retained,1)
assert.equal(gate.coast,1)
assert.equal(gate.changed,1)
assert.equal(gate.retained,1-1/(w*h))
assert.equal(gate.passes,1)
assert.equal(gate.ranges,2)
assert.equal(gate.plain,96*(w-1)+1)
assert.equal(gate.reach,1)
assert(wall.reach<.6)
const config={...defaultConfig,road:[8,y,118,y],ship:[8,110,118,110],reach:85,passes:1,coast:100,plain:10_000}
assert(validConfig(config))
const score=evaluate(gate,config)
assert.equal(score.total,gate.score)
assert.equal(score.conditions,6)
assert.equal(score.matched,6)
assert.equal(score.road,110)
assert.equal(score.ship,110)
assert.equal(score.channel,16)
const first=evaluate(wall,config)
assert.equal(first.matched,2)
assert.equal(first.road,null)
assert(first.reasons.some(v=>v.includes('A–B')))
assert.equal(probe(gate,'road',[8,0,118,0]).steps,206)
assert.equal(probe(gate,'road',[8,0,128,0]).steps,null)
assert.equal(probe(gate,'ship',config.road).steps,null)
assert.equal(probe(gate,'road',config.road).steps,110)
assert.equal(probe(gate,'road',[8,0,8,0]).steps,null)
assert.equal(probe(gate,'road',[8,0,x,0]).steps,null)
const moved=structuredClone(modified)
setCell(moved.layers[0],95*w+8,w,plain(1))
const coast=measure(moved)
assert.equal(coast.coast,127/128)
assert.equal(coast.changed,2)
assert.equal(evaluate(coast,config).matched,5)
const expanded=extend(modified,0,0,1,1,2)
expanded.origin={x:64,y:64,w,h,seed:'固定山口 731'}
const larger=measure(expanded,modified)
assert.equal(larger.compared,w*h)
assert.equal(larger.retained,1)
assert.equal(larger.changed,0)
assert.equal(larger.coast,1)
const flat=fresh('全陸',128,128,5)
const soil=measure(flat),sea=measure(fresh('海外',128,128,1))
assert.equal(measure(flat,flat).coast,null)
assert.equal(soil.land,w*h)
assert.equal(soil.harbors,0)
assert.equal(sea.land,0)
assert.equal(sea.plain,0)
assert.equal(evaluate(soil,{...defaultConfig,preset:'custom',weights:[0,0,0,0,0]}).total,null)
for(const preset of Object.keys(preferences)){
  const c={...config,preset}
  assert(validConfig(c))
  assert.equal(evaluate(gate,c).road,110)
  assert.equal(evaluate(gate,c).matched,6)
}
const custom=evaluate(gate,{...config,preset:'custom',weights:[0,100,0,0,0]})
assert.equal(custom.total,Math.round(Math.max(0,gate.scores[1]-gate.penalty)*10)/10)
const rows=[wall,structuredClone(wall),sea,gate,larger].map((summary,i)=>({id:String(i),summary}))
const ranked=ratings(rows,defaultConfig)
assert.equal(ranked[0].diversity,0)
assert.equal(ranked[1].diversity,0)
assert(ranked[2].diversity>.5)
assert(ranked[2].tags.includes('差異最大'))
assert(!ranked[0].tags.includes('多樣代表')||!ranked[1].tags.includes('多樣代表'))
assert.equal(ratings(rows,config)[0].tags.length,0)
assert.deepEqual(ratings(rows,defaultConfig),ranked)
assert.equal(validConfig({...config,road:[5,0,-1,3]}),false)
assert.equal(validConfig({...config,preset:'other'}),false)
assert.equal(validConfig({...config,plain:'2'}),false)
assert.equal(validSummary({...wall,changed:NaN}),false)
assert.equal(validSummary({...wall,area:{...wall.area,x:1}}),false)
assert.equal(validSummary({...wall,sample:'!' }),false)
assert.equal(validSummary({...wall,navigation:'rAA=='}),false)
assert.equal(validSummary({...gate,scores:[100,100,101,100,100]}),false)
const narrow=network(Uint8Array.from({length:101},(_,i)=>i%3))
assert(narrow.startsWith('b')&&validNetwork(narrow,101))
assert(wall.navigation.startsWith('r')&&validNetwork(wall.navigation,w*h))
const source=fresh('遊戲世界',w,h)
assert.equal(measure(source,source).changed,0)
const giant=fresh('局部',64*20,64*15,5)
const basic=measure(giant,giant)
assert.equal(basic.coverage,'basic')
assert.equal(basic.land,giant.w*giant.h)
assert.equal(basic.changed,0)
assert.equal(evaluate(basic,config).total,null)
giant.selection=marquee(giant.w,{x:1100,y:700},{x:1164,y:708})
const part=measure(giant,giant)
assert.equal(part.coverage,'region')
assert.equal(probe(part,'road',[1100,702,1164,702]).steps,64)
assert.equal(probe(part,'road',config.road).steps,null)
console.log('5G 評分 PASS 五軸與九種偏好、來源保留、固定陸路及航道、必要條件、推薦與多樣性、工程讀寫和大圖分區')

if(process.env.CHECK_LARGE){
  // 以 12 個獨立的稀疏手繪層改動 2,048 區塊的世界，先核對全圖摘要，再選區評分。
  const start=performance.now(),source=fresh('大圖',128*64,16*64,5)
  const drawing=structuredClone(source)
  const focus=8000
  drawing.layers=Array.from({length:12},(_,i)=>{
    const layer={...drawing.layers[0],id:'layer-'+i,name:'第 '+(i+1)+' 層',tiles:{}}
    setCell(layer,502*drawing.w+focus+i,drawing.w,{...plain(8),z:10020})
    return layer
  })
  drawing.active=drawing.layers[0].id
  const first=measure(drawing,source)
  assert.equal(first.compared,8388608)
  assert.equal(first.changed,12)
  assert.equal(first.coverage,'basic')
  drawing.selection=marquee(drawing.w,{x:focus-24,y:479},{x:focus+40,y:527})
  const second=measure(drawing,source)
  assert.equal(second.coverage,'region')
  assert.equal(second.changed,12)
  const list=Array.from({length:100},(_,n)=>({id:String(n),summary:structuredClone(second)}))
  assert.equal(Object.keys(ratings(list,defaultConfig)).length,100)
  console.log('5G 大圖 PASS 2,048 區塊、12 層、100 份局部摘要',Buffer.byteLength(JSON.stringify(list)),
    'bytes, maxRSS',process.resourceUsage().maxRSS,'KiB,',Math.round(performance.now()-start),'ms')
}
