'use strict'
// 從兩種書籤實際進入遊戲地格，驗證子路徑、查詢參數、錨點與瀏覽器上一頁行為。
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'
async function run() {
  const browser=await chromium.launch(process.env.CHROMIUM_PATH
    ?{executablePath:process.env.CHROMIUM_PATH}:{channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p=await browser.newPage()
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('response',r=>{if(!r.ok()&&r.status()!==304)errors.push(r.status()+' '+r.url())})
    const previous=url+'previous.html'
    await p.route(previous,route=>route.fulfill({contentType:'text/html',body:'<title>Before</title>'}))
    for(const bookmark of ['studio/','classic/']) {
      const suffix='?v=0.22.0&map=%E7%BE%A4%E5%B3%B6#terrain'
      await p.goto(previous)
      await p.goto(url+bookmark+suffix,{waitUntil:'commit'})
      await p.waitForURL(url+suffix)
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      assert.match(await p.title(),/Studio 5G/)
      await p.goBack()
      assert.equal(await p.title(),'Before')
    }
    assert.deepEqual(errors,[])
    console.log('Studio redirect PASS 兩種舊書籤、子路徑、查詢與錨點、返回上一頁')
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
