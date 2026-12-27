// Worker、Studio 與地形測試共用相同來源。明列載入順序，避免建置依賴歷史首頁的標籤或 UI 腳本。
import {readFileSync} from 'node:fs'

export const shared = new URL('../../WorldBox-Map-Lab/', import.meta.url)
export const read = path => readFileSync(new URL(path, shared), 'utf8')
export const js = name => read('js/' + name + '.js')
export const template = file => readFileSync(new URL('../templates/' + file, import.meta.url), 'utf8')

export const engine = [
  'world','palette','core','coast','relief','hydro','routes','climate','biomes','ecology',
  'styles','strategy','littoral','ridges','drainage','morphology','landforms','atlas','insular',
  'coast-budget','straits','archipelago','geography','probes','adjust','terrain','height-landform',
  'elevation','spine','landmasses','divisions','contour','contour-ranges','contour-relief',
  'contour-flow','contour-survey','height-plan','height-relief','ocean','water-map','image-recipe',
  'islands','naturalize','remodel','workshop','generate','view',
]
// 只在瀏覽器主執行緒匯出存檔時需要空白範本。
export const templates = ['stats-v17', 'blank-v17']
