'use strict'
// 從實際遊戲地格驗證保護效果。測試底圖沿用「晨星 731」，只更換一次種子。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/studio/'

async function main() {
  const browser=await chromium.launch(process.env.CHROMIUM_PATH
    ?{executablePath:process.env.CHROMIUM_PATH}:{channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p=await browser.newPage({viewport:{width:1440,height:900}})
    p.setDefaultTimeout(45000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
      proto.drawImage=function(image,...rect) {
        if(this.canvas.id==='map'&&rect.length===4){window.surface=image;window.rect=rect}
        return draw.call(this,image,...rect)
      }
    })
    const click=id=>p.click('#'+id)
    const ready=async()=>{
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      assert.deepEqual(errors,[])
    }
    const image=async()=>{
      await ready()
      const png=await p.evaluate(()=>window.surface.toDataURL().split(',')[1])
      return PNG.sync.read(Buffer.from(png,'base64'))
    }
    const pixel=(pic,x,y)=>pic.data.readUInt32BE(4*((pic.height-1-y)*pic.width+x))
    const point=(x,y)=>p.evaluate(([x,y])=>{
      const [l,t,w,h]=window.rect,b=document.getElementById('map').getBoundingClientRect()
      return [b.left+l+w*(x+.5)/window.surface.width,b.top+t+h*(1-(y+.5)/window.surface.height)]
    },[x,y])
    const tap=async(x,y)=>p.mouse.click(...await point(x,y))
    const count=async n=>assert.equal(Number(await p.textContent('#brushCount')),n)
    const zone=(i,action='edit')=>p.locator('[data-zone="'+i+'"] [data-'+action+']')
    const field=async (name,bit,scope)=>{
      await p.fill('#zoneName',name)
      await click('zoneNone')
      assert(await p.isDisabled('#zoneSave'))
      await click('zoneField'+bit)
      await click('zoneScope'+scope)
      await click('zoneSave')
      assert.match(await zone(0).innerText(),new RegExp(name))
    }

    await p.goto(url)
    await ready()
    await click('mode-edit')
    const original=await image()
    assert.equal(pixel(original,210,110),0x3370ccff)
    await p.keyboard.press('Control+a')
    await click('area-protect')
    assert.equal(await p.getAttribute('#zoneScope0','aria-pressed'),'true')
    await field('海陸輪廓',0,0)
    await click('showZones')
    assert.equal(await p.getAttribute('#showZones','aria-pressed'),'false')
    await click('paint-land')
    await tap(210,110)
    await count(0)
    await p.getByRole('button',{name:'淺水',exact:true}).click()
    await tap(210,110)
    await count(1)
    assert.equal(pixel(await image(),210,110),0x55aef0ff)
    await click('undo')
    await count(0)

    // 海陸與水深取聯集。隱藏標示不解除保護，停用保護區才會解除。
    await click('area-protect')
    await click('newZone')
    await field('深淺',2,1)
    await click('paint-land')
    await tap(210,110)
    await count(0)
    await p.getByRole('button',{name:'淺水',exact:true}).click()
    await tap(210,110)
    await count(0)
    await click('area-protect')
    await zone(0,'toggle').click()
    await click('tab-draw')
    await tap(210,110)
    await count(1)
    await click('undo')
    await click('area-protect')
    await zone(0,'toggle').click()
    await click('ignoreZones')
    await click('paint-land')
    await tap(210,110)
    await count(1)
    await click('undo')
    await click('mode-world')
    await click('mode-edit')
    await click('area-protect')
    assert(!await p.isChecked('#ignoreZones'))
    await zone(1,'toggle').click()
    await click('showZones')
    await p.locator('#zoneOpacity').press('Home')
    assert.equal(await p.inputValue('#zoneOpacity'),'0')
    await click('newZone')
    await p.fill('#zoneName','北岸')
    await click('zoneScope2')
    await click('zoneSave')

    // 修改區域時，原選區與保護區可共用未修改的區塊。
    await click('area-select')
    await p.mouse.move(...await point(20,32))
    await p.mouse.down()
    await p.mouse.move(...await point(155,223))
    await p.mouse.up()
    await click('area-protect')
    const rect=136*192
    const cells=384*256
    const area=async()=>Number((await p.textContent('#zoneArea')).replaceAll(',',''))
    assert.equal(await area(),rect)
    await zone(0).click()
    const size=async n=>assert((await zone(0).innerText()).replaceAll(',','').includes(n+' 格'))
    await click('zoneCut')
    await size(cells-rect)
    await click('zoneAdd')
    await size(cells)
    await click('zoneReplace')
    await size(rect)
    await p.fill('#zoneName','西岸')
    await click('zoneSave')
    await click('clearRange')
    assert.equal(await area(),0)
    await zone(0,'mask').click()
    assert.equal(await area(),rect)
    await click('clearRange')

    await click('mode-world')
    await p.fill('#worldSeed','西岸保護 5B')
    await click('generate')
    await ready()
    await click('applyWorld')
    await ready()
    await click('mode-edit')
    const changed=await image()
    let outside=0
    for(let y=0;y<256;y++)for(let x=0;x<384;x++){
      if(pixel(changed,x,y)===pixel(original,x,y)) continue
      assert(x<20||x>155||y<32||y>223,'保護範圍內不應改變 '+x+','+y)
      outside++
    }
    assert(outside>1000)
    console.log('海陸與水深重疊、略過衝突、停用、手動覆寫、修改範圍、生成保留',rect,'格，區外改變',outside,'格')

    const [download]=await Promise.all([p.waitForEvent('download'),click('saveConfig')])
    const buffer=fs.readFileSync(await download.path())
    await p.reload()
    await ready()
    await p.setInputFiles('#configFile',{name:'西岸.wblab',mimeType:'application/octet-stream',buffer})
    await p.locator('#area-protect').waitFor()
    assert((await image()).data.equals(changed.data))
    await click('area-protect')
    await size(rect)
    assert.match(await zone(0).innerText(),/西岸/)
    assert.equal(await zone(2,'toggle').getAttribute('aria-pressed'),'false')
    await zone(0).click()
    assert.equal(await p.getAttribute('#zoneScope2','aria-pressed'),'true')
    await click('zoneDelete')
    assert.equal(await p.locator('#zoneList [data-zone]').count(),2)
    await click('undo')
    await size(rect)
    await p.setViewportSize({width:360,height:760})
    const panel=p.locator('#protectionPanel')
    await panel.waitFor({state:'hidden'})
    await click('area-protect')
    await panel.waitFor({state:'visible'})
    assert(await panel.evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1))
    await size(rect)
    assert.deepEqual(errors,[])
    console.log('Studio protection PASS 工程重開、範圍與權限保存、刪除復原、窄螢幕')
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
