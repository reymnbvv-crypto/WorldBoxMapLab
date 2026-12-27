'use strict';
// 以 v0.16.0 原始模組和既有設定獨立重播，驗收 Studio 的畫面、設定及實際下載的五檔。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {inflateSync} = require('node:zlib')
const {isDeepStrictEqual} = require('node:util')
const {chromium} = require('playwright')
const {PNG} = require('pngjs')
const {generate} = require('./terrain66.cjs')
const check = require('./check-export.cjs')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'

// G39 核對過的內建空白範本。統計庫、摘要、凍結、逐格內容和植被由 check-export 驗收。
const laws = 'b00e5be42bc15854d0939525fbd1796759ef41272254a5e7000a60f0bef7a7ac'
const samples = [
  {name:'east-asia', reference:'terrain', slot:'50'},
  {name:'peninsula', slot:'51'},
  {name:'remodel', reference:'remodel', slot:'52'},
]

async function run() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH}
    : {channel:process.env.MAPLAB_BROWSER || undefined})
  try {
    const p = await browser.newPage({viewport:{width:1366,height:850},acceptDownloads:true})
    const errors = []
    p.on('pageerror', e => errors.push(e.message))
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await p.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage
      proto.drawImage = function (image,...args) {
        // 記下繪製前的原生地格圖，不含縮放、格線、鎖格及小地圖。
        if (this.canvas.id === 'map' && args.length === 4) window.gameFrame = image
        return draw.call(this,image,...args)
      }
    })
    async function download(selector) {
      const [file] = await Promise.all([p.waitForEvent('download'),p.click(selector)])
      return fs.readFileSync(await file.path())
    }
    await p.goto(url)
    await p.locator('#map').waitFor()
    for (const {name,reference,slot} of samples) {
      const input = path.resolve(__dirname,'../docs',name+'.json')
      const expected = JSON.parse(fs.readFileSync(input,'utf8'))
      if(name!=='east-asia') await p.setInputFiles('#configFile',input)
      await p.waitForFunction(seed => document.getElementById('project')?.textContent.includes(seed),expected.settings.seed)
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.selectOption('#view','terrain')
      const config = JSON.parse(await download('#saveConfig'))
      assert(isDeepStrictEqual(config,expected),name+' 匯出的 JSON 與 v0.16.0 設定或方案不同')
      const target = generate.restore(expected).selected.data
      const source = await p.evaluate(() => {
        const frame = window.gameFrame
        const thumb = document.createElement('canvas')
        thumb.width=thumb.height=32
        const ctx = thumb.getContext('2d')
        ctx.imageSmoothingQuality='high'
        ctx.drawImage(frame,0,0,32,32)
        return [frame,thumb].map(c=>c.toDataURL().split(',')[1])
      })
      await p.click('#generatorExport')
      assert.equal(await p.inputValue('#saveLayout'),'folder')
      assert.equal(await p.inputValue('#saveTemplate'),'builtin')
      assert.equal(await p.inputValue('#worldName'),target.name)
      assert(await p.isDisabled('#confirmExport'))
      if (name==='east-asia') {
        for (const bad of ['01','../52','５２']) {
          await p.fill('#saveSlot',bad)
          assert(await p.isDisabled('#confirmExport'),bad)
        }
      }
      await p.fill('#saveSlot',slot)
      const files = await check(await download('#confirmExport'),target,'save'+slot+'/')
      await p.click('#closeDialog')

      const world = JSON.parse(inflateSync(files['map.wbox']))
      assert.equal(world.camera_zoom,300)
      assert.equal(createHash('sha256').update(JSON.stringify(world.worldLaws)).digest('hex'),laws)
      assert.deepEqual(world.buildings, MapLab.ecology.buildings(target))
      const encoded = MapLab.world.encode(target)
      assert.deepEqual(world.tileArray,encoded.tileArray)
      assert.deepEqual(world.tileAmounts,encoded.tileAmounts)

      for (const [i,key] of ['preview.png','preview_small.png'].entries()) {
        const pixels = PNG.sync.read(files[key]).data
        const rendered = PNG.sync.read(Buffer.from(source[i],'base64')).data
        assert(pixels.equals(rendered),name+' 地格畫面與 '+key+' 不符')
        if (i===0 && reference) {
          const original = fs.readFileSync(path.resolve(__dirname,'../docs',reference+'.png'))
          assert(pixels.equals(PNG.sync.read(original).data),name+' 與 v0.16.0 預覽像素不同')
        }
      }
      assert.deepEqual(errors,[])
    }
    console.log('Studio parity PASS 東亞、半島、重塑的設定、遊戲地格、預覽與版本 17 五檔匯出')
  } finally {
    await browser.close()
  }
}
run().catch(err=>{console.error(err);process.exitCode=1})
