// 範例島只在主視窗需要，不併入產生地圖的 Worker。
import { js } from './core.mjs'
import { writeFileSync } from 'node:fs'

writeFileSync(new URL('../src/generated/example.js', import.meta.url),
  "import MapLab from './engine.js'\n" + js('example'))
