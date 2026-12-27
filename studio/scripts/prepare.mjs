// 封裝共用模組和 Studio 的 Worker 入口。
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { shared, js, engine, templates } from './core.mjs'
import { transferable } from './plan.mjs'

const dest = new URL('../src/generated/', import.meta.url)
function replaceOnce(source, old, value) {
  if (source.split(old).length !== 2) throw Error('請檢查舊版模組介面 ' + old)
  return source.replace(old, () => value)
}
function emit(file, sources) {
  writeFileSync(new URL(file, dest), sources.join('\n;\n') + '\n')
}
mkdirSync(dest, { recursive: true })
copyFileSync(new URL('island.svg',shared),new URL('island.svg',dest))
copyFileSync(new URL('../templates/guide.json',import.meta.url),new URL('guide.json',dest))
emit('engine.js', [
  replaceOnce(js('archive'), 'window.MapLab = {};', 'const MapLab = {};'),
  ...engine.map(n=>transferable(n,js(n),replaceOnce)),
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
