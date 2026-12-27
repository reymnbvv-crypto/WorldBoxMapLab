'use strict'
// 沿用 v0.16.0 的兩份交通複核案例與初始東亞圖，避免重建整批世界。
const assert = require('node:assert/strict')
const {chromium} = require('playwright')
const replays = require('../fixtures/replays.json')['0.6.8']
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'

async function run() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ?
    {executablePath:process.env.CHROMIUM_PATH} : {channel:process.env.MAPLAB_BROWSER || undefined})
  try {
    const p = await browser.newPage({viewport:{width:1366,height:850}})
    p.setDefaultTimeout(60000)
    const errors = []
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error') errors.push(m.text()+' '+m.location().url)})
    const text = selector => p.locator(selector).textContent()
    const ready = () => p.locator('#busy').waitFor({state:'hidden'})
    async function load(snapshot) {
      await p.setInputFiles('#configFile',{name:'reference.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot))})
      await p.waitForFunction(seed=>document.getElementById('project')?.textContent.includes(seed),snapshot.settings.seed)
      await ready()
      await p.click('#analysis')
      await p.locator('#trafficReport').waitFor()
    }
    async function locate(button,layer) {
      const [,x,y] = (await button.getAttribute('title')).match(/\((\d+), (\d+)\)/)
      await button.click()
      await p.locator('#pointerTip').waitFor()
      assert.equal(await p.inputValue('#view'),layer)
      assert.deepEqual([await text('#coordX'),await text('#coordY')],[x,y])
      assert.notEqual(await text('#scale'),'100%')
    }
    await p.goto(url)
    await p.locator('#map').waitFor()
    await ready()
    await p.click('#analysis')
    assert.match(await text('#recommendation'),/建議|原貌/)
    assert.match(await text('#trafficReport'),/兩端可達格數27,823 \/ 27,823/)
    assert.match(await text('#landReport'),/目標陸地率48%.*湖面填高門檻440.*最長連續河段251 格.*前五大陸塊占比/s)
    assert.equal(await p.locator('#corePlans tbody tr').count(),2)
    await p.click('#corePlans summary')
    await p.click('#showCores')
    assert.equal(await p.inputValue('#view'),'skeleton')
    await p.click('#formReport summary')
    await locate(p.locator('#formReport button').first(),'terrain')
    await p.click('#islandReport summary')
    assert.match(await text('#islandReport'),/適中.*最大相連土壤/s)
    await locate(p.locator('#islandReport button').first(),'terrain')
    await p.click('#compareGenerated')
    await p.locator('#save-picker').waitFor()
    await p.click('#closeDialog')
    await p.click('#adjustScore')
    await p.getByText('評分權重',{exact:true}).first().waitFor()

    // 測試基準見 tests/traffic68.cjs 與 tests/phase66.cjs 的 0.6.8 組。
    await load(replays['大潮單陸'].snapshot)
    await p.click('#inlandReport summary')
    assert.match(await text('#inlandReport'),/2,874 格.*出口 19 格.*岸邊一格/s)
    const seam=p.locator('#inlandReport button').filter({hasText:'岸邊一格'})
    assert.equal(await seam.getAttribute('title'),'定位至 (147, 44)')
    await locate(seam,'regions')
    await p.click('#fit')
    await locate(seam,'regions')
    await p.click('#minus')
    const scale=await text('#scale')
    await p.hover('#map')
    await p.click('#grid')
    assert.equal(await text('#scale'),scale,'一般更新不會反覆鎖定視野')
    await p.click('[data-variant="bridge"]')
    assert(await p.isDisabled('#generatorExport'))

    await load(replays['北海歐洲陸橋'].snapshot)
    await p.click('#networkReport summary')
    assert.match(await text('#networkReport'),/連通測線5 \/ .*三案均可量測.*P4 原點/s)
    await locate(p.locator('#networkReport button').filter({hasText:'共用點'}).first(),'regions')
    await load(require('../docs/peninsula.json'))
    assert.equal(await p.locator('#variants').count(),0)
    assert.match(await text('#trafficReport'),/來源陸地.*高度來源.*水深來源/s)
    assert.deepEqual(errors,[])
    console.log('Studio 分析通過：推薦、核心、河網、大島、封口補格、共同測點、重複定位及匯入摘要')
  } finally {
    await browser.close()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
