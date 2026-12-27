'use strict'
// 使用 Studio 實際合成規則，逐格核對範圍授權、連動順序與保護。CHECK_LARGE 驗證極限分區。
const assert=require('node:assert/strict')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {engine} from './engine'
    export {fresh,reader,count,paint} from './editor/model'
    export {getMask,plain,setCell,setMask} from './editor/area'
    export {marquee} from './editor/selection'
    export {crop} from './editor/crop'
    export {reconstruct} from './geo/reconstruct'
    export {traced} from './geo/trace'
    export {defaults,keys,scopes} from './geo/types'`},
  platform:'node',format:'cjs',bundle:true,write:false,
})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {engine,fresh,reader,count,paint,getMask,plain,setCell,setMask,marquee,reconstruct,traced,defaults,keys,scopes}=bundle.exports
const w=128,h=128,seed='山風',idx=(x,y)=>x+y*w
const settings={...engine.generate.defaults,seed,width:2,height:2}
const base=engine.generate.run(settings).pick
const box=(x,y,a,b)=>marquee(w,{x,y},{x:a,y:b})
const job=(sheet,page='link',o={},rest={})=>reconstruct({sheet,base,page,options:{...defaults(sheet,seed),...o},settings,plants:0,...rest},()=>{})
const sheet=fresh('山口測試',w,h,5)
sheet.selection=box(46,40,81,77)
const drawn=sheet.layers[0]
for(let y=0;y<h;y++){
  for(let x=0;x<8;x++)setCell(drawn,idx(x,y),w,plain(1))
  for(let x=61;x<=65;x++)setCell(drawn,idx(x,y),w,{...plain(8),z:8500,wet:0})
}
const hill=idx(62,64)
const inspect=job(sheet,'inspect')
assert.equal(inspect.metrics.stats.scores.length,5)
assert.equal(inspect.metrics.stats.mountains,5*h)
assert.equal(inspect.metrics.stats.estimated,(w-13)*h)
assert.equal(inspect.metrics.z[hill],8500)
assert(inspect.metrics.rain[idx(61,55)]>inspect.metrics.rain[idx(75,55)])
const reverse=job(sheet,'inspect',{}, {settings:{...settings,environment:{...settings.environment,wind:'E'}}})
assert(reverse.metrics.rain[idx(65,55)]>reverse.metrics.rain[idx(49,55)])
assert.notDeepEqual(reverse.metrics.rain,inspect.metrics.rain)
const hidden=job({...sheet,layers:[{...drawn,visible:false}]},'inspect')
assert.equal(hidden.metrics.stats.mountains,0)
assert.equal(job(fresh('海',w,h,1),'inspect').metrics.stats.land,0)
assert.equal(job(fresh('陸',w,h,5),'inspect').metrics.stats.land,w*h)

const original=structuredClone(sheet),strict={scope:'strict',strength:100,mountain:'pass',preserve:false}
const pass=job(sheet,'link',strict)
assert(count(pass.changed)>100)
assert(pass.metrics.stats.mountains<inspect.metrics.stats.mountains)
assert.notDeepEqual(pass.metrics.rain,inspect.metrics.rain)
assert.equal(pass.outside,0)
const after=(s,p)=>reader({...s,layers:[p.layer,...s.layers]},base)
const a=reader(sheet,base),b=after(sheet,pass)
for(let i=0;i<w*h;i++)if(!getMask(sheet.selection,i,w))assert.deepEqual(a(i),b(i))
assert.deepEqual(job(sheet,'link',strict),pass)
assert.deepEqual(sheet,original)
for(const scope of Object.keys(scopes)){
  const r=job(sheet,'link',{...strict,scope})
  assert.equal(r.outside>0,!['strict','blend'].includes(scope),scope)
  assert(count(r.changed))
}
const enabled=Object.fromEntries(keys.map(k=>[k,k==='life']))
const spread=job(sheet,'link',{scope:'strict',overrides:{life:'radius',climate:'radius'},enabled:{...enabled,climate:true},strength:100,radius:10})
assert(spread.outside>0)
assert.equal(getMask(spread.impact,idx(20,20),w),5)
assert.equal(getMask(spread.impact,idx(39,44),w),3)
assert.equal(getMask(spread.changed,idx(35,41),w),0)
assert.equal(job(sheet,'link',{...strict,strength:0}).outside,0)
assert.equal(count(job(sheet,'link',{...strict,strength:0}).changed),0)
const locks={name:'山峰',mask:sheet.selection,enabled:true,fields:255,manual:false,generation:true}
assert.equal(count(job({...sheet,zones:[locks]},'link',strict).changed),0)
assert.equal(count(job(sheet,'link',strict,{oldLocks:sheet.selection}).changed),0)
const hold=job(sheet,'link',{...strict,preserve:true})
assert.equal(after(sheet,hold)(hill).ink,8)
assert.equal(getMask(hold.impact,hill,w),4)
const protectedHeight=job({...sheet,zones:[{...locks,fields:2}]},'link',strict)
assert.equal(after(sheet,protectedHeight)(hill).z,8500)
const group={...drawn,tiles:{},id:'group',kind:'group',locked:true}
assert.equal(after(sheet,job({...sheet,layers:[group,{...drawn,parent:'group'}]},'link',strict))(hill).z,8500)

const channel=fresh('河流',w,h,5)
for(let x=0;x<w;x++)if(x!==64)setCell(channel.layers[0],idx(x,64),w,{...plain(3),wet:1,z:2000-10*x})
const gap=idx(64,64)
const record=job(channel,'inspect')
assert(record.metrics.issues.gap.includes(gap))
const repair={kind:'gap',cells:Uint32Array.of(gap)}
const fix=job(channel,'link',{...strict,enabled:{...enabled,life:false,river:true},radius:4},{repair})
assert.equal(after(channel,fix)(gap).wet,1)
assert(!fix.metrics.issues.gap?.includes(gap))
const blocked=job({...channel,zones:[locks]},'link',{...strict,radius:4},{repair})
assert.equal(count(blocked.changed),0)
assert(blocked.metrics.issues.conflict?.includes(gap))
const coast=fresh('海陸尖角',w,h,1)
for(let y=0;y<h;y++)for(let x=0;x<60;x++)setCell(coast.layers[0],idx(x,y),w,plain(5))
setCell(coast.layers[0],idx(60,64),w,plain(4))
setCell(coast.layers[0],idx(69,64),w,plain(5))
const ocean={...strict,enabled:{...enabled,life:false,sea:true}}
const shaped=job(coast,'link',ocean)
assert.equal(after(coast,shaped)(idx(60,64)).ink,3)
assert.equal(after(coast,shaped)(idx(69,64)).ink,5)
const held=job({...coast,zones:[{...locks,fields:1}]},'link',ocean)
assert.equal(after(coast,held)(idx(60,64)).ink,4)
const first=traced(sheet,paint(sheet,Uint32Array.of(idx(52,43)),8),'畫山')
const more=traced(first,paint(first,Uint32Array.of(idx(55,43)),9),'畫山')
assert.equal(count(first.trace),1)
assert.equal(count(more.trace),2)
assert.equal(more.lastKind,'ridge')
const {crop}=bundle.exports
assert.equal(count(crop(more,{x:0,y:0,w:64,h:64},0).trace),2)
const trimmed=crop(more,{x:64,y:0,w:64,h:64},0)
assert.equal(trimmed.trace,undefined)
assert.equal(trimmed.lastKind,undefined)
const one=fresh('高程筆刷',128,128,5)
setCell(one.layers[0],32,128,{...plain(7),z:5120,wet:0})
assert.equal(count(traced(null,one,'精確筆刷').trace),1)
const quiet=job(sheet,'link',{...strict,enabled:{...enabled,traffic:false}})
assert.equal(quiet.metrics.routes.length,0)
const large=fresh('大圖',8192,1024,5)
large.selection=marquee(large.w,{x:8021,y:680},{x:8060,y:733})
const area=job(large,'link',strict)
assert(area.metrics.area.x>7000)
assert.equal(area.outside,0)
assert(count(area.changed)>0)
assert.throws(()=>job(large,'link',{...strict,scope:'world'}),/299/)
if(process.env.CHECK_LARGE){
  const start=performance.now(),max=fresh('大圖',23*64,13*64,5)
  const all=job(max,'link',{...strict,scope:'world'})
  assert.equal(all.metrics.z.length,299*4096)
  assert.equal(all.metrics.stats.land,299*4096)
  console.log('299 blocks, ms',Math.round(performance.now()-start),'RSS MiB',Math.round(process.memoryUsage().rss/1048576))
}
console.log('5F PASS 合成高程、雨影、山口、流域與六範圍、授權逐格核對、診斷、修復、鎖定、大圖分區')
