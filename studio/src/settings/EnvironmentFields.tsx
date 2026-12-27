import { useRef, useState } from 'react'
import { MapPin, X } from 'lucide-react'
import { engine, format, type Variant } from '../engine'
import { Check, Integer, Section, Seed, Select, Slider } from './Fields'
import type { PageProps } from './SettingsPanel'
import type { BiomeZone, Environment } from './types'
import css from './Settings.module.css'

type Placement = Pick<BiomeZone, 'id' | 'r'>
export interface EnvironmentControls {
  result?: Variant
  zone?: Placement | null
  onRain?: () => void
  onZone?: (zone: Placement | null) => void
}

const hints = {
  natural: '按氣候與地勢分布。',
  ratio: '權重換算成土壤比例，核心優先。',
  custom: '核心周圍依氣候過渡，重疊時以較新的核心為準。',
}

const biomes = () => engine.biomes.codes.map(([code]) => {
  const { label, color } = engine.palette.info(code)
  return { label: label.split(' · ')[0], color }
})

export function EnvironmentFields({ value: c, update, result, zone, onZone, onRain }: PageProps & EnvironmentControls) {
  const env = c.environment
  const set = (patch: Partial<Environment>) => update({ environment: { ...env, ...patch } })
  const count = env.weights.filter(Boolean).length
  if (c.version === '0.3.0') return <div className={css.intro}>
    <p className={css.hint}>目前沿用 v0.3 降雨與草原地格。在「風格」切換演算法版本可啟用氣候與植被。</p>
    <button type="button" className={css.action} onClick={() => update({ version: '0.5.0' })}>啟用氣候與群系</button>
  </div>

  return <>
    <Section title="氣候">
      {engine.atlas.hasIslands(c.version) &&
        <Select label="緯度範圍" value={c.latitude} onChange={latitude => update({ latitude })}
          options={{ auto: '自動 · ' + engine.climate.latitude({ ...c, latitude: 'auto' }).name, world: '完整世界',
            north: '北半球溫帶', south: '南半球溫帶', tropic: '熱帶', polar: '北方寒帶' }} />}
      <Select label="盛行風向" value={env.wind} onChange={wind => set({ wind })}
        options={{ W: '西風　西 → 東', E: '東風　東 → 西', N: '北風　北 → 南', S: '南風　南 → 北' }} />
      {onRain&&<button className={css.action} type="button" onClick={onRain}>查看降雨</button>}
      <Slider label="相對降雨量" min={10} max={200} value={env.rainfall} onChange={rainfall => set({ rainfall })} />
      <Slider label="雨影強度" value={env.shadow} onChange={shadow => set({ shadow })} />
      <Slider label="氣候暖度" value={env.heat} onChange={heat => set({ heat })} />
    </Section>
    <Section title="群系與植被">
      <Select label="分布模式" value={env.mode}
        options={{ natural: '自然分布', ratio: '指定比例', custom: '自由配置' }}
        onChange={mode => { onZone?.(null); set({ mode }) }} />
      <p className={count ? css.hint : css.warning}>
        {count ? '啟用 ' + count + ' 種群系。' + hints[env.mode] : '請至少啟用一種群系。'}
      </p>
      <Slider label="交界起伏" value={env.transition} onChange={transition => set({ transition })} />
      <Slider label="植被密度" value={env.vegetation} onChange={vegetation => set({ vegetation })} />
      <Slider label="高山冰雪" value={env.snow} onChange={snow => set({ snow })} />
    </Section>
    {(env.mode !== 'natural' || env.zones.length > 0) &&
      <ZoneFields environment={env} zone={zone} onZone={onZone} onChange={zones => set({ zones })} />}
    <Section title={env.mode === 'ratio' ? '設定群系比例' : '選擇群系'} collapsed>
      <BiomeWeights weights={env.weights} ratio={env.mode === 'ratio'} onChange={weights => set({ weights })} />
    </Section>
    {result?.area && <AreaReport result={result} />}
    <Section title="環境種子" collapsed>
      <Seed label="氣候" value={env.climateSeed} onChange={climateSeed => set({ climateSeed })} />
      <Seed label="群系" value={env.biomeSeed} onChange={biomeSeed => set({ biomeSeed })} />
      <Seed label="植被" value={env.plantSeed} onChange={plantSeed => set({ plantSeed })} />
    </Section>
  </>
}

