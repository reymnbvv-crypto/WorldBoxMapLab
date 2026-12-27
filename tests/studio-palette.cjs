'use strict'
// 以六份遊戲樣本的清單獨立核對每種筆色與匯出結果。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {gunzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
const check=require('./check-export.cjs')
require('./terrain66.cjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/studio/'

async function run(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true})
    const errors=[]
    p.setDefaultTimeout(45000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
      proto.drawImage=function(source,...args){
        if(this.canvas.id==='map'&&args.length===4) window.terrain={source,args}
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
    const number=async(id,v)=>{
      await p.fill('#'+id,String(v))
      await p.locator('#'+id).blur()
    }
    const point=(x,y)=>p.evaluate(([x,y])=>{
      const {source,args:[l,t,w,h]}=window.terrain
      const box=document.querySelector('#map').getBoundingClientRect()
      return [box.x+l+(x+.5)*w/source.width,box.y+t+(source.height-y-.5)*h/source.height]
    },[x,y])
    const blank=async(ink='1')=>{
      await click('newBlank')
      await number('edge0',2)
      await number('edge1',2)
      await p.selectOption('#editorFill',ink)
      await click('applyCanvas')
      await ready()
    }
    const download=async id=>{
      const [d]=await Promise.all([p.waitForEvent('download'),click(id)])
      return {name:d.suggestedFilename(),mimeType:'application/octet-stream',buffer:fs.readFileSync(await d.path())}
    }
    await p.goto(url)
    await ready()
    await click('mode-edit')
    await blank()
    const shot=async name=>{
      if(process.env.STUDIO_SHOTS)await p.screenshot({path:process.env.STUDIO_SHOTS+'/palette-'+name+'.png'})
    }
    const docs=fs.readFileSync('TECHNICAL.md','utf8').split('<a id="catalog"></a>')[1].split('三表欄位')[0]
    const codes=[...docs.matchAll(/^\| `([\w:]+)` /gm)].map(m=>m[1])
    assert.equal(new Set(codes).size,94)
    await shot('draw')
    await click('openTiles')
    const entries=await p.locator('[data-tile]').evaluateAll(list=>list.map(e=>e.dataset.tile))
    assert.deepEqual(entries.slice().sort(),codes.sort())
    await p.fill('#tileLibrary input[type=search]','deep_ocean')
    await p.click('[data-tile="deep_ocean"]')
    await click('tileFavorite')
    await p.click('[data-category="最愛"]')
    assert.equal(await p.locator('[data-tile]').count(),1)
    await p.click('[data-category="全部"]')
    await shot('all')
    // 所有筆畫都在左下的同一個 64 × 64 區塊，依列由下向上寫入。
    const map=['deep_ocean'],tiles=new Uint16Array(128*128)
    for(const [i,code] of entries.entries()){
      if(i===0)await p.dblclick('[data-tile="'+code+'"]')
      else if(i===entries.length-1){
        await click('openTiles')
        await p.click('[data-tile="'+code+'"]')
        await click('applyTile')
      } else {
        await p.evaluate(()=>document.querySelector('#openTiles').click())
        await p.locator('[data-tile="'+code+'"]').dispatchEvent('dblclick')
      }
      const x=31+i%12*2,y=36+Math.floor(i/12)*2
      await p.mouse.click(...await point(x,y))
      if(!map.includes(code))map.push(code)
      tiles[y*128+x]=map.indexOf(code)
    }
    await ready()
    assert.equal(await p.textContent('#brushCount'),'94')
    await click('openTiles')
    await p.click('[data-category="最近使用"]')
    assert.equal(await p.locator('[data-tile]').count(),12)
    await click('closeDialog')
    await click('generatorExport')
    assert.match(await p.innerText('#specialTiles summary'),/41 種.*41 格/)
    await p.fill('#worldName','94 種遊戲地格')
    await p.selectOption('#saveLayout','flat')
    const files=await check((await download('confirmExport')).buffer,
      {w:128,h:128,tiles,map,name:'94 種遊戲地格',ice:new Set()})
    await click('closeDialog')
    const screen=await p.evaluate(()=>window.terrain.source.toDataURL().split(',')[1])
    assert(PNG.sync.read(files['preview.png']).data.equals(PNG.sync.read(Buffer.from(screen,'base64')).data))
    if(process.env.STUDIO_SHOTS)fs.writeFileSync(process.env.STUDIO_SHOTS+'/palette-world.png',files['preview.png'])
    console.log('PASS 94 個遊戲地格逐格繪製、搜尋、最愛、最近使用、樣本清單及五檔匯出')

    await number('quickSize',15)
    await click('brush-ellipse')
    await p.uncheck('#geoWarnings')
    await click('openPresets')
    const rows=p.locator('[data-preset]')
    assert.equal(await rows.count(),9)
    await p.fill('#presetName','試畫')
    await p.fill('#presetGroup','雪地')
    await click('savePreset')
    assert.equal(await rows.count(),10)
    await rows.first().locator('[title="改名與分類"]').click()
    await p.fill('#presetName','細雪')
    await click('savePreset')
    await rows.first().locator('[title="最愛"]').click()
    await rows.first().locator('select').selectOption('3')
    await p.selectOption('#presetFilter','starred')
    assert.equal(await rows.count(),1)
    await shot('preset')
    const saved=await download('allBrushes')
    assert.match(saved.name,/\.wbbrush$/)
    const data=JSON.parse(saved.buffer)
    assert.equal(data.version,1)
    const item=data.items[0]
    assert.deepEqual([item.name,item.group,item.brush.size,item.brush.shape,item.brush.ink],['細雪','雪地',15,'ellipse',94])
    await p.setInputFiles('#presetFile',saved)
    await p.locator('dialog [role=status]').filter({hasText:'已匯入'}).waitFor()
    await p.selectOption('#presetFilter','group:雪地')
    assert.equal(await rows.count(),2)
    assert.match(await rows.first().innerText(),/細雪 2/)
    const bad=JSON.parse(saved.buffer)
    bad.items[0].brush.ink=255
    await p.setInputFiles('#presetFile',{...saved,buffer:Buffer.from(JSON.stringify(bad))})
    await p.locator('dialog[open] [role=alert]').filter({hasText:'筆刷格式無效'}).waitFor()
    assert.equal(await rows.count(),11)
    await p.selectOption('#presetFilter','custom')
    assert.equal(await rows.count(),2)
    await rows.first().locator('[title="刪除筆刷"]').click()
    assert.equal(await rows.count(),1)
    await click('closeDialog')
    const project=await download('saveConfig')
    const value=JSON.parse(gunzipSync(project.buffer))
    assert.equal(value.version,3)
    assert.deepEqual(value.brush,item.brush)
    await p.reload()
    await ready()
    await click('mode-edit')
    assert(!await p.isChecked('#geoWarnings'))
    await p.keyboard.press('Shift+Digit4')
    assert.equal(await p.inputValue('#brushSize'),'15')
    assert.equal(await p.getAttribute('#brush-ellipse','aria-pressed'),'true')
    await click('openPresets')
    await p.selectOption('#presetFilter','recent')
    assert.equal(await rows.count(),1)
    await click('closeDialog')
    await p.setInputFiles('#configFile',project)
    await p.locator('#brushCount').filter({hasText:'94'}).waitFor()
    await ready()
    assert.equal(await p.evaluate(()=>window.terrain.source.toDataURL().split(',')[1]),screen)
    await click('openTiles')
    await p.setViewportSize({width:390,height:844})
    await shot('narrow')
    assert(await p.evaluate(()=>{const d=document.querySelector('dialog[open]');return d.scrollWidth<=d.clientWidth+1}))
    await p.click('[data-category="最愛"]')
    assert.equal(await p.locator('[data-tile]').count(),1)
    await click('applyTile')
    assert.deepEqual(errors,[])
    console.log('PASS 預設、快捷鍵、重載、工程還原、匯入防呆與窄螢幕')
  } finally {await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1})
