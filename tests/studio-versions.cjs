'use strict'
// 凍結 v0.16.0（2c4d55f）原有的十版本、三方案對照，避免兩邊共用的引擎變動掩蓋差異。
// 使用未修改的 WorldBox-Map-Lab/（481a73e 與 2c4d55f 同一棵目錄樹）。在 Chromium 156 開啟首頁，
// 由 MapLab 取出 generate、palette，執行 r=generate.run({...generate.defaults,version,width:2,height:2,seed:'工坊 '+version})。
// r.list 的每案 v 各保存 generate.snapshot(r,v) 的共同設定與階段，及 palette.render(v.data) 的
// 128×128 原始 RGBA 的 SHA-256，按 variant 編入 fixtures/studio-v016.json。不要用待測版本更新基準。
const {createHash}=require('node:crypto')
const samples=require('../fixtures/studio-v016.json')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium,firefox}=require('playwright')
const {PNG}=require('pngjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'
const versions=['0.3.0','0.5.0','0.6.0','0.6.5','0.6.6','0.6.7','0.6.8','0.6.9','0.6.10','0.6.11']
async function main() {
  const browser=process.env.MAPLAB_BROWSER==='firefox'?await firefox.launch():await chromium.launch(process.env.CHROMIUM_PATH?
    {executablePath:process.env.CHROMIUM_PATH}:{channel:process.env.MAPLAB_BROWSER||undefined})
  const errors=[]
  try {
    const p=await browser.newPage({acceptDownloads:true})
    p.on('pageerror',error=>errors.push(error.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.setDefaultTimeout(60000)
    await p.addInitScript(()=>{
      const prototype=CanvasRenderingContext2D.prototype,draw=prototype.drawImage
      prototype.drawImage=function(source,...args) {
        if (this.canvas.id==='map'&&args.length===4) window.gameLayer=source
        return draw.call(this,source,...args)
      }
    })
    assert.deepEqual(Object.keys(samples),versions)
    await p.goto(url)
    await p.locator('#map').waitFor()
    for (const version of versions) {
      const {settings,stages,rgba}=samples[version]
      assert.deepEqual([settings.version,settings.seed,settings.width,settings.height],[version,'工坊 '+version,2,2])
      assert.deepEqual(Object.keys(rgba),['natural','bridge','channel'])
      const expected=Object.keys(rgba).map(variant=>({settings,stages,variant}))
      await p.setInputFiles('#configFile',{name:version+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(expected[1]))})
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.click('#analysis')
      assert.equal(await p.getAttribute('[data-variant=bridge]','aria-pressed'),'true')
      await p.selectOption('#view','terrain')
      for (const snapshot of expected) {
        await p.click('[data-variant='+snapshot.variant+']')
        const [file]=await Promise.all([p.waitForEvent('download'),p.click('#saveConfig')])
        assert.deepEqual(JSON.parse(fs.readFileSync(await file.path(),'utf8')),snapshot)
        const actual=await p.evaluate(()=>window.gameLayer.toDataURL().split(',')[1])
        const {width,height,data}=PNG.sync.read(Buffer.from(actual,'base64'))
        assert.deepEqual([width,height],[128,128])
        assert.equal(createHash('sha256').update(data).digest('hex'),rgba[snapshot.variant],
          version+' '+snapshot.variant+' 與 v0.16.0 成圖不同')
        assert.deepEqual(errors,[])
      }
    }
    console.log('Studio versions PASS',versions.length,'個地形版本，三方案的設定與遊戲地格逐像素核對')
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
