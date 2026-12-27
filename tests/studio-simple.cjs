'use strict'
// 以全山地底圖與 5D 低土世界的山地筆觸檢查簡易自然化、候選、選區、路徑與保留。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {gunzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
require('./terrain66.cjs')
const check=require('./check-export.cjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'
const mountain=new Set([0x5b5e5cff,0x414545ff,0x333333ff,0xfcfdfdff])
const pixel=(pic,x,y)=>pic.data.readUInt32BE(((127-y)*192+x)*4)
const mask=pic=>Buffer.from(Array.from({length:192*128},(_,i)=>+mountain.has(pic.data.readUInt32BE(i*4))))

// 獨立讀取手繪層與生成層，核對匯出的遊戲世界與實際地格。
function expected(doc) {
  const s=doc.sheets[doc.present.sheet],{name,w,h}=s
  const tiles=new Uint16Array(w*h),ice=new Set(),plants=new Uint8Array(w*h)
  const map=[doc.inks[5]]
  assert(doc.fills[s.fill].every(t=>t===5))
  for(const id of s.layers.slice().reverse()){
    const l=doc.layers[id]
    for(const [k,page] of l.tiles){
      const a=Buffer.from(doc.pages[page],'base64'),d=l.detail?.find(row=>row[0]===k)
      const b=d&&Buffer.from(doc.attributes[d[1]],'base64')
      for(let j=0;j<a.length;j++)if(a[j]){
        const i=(Math.floor(k/3)*64+(j>>6))*w+k%3*64+(j&63)
        const code=doc.inks[a[j]]
        if(!map.includes(code))map.push(code)
        tiles[i]=map.indexOf(code)
        if(b&&b[4*j]&2)ice.add(i)
        else ice.delete(i)
      }
    }
  }
  return {name,w,h,tiles,map,ice,plants}
}

async function main(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try{
    const p=await browser.newPage({viewport:{width:1440,height:960}})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const draw=CanvasRenderingContext2D.prototype.drawImage
      CanvasRenderingContext2D.prototype.drawImage=function(surface,...args){
        if(this.canvas.id==='map'&&args.length===4)window.seen={surface,args}
        return draw.call(this,surface,...args)
      }
    })
    const click=id=>p.click('#'+id)
    const choose=(id,v)=>p.selectOption('#'+id,String(v))
    const ready=async()=>{
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
      assert.deepEqual(errors,[])
    }
    const shot=async name=>{
      if(process.env.STUDIO_SHOTS)await p.screenshot({path:process.env.STUDIO_SHOTS+'/simple-'+name+'.png'})
    }
    const savePic=(name,data)=>{
      if(process.env.STUDIO_SHOTS)fs.writeFileSync(process.env.STUDIO_SHOTS+'/simple-'+name+'.png',data)
    }
    const screen=async name=>{
      await ready()
      const data=Buffer.from(await p.evaluate(()=>window.seen.surface.toDataURL().split(',')[1]),'base64')
      if(name)savePic(name,data)
      return PNG.sync.read(data)
    }
    const download=async id=>{
      const [file]=await Promise.all([p.waitForEvent('download'),click(id)])
      return fs.readFileSync(await file.path())
    }
    const candidates=async target=>{
      await p.locator('#nature-apply:enabled').waitFor()
      assert.equal(await p.inputValue('#nature-target'),target)
      assert.equal(await p.locator('#nature-results canvas').count(),3)
    }
    await p.goto(url)
    await ready()
    await click('mode-edit')
    const blank=async ink=>{
      await click('newBlank')
      await p.fill('#edge0','3');await p.fill('#edge1','2')
      await choose('editorFill',ink)
      await click('applyCanvas')
      await ready()
    }
    await blank(8)
    const box=await p.locator('#map').boundingBox()
    const [l,t,w,h]=await p.evaluate(()=>window.seen.args)
    const at=(x,y)=>[box.x+l+(x+.5)*w/192,box.y+t+(127.5-y)*h/128]
    const drag=async(x,y,u,v)=>{
      await p.mouse.move(...at(x,y));await p.mouse.down()
      await p.mouse.move(...at(u,v),{steps:3});await p.mouse.up()
    }
    // 底圖本身都是山，沒有手繪下層。自由重塑也應能形成山谷，不能只在山地上換色。
    await click('area-select')
    await click('select-rect')
    await drag(17,37,163,90)
    await click('nature-from-select')
    await candidates('mountain')
    await click('nature-level-reshape')
    await click('nature-preview')
    await candidates('mountain')
    const base=await screen('base-rebuilt')
    const lost=192*128-mask(base).reduce((a,b)=>a+b)
    assert(lost>0&&lost<147*54)
    for(let y=0;y<128;y++)for(let x=0;x<192;x++)if(x<17||x>163||y<37||y>90)
      assert.equal(pixel(base,x,y),0x414545ff)
    await click('nature-cancel')
    await click('tab-draw')
    await blank(5)
    await p.click('button[aria-label="山地"]')
    await p.fill('#brushSize','25')
    await drag(30,64,160,64)
    const drawn=await screen('original')
    const original=mask(drawn)
    assert.equal(original.reduce((a,b)=>a+b),3739)
    await click('nature-from-draw')
    await candidates('mountain')
    await shot('defaults')
    assert.deepEqual(await p.locator('#nature-view-result,#nature-view-diff').evaluateAll(
      buttons=>buttons.map(b=>b.offsetTop-b.parentElement.children[0].offsetTop)),[0,0])
    const course=await screen('course')
    assert(!mask(course).equals(original))
    assert.equal(await p.inputValue('#nature-mountainGuide'),'course')
    assert.deepEqual(await p.evaluate(()=>window.seen.args),[l,t,w,h])
    assert.equal(await p.locator('#map').evaluate(el=>getComputedStyle(el).cursor),'grab')
    await drag(55,60,62,62)
    assert.notDeepEqual(await p.evaluate(()=>window.seen.args),[l,t,w,h])
    await click('fit')
    await ready()
    await click('nature-level-detail')
    assert.equal(await p.inputValue('#nature-mountainGuide'),'outline')
    await click('nature-preview')
    await candidates('mountain')
    const outline=await screen('outline')
    assert(mask(outline).equals(original))
    assert(!outline.data.equals(drawn.data))
    await click('nature-level-reshape')
    assert.equal(await p.inputValue('#nature-mountainGuide'),'area')
    await click('nature-preview')
    await candidates('mountain')
    await click('nature-candidate-1')
    const area=await screen('area')
    assert(!mask(area).equals(mask(course)))
    assert(mask(area).some(Boolean))
    await click('nature-keep')
    assert.equal(await p.locator('#map').evaluate(el=>getComputedStyle(el).cursor),'crosshair')
    assert.equal(await p.locator('#nature-results #nature-reroll').count(),1)
    await p.fill('#nature-size','13')
    await p.mouse.click(...at(83,64))
    assert(await p.isDisabled('#nature-candidate-0'))
    await click('nature-erase')
    await p.mouse.click(...at(83,64))
    assert(await p.isEnabled('#nature-candidate-0'))
    await click('nature-undo')
    assert(await p.isDisabled('#nature-candidate-0'))
    assert.match(await p.innerText('#nature-reroll'),/其餘/)
    await click('nature-reroll')
    await candidates('mountain')
    const changed=await screen('changed')
    assert(!area.data.equals(changed.data))
    for(let x=79;x<=87;x++)for(let y=60;y<=68;y++)assert.equal(pixel(area,x,y),pixel(changed,x,y))
    await click('nature-apply')
    const file=await download('saveConfig')
    const doc=JSON.parse(gunzipSync(file)),layer=doc.layers[doc.sheets[doc.present.sheet].layers[0]]
    assert.equal(layer.recipe.version,3)
    assert.equal(layer.recipe.turns.mountain,3)
    assert.equal(layer.recipe.options.mountainGuide,'area')
    await click('generatorExport')
    await choose('saveLayout','flat')
    const files=await check(await download('confirmExport'),expected(doc))
    assert(PNG.sync.read(files['preview.png']).data.equals(changed.data))
    savePic('export',files['preview.png'])
    await click('closeDialog')
    await p.setInputFiles('#configFile',{name:'簡易.wblab',mimeType:'application/octet-stream',buffer:file})
    await click('editNature')
    await click('nature-preview')
    await candidates('mountain')
    assert.equal(await p.getAttribute('#nature-changed','data-count'),'0')
    assert((await screen()).data.equals(changed.data))
    await click('nature-cancel')
    await click('tab-draw')
    await click('undo')
    assert((await screen()).data.equals(drawn.data))
    await click('area-select')
    await click('select-rect')
    await drag(54,55,115,72)
    await click('nature-from-select')
    await candidates('mountain')
    assert.equal(await p.inputValue('#nature-scope'),'all')
    const local=await screen()
    for(let y=0;y<128;y++)for(let x=0;x<192;x++)if(x<54||x>115||y<55||y>72)
      assert.equal(pixel(local,x,y),pixel(drawn,x,y))
    await click('nature-cancel')
    await click('tab-draw')
    await click('clearRange')
    // 同一張手繪層中有海、山時，進入混合選區先讓使用者挑選，不自動運算。
    await p.click('button[aria-label="深海"]')
    await p.fill('#brushSize','15')
    await p.mouse.click(...at(124,64))
    await click('area-select')
    await click('select-rect')
    await drag(96,53,148,75)
    await click('nature-from-select')
    await p.locator('#nature-preview:enabled').waitFor()
    assert.equal(await p.inputValue('#nature-target'),'multi')
    await choose('nature-target','mountain')
    await choose('nature-target','multi')
    await click('nature-advanced')
    assert(await p.isChecked('#nature-enabled-mountain'))
    assert(await p.isChecked('#nature-enabled-coast'))
    await click('tab-draw')
    await click('clearRange')
    await click('path-river')
    await drag(22,15,141,34)
    await click('nature-from-path')
    await candidates('river')
    await p.setViewportSize({width:360,height:740})
    const panel=p.locator('#nature-panel')
    await panel.waitFor({state:'hidden'})
    await click('togglePanel')
    await panel.waitFor()
    await click('nature-keep')
    assert(await panel.evaluate(el=>[el,...el.querySelectorAll('fieldset,footer,header')].every(e=>e.scrollWidth<=e.clientWidth+1)))
    await shot('narrow')
    assert.deepEqual(errors,[])
    console.log('PASS 簡易自然化三入口、山形保留、三候選、局部固定、工程重算、匯出與窄螢幕')
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
