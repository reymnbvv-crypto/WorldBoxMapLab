'use strict'
// 用原版地格作對照，不引用編輯器的合成或座標換算函式。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {gunzipSync,gzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
const {generate}=require('./terrain66.cjs')
const check=require('./check-export.cjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/studio/'
const baseline=require('../docs/east-asia.json')
const base=generate.restore(baseline).selected.data
const picture=fs.readFileSync(require.resolve('../docs/terrain.png'))
const grass='soil_low:grass_low'

async function main(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try{
    const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
    p.setDefaultTimeout(45000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
      proto.drawImage=function(image,...rect){
        if(this.canvas.id==='map'&&rect.length===4){window.layer=image;window.rect=rect}
        return draw.call(this,image,...rect)
      }
    })
    const click=id=>p.click('#'+id)
    async function ready(){
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      assert.deepEqual(errors,[])
    }
    async function point(x,y){
      return p.evaluate(([x,y])=>{
        const [l,t,w,h]=window.rect,c=window.layer
        const b=document.getElementById('map').getBoundingClientRect()
        return [b.x+l+(x+.5)*w/c.width,b.y+t+(c.height-y-.5)*h/c.height]
      },[x,y])
    }
    const tap=async(x,y)=>p.mouse.click(...await point(x,y))
    const count=async n=>assert.equal(await p.textContent('#brushCount'),String(n))
    async function download(id){
      const [d]=await Promise.all([p.waitForEvent('download'),click(id)])
      return fs.readFileSync(await d.path())
    }
    async function load(buffer,name='畫島.wblab'){
      await p.setInputFiles('#configFile',{name,mimeType:'application/octet-stream',buffer})
      await ready()
    }
    async function pixels(){
      await ready()
      return PNG.sync.read(Buffer.from(await p.evaluate(()=>window.layer.toDataURL().split(',')[1]),'base64'))
    }
    async function verify(target){
      const shown=await pixels()
      await click('generatorExport')
      await p.selectOption('#saveLayout','flat')
      const files=await check(await download('confirmExport'),target)
      assert(PNG.sync.read(files['preview.png']).data.equals(shown.data))
      await click('closeDialog')
      if(process.env.STUDIO_SHOTS) fs.writeFileSync(process.env.STUDIO_SHOTS+'/editor-'+target.w+'.png',files['preview.png'])
    }

    await p.goto(url)
    await ready()
    await click('mode-edit')
    assert.equal(await p.inputValue('#brushSize'),'1')
    const tree=base.plants.indexOf(1),ice=[...base.ice][0]
    assert(tree>=0&&ice>=0)
    await click('paint-sea')
    for(const i of [tree,ice]) await tap(i%base.w,Math.floor(i/base.w))
    await count(2)
    const painted=await pixels()
    await click('previewLayer')
    await p.locator('#layerOpacity').press('Home')
    const clear=await pixels()
    assert(!clear.data.equals(painted.data))
    assert(clear.data.equals(PNG.sync.read(picture).data))
    await p.locator('#layerOpacity').press('End')
    assert((await pixels()).data.equals(painted.data))
    await click('previewLayer')
    await click('expandWorld')
    for(let i=0;i<4;i++) await p.fill('#edge'+i,'1')
    await click('applyCanvas')
    await ready()
    const w=base.w+128,h=base.h+128
    const offset=i=>(Math.floor(i/base.w)+64)*w+i%base.w+64
    const tiles=new Uint16Array(w*h).fill(base.map.indexOf('deep_ocean'))
    const plants=new Uint8Array(w*h)
    for(let i=0;i<base.tiles.length;i++) if(i!==tree&&i!==ice) {
      tiles[offset(i)]=base.tiles[i]
      plants[offset(i)]=base.plants[i]
    }
    const expected={...base,w,h,tiles,plants,plantCount:base.plantCount-1,ice:new Set([...base.ice].filter(i=>i!==ice).map(offset))}
    await verify(expected)
    await click('undo')
    await click('paint-release')
    for(const i of [tree,ice]) await tap(i%base.w,Math.floor(i/base.w))
    await count(0)
    await verify(base)
    console.log('擴充四邊、植被及冰雪、交回生成、遊戲地格與五檔通過')

    await click('newBlank')
    await p.fill('#edge0','2')
    await p.fill('#edge1','2')
    await p.fill('#blankName','島嶼練習')
    await click('applyCanvas')
    await ready()
    await click('paint-land')
    for(let i=0;i<16;i++) await tap(40+i,64)
    await count(16)
    await click('layerGroup')
    await click('layerAdd')
    await click('paint-sea')
    await tap(43,64)
    await click('brush-square')
    await p.fill('#brushSize','3')
    await click('paint-land')
    await tap(76,62)
    await click('undo')
    await count(1)
    await click('plus')
    await click('grid')
    const a=await pixels(),rect=await p.evaluate(()=>window.rect)
    assert.equal(a.width,128)
    const value=await download('saveConfig')
    const doc=JSON.parse(gunzipSync(value))
    assert.equal(doc.format,'WorldBoxMapLab.project')
    assert.equal(doc.future.length,1)
    assert(doc.past.length>=20)
    assert(doc.view.grid)
    assert.equal(Buffer.from(doc.base.cells,'base64').length,base.tiles.length*2)
    assert.equal(doc.brush.size,3)
    await p.reload()
    await ready()
    await load(value)
    await count(1)
    assert.equal(await p.inputValue('#brushSize'),'3')
    assert.equal(await p.getAttribute('#brush-square','aria-pressed'),'true')
    assert.equal(await p.getAttribute('#grid','aria-pressed'),'true')
    assert.deepEqual(await p.evaluate(()=>window.rect),rect)
    assert(a.data.equals((await pixels()).data))
    await click('redo')
    await count(10)
    const small=new Uint16Array(128*128)
    for(let i=40;i<56;i++)if(i!==43)small[64*128+i]=1
    for(let y=61;y<=63;y++) small.fill(1,y*128+75,y*128+78)
    await verify({w:128,h:128,name:'島嶼練習',map:['deep_ocean',grass],tiles:small,ice:new Set()})
    await click('fileMenu')
    const json=await download('saveJson')
    assert.equal(JSON.parse(json).past.length,0)
    assert(!JSON.parse(json).picture)
    await click('undo')
    for(let i=0;i<19;i++) await click('undo')
    await count(0)
    await load(json,'精簡.json')
    await count(10)
    assert(await p.isDisabled('#undo'))
    const wrong=structuredClone(doc)
    wrong.layers.find(l=>l.tiles.length).tiles[0][1]=999999
    await load(gzipSync(JSON.stringify(wrong)))
    assert.match(await p.getByRole('alert').innerText(),/索引/)
    await count(10)
    await load(value.subarray(0,60))
    assert.match(await p.getByRole('alert').innerText(),/工程檔/)
    await count(10)
    console.log('空白世界、二十步復原、重做分支、視角、圖層群組、設定檔重播及壞檔隔離通過')

    await p.reload()
    await ready()
    await click('mode-edit')
    await click('paint-land')
    await tap(12,15)
    await click('mode-world')
    await p.fill('#worldSeed','手繪保留 5A')
    await click('generate')
    await ready()
    await click('applyWorld')
    await ready()
    await click('mode-edit')
    await count(1)
    const changed=await pixels()
    const pixel=(c,x,y)=>c.data.readUInt32BE(4*((c.height-1-y)*c.width+x))
    assert.equal(pixel(changed,12,15),0x7eaf46ff)
    await click('undo')
    await ready()
    await count(1)
    await click('undo')
    await count(0)
    assert((await pixels()).data.equals(PNG.sync.read(picture).data))
    await click('mode-import')
    await p.setInputFiles('#imageFile',{name:'本機圖片.png',mimeType:'image/png',buffer:picture})
    await p.locator('#applyImage:enabled').waitFor()
    await click('applyImage')
    await p.locator('#workSeaMode').waitFor()
    await ready()
    await click('mode-edit')
    await tap(64,64)
    await count(1)
    const original=await download('saveConfig')
    const saved=JSON.parse(gunzipSync(original))
    assert(Buffer.from(saved.picture,'base64').equals(picture))
    assert(!JSON.stringify(saved).includes('本機圖片.png'))
    await p.reload()
    await ready()
    await load(original)
    await count(1)
    await click('mode-ocean')
    await click('returnImport')
    await p.locator('#advanced-applyImage:enabled').waitFor()
    assert.deepEqual(errors,[])
    console.log('Studio project PASS 圖片工程包含原圖，重開後可返回辨識')
  }finally{await browser.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1})
