import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, Dice5, Eye, RotateCcw, Waves } from 'lucide-react'
import { useStudio } from '../store'
import { format, type Variant } from '../engine'
import type { Settings } from '../settings/types'
import { api, currentSea, savedSea, withSea, type Sea } from './sourceEngine'
import { Panel } from './Fields'
import { Section, Select, Slider } from '../settings/Fields'
import shared from '../settings/Settings.module.css'
import s from './Sources.module.css'

type Mode = Sea['mode']
type RangeKey = Exclude<keyof Sea, 'version' | 'mode' | 'seed'>

// 保持 v0.16.0 ocean-ui.js 的預設組合。變更預設時只重設七個滑桿。
const presets: ReadonlyArray<readonly [string, string, Partial<Record<RangeKey, number>>]> = [
  ['balanced', '自然均衡', {}],
  ['shelf', '寬廣大陸棚', {shallow: 62, shelf: 75, link: 75, relief: 45}],
  ['steep', '陡峭深海岸', {shallow: 35, shelf: 30, link: 30, relief: 88}],
  ['islands', '群島淺海', {shallow: 57, shelf: 65, link: 95, complexity: 60, offshore: 25}],
  ['complex', '複雜海底地形', {variation: 90, relief: 75, complexity: 90, offshore: 35}],
]
const modes: Record<Mode, string> = {
  auto: '自動判斷', natural: '自然生成', faithful: '忠實還原', mixed: '混合生成', legacy: '傳統距岸',
}
const notes: Record<Mode, string> = {
  auto: '保留原圖水深，缺少資料的水域依地勢補足。',
  faithful: '保留原圖水深，缺少資料的水域依傳統距岸法推估。',
  natural: '依海岸線和陸地地勢重建全部水深。',
  mixed: '已知水深採原圖 70%、生成 30%。沒有水深資料的區域完全由自然生成補足。',
  legacy: '依海格與岸線的四向距離分為淺海、近海及深海。',
}
const ranges: ReadonlyArray<readonly [RangeKey, string]> = [
  ['shallow', '淺海寬度'], ['shelf', '大陸棚寬度'], ['variation', '自然化強度'],
  ['relief', '陸地地勢影響'], ['link', '島群連結程度'], ['complexity', '海底複雜度'],
  ['offshore', '遠洋地形頻率'],
]

interface OceanProps {
  settings: Settings
  current?: Variant
  trial?: Variant
  previewing: boolean
  onPreview: (settings: Settings) => Promise<void>
  onCancel: () => void
  onApply: () => void
}

function seaSummary(current: Variant, trial: Variant) {
  const counts = [0, 0, 0]
  let changed = 0
  for (let i = 0; i < trial.land.length; ++i) {
    if (trial.land[i]) continue
    const type = trial.types[i]
    counts[type]++
    if (current.types[i] !== type) changed++
  }
  return {deep: counts[0], near: counts[1], shallow: counts[2], changed}
}

