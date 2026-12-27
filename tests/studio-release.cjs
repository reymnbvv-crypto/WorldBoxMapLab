'use strict'
// 檢查實際部署內容，封裝後逐檔比對。舊書籤只保留相對導向頁。
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const JSZip = require('jszip')
const {version} = require('../studio/package.json')
const dirname='WorldBox-Map-Lab'
const dist=path.resolve('studio/dist')
function list(dir) {
  return fs.readdirSync(dir,{withFileTypes:true,recursive:true}).filter(e=>!e.isDirectory()).map(e=>{
    const file=path.relative(dir,path.join(e.parentPath,e.name)).split(path.sep).join('/')
    assert(e.isFile() && /\.(?:js|css|html|svg)$/.test(file),'不應發布 '+file)
    return file
  }).sort()
}
async function release() {
  const files=list(dist)
  const bookmarks=['classic/index.html','studio/index.html']
  const target=fs.readFileSync(path.join(dist,bookmarks[0]),'utf8')
  for(const name of bookmarks) {
    const alias=fs.readFileSync(path.join(dist,name),'utf8')
    assert.equal(alias,target,'兩個舊網址應提供相同的導向頁')
    assert(alias.length<1024&&alias.includes("location.replace('../' + location.search + location.hash)"),name)
    assert(!alias.includes('src='),name+' 不應載入額外資源')
  }
  const zip=new JSZip()
  for (const name of files) {
    const bytes=fs.readFileSync(path.join(dist,name))
    if (!bookmarks.includes(name)) assert(/^(index\.html|assets\/[\w.-]+\.(?:js|css|svg))$/.test(name),name)
    zip.file(dirname+'/'+name,bytes)
  }
  const html=fs.readFileSync(path.join(dist,'index.html'),'utf8')
  assert(html.includes('WorldBox 地圖工坊 · Studio 5G'))
  const references=[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1])
  assert(references.length && references.every(r=>r.startsWith('./')&&files.includes(r.slice(2))))
  for(const worker of ['generation.worker-','image-worker-','nature.worker-','geo.worker-','smart.worker-',
    'batch.worker-','compare.worker-','merge.worker-'])
    assert(files.some(file=>file.startsWith('assets/'+worker)))
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}})
  const zipped=await JSZip.loadAsync(bytes,{checkCRC32:true})
  assert.equal(Object.values(zipped.files).filter(f=>!f.dir).length,files.length)
  for (const name of files)
    assert(fs.readFileSync(path.join(dist,name)).equals(await zipped.file(dirname+'/'+name).async('nodebuffer')),name)
  const filename=dirname+'-v'+version+'.zip'
  if (process.argv.includes('--pack')) fs.writeFileSync(filename,bytes,{flag:'wx'})
  console.log('Studio site PASS','首頁一份、舊書籤兩個，網站共',files.length,'個檔案，',
    process.argv.includes('--pack')?filename:'記憶體封裝',bytes.length,'bytes')
}
release().catch(err=>{console.error(err);process.exitCode=1})
