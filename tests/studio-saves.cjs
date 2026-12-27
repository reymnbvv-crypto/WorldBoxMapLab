'use strict'
// 僅使用合成資料與工具本身輸出的 ZIP，不存取玩家的存檔目錄。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {isDeepStrictEqual} = require('node:util')
const {deflateSync, inflateSync} = require('node:zlib')
const {chromium} = require('playwright')
const {PNG} = require('pngjs')
const JSZip = require('jszip')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'
const file = (name,buffer) => ({name,buffer,mimeType:'application/octet-stream'})
const bytes = value => Buffer.from(JSON.stringify(value))
const payload = data => deflateSync(bytes(data))
const sample = (version=17) => {
  const tileArray = Array.from({length:64},()=>[0]), tileAmounts = Array.from({length:64},()=>[64])
  tileArray[1]=[0,1,0]
  tileAmounts[1]=[1,1,62]
  return {saveVersion:version,width:1,height:1,mapStats:{name:'測試 <b>孤峰</b> '+version},
    tileMap:['deep_ocean','mountains'],tileArray,tileAmounts,frozen_tiles:[65],
    buildings:[{asset_id:'tree_green_1',mainX:3,mainY:4}],unknown_id:'TEST_ID'}
}
function preview(width) {
  const p = new PNG({width,height:width})
  p.data.fill(Buffer.from([191,79,29,255]))
  return PNG.sync.write(p)
}
function bundle(world) {
  const db = Buffer.alloc(128)
  db.write('SQLite format 3\0')
  const {saveVersion,width,height,mapStats} = world
  return {'map.wbox':deflateSync(JSON.stringify(world).replace('"TEST_ID"','9123456789012345678')),
    'map.meta':bytes({saveVersion,width,height,mapStats}),'map_stats.s3db':db,
    'preview.png':preview(64),'preview_small.png':preview(32)}
}
async function unpack(data,prefix='') {
  const zip = await JSZip.loadAsync(data,{checkCRC32:true})
  const names = ['map.wbox','map.meta','map_stats.s3db','preview.png','preview_small.png']
  assert.deepEqual(Object.keys(zip.files).sort(),names.map(name=>prefix+name).sort())
  const out = {}
  for (const name of names) out[name]=await zip.file(prefix+name).async('nodebuffer')
  return out
}
async function run() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ?
    {executablePath:process.env.CHROMIUM_PATH} : {channel:process.env.MAPLAB_BROWSER || undefined})
  const folder = fs.mkdtempSync(path.join(os.tmpdir(),'studio-synthetic-'))
  try {
    const p = await browser.newPage({viewport:{width:1366,height:850},acceptDownloads:true})
    const errors = []
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    async function download(selector) {
      const [d] = await Promise.all([p.waitForEvent('download'),p.click(selector)])
      return fs.readFileSync(await d.path())
    }
    async function menu(kind) {
      await p.click('#fileMenu')
      await p.click('#save-'+kind)
    }
    const text = selector => p.locator(selector).textContent()
    const close = () => p.click('#closeDialog')
    const input = files => p.setInputFiles('#save-files',files)
    const read = async name => {
      await p.waitForFunction(name=>document.querySelector('#save-name')?.textContent===name,name)
      await p.locator('#save-map').waitFor()
    }
    async function drop(files) {
      await p.evaluate(entries=>{
        const transfer = new DataTransfer()
        for (const [name,b64] of entries)
          transfer.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],name))
        window.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,cancelable:true}))
      },Object.entries(files).map(([n,b])=>[n,b.toString('base64')]))
    }
    await p.goto(url)
    await p.locator('#map').waitFor()
    await p.locator('#busy').waitFor({state:'hidden'})
    const initial = await text('#project')
    await menu('stats')
    await p.fill('#save-search','DEEP_OC')
    assert.match(await text('#save-list'),/深海deep_ocean/)
    await p.fill('#save-search','查無此格')
    assert.match(await text('#save-list'),/找不到/)
    await close()
    await p.click('#generatorExport')
    await p.fill('#saveSlot','52')
    const generated = await download('#confirmExport')
    await close()
    await menu('compare')
    await input(file('generated.zip',generated))
    assert.match(await text('#save-result'),/地格差異 0，凍結差異 0.*位置或種類差異 0 格/s)
    await close()
    await menu('example')
    await read('翠灣群島')
    assert.equal(await text('#save-dims'),'320 × 208')
    assert.equal(await p.locator('#save-shortList>div').count(),6)
    assert.equal(await p.locator('#save-export,#save-compareOther').count(),0)
    await p.click('#save-all')
    await p.fill('#save-search','草原')
    assert.match(await text('#save-list'),/soil_low:grass_low/)
    await close()
    await p.click('#returnStudio')
    assert.equal(await text('#project'),initial)

    // 單一主檔、拖放、資料夾及多選五檔。預覽故意使用另一個顏色。
    const v16 = sample(16), v17 = sample(), files = bundle(v17)
    await drop({'map.wbox':payload(v16)})
    await read(v16.mapStats.name)
    assert.match(await text('#save-notice'),/版本 16/)
    assert.equal(await p.locator('#save-export,#save-name b').count(),0)
    await p.click('#save-another')
    await input(file('map.wbox',files['map.wbox']))
    await read(v17.mapStats.name)
    assert.match(await text('#save-notice'),/缺少 map.meta/)
    assert.equal(await p.locator('#save-export').count(),0)
    await p.click('#save-another')
    for (const [name,data] of Object.entries(files)) fs.writeFileSync(path.join(folder,name),data)
    await p.setInputFiles('#save-directory',folder)
    await p.locator('#save-export').waitFor()
    assert(await p.locator('#save-mode option[value=B]').evaluate(o=>o.disabled))
    const pixel = () => p.locator('#save-map').evaluate(c=>Array.from(c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data))
    assert.deepEqual(await pixel(),[51,112,204,255])
    await p.click('#save-plus')
    await p.selectOption('#save-view','original')
    assert.equal(await text('#save-scale'),'140%')
    assert.deepEqual(await pixel(),[191,79,29,255])
    const roundtrip = await download('#save-export')
    assert.match(await text('#save-verification'),/附檔逐位元組相同/)
    await close()
    await p.click('#save-report')
    assert.deepEqual(await download('#save-again'),roundtrip)
    await close()
    const checked = await unpack(roundtrip)
    for (const name of Object.keys(files)) {
      const read = b => name==='map.wbox'?inflateSync(b):b
      assert.deepEqual(read(checked[name]),read(files[name]),name)
    }

    await p.click('#save-compareOther')
    const edited = sample()
    edited.tileMap[1]='sand'
    edited.frozen_tiles=[]
    edited.buildings[0].asset_id='green_herb'
    await input(file('map.wbox',payload(edited)))
    assert.match(await text('#save-result'),/地格差異 1，凍結差異 1.*\(1, 1\) mountains → sand.*位置或種類差異 1 格/s)
    await close()
    await p.click('#save-compareOther')
    await input(file('generated.zip',generated))
    assert.match(await text('#save-error'),/尺寸不同/)
    await close()
    assert.equal(await text('#save-name'),v17.mapStats.name)
    await p.click('#save-another')
    const split = sample()
    split.tileArray[0]=[0,0]
    split.tileAmounts[0]=[1,63]
    await input(Object.entries(bundle(split)).map(([n,b])=>file(n,b)))
    await p.locator('#save-export').waitFor({state:'hidden'})
    assert.match(await text('#save-notice'),/原始索引/)
    const bad = sample()
    bad.tileAmounts[12]=[12]
    await drop({'map.wbox':payload(bad)})
    assert.match(await text('#save-error'),/y = 12/)
    await close()
    const many = sample()
    many.mapStats.name='眾多地格'
    many.tileMap=Array.from({length:320},(_,i)=>'custom_'+i)
    for(let y=0;y<5;y++) {
      many.tileArray[y]=Array.from({length:64},(_,x)=>y*64+x)
      many.tileAmounts[y]=Array(64).fill(1)
    }
    await drop({'map.wbox':payload(many)})
    await read('眾多地格')
    await p.click('#save-all')
    assert.equal(await p.locator('#save-list>div').count(),256)
    assert.match(await text('#save-list'),/僅顯示前 256 項/)
    await p.fill('#save-search','CUSTOM_319')
    assert.match(await text('#save-list'),/custom_319/)
    await close()
    await p.click('#returnStudio')

    // 空白範本、A / B / 空白三種匯出，另用獨立解壓器核對三格與預覽方向。
    await menu('open')
    await p.click('#save-blank')
    await read('WB-Blank')
    await download('#save-export')
    assert.match(await text('#save-verification'),/原預覽有 0 個像素不同/)
    await close()
    await p.selectOption('#save-mode','B')
    assert.equal(await p.locator('#save-report').count(),0)
    await p.selectOption('#save-size','1')
    assert.equal(await text('#save-dims'),'384 × 256')
    await p.click('#save-locate')
    assert.match(await text('#save-pointerTip'),/3, 7.*沙地/)
    await p.keyboard.press('ArrowRight')
    assert.match(await text('#save-pointerTip'),/4, 7.*深海/)
    await p.keyboard.press('g')
    assert.equal(await p.getAttribute('#save-grid','aria-pressed'),'true')
    await p.keyboard.press('Escape')
    await p.locator('#save-pointerTip').waitFor({state:'hidden'})
    const marked = await download('#save-export')
    assert.match(await text('#save-verification'),/已放置 3 格標記/)
    await close()
    const check = await unpack(marked)
    const {tileMap,tileArray,tileAmounts} = JSON.parse(inflateSync(check['map.wbox']))
    assert.deepEqual(tileMap,['deep_ocean','sand','soil_low','mountains'])
    const png = PNG.sync.read(check['preview.png'])
    assert.deepEqual([png.width,png.height],[384,256])
    for(const [x,y,id,color] of [[3,7,1,'f7e898'],[25,9,2,'e2934b'],[8,31,3,'414545']]) {
      assert.deepEqual(tileArray[y],[0,id,0])
      assert.deepEqual(tileAmounts[y],[x,1,383-x])
      const k=((255-y)*384+x)*4
      assert.equal(png.data.toString('hex',k,k+3),color)
    }
    await p.selectOption('#save-mode','blank')
    await p.selectOption('#save-size','2')
    assert.equal(await text('#save-dims'),'1472 × 832')
    const blank = await unpack(await download('#save-export'))
    const empty = JSON.parse(inflateSync(blank['map.wbox']))
    assert.deepEqual(empty.tileMap,['deep_ocean'])
    assert(empty.tileAmounts.every(row=>row.length===1&&row[0]===1472))
    assert.equal(empty.tileAmounts.length,832)
    await close()
    await p.click('#save-another')
    await input(file('markers.zip',marked))
    await read('WB-B-6x4')
    await p.setViewportSize({width:360,height:740})
    await p.click('#save-locate')
    assert.match(await text('#save-pointerTip'),/3, 7/)
    assert(await p.locator('#saveWorkspace').evaluate(e=>e.scrollWidth<=e.clientWidth))
    await p.click('#save-full')
    assert(!await p.isVisible('#saveWorkspace aside'))
    await p.keyboard.press('Escape')
    assert(await p.isVisible('#saveWorkspace aside'))
    await p.click('#returnStudio')
    assert.equal(await text('#project'),initial)

    // 以剛匯出的空白五檔合成個人化範本。先確認非空白與截斷的 ZIP 都不會觸發下載。
    await p.setViewportSize({width:1366,height:850})
    await p.click('#generatorExport')
    await p.fill('#saveSlot','53')
    await p.selectOption('#saveTemplate','local')
    assert(await p.isDisabled('#confirmExport'))
    let downloads=0
    p.on('download',()=>downloads++)
    for (const [buffer,reason] of [[marked,/全深海空白範本/],[marked.subarray(0,12),/ZIP 大小不符/]]) {
      await p.setInputFiles('#templateFiles',file('invalid.zip',buffer))
      await p.click('#confirmExport')
      await p.locator('dialog[open] [role=alert]').filter({hasText:reason}).waitFor()
      assert.equal(downloads,0)
    }
    const marker='ZZ-private-test-field'
    Object.assign(empty.mapStats,{name:marker,player_name:marker,player_mood:marker,description:marker,custom_data:{marker}})
    Object.assign(empty,{hotkey_tabs_data:{marker},extra:marker,camera_zoom:234})
    empty.worldLaws.list[0].boolVal=false
    blank['map.wbox']=payload(empty)
    blank['map.meta']=bytes({...JSON.parse(blank['map.meta']),mapStats:empty.mapStats,modsActive:[marker],extra:marker})
    for (const [name,data] of Object.entries(blank)) fs.writeFileSync(path.join(folder,name),data)
    await p.setInputFiles('#templateDirectory',folder)
    const local=await unpack(await download('#confirmExport'),'save53/')
    assert.equal(downloads,1)
    const builtin=await unpack(generated,'save52/')
    // 同一個世界應只改變鏡頭、法則及匯出時間，其他內容與之前內建範本的五檔一致。
    const raw=inflateSync(local['map.wbox'])
    assert(!raw.includes(marker)&&!local['map.meta'].includes(marker))
    const expected=JSON.parse(inflateSync(builtin['map.wbox']))
    expected.camera_zoom=234
    expected.worldLaws.list[0].boolVal=false
    assert(isDeepStrictEqual(JSON.parse(raw),expected),'主檔未正確隔離個人資料或套用鏡頭與法則')
    const meta=JSON.parse(local['map.meta'])
    assert(Number.isFinite(meta.timestamp))
    assert.deepEqual(meta,{...JSON.parse(builtin['map.meta']),timestamp:meta.timestamp})
    for (const name of ['map_stats.s3db','preview.png','preview_small.png'])
      assert(local[name].equals(builtin[name]),name)
    await close()
    assert.deepEqual(errors,[])
    console.log('Studio 存檔通過：範例、分布、版本 16/17、拖放與目錄、比對、A/B/空白、逐格預覽、自選範本與個資隔離')
  } finally {
    fs.rmSync(folder,{recursive:true,force:true})
    await browser.close()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
