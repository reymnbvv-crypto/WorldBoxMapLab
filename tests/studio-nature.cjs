'use strict'
// 5D 從公開 UI 取得完整遊戲地格，另由工程檔核對保留格與隨機種子。
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const {gzipSync,gunzipSync}=require('node:zlib')
const {chromium}=require('playwright')
const {PNG}=require('pngjs')
const url=process.env.STUDIO_URL||'http://127.0.0.1:4173/'

// 192 × 128 低土，從 x=30 到 x=160 的 25 格寬筆畫。以遊戲地格量輪廓，
// 高程變了或只是丘陵、山地、山峰和積雪間換色，都不算山腳退縮。
function checkRange(name,raw,result){
  const mountain=new Set([0x5b5e5cff,0x414545ff,0x333333ff,0xfcfdfdff])
  const widths=new Uint16Array(raw.width)
  const total=[0,0,0],lost=[0,0,0] // 全部、左端、右端
  for(let i=0;i<raw.width*raw.height;i++){
    const x=i%raw.width,color=result.data.readUInt32BE(4*i),high=mountain.has(color)
    if(high)widths[x]++
    if(!mountain.has(raw.data.readUInt32BE(4*i)))continue
    const cap=x<30?1:x>160?2:0
    total[0]++
    if(cap)total[cap]++
    if(high)continue
    assert(color===0x7eaf46ff||color===0x5f833cff,name+' 山腳應恢復為土壤')
    lost[0]++
    if(cap)lost[cap]++
  }
  assert.equal(total[0],name==='曲線'?3892:3739)
  assert(lost[0]>=total[0]*.1&&lost[0]<=total[0]*.85,name+' 山體退縮格數 '+lost[0])
  for(const i of [1,2])assert(total[i]&&lost[i]>=total[i]*.25,name+' 端點 '+i+' 退縮 '+lost[i]+'/'+total[i])
  // 排除兩端，取 111 個剖面的寬度，以第 10、90 百分位排除少數支脈的影響。
  const body=widths.slice(40,151).sort()
  assert(body[22]>0&&body[99]-body[11]>=4,name+' 山系過度斷裂或等寬')
}

