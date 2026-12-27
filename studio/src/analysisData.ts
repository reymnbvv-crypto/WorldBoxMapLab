import { engine, percent, type Result, type Route, type Variant } from './engine'

// 這些量測只在對應的地形、交通演算法版本存在。保留舊版沒有出口或共同測點的情形。
type Basic = NonNullable<Variant['analysis']>
type Pass = NonNullable<Basic['network']['pass']>
type Island = NonNullable<Variant['t']['big']>[number]
interface Analysis extends Omit<Basic, 'network' | 'sea'> {
  basin: boolean
  network: Omit<Basic['network'], 'pass' | 'centers'> & {
    invalid?: number
    centers: { i: number, origin?: number }[]
    pass?: Pass & { a: number, d: number }
  }
  sea?: {
    valid: boolean, mouth: boolean, enclosed: boolean, area: number
    outlets?: number, shores?: number, innerIslands?: number, coastalReach?: number
    exits?: { i: number, valid: boolean, width: number, alternate?: boolean, gap?: number }[]
  }
}
type Drain = {
  longest: number
  basins: { region: number, expected?: number, visible?: number }[]
}
export function measurements(v: Variant) {
  return {
    analysis: v.analysis as Analysis | undefined,
    drain: v.drain as Drain | undefined,
    islands: v.t.big as (Island & { size: 'compact' | 'regular' | 'large' | 'giant', range: boolean })[] | undefined,
  }
}

export function recommendation({pick,c,list}: Result) {
  if (pick.reasons.length) return '本次三案都未達必要條件。可換種子或調整條件。'
  const lead = '建議' + engine.generate.names[pick.id] + '。'
  if (c.lock !== 'free') return lead + '已優先保護指定的區域關係。'
  if (c.mode === 'natural' && pick.id === 'natural') return '自然生成保留原貌，不採用交通修正。'
  if (pick.analysis) {
    if (pick.score == null) return '權重皆為 0，依原始順序列出合格方案。'
    const other = list.filter(v => v !== pick && !v.reasons.length && !v.identical)
      .sort((a,b) => (b.score ?? -1) - (a.score ?? -1))[0]
    if (!other?.analysis || other.score == null) return lead + '沒有其他合格且地格不同的方案。'
    const scores = other.analysis.scores
    const gains = pick.analysis.scores.map((x,i) => x == null || scores[i] == null ? 0 : x - scores[i])
    const index = gains.indexOf(Math.max(...gains))
    const detail = gains[index] > 0 ? engine.styles.axes[index] + '高 ' + gains[index] + ' 分。' : '分項相近。'
    return lead + '與' + engine.generate.names[other.id] + '相比，' + detail +
      '綜合分數 ' + pick.score.toFixed(1) + ' ／ ' + other.score.toFixed(1) + '。'
  }
  const [natural, bridge, channel] = list
  if (c.bay === 'none' && c.mode === 'balance' && pick === natural) return '未指定海灣，平衡模式優先保留原貌。'
  if (pick === channel) {
    const a = bridge.t.ship?.steps, b = channel.t.ship?.steps
    const gain = a == null || b == null ? '海峽讓原先隔開的水域相通。' : '海峽縮短水路 ' + Math.max(0,a-b) + ' 步。'
    return lead + gain + (channel.t.road?.steps == null ? '兩側平原會失去陸路。' : '')
  }
  if (channel.t.road?.steps == null && pick.t.road?.steps != null)
    return lead + '開峽會切斷 A–B，最大可達陸地降至 ' + percent(channel.t.reach) + '。'
  if (pick === bridge && natural.t.road?.steps == null) return lead + '恢復兩側平原間的陸路。'
  return lead + (pick === natural ? '原貌的全圖評分最高，無須額外開挖或填土。' : '綜合可達範圍、繞行、大陸數及改動量。')
}

export function shipNote(route: Route) {
  if (route.unavailable) return '缺少兩個共用海面測點，此測線不計入水路評分。'
  if (route.invalid) return '原測點已失效，無法判定航道是否中斷。此測線不計入水路評分。'
  if (route.local) return '兩點位於同側或相距過近，僅供局部參考。此測線不計入水路評分。'
  if (route.relocated) return '沿用三案共用的替代海面測點。'
  return ''
}

export function sourceSummary({c}: Result, v: Variant) {
  const {layers} = c.terrain as {layers:{z?:unknown,minZ?:unknown,depth?:unknown}}
  const limits = (c.heightPlan as {limits?:unknown})?.limits
  const height = v.remodelStats ? '進階重塑' : limits ? '高度約束生成' : c.elevation ? '忠實高度還原' :
    c.contour ? '依輪廓生成' : layers.z ? '指定高度' : layers.minZ ? '距岸坡度與高度區間' : '距岸坡度'
  const modes = {auto:'自動判斷',natural:'自然生成',mixed:'混合生成',legacy:'傳統距岸',faithful:'忠實還原'}
  const ocean = ((c.workshop as {sea?:unknown})?.sea ?? c.ocean) as {mode:keyof typeof modes} | undefined
  const coast = (c.elevation as {config:{depth:string}})?.config.depth === 'coast'
  const depth = ocean ? modes[ocean.mode] : v.seaEdit ? '局部自然生成' : coast ? '依距岸推估' :
    c.elevation ? '圖例／標尺或距岸' : layers.depth ? '指定水深' : '距岸距離'
  return {height,depth}
}
