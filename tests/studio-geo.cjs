'use strict'
// 從實際遊戲地格出發，透過操作介面完成分析、局部預覽、回存與擴圖。獨立展開工程的圖層頁驗算 ZIP。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {gunzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
require('./terrain66.cjs')
const check=require('./check-export.cjs')

function blankProject(p){
  const s=p.sheets[p.present.sheet],{w,h,name}=s
  const ice=new Set(),map=[],tiles=new Uint16Array(w*h),plants=new Uint8Array(w*h)
  function id(ink){
    const code=p.inks[ink]
    return map.includes(code)?map.indexOf(code):map.push(code)-1
  }
  const at=(k,j)=>((k%(w/64))*64+j%64)+w*(Math.floor(k*64/w)*64+Math.floor(j/64))
  p.fills[s.fill].forEach((v,k)=>{
    assert(v)
    const c=id(v)
    for(let j=0;j<4096;j++)tiles[at(k,j)]=c
  })
  for(const k of [...s.layers].reverse()){
    const l=p.layers[k]
    if(!l.visible)continue
    for(const [page,no] of l.tiles){
      const cells=Buffer.from(p.pages[no],'base64'),entry=l.detail?.find(a=>a[0]===page)
      const info=entry&&Buffer.from(p.attributes[entry[1]],'base64')
      for(let j=0;j<4096;j++)if(cells[j]){
        const i=at(page,j),d=info?.readUInt32LE(j*4)??0
        tiles[i]=id(cells[j]);plants[i]=d&1
        if(d&2)ice.add(i)
        else ice.delete(i)
      }
    }
  }
  return {name,w,h,ice,tiles,map,plants,plantCount:plants.reduce((a,b)=>a+b,0)}
}

