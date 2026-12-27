'use strict';
// G59 新工作區。量測 drawImage 實際繪製位置，不以元件內部狀態代替座標驗證。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {chromium} = require('playwright')
const sample = require('../docs/peninsula.json')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'
const near = (v, n) => assert(Math.abs(v - n) < .001, v + ' ≠ ' + n)

async function run() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? {executablePath:process.env.CHROMIUM_PATH}
    : {channel:process.env.MAPLAB_BROWSER || undefined})
  try {
    const p = await browser.newPage({viewport:{width:1654,height:990},hasTouch:true,deviceScaleFactor:1.5})
    const errors = []
    p.on('pageerror', e => errors.push(e.message))
    p.on('console', m => { if (m.type()==='error') errors.push(m.text()) })
    await p.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype, draw = proto.drawImage
      proto.drawImage = function (image,...args) {
        if (this.canvas.id === 'map' && args.length===4) {
          const [x,y,W,H] = args
          window.paintedView = {x,y,W,H,w:image.width,h:image.height,smoothed:this.imageSmoothingEnabled}
        }
        return draw.call(this,image,...args)
      }
    })
    const map = p.locator('#map')
    async function ready() {
      await map.waitFor({state:'visible'})
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.waitForFunction(() => window.paintedView)
    }
    async function frame() {
      await p.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))))
      const rect = await map.boundingBox(), b = await p.evaluate(() => window.paintedView)
      const scale = b.W / b.w
      near(scale, b.H / b.h)
      assert(!b.smoothed)
      return {...b,...rect,left:rect.x,top:rect.y,x:b.x,y:b.y,scale,
        cx:(rect.width / 2 - b.x) / scale,cy:(rect.height / 2 - b.y) / scale}
    }
    async function centered(x,y) {
      const b = await frame()
      near(b.cx,x+.5)
      near(b.cy,b.h-y-.5)
    }
    async function coords(x,y) {
      const read = async id => Number((await p.innerText(id)).match(/\d+/)?.[0])
      await frame()
      assert.deepEqual([await read('#coordX'),await read('#coordY')],[x,y])
      assert((await p.innerText('#tileInfo')).trim())
    }
    async function fit(selector='#fit') {
      if (selector==='0') await map.press('0')
      else await p.click(selector)
      const b = await frame()
      near(b.cx,b.w / 2)
      near(b.cy,b.h / 2)
      near(b.scale,Math.min(b.width/b.w,b.height/b.h))
      assert.equal(await p.innerText('#scale'),'100%')
      return b
    }
    async function wheel(delta,label) {
      await p.mouse.wheel(0,delta)
      await p.waitForFunction(v => document.getElementById('scale').textContent===v,label)
    }
    async function corners(steps) {
      for (const [u,v] of [[1,1],[-1,1],[-1,-1],[1,-1]]) {
        const b = await fit(), X = b.left+b.width/2, Y = b.top+b.height/2
        if (steps<0) {
          await p.click('#minus')
          await p.mouse.move(X,Y)
          await wheel(-100,'86%')
        } else {
          for(let i=0;i<steps;i++) await p.click('#plus')
        }
        const {W,H,w,h} = await frame()
        // 從小地圖外起拖。連續事件應以最新的視野中心為準。
        const repeat = Math.ceil(Math.max(W/b.width,H/b.height))
        for (let j=0;j<repeat;j++) {
          await p.mouse.move(X-u*b.width*.27,Y-v*b.height*.27)
          await p.mouse.down()
          await p.mouse.move(X+u*b.width*.27,Y+v*b.height*.27,{steps:3})
          await p.mouse.up()
        }
        const x=u>0?0:w-1, y=v>0?h-1:0
        await centered(x,y)
        await p.mouse.move(Math.round(X),Math.round(Y))
        await coords(x,y)
      }
    }

    await p.goto(url)
    await ready()
    await corners(0)
    await p.setInputFiles('#configFile',path.resolve(__dirname,'../docs/peninsula.json'))
    await p.waitForFunction(seed => document.getElementById('project')?.textContent.includes(seed),sample.settings.seed)
    await ready()
    const a = await fit()
    assert.deepEqual([a.w,a.h],[384,256])
    const X = Math.round(a.left + a.x + a.scale/2), Y = Math.round(a.top + a.y + a.scale/2)
    await p.mouse.move(X,Y)
    for(const [delta,label] of [[-100,'120%'],[100,'100%']]) {
      await wheel(delta,label)
      const b=await frame()
      near((X-a.left-a.x)/a.scale,(X-b.left-b.x)/b.scale)
      near((Y-a.top-a.y)/a.scale,(Y-b.top-b.y)/b.scale)
      await coords(0,255)
    }
    for (const steps of [-1,0,2,4]) await corners(steps)

    const b = await frame(), mx = Math.round(b.left+b.width/2), my = Math.round(b.top+b.height/2)
    await p.mouse.move(mx,my)
    await p.mouse.down()
    await p.mouse.move(mx+80,my)
    await p.mouse.move(mx+68,my)
    near((await frame()).x,b.x-12)
    await p.mouse.move(mx+81,my)
    await p.mouse.up()
    await p.click('#grid')
    assert.match(await p.getAttribute('#grid','title'),/每 1 格/)
    await p.selectOption('#view','height')
    await centered(0,0)
    for (const id of ['#full','#full','#togglePanel','#togglePanel']) {
      await p.click(id)
      await centered(0,0)
    }
    await p.click('#grid')
    await p.selectOption('#view','terrain')
    await map.press('ArrowRight')
    await centered(1,0)
    await map.press('ArrowLeft')
    await centered(0,0)
    await map.press('Escape')
    await fit('0')
    const mid = await frame()
    await p.mouse.click(mid.left+mid.width*.5,mid.top+mid.height*.5)
    await p.locator('#pointerTip').waitFor()
    const locked = await p.innerText('#pointerTip')
    await p.mouse.move(mx+35,my+50)
    assert.equal(await p.innerText('#pointerTip'),locked)
    await map.press('Escape')
    await p.locator('#pointerTip').waitFor({state:'hidden'})

    await p.setViewportSize({width:360,height:800})
    const phone = await fit('#scale')
    const session = await p.context().newCDPSession(p)
    const touch = (type,x,y) => session.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y}]})
    await touch('touchStart',phone.left+phone.width*.17,phone.top+phone.height*.17)
    await touch('touchMove',phone.left+phone.width*.85,phone.top+phone.height*.85)
    await touch('touchEnd')
    await centered(0,255)
    await p.click('#plus')
    await centered(0,255)
    await p.setViewportSize({width:1366,height:900})
    await centered(0,255)
    const moved = await frame()
    await p.mouse.click(moved.left+moved.width*.25,moved.top+moved.height*.25)
    await p.locator('#pointerTip').waitFor({state:'hidden'})
    const [file] = await Promise.all([p.waitForEvent('download'),p.click('#saveConfig')])
    assert.deepEqual(JSON.parse(fs.readFileSync(await file.path(),'utf8')),sample)
    assert.deepEqual(errors,[])
    console.log('G59 Studio PASS 四角、縮放、反向拖曳、圖層、鎖格、觸控、視窗、設定重現')
  } finally {
    await browser.close()
  }
}
run().catch(err=>{console.error(err);process.exitCode=1})
