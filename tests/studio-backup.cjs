'use strict'
// 測試使用獨立的瀏覽器環境與 IndexedDB，以模擬時間驗證輪替。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {gunzipSync} = require('node:zlib')
const {chromium} = require('playwright')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'

async function main() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH}
    : {channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p = await browser.newPage({viewport:{width:1440,height:900}})
    p.setDefaultTimeout(30000)
    const errors = []
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if (m.type()==='error') errors.push(m.text())})
    await p.clock.install()
    const ready = async()=>{
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
    }
    const dialog = p.getByRole('dialog',{name:'工程備份'})
    const manual = dialog.locator('[data-kind="named"]')
    const auto = dialog.locator('[data-kind="auto"]')
    const open = async()=>{
      await p.click('#fileMenu')
      await p.click('#projectBackups')
      await dialog.locator('[aria-busy="false"]').waitFor()
    }
    const close = async()=>dialog.locator('#closeDialog').click()
    const count = n=>p.waitForFunction(n=>Number(document.getElementById('brushCount')?.textContent)===n,n)
    const save = async title=>{
      await p.fill('#backupTitle',title)
      await p.click('#saveBackup')
      await manual.filter({hasText:title}).waitFor()
    }
    const confirm = async (button,accept)=>{
      const ask = p.waitForEvent('dialog')
      const click = button.click()
      const prompt = await ask
      assert.equal(prompt.type(),'confirm')
      if (accept) await prompt.accept()
      else await prompt.dismiss()
      await click
    }

    await p.goto(url)
    await ready()
    await p.click('#mode-edit')
    await p.clock.fastForward(181000)
    await open()
    assert.equal(await auto.count(),0)
    await close()
    await p.click('#paint-land')
    await p.fill('#brushSize','1')
    const b = await p.locator('#map').boundingBox()
    const draw = async index=>{
      await p.mouse.click(b.x + b.width/2 + 12*index, b.y + b.height/2)
      await count(index+1)
    }
    await draw(0)
    await open()
    await save('第一筆')
    await save('保留副本')
    assert.equal(await manual.count(),2)
    const first = manual.filter({hasText:'第一筆'})
    const [download] = await Promise.all([p.waitForEvent('download'),first.getByLabel('下載工程檔').click()])
    assert.match(download.suggestedFilename(),/^第一筆-\d+\.wblab$/)
    const value = JSON.parse(gunzipSync(fs.readFileSync(await download.path())).toString())
    assert.equal(value.format,'WorldBoxMapLab.project')
    assert(value.past.length>0)
    await confirm(first.getByLabel('刪除備份'),false)
    assert.equal(await manual.count(),2)
    await confirm(first.getByLabel('刪除備份'),true)
    await first.waitFor({state:'detached'})
    assert.equal(await manual.count(),1)
    await close()

    for (let i=1;i<=6;i++) {
      await draw(i)
      await p.clock.fastForward(181000)
      await open()
      await auto.nth(Math.min(5,i)-1).waitFor()
      assert.equal(await auto.count(),Math.min(5,i))
      assert.equal(await manual.count(),1)
      await close()
    }
    await open()
    const latest = await auto.first().innerText()
    await close()
    await p.clock.fastForward(181000)
    await p.reload()
    await ready()
    // 已有備份時，重新整理後不能在讀取完成前短暫顯示為空清單。
    await p.evaluate(()=>{
      window.emptyBeforeRead=false
      const watch=new MutationObserver(()=>{
        const panel=document.querySelector('dialog[open] [aria-busy="false"]')
        if (!panel) return
        window.emptyBeforeRead=!panel.querySelector('#backupList')
        watch.disconnect()
      })
      watch.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['open','aria-busy']})
    })
    await open()
    assert.equal(await p.evaluate(()=>window.emptyBeforeRead),false)
    assert.equal(await auto.count(),5)
    assert.equal(await auto.first().innerText(),latest)
    assert.match(await dialog.innerText(),/保留副本/)
    await p.setViewportSize({width:360,height:720})
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth))
    await p.setViewportSize({width:1440,height:900})
    await confirm(manual.getByRole('button',{name:'還原'}),false)
    assert(await dialog.isVisible())
    await confirm(manual.getByRole('button',{name:'還原'}),true)
    await dialog.waitFor({state:'hidden'})
    await count(1)
    await open()
    await confirm(auto.first().getByRole('button',{name:'還原'}),true)
    await dialog.waitFor({state:'hidden'})
    await count(7)
    await p.click('#undo')
    await count(6)
    await p.click('#redo')
    await count(7)
    assert.deepEqual(errors,[])
    console.log('Studio backup PASS 命名版本、下載、刪除確認、定時輪替五份、自動與手動備份重開及繼續復原')
  } finally {
    await browser.close()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
