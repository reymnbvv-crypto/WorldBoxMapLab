'use strict'
// 檢查實際部署內容，封裝後逐檔比對。單獨的 v0.16.0 離線包仍由 release66.cjs 建立。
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
  const old=list(dirname)
  assert.deepEqual(files.filter(file=>file.startsWith('classic/')),old.map(name=>'classic/'+name))
  const main=files.filter(file=>!file.startsWith('studio/')&&!file.startsWith('classic/'))
  assert.deepEqual(files.filter(file=>file.startsWith('studio/')),main.map(name=>'studio/'+name))
  const zip=new JSZip()
  for (const name of files) {
    const bytes=fs.readFileSync(path.join(dist,name))
    if (name.startsWith('classic/')) assert(bytes.equals(fs.readFileSync(path.join(dirname,name.slice(8)))),name)
    else if (name.startsWith('studio/')) assert(bytes.equals(fs.readFileSync(path.join(dist,name.slice(7)))),name)
    else assert(/^(index\.html|assets\/[\w.-]+\.(?:js|css|svg))$/.test(name),name)
    zip.file(dirname+'/'+name,bytes)
  }
  const html=fs.readFileSync(path.join(dist,'studio/index.html'),'utf8')
  assert(html.includes('WorldBox 地圖工坊 · Studio 4.5B'))
  const references=[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1])
  assert(references.length && references.every(r=>r.startsWith('./')&&files.includes('studio/'+r.slice(2))))
  for(const worker of ['generation.worker-','image-worker-'])
    assert(files.some(file=>file.startsWith('studio/assets/'+worker)))
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}})
  const zipped=await JSZip.loadAsync(bytes,{checkCRC32:true})
  assert.equal(Object.values(zipped.files).filter(f=>!f.dir).length,files.length)
  for (const name of files)
    assert(fs.readFileSync(path.join(dist,name)).equals(await zipped.file(dirname+'/'+name).async('nodebuffer')),name)
  const filename=dirname+'-v'+version+'.zip'
  if (process.argv.includes('--pack')) fs.writeFileSync(filename,bytes,{flag:'wx'})
  console.log('Studio site PASS',old.length,'個原版檔案完全相同，網站共',files.length,'個檔案，',
    process.argv.includes('--pack')?filename:'記憶體封裝',bytes.length,'bytes')
}
release().catch(err=>{console.error(err);process.exitCode=1})
