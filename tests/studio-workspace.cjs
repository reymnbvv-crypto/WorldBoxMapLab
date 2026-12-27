'use strict'
// 檢查成品的跨工作區狀態、生成取消、方案、批量保留、錯誤復原及子路徑。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium}=require('playwright')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'
const expected=require('../docs/east-asia.json')
async function run() {
  const browser=await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH}
    : {channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p=await browser.newPage({viewport:{width:1440,height:900}})
    p.setDefaultTimeout(15000)
    const errors=[],workers=[]
    p.on('worker',w=>workers.push(w.url()))
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
    p.on('request',request=>{
      if (/^https?:/.test(request.url())&&!request.url().startsWith(url)) errors.push(request.url())
    })
    async function ready() {
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
    }
    async function snapshot() {
      await ready()
      const [file]=await Promise.all([p.waitForEvent('download'),p.click('#saveConfig')])
      return JSON.parse(fs.readFileSync(await file.path(),'utf8'))
    }
    const load=async input=>{
      await p.setInputFiles('#configFile',{name:'old.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(input))})
      await ready()
    }
    const shot=async label=>{
      if (process.env.STUDIO_SHOTS) await p.screenshot({path:process.env.STUDIO_SHOTS+'/studio-'+label+'.png'})
    }
    await p.goto(url)
    await ready()
    assert(workers.some(link=>link.includes('generation.worker')))
    assert.deepEqual(await snapshot(),expected)
    await p.click('#analysis')
    await shot('score')
    assert.equal(await p.locator('[data-variant]').count(),3)
    for (const id of ['bridge','channel','natural']) {
      await p.click('[data-variant="'+id+'"]')
      assert.deepEqual(await snapshot(),{...expected,variant:id})
    }
    const options=await p.locator('#view option').evaluateAll(nodes=>nodes.map(item=>item.value))
    assert(options.includes('regions')&&options.includes('diff')&&options.includes('routes'))
    for (const layer of options) {
      await p.selectOption('#view',layer)
      await p.hover('#map')
      assert((await p.innerText('#tileInfo')).trim())
    }
    await p.selectOption('#view','regions')
    await shot('regions')
    await p.click('#tool-world')
    await p.fill('#worldSeed','固定試用 303')
    await p.getByLabel('寬度',{exact:true}).fill('2')
    await p.getByLabel('高度',{exact:true}).fill('2')
    assert(await p.isDisabled('#generatorExport'))
    assert(await p.isDisabled('#saveConfig'))
    await p.click('#generate')
    await p.click('#applyWorld')
    const generated=await snapshot()
    assert.equal(generated.settings.seed,'固定試用 303')
    assert.equal(generated.settings.width,2)
    await p.click('#undo')
    assert.deepEqual(await snapshot(),expected)
    await p.click('#redo')
    assert.deepEqual(await snapshot(),generated)
    await load({...generated,stages:{...generated.stages,layout:200}})
    // 對話框也各有自己的錯誤欄，這裡只應該出現一個可見且指出版本錯誤的警告。
    const warning=p.getByRole('alert')
    await warning.waitFor()
    assert.match(await warning.innerText(),/階段版本不相容/)
    assert.deepEqual(await snapshot(),generated)

    await p.click('#openBatch')
    await p.selectOption('#batchSize','2')
    await p.click('#startBatch')
    await p.locator('article[data-index="1"]').waitFor({timeout:60000})
    await p.click('article[data-index="0"] [aria-pressed]')
    const seed=i=>p.innerText('article[data-index="'+i+'"] strong')
    const first=await seed(0),second=await seed(1)
    await p.selectOption('#batchLayer','biomes')
    await p.selectOption('#batchSort','total')
    await p.click('#startBatch')
    await p.locator('article[data-index="1"]').waitFor({timeout:60000})
    assert.equal(await seed(0),first)
    assert.notEqual(await seed(1),second)
    await shot('batch')
    await p.locator('article[data-index="0"]').getByText('選用').click()
    const picked=await snapshot()
    assert(first.endsWith(picked.settings.seed))
    assert.deepEqual({...picked.settings,seed:generated.settings.seed},generated.settings)
    await p.click('#openBatch')
    assert.equal(await seed(0),first)
    await p.selectOption('#batchSize','6')
    await p.click('#startBatch')
    await p.click('#stopBatch')
    assert.equal(await seed(0),first)
    await p.click('#closeDialog')
    assert.deepEqual(await snapshot(),picked)

    await p.fill('#worldSeed','取消這張世界')
    await p.getByLabel('寬度',{exact:true}).fill('8')
    await p.getByLabel('高度',{exact:true}).fill('6')
    await p.click('#generate')
    await p.click('#busy button')
    await ready()
    await p.click('#reset')
    assert.deepEqual(await snapshot(),picked)

    // 沒有草稿時可直接換種子；調整預設值可先回到已儲存的世界。
    assert.match(await p.innerText('#generate'),/換種子/)
    await p.click('#generate')
    await p.click('#applyWorld')
    const again=await snapshot()
    assert.notEqual(again.settings.seed,picked.settings.seed)
    await p.click('#undo')
    assert.deepEqual(await snapshot(),picked)
    await p.click('#editMenu')
    await p.click('#resetConfig')
    assert.equal(await p.inputValue('#worldSeed'),expected.settings.seed)
    await p.click('#reset')
    assert.deepEqual(await snapshot(),picked)
    await p.click('[title="操作說明與快速鍵"]')
    assert.equal(await p.locator('dialog[open] details').count(),23)
    assert.equal(await p.locator('a[href*="/classic/"]').count(),0)
    assert.equal(await p.getByText('開啟 v0.16.0 舊版',{exact:true}).count(),0)
    await p.click('#guidePrompts')
    await p.locator('#promptText').waitFor()
    await p.click('#closePrompts')

    // 早期快照缺少樣式、環境、島嶼等新欄位，不可把表單預設值寫回。
    const legacy=Object.values(require('../fixtures/replays.json')['0.6.5'])[0].snapshot
    // 候選資料也會隨工程備份。取消換圖時須保留原世界，確認後再核對歷史快照。
    const prompts=[]
    p.once('dialog',async d=>{prompts.push(d.message());await d.dismiss()})
    await load(legacy)
    assert.match(prompts[0],/請先儲存工程/)
    assert.deepEqual(await snapshot(),picked)
    p.once('dialog',async d=>{prompts.push(d.message());await d.accept()})
    await load(legacy)
    assert.equal(prompts[1],prompts[0])
    assert.deepEqual(await snapshot(),legacy)
    await p.click('#analysis')
    await p.locator('#variants').waitFor()
    await p.click('#mode-ocean')
    assert.match(await p.innerText('aside'),/舊版地形/)
    await p.setViewportSize({width:390,height:844})
    await p.click('#mode-world')
    await p.click('#tool-style')
    await shot('narrow')
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.deepEqual(errors,[])
    console.log('Studio workspace PASS 方案、圖層、生成與取消、批量重抽、舊版重現、錯誤隔離、窄螢幕')
  } finally {await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1})
