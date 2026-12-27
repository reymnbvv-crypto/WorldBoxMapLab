import { useState } from 'react'
import { engine } from '../engine'
import { Check, Section, Select, Slider } from './Fields'
import type { PageProps } from './SettingsPanel'
import type { StyleId, WorldStyle } from './types'
import css from './Settings.module.css'

export interface ScoreControls {
  onWeights?: (weights: number[] | null) => void
}

const descriptions = [
  '平原集中，外圍山系保留通往低地的缺口。',
  '深灣與半島交錯，多片中型腹地向沿岸延伸。',
  '高地與平原隔山相望，河谷穿過山脊。',
  '內海與沿岸腹地環繞狹口，連向外海。',
  '地形自由發展，預設沿用原貌，保留天然隔離。',
]

const versions = {
  '0.6.11': 'v0.6.11　大島與海岸修正',
  '0.6.10': 'v0.6.10　大型島嶼與地域氣候',
  '0.6.9': 'v0.6.9　五型構圖與山川',
  '0.6.8': 'v0.6.8　交通測點與內海判定',
  '0.6.7': 'v0.6.7　陸橋分水與內海出口',
  '0.6.6': 'v0.6.6　大陸邊界、半島與內海',
  '0.6.5': 'v0.6.5　山脊、河谷與海岸',
  '0.6.0': 'v0.6　重現舊版地形',
  '0.5.0': 'v0.5　氣候與群系',
  '0.3.0': 'v0.3　降雨與草原地格',
}

function preset(s: WorldStyle) {
  const pure = s.main === 'auto' && s.mix.filter(Boolean).length === 1 && s.mix.includes(100)
  return pure ? engine.styles.ids[s.mix.indexOf(100)] : 'mix'
}

function styleNames() {
  const { ids, labels } = engine.styles
  return Object.fromEntries(ids.map((id, i) => [id, labels[i] + '型'])) as Record<StyleId, string>
}

export function StyleSelect({ value: c, update }: PageProps) {
  const legacy = !c.version.startsWith('0.6.')
  const s = c.style
  const options = { ...styleNames(), mix: '自訂混合' }
  function select(name: StyleId | 'mix' | 'legacy') {
    if (name === 'legacy') return
    const lead = engine.styles.lead(s)
    const mix = engine.styles.ids.map((id, i) => {
      if (name !== 'mix') return id === name ? 100 : 0
      if (i === lead) return 70
      return i === (lead === 3 ? 2 : 3) ? 30 : 0
    })
    update({
      version: legacy ? engine.generate.defaults.version : c.version,
      style: { ...s, mix, main: 'auto', weights: null },
    })
  }
  if (legacy) return <Select label="地理風格" value="legacy"
    options={{ ...options, legacy: '沿用 v' + c.version }} onChange={select} />
  return <Select<StyleId | 'mix'> label="地理風格" value={preset(s)} options={options} onChange={select} />
}

export function StyleFields({ value, update, onWeights }: PageProps & ScoreControls) {
  const s = value.style
  const { styles } = engine
  const lead = styles.lead(s)
  const sum = s.mix.reduce((a, b) => a + b, 0)
  const set = (patch: Partial<WorldStyle>) => update({ style: { ...s, ...patch } })
  const modern = value.version.startsWith('0.6.')
  return <>
    <Section title="風格預設">
      <StyleSelect value={value} update={update} />
      {modern && <>
        {sum > 0 && <p className={css.hint}>{styles.labels[lead]}型　{descriptions[lead]}</p>}
        <Slider label="大陸差異" value={s.spread} onChange={spread => set({ spread })} />
      </>}
    </Section>
    {modern && <>
      <Section title="地理風格權重">
        <Select label="主構圖" value={s.main} onChange={main => set({ main })}
          options={{ auto: '自動 · 最高權重', ...styleNames() }} />
        {styles.labels.map((label, i) =>
          <Slider key={label} label={label + '型'} value={s.mix[i]}
            unit={' · ' + (100 * s.mix[i] / (sum || 1)).toFixed(1) + '%'}
            onChange={n => set({ mix: s.mix.map((m, j) => j === i ? n : m) })} />
        )}
        {sum ? <p className={css.hint}>比例自動換算。自動構圖同分時，依上方順序決定。</p> :
          <p className={css.warning}>請至少為一種風格設定正權重。</p>}
      </Section>
      <Section title="必要條件">
        <Check label="內海須有通往外海的出口" value={s.sea} onChange={sea => set({ sea })} />
        <Check label="最大腹地至少占土壤四分之一" value={s.plain} onChange={plain => set({ plain })} />
        <Check label="指定核心須有能排水的盆地" value={s.basin} onChange={basin => set({ basin })} />
        <p className={css.hint}>在「山川」指定核心。未達必要條件的方案仍可比較，但無法匯出。</p>
      </Section>
      <Section title="評分權重">
        <ScoreFields key={JSON.stringify([s.mix, s.weights])} style={s} onWeights={onWeights}
          onSave={weights => set({ weights })} />
      </Section>
    </>}
    <Section title="演算法版本" collapsed={modern}>
      <Select label="地形演算法" value={value.version} options={versions} onChange={version => update({ version })} />
      <p className={css.hint}>舊版可重現歷史設定。v0.6.6 以前的陸地率限 20% 至 70%。</p>
    </Section>
  </>
}

function ScoreFields({ style, onWeights, onSave }: ScoreControls & {
  style: WorldStyle
  onSave: (weights: number[] | null) => void
}) {
  const [draft, setDraft] = useState(style.weights)
  const values = engine.styles.priorities({ ...style, weights: draft })
  return <>
    {engine.styles.axes.map((label, i) => <Slider key={label} label={label} value={values[i]} unit=""
      onChange={n => setDraft(values.map((v, j) => i === j ? n : v))} />)}
    <p className={css.hint}>全部為 0 時只顯示分項。陸路或通航優先時，對應權重另乘 3。</p>
    <div className={css.row}>
      <button type="button" className={css.action} onClick={() => setDraft(null)}>依風格重設</button>
      <button type="button" className={css.action} onClick={() => (onWeights ?? onSave)(draft)}>
        {onWeights ? '重新評分' : '套用至設定'}
      </button>
    </div>
  </>
}