function BiomeWeights({ weights, ratio, onChange }: {
  weights: number[]
  ratio: boolean
  onChange: (weights: number[]) => void
}) {
  const previous = useRef(weights.slice())
  const sum = weights.reduce((a, b) => a + b, 0)
  const set = (index: number, n: number) => onChange(weights.map((v, i) => i === index ? n : v))
  return <>
    <div className={css.row}>
      <button type="button" className={css.action} onClick={() => onChange(engine.biomes.defaults.weights.slice())}>預設</button>
      <button type="button" className={css.action} onClick={() => onChange(weights.map(() => 1))}>全選</button>
      <button type="button" className={css.action} onClick={() => onChange(weights.map(() => 0))}>清除</button>
    </div>
    {!sum && <p className={css.warning} role="status">請至少啟用一種群系。</p>}
    {ratio && <p className={css.hint}>輸入 0 到 100 的整數。0 表示不分配額外土壤。</p>}
    <div className={ratio ? css.ratios : css.grid}>
      {biomes().map(({ label, color }, i) => <div key={label} className={css.biome}>
        <span className={css.swatch} style={{ backgroundColor: color }} />
        {ratio ? <>
          <span>{label}</span>
          <Integer label={label} max={100} value={weights[i]} onChange={n => set(i, n)} />
          <small>{(100 * weights[i] / (sum || 1)).toFixed(1)}%</small>
        </> : <Check label={label} value={weights[i] > 0} onChange={active => {
          if (!active) previous.current[i] = weights[i]
          set(i, active ? previous.current[i] || 1 : 0)
        }} />}
      </div>)}
    </div>
  </>
}

function ZoneFields({ environment: { zones, mode }, zone, onZone, onChange }: EnvironmentControls & {
  environment: Environment
  onChange: (zones: BiomeZone[]) => void
}) {
  const [draft, setDraft] = useState<Placement>({ id: 7, r: 16 })
  const options = biomes()
  const active = zone ?? draft
  function set(patch: Partial<Placement>) {
    const next = { ...active, ...patch }
    setDraft(next)
    if (zone) onZone?.(next)
  }
  return <Section title={'群系核心 · ' + zones.length + ' / 64'}>
    {mode === 'natural' ? <p className={css.hint}>自然分布會保留設定，暫停套用核心。</p> :
      onZone && <>
        <Select label="指定核心" value={active.id} onChange={id => set({ id })}
          options={Object.fromEntries(options.map((item, i) => [i, item.label]))} />
        <Slider label="核心半徑" min={1} max={128} unit=" 格" value={active.r} onChange={r => set({ r })} />
        <button type="button" className={css.action} aria-pressed={!!zone} disabled={!zone && zones.length >= 64}
          onClick={() => onZone(zone ? null : draft)}>
          <MapPin size={16} />{zone ? '取消放置' : '在地圖上指定中心'}
        </button>
        {zone && <p className={css.hint}>請點選地圖上的高土或低土。</p>}
      </>}
    {zones.map(({ id, x, y, r }, i) => <div key={i} className={css.row}>
      <span className={css.swatch} style={{ backgroundColor: options[id].color }} />
      <span>{options[id].label} ({x}, {y}) · {r} 格</span>
      <button type="button" aria-label={'移除核心 ' + (i + 1)} title="移除" className={css.dice}
        onClick={() => onChange(zones.filter((_, j) => i !== j))}><X size={15} /></button>
    </div>)}
  </Section>
}

function AreaReport({ result }: { result: Variant }) {
  const { area, data, vegetation } = result
  if (!area) return null
  const items = biomes()
  const share = (n: number) => area.total ? (100 * n / area.total).toFixed(2) + '%' : '—'
  const missing = Array.from(vegetation?.missing ?? [])
  return <Section title="群系面積與植被" collapsed>
    <p className={css.hint}>目前成圖的高低土合計 {format(area.total)} 格，植被 {format(data.plantCount ?? 0)} 筆，
      凍結 {format(data.ice.size)} 格。</p>
    <table className={css.report}>
      <thead><tr>
        <th>群系</th>
        <th>格數{area.goals && <small>差額</small>}</th>
        <th>占比{area.goals && <small>目標</small>}</th>
      </tr></thead>
      <tbody>{area.counts.map((n, i) => {
        const target = area.goals?.[i]
        if (!n && !target) return null
        const delta = n - (target ?? 0)
        return <tr key={i}>
          <th scope="row"><span className={css.swatch} style={{ backgroundColor: items[i].color }} />{items[i].label}</th>
          <td>{format(n)}{target != null && <small>{delta > 0 && '+'}{format(delta)}</small>}</td>
          <td>{share(n)}{target != null && <small>{share(target)}</small>}</td>
        </tr>
      })}</tbody>
    </table>
    {area.warnings.map((text, i) => <p key={i} className={css.warning}>{text}</p>)}
    {missing.length > 0 && <div>
      <p className={css.hint}>以下土壤缺少對應的植被樣本，保留群系且不放植物。</p>
      <ul className={css.missing}>{missing.map(([code, n]) =>
        <li key={code}>{engine.palette.info(code).label} · {format(n)} 格</li>
      )}</ul>
    </div>}
  </Section>
}
