// 以正式版載入順序封裝原有演算法。只改模組邊界、Worker 入口及資源網址。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'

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
  ...engine.filter(n => !templates.includes(n)).map(js),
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
