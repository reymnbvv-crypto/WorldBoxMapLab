'use strict'
// 明確指定一條坡道、河湖、海底漸變和果林，核對實際畫布、工程屬性與 WorldBox 五檔。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {gunzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
require('./terrain66.cjs')
const check=require('./check-export.cjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'

function expected() {
  const w=128,h=128
  const tiles=new Uint16Array(w*h),plants=new Uint8Array(w*h),ice=new Set([30*w+30])
  const map=['deep_ocean','summit','mountains','hills','soil_high:grass_high','soil_low:grass_low',
    'shallow_waters','close_ocean','soil_high:jungle_high']
  tiles.set([1,1,2,3,3,4,5],30*w+30)
  tiles[30*w+40]=tiles[30*w+42]=6
  tiles.set([0,0,7,7,7,6,6],30*w+50)
  for(let y=76;y<=84;y++)for(let x=76;x<=84;x++){
    tiles[y*w+x]=8
    if(!(x%2||y%2))plants[y*w+x]=1
  }
  return {name:'筆刷驗證',w,h,map,tiles,plants,ice,plantCount:25}
}

function details(project) {
  const s=project.sheets[project.present.sheet]
  const l=project.layers[s.layers[0]]
  const pages=new Map(l.detail.map(([k,j])=>[k,Buffer.from(project.attributes[j],'base64')]))
  return (x,y)=>{
    const data=pages.get(Math.floor(y/64)*2+Math.floor(x/64))
    const d=data?.readUInt32LE((y%64*64+x%64)*4)??0
    return {z:(d>>>4)-1,wet:((d>>>2)&3)-1,ice:!!(d&2),plant:!!(d&1)}
  }
}

async function run(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try{
    const p=await browser.newPage({viewport:{width:1440,height:960}})
    const errors=[]
    p.setDefaultTimeout(45000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype, draw=proto.drawImage
      proto.drawImage=function(surface,...args){
        if(this.canvas.id==='map'&&args.length===4)window.seen={surface,args}
        return draw.call(this,surface,...args)
      }
    })
    const ready=async()=>{
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
      assert.deepEqual(errors,[])
    }
    const click=id=>p.click('#'+id)
    const choose=(id,key)=>p.selectOption('#'+id,String(key))
    const mode=type=>choose('precisionMode',type)
    const number=async(id,n)=>{
      await p.fill('#'+id,String(n))
      await p.locator('#'+id).blur()
    }
    const download=async id=>{
      const [file]=await Promise.all([p.waitForEvent('download'),click(id)])
      return fs.readFileSync(await file.path())
    }
    const snapshot=async()=>{
      await ready()
      return p.evaluate(()=>window.seen.surface.toDataURL().split(',')[1])
    }
    const shot=async key=>{
      if(process.env.STUDIO_SHOTS)await p.screenshot({path:process.env.STUDIO_SHOTS+'/precision-'+key+'.png'})
    }
    const count=async()=>Number((await p.innerText('#brushCount')).replace(/\D/g,''))
    await p.goto(url)
    await ready()
    await click('mode-edit')
    await click('newBlank')
    await p.fill('#blankName','筆刷驗證')
    await number('edge0',2)
    await number('edge1',2)
    await click('applyCanvas')
    await ready()
    const box=await p.locator('#map').boundingBox()
    const [l,t,W,H]=await p.evaluate(()=>window.seen.args)
    const at=(x,y)=>[box.x+l+(x+.5)*W/128,box.y+t+(127.5-y)*H/128]
    const tap=(x,y)=>p.mouse.click(...at(x,y))
    const drag=async(x,y,u,v)=>{
      await p.mouse.move(...at(x,y))
      await p.mouse.down()
      await p.mouse.move(...at(u,v))
      await p.mouse.up()
    }
    await mode('height')
    await number('brushHeight',12000)
    assert(!await p.isChecked('#heightCoast'))
    await tap(30,30)
    assert.equal(await count(),0)
    await p.check('#heightCoast')
    await tap(30,30)
    assert.equal(await count(),1)
    await choose('heightAction','raise')
    await number('brushHeight',1000)
    await tap(30,30)
    await choose('heightAction','sample')
    await tap(30,30)
    assert.equal(await p.inputValue('#heightAction'),'flatten')
    assert.equal(await p.inputValue('#brushHeight'),'13000')
    await choose('heightAction','ramp')
    await number('brushHeight',1000)
    await drag(30,30,36,30)
    await mode('frost')
    await tap(30,30)
    await mode('depth')
    await choose('waterAction','river')
    await tap(40,30)
    await choose('waterAction','lake')
    await tap(42,30)
    await choose('waterAction','gradient')
    await drag(50,30,56,30)
    await click('paint-land')
    await click('brush-square')
    await number('brushSize',9)
    await tap(80,80)
    await click('area-select')
    await click('select-rect')
    await drag(76,76,84,84)
    await click('tab-draw')
    await mode('biome')
    await choose('brushBiome',2)
    await choose('brushSoil','high')
    await click('fillRange')
    await mode('vegetation')
    await number('plantGap',1)
    await click('fillRange')
    const full=JSON.parse(gunzipSync(await download('saveConfig')))
    const read=details(full)
    assert.deepEqual(Array.from({length:7},(_,x)=>read(30+x,30).z),[13000,11000,9000,7000,5000,3000,1000])
    assert(read(30,30).ice)
    assert.equal(read(40,30).wet,1)
    assert.equal(read(42,30).wet,2)
    assert(read(80,80).plant&&!read(81,80).plant)
    await click('generatorExport')
    await choose('saveLayout','flat')
    const files=await check(await download('confirmExport'),expected())
    await click('closeDialog')
    const screen=await snapshot()
    assert(PNG.sync.read(files['preview.png']).data.equals(PNG.sync.read(Buffer.from(screen,'base64')).data))
    if(process.env.STUDIO_SHOTS)fs.writeFileSync(process.env.STUDIO_SHOTS+'/precision-export.png',files['preview.png'])
    console.log('高程取樣、坡道、海陸開關、河湖、水深漸變、群系、植被、冰雪及匯出通過')

    // 來源不符時不可動到選區或既有植被，改為指定高土後才替換。
    await mode('tile')
    await p.click('#brushConditions summary')
    await choose('replaceSource',5)
    await click('addSource')
    await click('fillRange')
    assert.equal(await snapshot(),screen)
    await choose('replaceSource','b2')
    await click('addSource')
    await click('fillRange')
    assert.notEqual(await snapshot(),screen)
    await click('undo')
    assert.equal(await snapshot(),screen)
    await click('clearConditions')
    await click('clearRange')
    await p.click('#brushConditions summary')
    await mode('mix')
    await number('brushSize',27)
    await click('brush-ellipse')
    await number('brushAspect',40)
    await p.click('#brushAdvanced summary')
    await number('brushAngle',45)
    await choose('brushEdge','soft')
    await number('brushDensity',80)
    await number('brushSeed',166)
    await tap(70,63)
    const mixed=await snapshot()
    assert.notEqual(mixed,screen)
    await click('undo')
    await tap(70,63)
    assert.equal(await snapshot(),mixed)
    await click('undo')
    await number('brushSeed',167)
    await tap(70,63)
    const other=await snapshot()
    assert.notEqual(mixed,other)
    await shot('mix')
    const buffer=await download('saveConfig')
    await p.reload()
    await ready()
    await p.setInputFiles('#configFile',{name:'筆刷.wblab',mimeType:'application/octet-stream',buffer})
    await ready()
    await shot('reload')
    assert.deepEqual(await p.locator('[role=alert]:visible').allTextContents(),[])
    await p.locator('#precisionMode').waitFor()
    assert.equal(await snapshot(),other)
    assert.equal(await p.inputValue('#precisionMode'),'mix')
    assert.equal(await p.inputValue('#brushAspect'),'40')
    assert.equal(await p.inputValue('#brushSeed'),'167')
    await p.setViewportSize({width:360,height:740})
    const panel=p.locator('#precisionPanel')
    await panel.waitFor({state:'hidden'})
    await click('togglePanel')
    await panel.waitFor({state:'visible'})
    await p.click('#brushAdvanced summary')
    await p.click('#brushConditions summary')
    assert(await panel.evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1))
    await shot('narrow')
    assert.deepEqual(errors,[])
    console.log('Studio precision PASS 限定來源、旋轉橢圓、混色、種子重現、參數保存與窄螢幕')
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
