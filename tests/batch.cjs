'use strict'
// 每個組合先具體化，重開與續跑不得抽到不同參數。
const assert=require('node:assert/strict')
const path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {engine} from './engine'
    export {initialPlan} from './rebuild/plan'
    export {defaultsExtension} from './geo/extend'
    export * from './batch/recipes'
    export * from './batch/catalog'`},
  bundle:true,write:false,platform:'node',format:'cjs',
})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {engine,initialPlan,defaultsExtension,recipes,newRules,settingsFor,validRecipe,
  empty,checked,uid,replace,updateRows,estimated}=bundle.exports
const defaults=engine.generate.defaults
const opt={target:'world',mode:'cross',plan:initialPlan(defaults,null),count:6,
  rules:newRules('cross'),randomize:true,extension:defaultsExtension({w:192,h:128},'來源'),nature:{level:'blend',subject:'auto'}}
const cross=recipes(opt,'來源')
assert(cross.every(r=>validRecipe(r)&&r.seed==='來源'))
assert.deepEqual(cross.map(r=>r.values),[1001,1002,1003].flatMap(ridgeSeed=>['W','E'].map(wind=>({ridgeSeed,wind}))))
const base=JSON.stringify(defaults)
for(const recipe of cross){
  const c=settingsFor(defaults,recipe)
  assert.equal(c.ridgeSeed,recipe.values.ridgeSeed)
  assert.equal(c.environment.wind,recipe.values.wind)
}
assert.equal(JSON.stringify(defaults),base)
const random=recipes({...opt,mode:'range',target:'selection',count:100,randomize:false,rules:[
  {key:'land',kind:'range',values:'20，40'},
  {key:'heat',kind:'fixed',values:'48'},{key:'wind',kind:'list',values:'西風、東風'},
]},'來源')
assert.equal(random.length,100)
for(const r of random){
  assert(validRecipe(r)&&r.seed==='來源'&&r.plan.selection&&r.plan.target==='layer')
  assert(r.values.land>=20&&r.values.land<=40&&r.values.heat===48&&['W','E'].includes(r.values.wind))
}
for(const target of ['world','selection','local','expand','nature']){
  const list=recipes({...opt,target,mode:'quick',count:100},'來源')
  assert.equal(new Set(list.map(r=>r.seed)).size,100)
  assert(list.every(r=>r.seed!=='來源'&&validRecipe(r)))
}
assert.throws(()=>recipes({...opt,mode:'quick',count:101},'來源'),/100/)
assert.throws(()=>recipes({...opt,rules:[opt.rules[0],opt.rules[0]]},'來源'),/合併/)
assert.throws(()=>recipes({...opt,rules:[{key:'wind',kind:'fixed',values:'x'}]},'來源'),/盛行風/)
assert.throws(()=>recipes({...opt,target:'nature',plan:{...opt.plan,keep:255}},'來源'),/自然化/)
const slots=random.map(recipe=>({id:uid(),seed:'來源',name:'候選',parents:[],recipe,source:0}))
const round={id:uid(),name:'一',sources:[{name:'來源',seed:'來源',selection:true,file:'YQ=='}],rows:slots}
const book=replace(empty(),round)
const next=updateRows(book,new Map([[slots[0].id,{error:'僅此案失敗'}]]))
assert.equal(book.rounds[0].rows[0].error,undefined)
assert.equal(next.rounds[0].rows[1],slots[1])
assert.deepEqual(checked(JSON.parse(JSON.stringify(next))),next)
assert(estimated(book)<500000)
assert.throws(()=>checked(replace(book,{...round,rows:[slots[0],slots[0]]})),/候選清單/)
assert.throws(()=>checked(replace(book,{...round,sources:[{...round.sources[0],file:''}]})),/候選清單/)
console.log('5G 批量 PASS 3×2 組合、固定與隨機、五種範圍、100 個工作、單案失敗和工程檢查')
