// 以正式版載入順序封裝原有演算法。只改模組邊界、Worker 入口及資源網址。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'

import { transferable } from './plan.mjs'

const root = new URL('../../WorldBox-Map-Lab/', import.meta.url)
const dest = new URL('../src/generated/', import.meta.url)
const read = file => readFileSync(new URL(file, root), 'utf8')
const js = name => read('js/' + name + '.js')
function replaceOnce(source, old, value) {
  if (source.split(old).length !== 2) throw Error('請檢查舊版模組介面 ' + old)
  return source.replace(old, () => value)
}
function emit(file, sources) {
  writeFileSync(new URL(file, dest), sources.join('\n;\n') + '\n')
}
mkdirSync(dest, { recursive: true })
copyFileSync(new URL('island.svg',root),new URL('island.svg',dest))
const names = [...read('index.html').matchAll(/<script defer src="\.\/js\/([\w-]+)\.js"/g)].map(m => m[1])
const engine = names.slice(names.indexOf('world'), names.indexOf('view') + 1)
if (engine[0] !== 'world' || engine.at(-1) !== 'view' || engine.some(n => n.endsWith('-ui')))
  throw Error('正式版引擎入口已變更')
const templates = ['stats-v17', 'blank-v17']
emit('engine.js', [
  replaceOnce(js('archive'), 'window.MapLab = {};', 'const MapLab = {};'),
  ...engine.filter(n => !templates.includes(n)).map(n=>transferable(n,js(n),replaceOnce)),
  'export default MapLab',
])
const image = js('image')
const processors = ['segment','altimetry','raster'].map(js)
emit('image-worker.js', [
  replaceOnce(image, "importScripts('segment.js','altimetry.js','raster.js');", processors.join('\n;\n')),
])
// 生成 Worker 不載入圖片辨識與 SQLite 範本。網頁使用相同模組實例。
emit('browser.js', [
  "import MapLab from './engine.js'",
  ...templates.map(js), ...processors, js('legend'),
  replaceOnce(image, 'document.currentScript.src', "new URL('./image-worker.js', import.meta.url).href"),
])

await import('./importer.mjs')
await import('./saves.mjs')
await import('./terrain.mjs')

// 將舊版說明整理成可展開的純文字章節。入口名稱沿用新版工作區。
const guide=js('app').split("$('guide').onclick=")[1].split('async function importFiles')[0]
  .replaceAll("'+'",'').replaceAll(/'\+\s*'/g,'')
  .replaceAll('v0.16.0 沿用','Studio 沿用')
  .replaceAll('按地圖下方「大陸分區」','到「地圖調整 → 分區」按「大陸分區」')
  .replaceAll('在下方切換三案。「評分」','在「分析評分」切換三案。詳細報表')
  .replaceAll('「快速」','「地圖調整 → 局部」')
  .replaceAll('到「重算」點圖','到「分層」點圖')
  .replaceAll('「原始圖」可比較','「恢復」可比較')
  .replaceAll('「自然化」可調整','「海岸」可調整')
  .replaceAll('展開「保護區」','選「保護」')
  .replaceAll('按「匯入圖片」','按「圖片匯入 → 進階匯入」')
const chapters=[]
for(const [,tag,content] of guide.matchAll(/<(h3|p)>([^<]*)<\/\1>/g)){
  if (tag==='h3') chapters.push({title:content.replace(/^\d+　/,''),lines:[]})
  else chapters.at(-1).lines.push(content)
}
if(chapters.length<20||chapters.some(c=>!c.lines.length))throw Error('使用說明不完整')
writeFileSync(new URL('guide.json',dest),JSON.stringify(chapters))