async function main(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
  const errors=[]
  p.setDefaultTimeout(60000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  p.on('dialog',d=>d.accept())
  const click=id=>p.click('#'+id)
  const ready=async()=>{
    await p.locator('#map').waitFor()
    await p.locator('#busy').waitFor({state:'hidden'})
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    assert.deepEqual(errors,[])
  }
  await p.addInitScript(()=>{
    const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
    proto.drawImage=function(image,...rect){
      if(this.canvas.id==='map'&&rect.length===4){window.terrain=image;window.rect=rect}
      return draw.call(this,image,...rect)
    }
  })
  const shots=process.env.STUDIO_SHOTS
  const shot=async name=>{if(shots)await p.screenshot({path:shots+'/geo-'+name+'.png'})}
  const download=async id=>{
    const [d]=await Promise.all([p.waitForEvent('download'),click(id)])
    return fs.readFileSync(await d.path())
  }
  const project=async()=>JSON.parse(gunzipSync(await download('saveConfig')))
  const pixels=async()=>{
    await ready()
    return PNG.sync.read(Buffer.from(await p.evaluate(()=>window.terrain.toDataURL().split(',')[1]),'base64'))
  }
  const run=async(id='geoResult')=>{
    await click('geoRun')
    await p.locator('#'+id+',aside [role=alert]').first().waitFor()
    assert.equal(await p.locator('aside [role=alert]').count(),0,await p.locator('aside').innerText())
    await ready()
  }
  const pan=async()=>{
    await ready()
    const prev=await p.evaluate(()=>window.rect)
    const box=await p.locator('#map').boundingBox()
    const x=box.x+box.width*.5,y=box.y+box.height*.5
    await p.mouse.move(x,y)
    await p.mouse.down({button:'right'})
    await p.mouse.move(x+95,y+55,{steps:5})
    await p.mouse.up({button:'right'})
    await ready()
    const next=await p.evaluate(()=>window.rect)
    assert(next[0]-prev[0]>85&&next[1]-prev[1]>45)
  }
  try{
    await p.goto(process.env.STUDIO_URL)
    await ready()
    const raw=await pixels()
    await click('mode-edit')
    await click('tab-geo')
    assert((await pixels()).data.equals(raw.data))
    await shot('link')
    await pan()
    // 在同一個 animation frame 取消，不依賴測試主機與 Worker 的相對速度。
    await p.evaluate(async()=>{
      document.querySelector('#geoRun').click()
      await Promise.resolve()
      document.querySelector('#geoStop').click()
    })
    assert((await pixels()).data.equals(raw.data))
    await click('geo-inspect')
    await run('geoScore')
    await click('geoScore')
    await p.selectOption('#geoView','rain')
    await shot('climate')
    await p.selectOption('#geoView','flow')
    assert(!(await pixels()).data.equals(raw.data))
    await click('geo-link')
    await click('newBlank')
    await p.fill('#edge0','2')
    await p.fill('#edge1','2')
    await p.selectOption('#editorFill','5')
    await click('applyCanvas')
    await ready()
    const original=await pixels()
    await click('paint-sea')
    const canvas=await p.locator('#map').boundingBox()
    await p.mouse.click(canvas.x+canvas.width*.5,canvas.y+canvas.height*.5)
    const marked=await pixels()
    assert(!original.data.equals(marked.data))
    await click('tab-geo')
    await click('geo-link')
    assert.equal(await p.inputValue('#geoSource'),'trace')
    assert(await p.isChecked('#geoWiden'))
    await click('geo-inspect')
    await run('issue-shore')
    await click('issue-shore')
    await click('geoRepair')
    await p.locator('#geoResult').waitFor()
    assert(await p.isDisabled('#geoApply'))
    await click('geoCancel')
    await p.uncheck('#geoPreserve')
    await click('geoRepair')
    await p.locator('#geoResult').waitFor()
    await shot('fix')
    await click('geoApply')
    const restored=await project()
    assert.equal(restored.sheets[restored.present.sheet].trace,undefined)
    assert.notDeepEqual((await pixels()).data,marked.data)
    await click('undo')
    assert((await pixels()).data.equals(marked.data))
    await click('undo')
    assert((await pixels()).data.equals(original.data))
    await click('tab-select')
    await click('select-rect')
    const box=await p.locator('#map').boundingBox()
    const [x,y,W,H]=await p.evaluate(()=>window.rect)
    const pt=(a,b)=>[box.x+x+W*a,box.y+y+H*b]
    await p.mouse.move(...pt(.25,.25))
    await p.mouse.down()
    await p.mouse.move(...pt(.75,.75),{steps:5})
    await p.mouse.up()
    const before=await pixels()
    await click('tab-geo')
    await click('geo-link')
    assert.equal(await p.inputValue('#geoSource'),'selection')
    await click('geoAdvanced')
    await p.selectOption('#geoScope','radius')
    await p.locator('#geoStrength').press('End')
    await run()
    assert(await p.isDisabled('#geoApply'))
    await shot('impact')
    await click('geoView-diff')
    await click('geoCancel')
    assert((await pixels()).data.equals(before.data))
    await run()
    await p.check('#geoAuthorize')
    await p.check('#geoLock')
    await p.fill('#geoLockName','山麓保留')
    await click('geoApply')
    const updated=await pixels()
    assert(!updated.data.equals(before.data))
    const a=await project()
    assert.equal(a.sheets[a.present.sheet].zones[0].name,'山麓保留')
    await click('undo')
    assert((await pixels()).data.equals(before.data))
    await click('redo')
    assert((await pixels()).data.equals(updated.data))
    await click('tab-draw')
    await click('expandWorld')
    await p.fill('#edge3','1')
    await p.selectOption('#editorFill','-1')
    await click('applyCanvas')
    assert.equal(await p.inputValue('#extendEdge3'),'1')
    assert.equal(await p.inputValue('#extendBlend'),'keep')
    await run()
    await shot('expand')
    assert.equal(await p.locator('#geoAuthorize').count(),0)
    await click('geoApply')
    const after=await pixels()
    assert.equal(after.width,256)
    for(let y=0;y<128;y++)assert(updated.data.subarray(y*512,(1+y)*512).equals(after.data.subarray(y*1024+256,y*1024+768)))
    const file=await download('saveConfig')
    const info=JSON.parse(gunzipSync(file)),s=info.sheets[info.present.sheet]
    assert.equal(s.origin.x,64)
    assert.equal(s.origin.w,128)
    await click('undo')
    assert((await pixels()).data.equals(updated.data))
    await p.setInputFiles('#configFile',{name:'地理工程.wblab',mimeType:'application/octet-stream',buffer:file})
    assert((await pixels()).data.equals(after.data))
    await click('generatorExport')
    await p.selectOption('#saveLayout','flat')
    const files=await check(await download('confirmExport'),blankProject(info))
    assert(PNG.sync.read(files['preview.png']).data.equals(after.data))
    if(shots){
      fs.writeFileSync(shots+'/geo-preview.png',files['preview.png'])
      fs.writeFileSync(shots+'/geo-tiles.png',PNG.sync.write(after))
    }
    await click('closeDialog')
    await click('tab-geo')
    await click('geo-link')
    await p.setViewportSize({width:390,height:780})
    await ready()
    if(!await p.isVisible('#geoRun'))await click('geo-open')
    await shot('phone')
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.deepEqual(errors,[])
    console.log('Studio 5F PASS 遊戲地格、自由拖動、流量雨影、越界授權、取消、命名保護、復原重做、延伸、工程重開與 v17 五檔')
  }catch(e){
    console.error('browser errors',errors,(await p.locator('aside').innerText({timeout:1500}).catch(()=>'' )).slice(-900))
    await shot('failure').catch(()=>{})
    throw e
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
