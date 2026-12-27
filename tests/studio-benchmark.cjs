'use strict'
// 選跑。相同瀏覽器、相同尺寸，從送入設定到下一次繪製完成。RSS 包含分頁與 Worker。
const {chromium}=require('playwright')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const assert=require('node:assert/strict')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'
const coast=require('../docs/coast.json')
const {PNG}=require('pngjs')
async function sample(studio) {
  const browser=await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH}
    : {channel:process.env.MAPLAB_BROWSER||undefined})
  let interval
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900}})
    await page.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
      proto.drawImage=function (image,...args) {
        if(this.canvas.id==='map'&&image.width===1024&&image.height===576)window.renderedMap=image
        return draw.call(this,image,...args)
      }
    })
    if(!studio&&!process.env.STUDIO_CONTROL_URL) throw Error('請用 node tests/run-studio.cjs benchmark 啟用歷史測試頁。')
    await page.goto(studio?url:process.env.STUDIO_CONTROL_URL)
    await page.locator('#map').waitFor()
    await page.locator('#busy').waitFor({state:'hidden'})
    const session=await browser.newBrowserCDPSession()
    const rss=async()=>{
      if(process.platform!=='linux')return null
      const {processInfo}=await session.send('SystemInfo.getProcessInfo')
      const ids=new Set(processInfo.map(p=>p.id))
      let total=0
      for(const pid of ids) {
        try {total+=Number(readFileSync('/proc/'+pid+'/status','utf8').match(/^VmRSS:\s+(\d+)/m)[1])}
        catch { /* 已結束的 Worker 無需累加 */ }
      }
      return Math.round(total/1024)||null
    }
    const startRSS=await rss()
    let peakRSS=startRSS
    if(startRSS) interval=setInterval(async()=>{peakRSS=Math.max(peakRSS,await rss().catch(()=>0))},100)
    await page.evaluate(()=>{
      window.start=window.last=performance.now()
      window.longest=0
      window.frame=requestAnimationFrame(function tick(t) {
        window.longest=Math.max(t-window.last,window.longest)
        window.last=t
        window.frame=requestAnimationFrame(tick)
      })
    })
    await page.setInputFiles('#configFile',resolve(__dirname,'../docs/coast.json'))
    await page.waitForFunction(()=>!!window.renderedMap,undefined,{timeout:120000})
    await page.locator('#busy').waitFor({state:'hidden'})
    const times=await page.evaluate(async()=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
      cancelAnimationFrame(window.frame)
      return {elapsedMs:Math.round(performance.now()-window.start),longestFrameMs:Math.round(window.longest)}
    })
    clearInterval(interval)
    assert((await page.innerText(studio?'#project':'#title')).includes(coast.settings.seed))
    const png=await page.evaluate(()=>window.renderedMap.toDataURL().split(',')[1])
    const pixels=PNG.sync.read(Buffer.from(png,'base64')).data
    assert(pixels.equals(PNG.sync.read(readFileSync(resolve(__dirname,'../docs/coast.png'))).data))
    console.log(browser.version(),studio?'Studio':'v0.16.0',times,{startRSS,peakRSS},'MiB')
  } finally {clearInterval(interval);await browser.close()}
}
sample(false).then(()=>sample(true)).catch(e=>{console.error(e);process.exitCode=1})
