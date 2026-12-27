import { engine, format, type GameMap, type Result, type Variant } from '../engine'
import type { ToolMap } from '../toolMap'
import { active, type Model } from './model'

export function difference(a: GameMap, b: GameMap) {
  const mask = new Uint8Array(a.tiles.length)
  let ground = 0, life = 0
  for (let i=0; i<mask.length; ++i) {
    if (a.map[a.tiles[i]] !== b.map[b.tiles[i]]) { mask[i]=1; ground++ }
    else if (a.plants?.[i] !== b.plants?.[i] || a.ice.has(i) !== b.ice.has(i)) { mask[i]=2; life++ }
  }
  return {mask, message:'地格變動 '+format(ground)+' 格，另有 '+format(life)+' 格只改變植被或冰雪。'}
}
export type Diff = ReturnType<typeof difference>
export type Trial = { result: Result; variant: Variant; label: string; diff: Diff }
export type Baseline = { image: HTMLCanvasElement; diff: Diff }

export function previewText(trial: Trial) {
  const {coastStats:c, remodelStats:r} = active(trial.variant)
  let text = ''
  if (trial.label === '自然化') text = c ?
    '相對底圖，海岸新增 '+format(c.added)+' 格、退縮 '+format(c.removed)+' 格，伴島 '+c.islets+' 座。' : '已清除自然化。'
  else if (r) text = '相對重塑前，陸地新增 '+format(r.added)+' 格、退縮 '+format(r.removed)+
    ' 格，高度變動 '+format(r.raised+r.lowered)+' 格，河湖改變 '+format(r.changedWater)+' 格。'
  return text + trial.diff.message
}

export function comparison(m: Model, trial?: Trial, last?: Diff, baseline?: Baseline): ToolMap {
  const changes = trial?.diff ?? last
  const layers: {id:string;label:string}[] = []
  if (trial) layers.push({id:'workPreview',label:'套用前預覽'},{id:'workSeaView',label:'水深預覽'})
  if (changes) layers.push({id:'workDiff',label:'本次調整差異'})
  if (baseline) layers.push({id:'workOrigin',label:'初始地圖'},{id:'workCompare',label:'與初始地圖比較'})
  const mask = (id: string) => id === 'workDiff' ? changes?.mask : id === 'workCompare' ? baseline?.diff.mask : undefined
  return {
    layers,
    render(key) {
      if (key === 'workOrigin') return baseline?.image
      if (trial && (key === 'workPreview' || key === 'workSeaView'))
        return engine.view.render(trial.result,trial.variant,key === 'workPreview' ? 'terrain' : 'ocean')
      const delta = mask(key)
      if (delta) return engine.view.render(m.r,m.v,'changes',delta)
    },
    legend(key) {
      if (key === 'workOrigin') return '初始地圖 · 匯出仍使用目前地圖'
      if (trial && (key === 'workPreview' || key === 'workSeaView')) return trial.label+' · 尚未套用'
      if (mask(key)) return (trial && key === 'workDiff' ? '未套用 · ' : '')+'金色為地格變化，藍色為植被或冰雪變化'
    },
    describe(key,i) {
      if (key === 'workOrigin') return '初始地圖預覽'
      if (trial && key === 'workSeaView') return engine.view.seaDetail(trial.variant,i)
      if (trial && key === 'workPreview') return engine.palette.info(trial.variant.data.map[trial.variant.data.tiles[i]]).label+' · 尚未套用'
      const delta = mask(key)
      if (delta) return ['未變動','地格改變','植被或冰雪改變'][delta[i]]
    },
  }
}
