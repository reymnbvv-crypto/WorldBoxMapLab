// 範例島只在主視窗需要，不併入產生地圖的 Worker。
import { readFileSync, writeFileSync } from 'node:fs'

const demo = readFileSync(new URL('../../WorldBox-Map-Lab/js/example.js', import.meta.url), 'utf8')
writeFileSync(new URL('../src/generated/example.js', import.meta.url),
  "import MapLab from './engine.js'\n" + demo)
