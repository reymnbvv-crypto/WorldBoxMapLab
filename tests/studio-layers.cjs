'use strict'
// 在同一底圖上疊加相反的海陸手繪，從畫布實際收到的遊戲地格驗證圖層順序。
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'

async function main() {
  const browser=await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH} : {channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const page=await browser.newPage({viewport:{width:1440,height:960}})
    page.setDefaultTimeout(60000)
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',m=>{if (m.type()==='error') errors.push(m.text())})
    await page.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
      proto.drawImage=function(source,...args) {
        if (this.canvas.id==='map' && args.length===4) {
          const [x,y,w,h]=args
          window.terrain={source,x,y,w,h}
        }
        return draw.call(this,source,...args)
      }
    })
    const click=s=>page.click(s)
    const layers='#editLayers [data-kind=layer]'
    const group='#editLayers [data-kind=group]'
    const child=layers+'[data-parent]'
    const first=layers+'[data-id=first]'
    const current='#editLayers [aria-current=true]'
    const count=async n=>assert.equal(Number(await page.textContent('#brushCount')),n)
    const rename=async (name,key)=>{
      await click('#layerRename')
      await page.fill('#layerName',name)
      if (key) await page.press('#layerName','Enter')
      else await click('#layerNameSave')
      assert.equal(await page.textContent(current+' [data-select] span'),name)
    }
    const pixel=dx=>page.evaluate(dx=>{
      const {source}=window.terrain
      const ctx=source.getContext('2d')
      return Array.from(ctx.getImageData(source.width/2+dx,source.height/2,1,1).data)
    },dx)
    async function mark(dx) {
      const [x,y]=await page.evaluate(dx=>{
        const {source,x,y,w,h}=window.terrain
        const r=document.querySelector('#map').getBoundingClientRect()
        return [r.left+x+w/2+(dx+.5)*w/source.width,r.top+y+h/2+.5*h/source.height]
      },dx)
      await page.mouse.click(x,y)
    }

    await page.goto(url)
    await page.locator('#map').waitFor()
    await page.locator('#busy').waitFor({state:'hidden'})
    await click('#mode-edit')
    await click('#paint-land')
    await page.fill('#brushSize','1')
    await page.locator('#brushSize').blur()
    await mark(0)
    await count(1)
    const land=await pixel(0)
    await click('#layerGroup')
    await rename('海岸',true)
    await click('#layerAdd')
    await rename('海峽')
    await click('#paint-sea')
    await mark(0)
    await mark(1)
    await count(2)
    const sea=await pixel(0)
    assert.notDeepEqual(land,sea)
    assert.deepEqual(await pixel(1),sea)

    // 關閉可見性只影響合成。父層鎖定時，子層不能落筆、移動或刪除。
    await click(group+' [data-eye]')
    assert.deepEqual(await pixel(0),land)
    await click('#undo')
    assert.deepEqual(await pixel(0),sea)
    await click('#redo')
    assert.deepEqual(await pixel(0),land)
    await click(group+' [data-eye]')
    await click(group+' [data-lock]')
    await click('#paint-land')
    await mark(0)
    assert.deepEqual(await pixel(0),sea)
    assert(await page.isDisabled('#layerParent') && await page.isDisabled('#layerRemove'))
    await click(group+' [data-lock]')
    await click(child+' [data-lock]')
    await click(group+' [data-select]')
    assert(await page.isDisabled('#layerMerge') && await page.isDisabled('#layerRemove'))
    await click(child+' [data-lock]')
    await click(child+' [data-eye]')
    assert(await page.isDisabled('#layerMerge') && await page.isDisabled('#layerRemove'))
    await click(child+' [data-eye]')
    await click(group+' [data-fold]')
    assert.equal(await page.locator(child).count(),0)
    await click(group+' [data-fold]')

    // 修改副本不可改到本體。刪除群組經過復原、重做後需保持獨立。
    await click('#layerCopy')
    assert.equal(await page.locator(group).count(),2)
    await page.locator(child+' [data-select]').first().click()
    await click('#paint-erase')
    await mark(0)
    await count(1)
    assert.deepEqual(await pixel(0),sea)
    await page.locator(group+' [data-select]').first().click()
    await click('#layerRemove')
    await click('#undo')
    assert.equal(await page.locator(group).count(),2)
    await click('#redo')
    await click(child+' [data-select]')
    await count(2)

    // 拖曳到群組，再用平板可操作的按鈕與選單調整順序及歸屬。
    const id=await page.getAttribute(group,'data-id')
    await page.dragAndDrop(first+' [draggable=true]',group)
    assert.equal(await page.getAttribute(first,'data-parent'),id)
    assert.deepEqual(await pixel(0),land)
    await click('#layerDown')
    assert.deepEqual(await pixel(0),sea)
    await click('#layerUp')
    assert.deepEqual(await pixel(0),land)
    await page.selectOption('#layerParent','')
    assert.equal(await page.getAttribute(first,'data-parent'),null)
    await page.selectOption('#layerParent',id)
    await click('#layerMerge')
    await count(2)
    assert.deepEqual(await pixel(0),land)
    assert.deepEqual(await pixel(1),sea)
    await click('#undo')
    assert.equal(await page.locator(child).count(),2)
    await click(group+' [data-select]')
    await click('#layerMerge')
    assert.equal(await page.locator(group).count(),0)
    assert(await page.isDisabled('#layerRemove'))
    await count(2)
    assert.deepEqual(await pixel(0),land)
    assert.deepEqual(await pixel(1),sea)
    await click('#layerCopy')
    await rename('海岸與島群'.repeat(9))
    await page.setViewportSize({width:356,height:720})
    await page.locator('#layerAdd').waitFor({state:'hidden'})
    await click('#togglePanel')
    await page.locator('#editLayers').waitFor()
    assert(await page.locator('#editLayers').evaluate(el=>el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1))
    assert.deepEqual(errors,[])
    console.log('Studio layers PASS 多層地格、編組拖曳、鎖定、隱藏、複製、合併、刪除、復原及窄螢幕')
  } finally { await browser.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1})
