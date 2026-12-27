'use strict'
// 從畫面記錄所有自然化參數，經獨立檔案、重新整理和另一個世界後逐項比對。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium}=require('playwright')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'
const steps=['coast','relief','mountain','river','ocean','ecology']
async function run(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try{
    const p=await browser.newPage({viewport:{width:1440,height:960}})
    const errors=[]
    p.setDefaultTimeout(30000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.on('dialog',d=>d.accept())
    const click=id=>p.click('#'+id)
    const choose=(id,v)=>p.selectOption('#'+id,String(v))
    async function number(id,n){
      await p.fill('#'+id,String(n))
      await p.locator('#'+id).blur()
    }
    async function download(button){
      const [file]=await Promise.all([p.waitForEvent('download'),button.click()])
      assert.match(file.suggestedFilename(),/\.wbnature$/)
      return JSON.parse(fs.readFileSync(await file.path()))
    }
    async function upload(data){
      await p.setInputFiles('#template-file',{name:'試作.wbnature',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
      await p.locator('#nature-library:not([inert])').waitFor()
    }
    async function shot(name){
      if(process.env.STUDIO_SHOTS)await p.screenshot({path:process.env.STUDIO_SHOTS+'/templates-'+name+'.png'})
    }
    async function ready(){
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      assert.deepEqual(errors,[])
    }
    async function expand(){
      for(const step of steps){
        const id='nature-toggle-'+step
        if(await p.getAttribute('#'+id,'aria-expanded')!=='true')await click(id)
      }
    }
    const settings=p.locator('#nature-settings')
    const snapshot=()=>settings.evaluate(el=>{
      const o={enabled:{},ecologyFields:0}
      for(const field of el.querySelectorAll('input:not([type=range]),select')){
        const key=field.id.slice('nature-'.length)
        if(key.startsWith('enabled-'))o.enabled[key.split('-')[1]]=field.checked
        else if(key.startsWith('ecologyFields-')){if(field.checked)o.ecologyFields|=Number(key.split('-')[1])}
        else if(field.type==='checkbox')o[key]=field.checked
        else if(field.type==='number'||key==='biome'&&/^\d+$/.test(field.value))o[key]=Number(field.value)
        else o[key]=field.value
      }
      return o
    })
    const rows=p.locator('[data-template]')
    const action=(row,title)=>row.locator('[title="'+title+'"]')
    const filter=v=>choose('template-filter',v)
    const fits=el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1
    await p.goto(url)
    await ready()
    await click('mode-edit')
    await click('nature-open')
    await click('nature-advanced')
    assert.equal(await p.inputValue('#nature-style'),'blend')
    assert(await p.isChecked('#nature-enabled-coast'))
    assert.equal(await settings.locator('[id^=nature-enabled-]:checked').count(),1)
    await click('nature-only-mountain')
    assert(!await p.isChecked('#nature-enabled-coast'))
    await p.check('#nature-enabled-river')
    assert.equal(await settings.locator('[id^=nature-enabled-]:checked').count(),2)
    await click('nature-all')
    await expand()
    await choose('nature-style','detail')
    assert.equal(await p.inputValue('#nature-offset'),'1')
    await choose('nature-style','reshape')
    assert.equal(await p.inputValue('#nature-offset'),'12')
    await number('nature-strength',72)
    assert.equal(await p.inputValue('#nature-style'),'custom')
    await number('nature-minHeight',260)
    await number('nature-maxHeight',12000)
    await choose('nature-terrain','plateau')
    await p.uncheck('#nature-keepMean')
    await choose('nature-mountainStyle','volcano')
    await number('nature-mountainWidth',257)
    await number('nature-ridgeHeight',16640)
    await choose('nature-riverMode','points')
    await choose('nature-riverPriority','free')
    await number('nature-riverWidth',1)
    await number('nature-shelf',0)
    await choose('nature-biome',22)
    await p.uncheck('#nature-ecologyFields-128')
    const options=await snapshot()
    assert.equal(options.ecologyFields,96)
    assert.equal(options.biome,22)
    assert(steps.every(s=>options.enabled[s]))
    await shot('settings')

    await click('nature-templates')
    assert.equal(await rows.count(),8)
    await p.fill('#template-name','群山')
    await p.fill('#template-group','試作')
    await click('template-save')
    await action(rows.first(),'改名與分類').click()
    await p.fill('#template-name','群山與溪谷')
    await click('template-save')
    await action(rows.first(),'最愛').click()
    await rows.first().locator('select').selectOption('8')
    await filter('starred')
    assert.equal(await rows.count(),1)
    const saved=await download(p.locator('#template-export'))
    assert.deepEqual(saved.items[0].options,options)
    assert.deepEqual([saved.version,saved.items.length,saved.items[0].name,saved.items[0].group],[1,1,'群山與溪谷','試作'])
    await filter('all')
    await shot('library')
    const alps=p.locator('[data-template=alps]')
    await action(alps,'複製範本').click()
    await click('template-save')
    const alpine=await download(action(alps,'下載範本'))
    assert.deepEqual((await download(action(rows.first(),'下載範本'))).items[0].options,alpine.items[0].options)
    await action(rows.first(),'刪除範本').click()

    // 未知欄位不得帶進工程。整份匯入先驗證再寫入，任何一項無效都不能覆蓋或新增範本。
    const extra=structuredClone(saved)
    extra.items[0].options.enabled.foreign=true
    extra.items[0].options.seed='不應匯入'
    await upload(extra)
    await p.locator('#nature-library [role=status]').filter({hasText:'已匯入'}).waitFor()
    await filter('group:試作')
    assert.equal(await rows.count(),2)
    assert.match(await rows.first().innerText(),/群山與溪谷 2/)
    const clean=(await download(action(rows.first(),'下載範本'))).items[0]
    assert.deepEqual(clean.options,options)
    assert.notEqual(clean.id,saved.items[0].id)
    for(const bad of [{offset:129},{strength:'72'},{maxHeight:200},{biome:23},{ecologyFields:1},
      {mountainStyle:'constructor'},{mountainGuide:'prototype'},{enabled:{}},{riverWidth:0},{banks:1}]){
      const item={...saved.items[0],options:{...options,...bad}}
      await upload({...saved,items:[alpine.items[0],item]})
      await p.locator('#nature-library [role=alert]').filter({hasText:'參數無效'}).waitFor()
    }
    await filter('all')
    assert.equal(await rows.count(),10)
    const old=structuredClone(alpine)
    delete old.items[0].options.mountainGuide
    await upload(old)
    await p.locator('#nature-library [role=status]').filter({hasText:'已匯入'}).waitFor()
    assert.deepEqual((await download(action(rows.first(),'下載範本'))).items[0].options,alpine.items[0].options)
    await p.fill('#template-search','熱帶')
    assert.equal(await rows.count(),1)
    await rows.first().locator('[data-use]').click()
    assert.equal(await p.inputValue('#nature-biome'),'2')

    await p.reload()
    await ready()
    await click('mode-edit')
    await click('newBlank')
    await number('edge0',2)
    await number('edge1',2)
    await click('applyCanvas')
    await ready()
    await click('nature-open')
    await click('nature-advanced')
    await click('nature-templates')
    await filter('recent')
    assert.equal(await rows.first().getAttribute('data-template'),'rainforest')
    await filter('starred')
    assert.equal(await rows.count(),1)
    await p.locator('#template-filter').blur()
    await p.keyboard.press('Digit9')
    await p.locator('#nature-library').waitFor({state:'hidden'})
    await expand()
    assert.deepEqual(await snapshot(),options)
    await p.setViewportSize({width:360,height:740})
    // 跨過窄螢幕斷點後，等面板自動收合再打開，避免讀到桌面狀態。
    await settings.waitFor({state:'hidden'})
    await click('togglePanel')
    await settings.waitFor()
    assert(await settings.evaluate(fits))
    await p.locator('#nature-ridgeHeight').scrollIntoViewIfNeeded()
    await shot('narrow')
    await click('nature-templates')
    assert(await p.locator('#nature-library').evaluate(fits))
    assert(await p.locator('#template-filter').evaluate(el=>el.clientWidth>=94))
    await shot('dialog')
    await click('closeDialog')
    assert.deepEqual(errors,[])
    console.log('PASS 自然化六項參數、八款範本、搜尋、分類、最愛、快捷鍵、匯入驗證、跨世界重載與窄螢幕')
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