export function OceanPanel({settings, current, trial, previewing, onPreview, onApply, onCancel}: OceanProps) {
  const [draft, setDraft] = useState(() => currentSea(settings))
  const [seed, setSeed] = useState(() => String(draft.seed))
  const [pending, setPending] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const summary = useMemo(() => current && trial && seaSummary(current, trial), [current, trial])
  const hasChange=useStudio(state=>!!state.seaChange)
  const now=useMemo(()=>current&&seaSummary(current,current),[current])
  const view=(layer:string)=>useStudio.setState({layer})
  const dry = current && !current.land.includes(0)
  const complete = useMemo(() => {
    const quality = current?.terrain?.alt?.quality
    const depth=(settings.terrain as {layers:{depth?:unknown}}|undefined)?.layers.depth
    return !!current && current.land.every((t, i) => t || (quality?quality[i]:depth&&!current.sourceLand?.[i]))
  }, [current,settings.terrain])
  useEffect(() => {
    const sea = currentSea(settings)
    setDraft(sea)
    setSeed(String(sea.seed))
    setRestoring(false)
  }, [settings])

  if (settings.version !== '0.6.11') {
    return <Panel title="海洋水深" Icon={Waves} actions={null}>
      <p className={s.message}>目前載入的是舊版地形。請先建立 v0.6.11 地形的世界再重算水深，舊版設定可繼續匯出。</p>
    </Panel>
  }

  const fixed = draft.mode === 'faithful' || draft.mode === 'legacy'
  const known = draft.mode === 'auto' && complete
  const valid = /^\d+$/.test(seed) && Number(seed) <= 0xffffffff
  const defaults = api.ocean.defaults()
  const preset = presets.find(([, , params]) => ranges.every(([key]) => draft[key] === (params[key] ?? defaults[key])))
  const change = (next: Partial<Sea>, raw = seed) => {
    if (previewing) onCancel()
    setDraft(prev => ({...prev, ...next}))
    setSeed(raw)
    setRestoring(false)
  }
  const tryPreview = async (sea: Sea | null) => {
    if (pending) return
    setPending(true)
    setRestoring(sea === null)
    try {
      await onPreview(withSea(settings, sea))
    } finally {
      setPending(false)
    }
  }
  const reroll = () => {
    const next = crypto.getRandomValues(new Uint32Array(1))[0]
    setSeed(String(next))
    void tryPreview({...draft, seed: next})
  }
  const actions = previewing ? <>
    <button type="button" id="cancelCoast" disabled={pending} onClick={onCancel}>取消</button>
    <button type="button" className={s.primary} id="commitCoast" disabled={pending} onClick={onApply}>
      <Check size={17}/>{restoring ? '恢復原始水深' : '套用水深'}
    </button>
  </> : <>
    <button type="button" id="rollOcean" disabled={pending || fixed || known || dry}
      title="更換水深種子並預覽" onClick={reroll}><Dice5 size={17}/>重抽</button>
    <button type="button" className={s.primary} id="tryOcean" disabled={pending || !valid || dry}
      onClick={() => void tryPreview({...draft, seed: Number(seed)})}>
      <Eye size={17}/>{pending ? '正在重算…' : '預覽水深'}
    </button>
  </>

  return <Panel title="海洋水深" Icon={Waves} actions={actions}
    onReset={pending ? undefined : () => change(defaults, String(defaults.seed))}>
    <fieldset className={s.fields} disabled={pending}>
      <Section title="水深來源" id="seaSource">
        {now&&<p className={s.note} id="currentSeaStats">目前淺海 {format(now.shallow)} 格、近海 {format(now.near)} 格、深海 {format(now.deep)} 格。</p>}
        <div className={shared.row}>
          <button className={shared.action} type="button" id="seeSea" onClick={()=>view('ocean')}>查看水深圖</button>
          {(previewing||hasChange)&&<button className={shared.action} type="button" id="seaChanges" onClick={()=>view('seaDiff')}>查看差異</button>}
        </div>
        <div className={shared.grid}>
          <Select id="workSeaMode" label="生成方式" value={draft.mode} options={modes}
            onChange={mode => change({mode}, valid ? seed : '0')}/>
          <label className={shared.field}>海底地形
            <span className={shared.select}>
              <select id="workSeaPreset" disabled={fixed} value={preset?.[0] ?? 'custom'}
                onChange={e => {
                  const row = presets.find(([id]) => id === e.currentTarget.value)
                  if (row) change({...defaults, ...row[2], mode: draft.mode})
                }}>
                {presets.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                {!preset && <option value="custom" hidden>自訂</option>}
              </select>
              <ChevronDown size={15}/>
            </span>
          </label>
        </div>
        {dry ? <p className={s.warning}>這張地圖沒有可重算的海格。</p>
          : known ? <p className={s.note}>海格已有完整水深，改選「自然生成」或「混合生成」可重抽。</p>
          : <p className={s.note}>{notes[draft.mode]}</p>}
        {!fixed && <div className={shared.field}>
          <label htmlFor="workSeaSeed">水深種子</label>
          <div className={s.line}>
            <input id="workSeaSeed" className={shared.text} type="number" inputMode="numeric" min="0" max="4294967295" required
              aria-invalid={!valid} value={seed} onChange={e => change({}, e.currentTarget.value)}/>
            <button className={shared.dice} type="button" id="workSeaReroll" title="重抽水深" aria-label="重抽水深"
              disabled={dry || known} onClick={reroll}>
              <Dice5 size={18}/>
            </button>
          </div>
          {!valid && <p className={s.error} role="alert">請輸入 0 至 4,294,967,295 的整數。</p>}
        </div>}
      </Section>
      {previewing && <div className={s.trial} id="seaStats" role="status">
        <strong>{restoring ? '正在預覽原始水深' : '水深預覽尚未套用'}</strong>
        {summary && <p>淺海 {format(summary.shallow)} 格、近海 {format(summary.near)} 格、深海 {format(summary.deep)} 格。
          其中 {format(summary.changed)} 格改變水深級別。可切換至「水深差異」查看。</p>}
      </div>}
      {!fixed && <Section title="海底形態" id="seaSliders">
        <p className={s.note}>島群連結會加寬島間淺海，島嶼仍彼此分開。遠洋地形頻率設為 0 即可關閉。</p>
        {ranges.map(([key, label]) => <Slider key={key}
          id={'workSea' + key[0].toUpperCase() + key.slice(1)} label={label} value={draft[key]}
          onChange={value => change({[key]: value})}/>)}
      </Section>}
      <div className={s.padding}>
        <p className={s.note}>只調整海格，保留陸地、河湖及保護區。遊戲地格以 200 與 2,000 公尺為水深分界。</p>
        {savedSea(settings) && <button className={shared.action} id="restoreOcean" type="button" onClick={() => void tryPreview(null)}>
          <RotateCcw size={16}/>預覽原始水深
        </button>}
      </div>
    </fieldset>
  </Panel>
}
