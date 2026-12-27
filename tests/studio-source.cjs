'use strict'
// Studio 圖片工作區與水深預覽。用 v0.16.0 的固定地格核對原色、取樣方向和重播。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const { PNG } = require('pngjs')
const { generate } = require('./terrain66.cjs')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'

async function run() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: process.env.MAPLAB_BROWSER || undefined })
  try {
    const p = await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
    const errors = [],workers=[]
    p.on('worker',worker=>workers.push(worker.url()))
    p.on('pageerror', err => errors.push(err.message))
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await p.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage
      proto.drawImage = function (image,...args) {
        if (this.canvas.id === 'map' && args.length === 4) window.lastLayer = image
        return draw.call(this,image,...args)
      }
    })
    const ready = async () => {
      await p.locator('#busy').waitFor({state:'hidden'})
      assert.deepEqual(errors,[])
    }
    const recognized = async () => {
      await p.locator('#applyImage:enabled').waitFor()
      await p.locator('#imageMetrics').waitFor()
    }
    const save = async () => {
      await ready()
      const [download] = await Promise.all([p.waitForEvent('download'),p.click('#saveConfig')])
      return JSON.parse(fs.readFileSync(await download.path(),'utf8'))
    }
    const openWorld = async () => {
      await p.click('#applyImage')
      await p.locator('#workSeaMode').waitFor()
      await ready()
      return save()
    }
    const preview = async selector => {
      await p.click(selector)
      await p.locator('#commitCoast:enabled').waitFor()
      await ready()
      assert(await p.isDisabled('#saveConfig'))
      assert(await p.isDisabled('#generatorExport'))
    }
    const pixels = async () => {
      const png = await p.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        return window.lastLayer.toDataURL().split(',')[1]
      })
      return PNG.sync.read(Buffer.from(png,'base64'))
    }

    await p.goto(url)
    await p.locator('#map').waitFor()
    await ready()
    await p.click('#mode-import')
    const source = fs.readFileSync(path.resolve(__dirname,'../docs/terrain.png'))
    const file = {name:'私人原圖.png',mimeType:'image/png',buffer:source}
    await p.setInputFiles('#imageFile',file)
    await recognized()
    await p.fill('#imageWidth','23')
    await p.fill('#imageHeight','23')
    await p.locator('#imageError').waitFor()
    assert.match(await p.innerText('#imageError'), /299/)
    assert(await p.isDisabled('#applyImage'))
    await p.fill('#imageWidth','6')
    await p.fill('#imageHeight','4')
    await p.selectOption('#imageMode','color')
    await p.selectOption('#imageTarget','sea')
    await p.evaluate(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
      for (const [id,value] of [['imageColor','#4084e2'],['imageTolerance','35']]) {
        const input = document.getElementById(id)
        set.call(input,value)
        input.dispatchEvent(new Event('input',{bubbles:true}))
      }
    })
    await recognized()
    assert.match(await p.innerText('#imageMetrics'),/45,830/)
    assert(workers.some(link=>link.includes('image-worker')))
    const original = PNG.sync.read(source)
    const mask = await pixels()
    assert.deepEqual([mask.width,mask.height],[384,256])
    // 此範例的三種水格在指定色差範圍內，其他地格都在範圍外。
    const sea = new Set([0x3370ccff,0x4084e2ff,0x55aef0ff])
    for (let i=0;i<original.data.length;i+=4) {
      const water = sea.has(original.data.readUInt32BE(i))
      assert.equal(mask.data.readUInt32BE(i),water ? 0x1d5289ff : 0x72dea9ff)
    }
    await p.selectOption('#imageBuild','contour')
    assert(!await p.isChecked('#imageLock'))
    const base = await openWorld()
    assert(!JSON.stringify(base).includes(file.name))
    assert.equal(base.settings.imageImport.build,'contour')
    assert.equal(base.settings.imageImport.tolerance,35)
    const before = generate.restore(base).selected
    for (let i=0;i<before.land.length;i++) {
      const src = ((255-Math.floor(i/384))*384+i%384)*4
      assert.equal(before.land[i],+!sea.has(original.data.readUInt32BE(src)))
    }

    assert.match(await p.innerText('#currentSeaStats'),/淺海.*近海.*深海/)
    await p.click('#seeSea')
    assert.equal(await p.inputValue('#view'),'ocean')
    await p.selectOption('#workSeaMode','natural')
    await p.selectOption('#workSeaPreset','islands')
    assert.equal(await p.inputValue('#workSeaLink'),'95')
    await p.fill('#workSeaSeed','-1')
    assert(await p.isDisabled('#tryOcean'))
    await p.fill('#workSeaSeed','731')
    await preview('#tryOcean')
    assert.match(await p.innerText('#seaStats'),/改變水深級別/)
    await p.selectOption('#view','seaDiff')
    const delta = await pixels()
    const changedCells = delta.data.filter((_,i)=>i%4===0 && delta.data.readUInt32BE(i)===0xffbd5cff).length
    assert(changedCells>0)
    assert((await p.innerText('#seaStats')).includes(changedCells.toLocaleString('en-US')))
    await p.click('#cancelCoast')
    assert.equal(await p.inputValue('#view'),'terrain')
    assert.deepEqual(await save(),base)
    await preview('#tryOcean')
    await p.click('#commitCoast')
    const changed = await save()
    await p.click('#seaChanges')
    assert.equal(await p.inputValue('#view'),'seaDiff')
    assert((await pixels()).data.equals(delta.data))
    await p.selectOption('#view','terrain')
    assert.equal(changed.settings.workshop.sea.seed,731)
    assert.equal(changed.settings.workshop.sea.link,95)
    assert.equal(changed.stages.workshop,2)
    const after = generate.restore(changed).selected
    assert.deepEqual(before.land,after.land)
    assert.deepEqual(before.wet,after.wet)
    assert.deepEqual(before.data.plants,after.data.plants)
    assert.deepEqual(before.data.ice,after.data.ice)
    assert(before.land.some((t,i)=>!t && before.types[i]!==after.types[i]))
    for (let i=0;i<before.land.length;i++) {
      if (before.land[i]) assert.equal(before.data.map[before.data.tiles[i]],after.data.map[after.data.tiles[i]])
    }
    await p.click('#undo')
    assert.deepEqual(await save(),base)
    await p.click('#redo')
    assert.deepEqual(await save(),changed)
    await preview('#restoreOcean')
    await p.click('#commitCoast')
    assert.deepEqual(await save(),base)

    // 已知答案的透明 PNG，左下角為陸。失敗的替換絕不能沿用舊預覽。
    await p.click('#mode-import')
    const alpha = new PNG({width:64,height:64})
    for (let y=11;y<64;y++) for (let x=0;x<40;x++) alpha.data.writeUInt32BE(0x33ff33ff,4*(64*y+x))
    const png = {name:'透明輪廓.png',mimeType:'image/png',buffer:PNG.sync.write(alpha)}
    await p.setInputFiles('#imageFile',png)
    await recognized()
    await p.setInputFiles('#imageFile',{...png,buffer:png.buffer.subarray(0,12)})
    await p.locator('#imageError').waitFor()
    assert.equal(await p.locator('#applyImage:enabled').count(),0)
    await p.setInputFiles('#imageFile',png)
    await recognized()
    assert.equal(await p.inputValue('#imageMode'),'alpha')
    await p.fill('#imageWidth','2')
    await p.fill('#imageHeight','2')
    await recognized()
    assert.match(await p.innerText('#imageMetrics'),/8,480/)
    const restored = await openWorld()
    assert.equal(restored.settings.imageImport.build,'faithful')
    const v = generate.restore(restored).selected
    assert.equal(v.land.length,128*128)
    assert(v.land.every((land,i)=>land===+(i%128<80 && i<106*128)))
    assert.deepEqual(errors,[])
    console.log('Studio source PASS 原生海陸預覽、輪廓與透明圖生成、失敗替換、水深重算、取消、復原、重做與重播')
  } finally {
    await browser.close()
  }
}
run().catch(err=>{console.error(err);process.exitCode=1})
