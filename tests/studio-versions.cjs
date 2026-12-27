'use strict'
// 直接載入封存的 v0.16.0 和正式建置的 Studio。在相同瀏覽器裡，舊版產生答案，
// 新版透過上傳 JSON、切換方案和下載設定操作。控制組與測試組不共用 JS 執行環境。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium,firefox}=require('playwright')
const {PNG}=require('pngjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/studio/'
const versions=['0.3.0','0.5.0','0.6.0','0.6.5','0.6.6','0.6.7','0.6.8','0.6.9','0.6.10','0.6.11']
async function main() {
  const browser=process.env.MAPLAB_BROWSER==='firefox'?await firefox.launch():await chromium.launch(process.env.CHROMIUM_PATH?
    {executablePath:process.env.CHROMIUM_PATH}:{channel:process.env.MAPLAB_BROWSER||undefined})
  const errors=[]
  try {
    const old=await browser.newPage()
    const p=await browser.newPage({acceptDownloads:true})
    for(const page of [old,p]) {
      page.on('pageerror',error=>errors.push(error.message))
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
      page.setDefaultTimeout(60000)
    }
    await p.addInitScript(()=>{
      const prototype=CanvasRenderingContext2D.prototype,draw=prototype.drawImage
      prototype.drawImage=function(source,...args) {
        if (this.canvas.id==='map'&&args.length===4) window.gameLayer=source
        return draw.call(this,source,...args)
      }
    })
    await old.goto(new URL('../classic/',url).href)
    await old.locator('#busy').waitFor({state:'hidden'})
    await p.goto(url)
    await p.locator('#map').waitFor()
    for (const version of versions) {
      const expected=await old.evaluate(version=>{
        const {generate,palette}=window.MapLab
        const result=generate.run({...generate.defaults,version,width:2,height:2,seed:'工坊 '+version})
        return result.list.map(v=>({snapshot:generate.snapshot(result,v),png:palette.render(v.data).toDataURL().split(',')[1]}))
      },version)
      assert.equal(expected.length,3)
      await p.setInputFiles('#configFile',{name:version+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(expected[1].snapshot))})
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.click('#analysis')
      assert.equal(await p.getAttribute('[data-variant=bridge]','aria-pressed'),'true')
      await p.selectOption('#view','terrain')
      for (const {snapshot,png} of expected) {
        await p.click('[data-variant='+snapshot.variant+']')
        const [file]=await Promise.all([p.waitForEvent('download'),p.click('#saveConfig')])
        assert.deepEqual(JSON.parse(fs.readFileSync(await file.path(),'utf8')),snapshot)
        const actual=await p.evaluate(()=>window.gameLayer.toDataURL().split(',')[1])
        const pixels=data=>PNG.sync.read(Buffer.from(data,'base64')).data
        assert(pixels(actual).equals(pixels(png)),version+' '+snapshot.variant+' 與 v0.16.0 成圖不同')
        assert.deepEqual(errors,[])
      }
    }
    console.log('Studio versions PASS',versions.length,'個地形版本，三方案的設定與遊戲地格逐像素核對')
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