async function run(){
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:
    {channel:process.env.MAPLAB_BROWSER||undefined})
  try {
    const p=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true})
    const errors=[]
    p.setDefaultTimeout(40000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
    p.on('dialog',d=>d.accept())
    await p.addInitScript(()=>{
      const draw=CanvasRenderingContext2D.prototype.drawImage
      CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
        if(this.canvas.id==='map'&&args.length===4)window.terrain={source,args}
        return draw.call(this,source,...args)
      }
    })
    const click=id=>p.click('#'+id)
    const ready=async()=>{
      await p.locator('#map').waitFor()
      await p.locator('#busy').waitFor({state:'hidden'})
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
      assert.deepEqual(errors,[])
    }
    const capture=async(width=128)=>{
      await ready()
      const data=await p.evaluate(()=>window.terrain.source.toDataURL().split(',')[1])
      const png=PNG.sync.read(Buffer.from(data,'base64'))
      assert.equal(png.width,width)
      assert.equal(png.height,128)
      return png
    }
    const shot=async name=>{
      if(process.env.STUDIO_SHOTS)await p.screenshot({path:process.env.STUDIO_SHOTS+'/nature-'+name+'.png'})
    }
    const pixel=(pic,x,y)=>pic.data.readUInt32BE(((127-y)*128+x)*4)
    const number=async(id,n)=>{
      await p.fill('#'+id,String(n))
      await p.locator('#'+id).blur()
    }
    const at=async(x,y)=>p.evaluate(([x,y])=>{
      const {source,args:[l,t,w,h]}=window.terrain
      const box=document.querySelector('#map').getBoundingClientRect()
      return [box.x+l+(x+.5)*w/source.width,box.y+t+(source.height-y-.5)*h/source.height]
    },[x,y])
    const tap=async(x,y)=>p.mouse.click(...await at(x,y))
    async function drag(first,...rest){
      await p.mouse.move(...await at(...first))
      await p.mouse.down()
      for(const point of rest)await p.mouse.move(...await at(...point),{steps:3})
      await p.mouse.up()
    }
    await p.goto(url)
    await ready()
    await click('mode-edit')
    await click('newBlank')
    await number('edge0',2)
    await number('edge1',2)
    await p.selectOption('#editorFill','5')
    await click('applyCanvas')
    const blank=await capture()
    const land=0x7eaf46ff
    assert.equal(pixel(blank,64,60),land)
    await click('path-mountain')
    await drag([20,60],[108,60])
    await tap(64,60)
    assert.equal(await p.inputValue('#pathIndex'),'2')
    await number('pathLeft',50)
    await number('pathPass',4)
    await ready()
    assert(await p.isDisabled('#saveConfig'))
    assert((await capture()).data.equals(blank.data))
    await click('pathApply')
    const original=await capture()
    await click('tab-draw')
    const download=async()=>{
      const [d]=await Promise.all([p.waitForEvent('download'),click('saveConfig')])
      return fs.readFileSync(await d.path())
    }
    const save=async()=>JSON.parse(gunzipSync(await download()))
    const layers=doc=>doc.sheets[doc.present.sheet].layers.map(id=>doc.layers[id])
    function read(doc,l,x,y){
      const i=(y%64)*64+x%64, k=(y>>6)*2+(x>>6)
      const page=l.tiles.find(a=>a[0]===k)
      const detail=l.detail?.find(a=>a[0]===k)
      return [page?Buffer.from(doc.pages[page[1]],'base64')[i]:0,
        detail?Buffer.from(doc.attributes[detail[1]],'base64').readUInt32LE(i*4):0]
    }
    async function run(id='nature-preview'){
      await click(id)
      await p.waitForFunction(()=>document.querySelector('#nature-apply:not(:disabled)')||
        document.querySelector('[role=alert]:not([hidden])')?.offsetHeight)
      await ready()
      if(!await p.isVisible('#nature-apply'))throw Error(await p.locator('[role=alert]:visible').first().innerText())
    }
    const base=await save()
    const source=layers(base).find(l=>l.path)
    const sourcePixels=original.data
    await click('nature-open')
    await p.locator('#nature-candidate-2').waitFor()
    await click('nature-advanced')
    await click('nature-cancel')
    assert(await p.isChecked('#nature-enabled-mountain'))
    await p.selectOption('#nature-count','4')
    await run()
    assert(await p.isDisabled('#saveConfig'))
    assert.equal(await p.locator('#nature-results canvas').count(),4)
    const first=await capture()
    assert(!first.data.equals(sourcePixels))
    for(const x of [52,61,64,66,78])assert.equal(pixel(first,x,60),pixel(original,x,60))
    await click('nature-candidate-2')
    const chosen=await capture()
    assert(!first.data.equals(chosen.data))
    await click('nature-view-original')
    assert((await capture()).data.equals(sourcePixels))
    await click('nature-view-split')
    await p.locator('[aria-label=切換比對顯示]').waitFor()
    await shot('split')
    await click('nature-view-diff')
    await click('nature-view-blocked')
    await click('nature-cancel')
    assert((await capture()).data.equals(sourcePixels))
    await click('tab-draw')
    assert.equal((await save()).past.length,base.past.length)

    // 同一來源和種子可復現。選中的候選只產生一筆歷史。
    await click('nature-open')
    await p.selectOption('#nature-count','1')
    await run()
    assert((await capture()).data.equals(first.data))
    await click('nature-apply')
    const adjusted=await save(), generated=layers(adjusted)[0]
    assert.equal(adjusted.version,4)
    assert.equal(generated.recipe.version,2)
    assert.deepEqual(generated.recipe.sources,[source.id])
    assert.equal(adjusted.past.length,base.past.length+1)
    assert.deepEqual(layers(adjusted).find(l=>l.path).path,source.path)
    await click('undo')
    assert((await capture()).data.equals(sourcePixels))
    await click('redo')
    assert((await capture()).data.equals(first.data))
    const point=(()=>{
      for(let y=28;y<89;y++)for(let x=28;x<96;x++)if(pixel(first,x,y)!==pixel(original,x,y))return [x,y]
    })()
    assert(point)
    await click('editNature')
    await p.locator('#nature-panel summary').filter({hasText:'引導與保留'}).click()
    await click('nature-keep')
    await number('nature-size',1)
    await tap(...point)
    await click('nature-toggle-mountain')
    await run('nature-reroll-branches')
    assert.equal(pixel(await capture(),...point),pixel(first,...point))
    await click('nature-apply')
    const buffer=await download(), doc=JSON.parse(gunzipSync(buffer)), layer=layers(doc)[0]
    assert.deepEqual(read(doc,layer,...point),read(adjusted,generated,...point))
    assert.equal(layer.recipe.turns.mountain,0)
    assert.equal(layer.recipe.turns.branches,1)
    const guides=layer.recipe.guides
    assert(guides.length===8&&guides.every(k=>doc.masks[k].length===1))
    assert.equal(Buffer.from(doc.maskPages[doc.masks[guides[0]][0][1]],'base64').filter(n=>n===101).length,1)
    const after=await capture()
    await p.reload();await ready()
    await p.setInputFiles('#configFile',{name:'自然化.wblab',mimeType:'application/octet-stream',buffer})
    await p.locator('#editNature').waitFor()
    assert((await capture()).data.equals(after.data))
    await click('editNature')
    await click('nature-advanced')
    assert(!await p.isVisible('#nature-stale'))
    await run()
    assert((await capture()).data.equals(after.data))
    await click('nature-cancel')
    await click('tab-draw')
    await p.click('[data-path=mountain] [data-select]')
    await click('editPath')
    await number('pathPass',3)
    await click('pathApply')
    await click('tab-draw')
    await p.click('[data-generated] [data-select]')
    await click('editNature')
    assert(await p.isVisible('#nature-stale'))
    await click('nature-flatten')
    assert.equal(await p.locator('[data-generated]').count(),0)
    console.log('PASS 山脈主脊與山口、4 候選、取消、單步歷史、1 格保留、獨立重抽、工程重開與來源更新')

    // v0.22.0 正式版同一路徑與種子的地格及高程基準。清空候選以確定重算，不借用已套用的結果。
    const legacy=structuredClone(adjusted),old=layers(legacy)[0]
    delete old.recipe.options.mountainGuide
    old.tiles=[]
    delete old.detail
    await p.setInputFiles('#configFile',{name:'舊山系二.wblab',mimeType:'application/octet-stream',
      buffer:gzipSync(JSON.stringify(legacy))})
    await click('editNature')
    await run()
    assert((await capture()).data.equals(first.data))
    await click('nature-cancel')
    await click('tab-draw')
    old.recipe.version=1
    old.recipe.seed='5D-v1-check'
    await p.setInputFiles('#configFile',{name:'舊山系.wblab',mimeType:'application/octet-stream',
      buffer:gzipSync(JSON.stringify(legacy))})
    await click('editNature')
    await run()
    await click('nature-apply')
    const replay=await save(),restored=layers(replay)[0]
    assert.equal(restored.recipe.version,1)
    assert.equal(restored.recipe.options.mountainGuide,'course')
    const hash=createHash('sha256')
    for(const [k,page] of restored.tiles){
      hash.update(Buffer.from(replay.pages[page],'base64'))
      hash.update(Buffer.from(replay.attributes[restored.detail.find(a=>a[0]===k)[1]],'base64'))
    }
    assert.equal(hash.digest('hex'),'fa8b541cdfd3e0936301ca40f230a367cd673c69c6e990f668f6aa803aa2becd')
    console.log('PASS v0.22.0 與 v0.22.1 山系舊版工程重算及演算法版本保留')

    // 空白世界直接草繪山脊與精確河道，套用前固定局部。首次重抽和重開後皆應保留。
    await click('newBlank')
    await number('edge0',2);await number('edge1',2)
    await p.selectOption('#editorFill','5')
    await click('applyCanvas')
    await ready()
    await click('nature-open')
    const guide=()=>p.locator('#nature-panel summary').filter({hasText:'引導與保留'}).click()
    await guide()
    await click('nature-guide')
    await number('nature-size',3)
    await p.selectOption('#nature-intent','8')
    await drag([20,80],[105,80])
    await p.selectOption('#nature-intent','95')
    await number('nature-size',1)
    await drag([64,51],[64,9])
    await run()
    const sketch=await capture()
    assert.equal(pixel(sketch,60,80),0x414545ff) // 草繪 8 是 mountains，5C 路徑頂端 9 才是 summit
    for(let y=9;y<=51;y++)assert.equal(pixel(sketch,64,y),0x55aef0ff)
    const edge=await at(64,64)
    await p.mouse.move(...edge);await p.mouse.down({button:'right'})
    await p.mouse.move(edge[0]+154,edge[1]+168,{steps:4});await p.mouse.up({button:'right'})
    await ready()
    const moved=await at(64,64)
    assert(moved[0]>edge[0]+150&&moved[1]>edge[1]+160)
    await click('fit')
    await ready()
    await guide()
    await click('nature-keep')
    await number('nature-size',13)
    await tap(40,78)
    await run('nature-reroll')
    const rerolled=await capture()
    for(let y=74;y<=82;y++)for(let x=36;x<=44;x++)assert.equal(pixel(sketch,x,y),pixel(rerolled,x,y))
    await guide()
    await click('nature-zone')
    const guided=await download(),saved=JSON.parse(gunzipSync(guided))
    assert(Number.isInteger(layers(saved)[0].recipe.sketch))
    assert.equal(saved.sheets[saved.present.sheet].zones[0].fields,255)
    await p.reload()
    await ready()
    await p.setInputFiles('#configFile',{name:'河谷.wblab',mimeType:'application/octet-stream',buffer:guided})
    await p.locator('#editNature').waitFor()
    assert((await capture()).data.equals(rerolled.data))
    await click('editNature')
    await click('nature-advanced')
    // 另建山系時，草稿跨過已套用的河道也要遵守「保留水系」。
    await click('nature-new')
    await guide()
    await click('nature-guide')
    await number('nature-size',9)
    await p.selectOption('#nature-intent','8')
    await drag([30,30],[90,30])
    await click('nature-only-mountain')
    await run()
    const crossing=await capture()
    for(let y=9;y<=51;y++)assert.equal(pixel(crossing,64,y),0x55aef0ff)
    await click('nature-cancel')
    await guide()
    await click('nature-manual')
    assert.equal(layers(await save()).length,3)
    console.log('PASS 草繪山脊、河道、候選局部保留、右鍵平移、長期保護、手繪轉存與重開')

    await click('newBlank')
    await number('edge0',2);await number('edge1',2)
    await p.selectOption('#editorFill','5')
    await click('applyCanvas')
    await ready()
    await click('paint-sea')
    await number('brushSize',17)
    await drag([32,0],[32,124])
    await click('area-select')
    await click('select-rect')
    await drag([48,48],[64,64])
    await click('area-protect')
    await click('zoneAll')
    await click('zoneSave')
    await click('clearRange')
    await click('area-select')
    await click('select-rect')
    await drag([18,20],[100,105])
    const flat=await capture()
    await click('nature-open')
    await click('nature-all')
    await p.selectOption('#nature-style','reshape')
    await run()
    const mixed=await capture()
    assert(!mixed.data.equals(flat.data))
    for(let y=0;y<128;y++)for(let x=0;x<128;x++){
      if(x<18||y<20||x>100||y>105||x>=48&&x<=64&&y>=48&&y<=64)
        assert.equal(pixel(mixed,x,y),pixel(flat,x,y),[x,y].join(','))
    }
    await click('nature-view-blocked')
    assert.match(await p.innerText('#nature-results'),/生成保護/)
    await shot('protected')
    await click('nature-apply')
    const mixedDoc=await save(), result=layers(mixedDoc)[0]
    assert(Number.isInteger(result.recipe.area))
    for(let y=48;y<=64;y++)for(let x=48;x<=64;x++)assert.deepEqual(read(mixedDoc,result,x,y),[0,0])
    await click('editNature')
    await p.setViewportSize({width:360,height:780})
    await p.locator('#nature-panel').waitFor({state:'hidden'})
    await click('togglePanel')
    await p.locator('#nature-panel').waitFor()
    await click('nature-toggle-ecology')
    assert(await p.locator('#nature-panel').evaluate(e=>[e,...e.querySelectorAll('fieldset')].every(el=>el.scrollWidth<=el.clientWidth+1)))
    await shot('narrow')
    await ready()
    console.log('PASS 六模組綜合、選區外唯讀、生成保護、差異預覽與窄螢幕')

    await p.setViewportSize({width:1440,height:960})
    await click('nature-cancel');await click('tab-draw')
    let line
    for(const name of ['筆刷','引導','曲線']){
      await click('newBlank')
      await number('edge0',3);await number('edge1',2)
      await p.selectOption('#editorFill','5')
      await click('applyCanvas');await ready()
      if(name==='筆刷'){
        await p.click('button[aria-label="山地"]')
        await click('brush-circle');await number('brushSize',25)
        await drag([30,64],[160,64])
        line=await capture(192)
      }else if(name==='曲線'){
        await click('path-mountain');await click('pathMode-curve')
        for(const [x,y] of [[30,60],[61,72],[94,65],[127,57],[160,67]])await tap(x,y)
        await click('pathApply');await click('tab-draw')
      }
      // 引導草稿在預覽前沒有地形，沿用同直徑、同座標的筆刷範圍。
      const raw=name==='曲線'?await capture(192):line
      await click('nature-open')
      if(name==='引導'){
        await guide();await click('nature-guide')
        await number('nature-size',25);await p.selectOption('#nature-intent','8')
        await drag([30,64],[160,64])
      }
      if(await p.isEnabled('#nature-only-mountain'))await click('nature-only-mountain')
      await p.fill('#nature-seed','晨星 731')
      assert.equal(await p.inputValue('#nature-strength'),'60')
      await run()
      checkRange(name,raw,await capture(192))
      await click('nature-cancel');await click('tab-draw')
    }
    console.log('PASS 自然融合 60% 筆刷、引導與曲線山系的山腳退縮、端點與寬度變化')
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
