'use strict'
// 驗證山口、移動露出的舊地形、保護區與四向連通。預期值直接取自遊戲地格代表色。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {gunzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'

async function run(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true})
    const errors=[]
    p.setDefaultTimeout(40000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const draw=CanvasRenderingContext2D.prototype.drawImage
      CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
        if(this.canvas.id==='map'&&args.length===4)window.terrain={source,args}
        return draw.call(this,source,...args)
      }
    })
    const click=id=>p.click('#'+id)
    const ready=async()=>{
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      assert.deepEqual(errors,[])
    }
    const capture=async()=>{
      await ready()
      const data=await p.evaluate(()=>window.terrain.source.toDataURL().split(',')[1])
      const png=PNG.sync.read(Buffer.from(data,'base64'))
      assert.equal(png.width,128)
      return png
    }
    const shot=async name=>{
      if(process.env.STUDIO_SHOTS)await p.screenshot({path:process.env.STUDIO_SHOTS+'/path-'+name+'.png'})
    }
    const pixel=(pic,x,y)=>pic.data.readUInt32BE(((127-y)*128+x)*4)
    const number=async(id,n)=>{
      await p.fill('#'+id,String(n))
      await p.locator('#'+id).blur()
    }
    const at=async(x,y)=>p.evaluate(([x,y])=>{
      const {source,args:[l,t,w,h]}=window.terrain
      const box=document.querySelector('#map').getBoundingClientRect()
      return [box.x+l+(x+.5)*w/source.width,box.y+t+(source.height-y-.5)*h/source.height]
    },[x,y])
    const tap=async(x,y)=>p.mouse.click(...await at(x,y))
    async function drag(first,...rest){
      await p.mouse.move(...await at(...first))
      await p.mouse.down()
      for(const point of rest)await p.mouse.move(...await at(...point),{steps:3})
      await p.mouse.up()
    }
    await p.goto(url)
    await ready()
    await click('mode-edit')
    await click('newBlank')
    await number('edge0',2)
    await number('edge1',2)
    await p.selectOption('#editorFill','5')
    await click('applyCanvas')
    const blank=await capture()
    const land=0x7eaf46ff,peak=0x333333ff,water=0x55aef0ff
    assert.equal(pixel(blank,64,60),land)
    await click('path-mountain')
    await drag([20,60],[108,60])
    await tap(64,60)
    assert.equal(await p.inputValue('#pathIndex'),'2')
    await number('pathLeft',50)
    await number('pathPass',4)
    await shot('ridge')
    assert(await p.isDisabled('#saveConfig'))
    assert((await capture()).data.equals(blank.data))
    await click('pathApply')
    const ridge=await capture()
    assert.equal(pixel(ridge,32,60),peak)
    assert.equal(pixel(ridge,32,70),land)
    assert.notEqual(pixel(ridge,32,50),land)
    for(let x=63;x<=66;x++)assert.equal(pixel(ridge,x,60),land)
    assert.equal(pixel(ridge,62,60),peak)
    assert.equal(pixel(ridge,67,60),peak)
    await click('pathMove')
    await drag([80,65],[84,65])
    assert.equal(await p.inputValue('#pathX'),'68')
    await click('pathUndo')
    assert.equal(await p.inputValue('#pathX'),'64')
    await click('pathMove')
    await number('pathPass',0)
    await drag([64,60],[64,88])
    await p.keyboard.press('Enter')
    const moved=await capture()
    assert.equal(pixel(moved,64,88),peak)
    assert.equal(pixel(moved,64,60),land)
    await click('undo')
    assert((await capture()).data.equals(ridge.data))
    await click('redo')
    assert((await capture()).data.equals(moved.data))

    await click('area-select')
    await click('select-rect')
    await tap(64,88)
    await click('area-protect')
    await click('zoneAll')
    await click('zoneSave')
    await click('clearRange')
    await click('tab-draw')
    await click('editPath')
    await drag([64,88],[64,35])
    assert(await p.isDisabled('#pathApply'))
    assert.match(await p.innerText('#pathPanel [role=alert]'),/保護/)
    await p.keyboard.press('Escape')
    assert((await capture()).data.equals(moved.data))

    await click('path-river')
    await number('pathWidth',1)
    await tap(18,14)
    await tap(48,62)
    await tap(100,108)
    await click('pathMode-curve')
    await number('pathIndex',2)
    await click('pathBranch')
    await tap(19,92)
    await click('pathReverse')
    await p.selectOption('#pathOutlet','lake')
    await p.selectOption('#pathBank','4')
    assert.match(await p.innerText('#pathWarning'),/山脊/)
    await p.uncheck('#geoWarnings')
    assert(await p.isHidden('#pathWarning'))
    await p.check('#geoWarnings')
    await p.check('#pathCarve')
    await shot('river')
    await click('pathApply')
    const world=await capture()
    assert.equal(pixel(world,64,88),peak)
    const wet=new Set()
    for(let y=0;y<128;y++)for(let x=0;x<128;x++)if(pixel(world,x,y)===water)wet.add(x+y*128)
    for(const [x,y] of [[18,14],[48,62],[100,108],[19,92]])assert(wet.has(x+y*128))
    const stack=[18+14*128]
    const waterCount=wet.size
    while(stack.length){
      const i=stack.pop()
      if(!wet.delete(i))continue
      if(i%128)stack.push(i-1)
      if(i%128!==127)stack.push(i+1)
      stack.push(i-128,i+128)
    }
    assert.equal(wet.size,0,'主河道與支流應四向連通')

    const [file]=await Promise.all([p.waitForEvent('download'),click('saveConfig')])
    const buffer=fs.readFileSync(await file.path())
    const data=JSON.parse(gunzipSync(buffer))
    const state=data.sheets[data.present.sheet],routes=state.layers.map(i=>data.layers[i]).filter(l=>l.path)
    assert.equal(routes.length,2)
    const river=routes[0].path
    assert.equal(river.nodes[3].parent,1)
    assert(river.reverse&&river.carve&&river.outlet==='lake')
    assert.equal(routes[1].path.left,50)
    const page=Buffer.from(data.attributes[routes[0].detail.find(([k])=>k===0)[1]],'base64')
    assert.equal((page.readUInt32LE((14*64+18)*4)>>2)&3,3,'反向後第一點應為湖泊')
    await p.reload()
    await ready()
    await p.setInputFiles('#configFile',{name:'路徑.wblab',mimeType:'application/gzip',buffer})
    await p.locator('#editPath').waitFor()
    assert((await capture()).data.equals(world.data))
    await click('editPath')
    await number('pathWidth',7)
    await click('pathApply')
    const widened=await capture()
    assert.equal(pixel(widened,19,95),water)
    assert.notEqual(pixel(world,19,95),water)
    await click('pathFlatten')
    assert((await capture()).data.equals(widened.data))
    await click('pathNew')
    await tap(19,97)
    assert.equal(await p.inputValue('#pathY'),'95','應吸附已轉成地格的河道')
    await click('pathCancel')
    await click('pathMode-free')
    await drag([40,25],[60,15],[87,34],[110,20])
    assert(+await p.inputValue('#pathIndex')>=4)
    await p.setViewportSize({width:360,height:720})
    const panel=p.locator('#pathPanel')
    await panel.waitFor({state:'hidden'})
    await click('togglePanel')
    await panel.waitFor()
    assert(await panel.evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1))
    await shot('narrow')
    await click('pathCancel')
    await ready()
    console.log('Studio paths PASS 山口、變寬、控制點移動、復原、保護、手繪、重開、窄螢幕及河道四向連通',waterCount,'格')
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
