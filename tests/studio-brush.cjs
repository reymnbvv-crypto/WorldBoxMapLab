'use strict'
// 直接查看地格來源與繪圖座標。游標預覽及未完成的一筆均不應改動地格。
const assert = require('node:assert/strict')
const {chromium} = require('playwright')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'
async function main() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH}
    : {channel:process.env.MAPLAB_BROWSER || undefined})
  try {
    const p = await browser.newPage({viewport:{width:1440,height:900},hasTouch:true,deviceScaleFactor:1.5})
    const errors = []
    p.on('pageerror', e=>errors.push(e.message))
    p.on('console', m=>{ if (m.type()==='error') errors.push(m.text()) })
    await p.addInitScript(()=>{
      const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage
      proto.drawImage = function(image,...args) {
        if (this.canvas.id==='map' && args.length===4) {
          const [x,y,W,H] = args
          window.drawn = {x,y,W,H,w:image.width,h:image.height}
          window.terrain = image
        }
        return draw.call(this,image,...args)
      }
    })
    await p.goto(url)
    const map = p.locator('#map')
    await map.waitFor()
    await p.locator('#busy').waitFor({state:'hidden'})
    await p.click('#mode-edit')
    await p.click('#paint-land')
    const size = p.locator('#brushSize')
    await size.fill('1')
    await size.blur()
    async function frame() {
      await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
      const rect = await map.boundingBox()
      const b = await p.evaluate(()=>window.drawn)
      const scale = b.W/b.w
      return {...b,scale,rect,X:rect.x+rect.width/2,Y:rect.y+rect.height/2,
        at:(x,y)=>[rect.x+b.x+scale*(x+.5),rect.y+b.y+scale*(b.h-y-.5)]}
    }
    async function count(n) {
      const current = await p.locator('#brushCount').textContent()
      assert.equal(Number(current.replace(/,/g,'')),n,'筆刷地格數為 '+current+'，預期 '+n)
    }
    await count(0)
    // 右鍵在全圖倍率即可將四角全部拉至中心，過程中不必抬筆切到另一個工具。
    for (const [u,v] of [[1,1],[-1,1],[-1,-1],[1,-1]]) {
      await p.click('#fit')
      const {rect,X,Y,w,h} = await frame()
      await p.mouse.move(X-u*rect.width*.27,Y-v*rect.height*.27)
      await p.mouse.down({button:'right'})
      await p.mouse.move(X+u*rect.width*.27,Y+v*rect.height*.27,{steps:3})
      await p.mouse.up({button:'right'})
      const corner = await frame()
      const [cx,cy] = corner.at(u>0?0:w-1,v>0?h-1:0)
      assert(Math.hypot(X-cx,Y-cy)<.01)
      await count(0)
      await p.mouse.click(X,Y)
      await count(1)
      await p.click('#undo')
      await count(0)
    }
    await p.click('#fit')
    for (let i=0;i<4;i++) await p.click('#plus')
    const {w,h,at} = await frame(), x=w/2, y=h/2
    const pixel = () => p.evaluate(([i,j])=>{
      const c = window.terrain
      return Array.from(c.getContext('2d').getImageData(i,c.height-j-1,1,1).data)
    },[x,y])
    const initial = await pixel()
    if (initial.join(',')==='126,175,70,255') await p.click('#paint-sea')
    await p.mouse.move(...at(x,y))
    await p.mouse.down()
    await count(0)
    assert.deepEqual(await pixel(),initial)
    await p.mouse.up()
    await count(1)
    const changed = await pixel()
    assert.notDeepEqual(changed,initial)
    await p.click('#undo')
    await count(0)
    assert.deepEqual(await pixel(),initial)
    await p.click('#redo')
    await count(1)
    assert.deepEqual(await pixel(),changed)
    await p.click('#paint-erase')
    await p.mouse.click(...at(x,y))
    await count(0)
    assert.deepEqual(await pixel(),initial)

    // 一次快速拉過 21 格，再回頭重疊 10 格，整條線只能算一次。
    await p.click('#paint-land')
    await p.mouse.move(...at(x-10,y))
    await p.mouse.down()
    await p.mouse.move(...at(x+10,y))
    await p.mouse.move(...at(x,y))
    await p.mouse.up()
    await count(21)
    await p.keyboard.down('Shift')
    await p.mouse.click(...at(x,y+8))
    await p.keyboard.up('Shift')
    await count(29)
    await p.click('#undo')
    await count(21)
    await p.click('#undo')
    await count(0)
    await p.mouse.move(...at(x,y))
    await p.mouse.down()
    await p.mouse.move(...at(x+10,y))
    await p.keyboard.press('Escape')
    await p.mouse.up()
    await count(0)
    const zoom = await p.innerText('#scale')
    await p.keyboard.down('Shift')
    await p.mouse.wheel(0,-100)
    await p.keyboard.up('Shift')
    await p.waitForFunction(()=>document.getElementById('brushSize').value==='2')
    assert.equal(await p.innerText('#scale'),zoom)
    await size.fill('5')
    await size.blur()
    for (const [shape,area] of [['square',25],['diamond',13],['circle',21]]) {
      await p.click('#brush-'+shape)
      await p.mouse.click(...at(x,y))
      await count(area)
      await p.click('#undo')
      await count(0)
    }
    await size.fill('1')
    await size.blur()

    // 第二指觸碰時，尚未提交的第一筆必須丟棄，不得留下額外地格或歷史。
    await p.click('#fit')
    const {X,Y} = await frame()
    const session = await p.context().newCDPSession(p)
    const touch = (type,...positions)=>session.send('Input.dispatchTouchEvent',{
      type,touchPoints:positions.map((dx,id)=>({x:X+dx,y:Y,id:id+1}))
    })
    await touch('touchStart',-45)
    await touch('touchMove',-50)
    await touch('touchStart',-50,50)
    await touch('touchMove',-110,110)
    await touch('touchEnd')
    await frame()
    assert(Number.parseInt(await p.innerText('#scale'))>100)
    await count(0)
    await touch('touchStart',0)
    await touch('touchEnd')
    await count(1)
    await p.click('#undo')
    await count(0)
    await touch('touchStart',0)
    await touch('touchMove',65)
    await touch('touchCancel')
    await count(0)
    await p.click('#paint-sample')
    await touch('touchStart',-45)
    await touch('touchStart',-45,45)
    await touch('touchMove',-65,65)
    await touch('touchEnd')
    await count(0)
    assert.equal(await p.getAttribute('#paint-sample','aria-pressed'),'true')
    await p.click('#paint-land')
    await p.locator('details').filter({has:p.locator('#penOnly')}).locator('summary').click()
    await p.check('#penOnly')
    const view = await frame()
    await touch('touchStart',0)
    await touch('touchMove',55)
    await touch('touchEnd')
    await count(0)
    assert((await frame()).x > view.x + 50)
    assert.deepEqual(errors,[])
    console.log('Studio brush PASS 四角自由平移、1×1 格、逐格補線、直線、取消、復原、觸控')
  } finally { await browser.close() }
}
main().catch(e=>{console.error(e);process.exitCode=1})
