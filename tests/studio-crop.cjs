'use strict'
// 從 v0.16.0 的遊戲地格計算答案，不依賴編輯器的裁切、分頁與合成函式。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {gunzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
const {generate}=require('./terrain66.cjs')
const check=require('./check-export.cjs')
const input=require('../docs/east-asia.json')
const source=generate.restore(input).selected.data
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/studio/'

function expected(keep) {
  const w=320,h=256,tiles=new Uint16Array(w*h).fill(source.map.indexOf('deep_ocean'))
  const ice=new Set(),plants=new Uint8Array(w*h)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    if(!keep&&(x>=300||y<22||y>=222))continue
    const i=y*source.w+x+45,j=y*w+x
    tiles[j]=source.tiles[i]
    plants[j]=source.plants[i]
    if(source.ice.has(i))ice.add(j)
  }
  return {...source,w,h,tiles,plants,ice,plantCount:plants.reduce((a,b)=>a+b,0)}
}
async function main() {
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p=await browser.newPage({viewport:{width:1440,height:900}})
    p.setDefaultTimeout(60000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
      proto.drawImage=function(source,...args){
        if(this.canvas.id==='map'&&args.length===4){window.mapImage=source;window.rect=args}
        return draw.call(this,source,...args)
      }
    })
    const click=id=>p.click('#'+id)
    async function ready() {
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      assert.deepEqual(errors,[])
    }
    const point=(x,y)=>p.evaluate(([a,b])=>{
      const [l,t,w,h]=window.rect,c=window.mapImage
      const r=document.querySelector('#map').getBoundingClientRect()
      return [r.x+l+(a+.5)*w/c.width,r.y+t+(c.height-b-.5)*h/c.height]
    },[x,y])
    const draw=async(x0,y0,x1,y1)=>{
      await p.mouse.move(...await point(x0,y0))
      await p.mouse.down()
      await p.mouse.move(...await point(x1,y1),{steps:5})
      await p.mouse.up()
      await ready()
    }
    async function download(id){
      const [d]=await Promise.all([p.waitForEvent('download'),click(id)])
      return fs.readFileSync(await d.path())
    }
    async function pixels() {
      await ready()
      return PNG.sync.read(Buffer.from(await p.evaluate(()=>window.mapImage.toDataURL().split(',')[1]),'base64'))
    }
    async function verify(keep) {
      const shown=await pixels()
      assert.deepEqual([shown.width,shown.height],[320,256])
      await click('generatorExport')
      await p.selectOption('#saveLayout','flat')
      const files=await check(await download('confirmExport'),expected(keep))
      assert(PNG.sync.read(files['preview.png']).data.equals(shown.data))
      if(process.env.STUDIO_SHOTS)fs.writeFileSync(process.env.STUDIO_SHOTS+'/crop-'+(keep?'keep':'fill')+'.png',files['preview.png'])
      await click('closeDialog')
    }
    await p.goto(url)
    const original=await pixels()
    await click('mode-edit')
    await click('area-select')
    await draw(45,22,344,221)
    await p.fill('#selectionName','裁切範圍')
    await click('saveSelection')
    await click('area-protect')
    await p.fill('#zoneName','島鏈')
    await click('zoneAll')
    await click('zoneSave')
    await click('area-crop')
    assert.equal(await p.inputValue('#crop-w'),'300')
    assert.equal(await p.inputValue('#crop-h'),'200')
    await p.fill('#crop-w','128')
    assert(await p.isDisabled('#applyCrop'))
    await p.fill('#crop-w','300')
    if(process.env.STUDIO_SHOTS)await p.screenshot({path:process.env.STUDIO_SHOTS+'/crop-dialog.png'})
    await click('applyCrop')
    await verify(true)
    await click('undo')
    assert((await pixels()).data.equals(original.data))
    await click('area-crop')
    await p.selectOption('#cropFill','1')
    await p.setViewportSize({width:360,height:720})
    assert(await p.locator('dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await p.setViewportSize({width:1440,height:900})
    await click('applyCrop')
    await verify(false)
    const cropped=await pixels()
    await click('expandWorld')
    await p.fill('#edge1','0')
    await p.fill('#edge2','1')
    await p.fill('#edge3','1')
    await click('applyCanvas')
    const large=await pixels()
    assert.deepEqual([large.width,large.height],[384,320])
    for(let i=0;i<256;i++) {
      const start=4*(i*384+64)
      assert(large.data.subarray(start,start+1280).equals(cropped.data.subarray(i*1280,(i+1)*1280)))
    }
    const value=await download('saveConfig'),doc=JSON.parse(gunzipSync(value))
    assert.equal(doc.version,4)
    const sheet=doc.sheets[doc.present.sheet]
    assert.equal(sheet.zones[0].name,'島鏈')
    assert.equal(sheet.named[0].name,'裁切範圍')
    await p.reload()
    await ready()
    await p.setInputFiles('#configFile',{name:'裁切.wblab',mimeType:'application/octet-stream',buffer:value})
    await p.locator('#brushSize').waitFor()
    assert((await pixels()).data.equals(large.data))
    await click('area-select')
    await p.locator('#namedSelections button').first().click()
    assert.equal((await p.innerText('#selectionCount')).replace(/\D/g,''),'60000')
    await click('paint-land')
    await p.mouse.click(...await point(70,90))
    assert.equal(await p.innerText('#brushCount'),'0')
    await click('undo') // 解除命名選區
    await click('undo') // 回到裁切結果
    assert((await pixels()).data.equals(cropped.data))
    await click('undo')
    assert((await pixels()).data.equals(original.data))
    assert.deepEqual(errors,[])
    console.log('Studio crop PASS 區塊補齊、手動保護、原地形與填色、逐格及冰雪植被核對、擴充、選區和保護區重開與復原')
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
