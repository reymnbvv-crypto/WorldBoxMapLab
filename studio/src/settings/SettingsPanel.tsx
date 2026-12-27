import { useRef } from 'react'
import { engine, randomSeed } from '../engine'
import { Check, DiceButton, Integer, Section, Seed, Select, Slider } from './Fields'
import { EnvironmentFields, type EnvironmentControls } from './EnvironmentFields'
import { StyleFields, StyleSelect, type ScoreControls } from './StyleFields'
import type { Settings, WorldStyle } from './types'
import css from './Settings.module.css'

interface SettingsPanelProps extends EnvironmentControls, ScoreControls {
  tab: 'world' | 'geology' | 'environment' | 'style'
  value: Settings
  onChange: (value: Settings) => void
}

export interface PageProps {
  value: Settings
  update: (patch: Partial<Settings>) => void
}

const needsSea = (s: WorldStyle) => s.sea || engine.styles.lead(s) === 3
const edgeNames = { free: '自由形成', sea: '全海', land: '大陸接壤', mixed: '海陸混合' }
const edgeNotes = {
  auto: '由風格、種子與海陸比例決定陸地是否延伸出圖。',
  ocean: '四邊保留海面。',
  extend: '至少一塊主要大陸沿邊界延伸。',
  custom: '接壤保留主要大陸，混合還須有連續海面。各段至少占短邊約 9.5%。',
}

export function SettingsPanel({ tab, value, onChange, ...controls }: SettingsPanelProps) {
  // 舊版配方缺少新版欄位，切換演算法時再利用預設值補齊。
  const c = { ...engine.generate.defaults, ...value }
  const bayPreference = useRef<Settings['bay']>('none')
  function update(patch: Partial<Settings>) {
    const next = { ...c, ...patch }
    const regional = engine.atlas.supports(next.version)
    if (next.version !== c.version && !regional) next.land = Math.min(70, Math.max(20, next.land))

    const changedStyle = patch.style && (patch.style.mix !== c.style.mix ||
      patch.style.main !== c.style.main || patch.style.sea !== c.style.sea)
    if ((changedStyle || patch.version) && next.version.startsWith('0.6.')) {
      const lead = engine.styles.lead(next.style)
      if (!needsSea(c.style)) bayPreference.current = c.bay
      next.bay = needsSea(next.style) ? 'inner' : regional ? bayPreference.current : lead === 1 ? 'double' : 'none'
      if (lead === 4) next.mode = 'natural'
      else if (engine.styles.lead(c.style) === 4 && c.mode === 'natural') next.mode = 'balance'
    }
    if (next.focus > engine.core.regions(next)) next.focus = 1
    onChange(next)
  }
  const props = { value: c, update }
  return <div id="randomSettings" className={css.panel} key={tab}>
    {tab === 'world' && <WorldFields {...props} />}
    {tab === 'geology' && <GeologyFields {...props} />}
    {tab === 'environment' && <EnvironmentFields {...props} {...controls} />}
    {tab === 'style' && <StyleFields {...props} {...controls} />}
  </div>
}

function WorldFields({ value: c, update }: PageProps) {
  const regional = engine.atlas.supports(c.version)
  return <>
    <div className={css.intro}>
      <div className={css.field}>
        <label htmlFor="worldSeed">世界種子</label>
        <div className={css.row}>
          <input className={css.text} id="worldSeed" name="seed" maxLength={64} required
            value={c.seed} onChange={e => update({ seed: e.target.value })} />
          <DiceButton label="隨機種子" onClick={() => update({ seed: randomSeed() })} />
        </div>
        {!c.seed.trim() && <p className={css.warning}>請輸入 1 至 64 字的種子。</p>}
      </div>
      <div className={css.field}>
        <div className={css.head}>地圖尺寸<small>{c.width * 64} × {c.height * 64} 格</small></div>
        <div className={css.row}>
          <Integer label="寬度" unit="區塊" min={2} max={23} value={c.width} onChange={width => update({ width })} />
          ×
          <Integer label="高度" unit="區塊" min={2} max={23} value={c.height} onChange={height => update({ height })} />
        </div>
        {c.width * c.height > 299 && <p className={css.warning}>最多 299 區塊，例如 23 × 13。</p>}
        {c.environment.zones.some(z => z.x >= c.width * 64 || z.y >= c.height * 64) &&
          <p className={css.warning}>群系核心超出地圖，請調整尺寸或在「環境」移除核心。</p>}
      </div>
      <StyleSelect value={c} update={update} />
    </div>
    <Section title="海陸配置">
      <Slider label="目標陸地率" min={regional ? 10 : 20} max={regional ? 95 : 70} value={c.land}
        onChange={land => update({ land })} />
      <div className={css.field}>
        主要大陸數量
        <div className={css.segments} role="group" aria-label="主要大陸數量">
          {[1, 2, 3, 4, 5].map(count => <button type="button" key={count} aria-pressed={count === c.count}
            onClick={() => update({ count })}>{count}</button>)}
        </div>
      </div>
      <Select label="大陸分布" value={c.distribution} options={{ primary: '主次分明', even: '平均分布' }}
        onChange={distribution => update({ distribution })} />
      {regional && <Slider label="近岸島群" value={c.islands} onChange={islands => update({ islands })} />}
    </Section>
    <Section title="邊界與進階設定" collapsed>
      {regional && <>
        <Select label="邊界形態" value={c.boundary} onChange={boundary => update({ boundary })}
          options={{ auto: '自動', ocean: '四面環海', extend: '大陸延伸至邊界', custom: '自訂四側' }} />
        {c.boundary === 'custom' && <div className={css.grid}>{engine.atlas.sides.map((side, i) =>
          <Select key={side} label={side + '側'} value={c.edges[i]} options={edgeNames}
            onChange={edge => update({ edges: c.edges.map((v, j) => j === i ? edge : v) })} />
        )}</div>}
        <p className={css.hint}>{edgeNotes[c.boundary]}</p>
      </>}
      <Check label="嚴格限制大陸數量" value={c.strict} onChange={strict => update({ strict })} />
      <Select label="區域關係" value={c.lock} onChange={lock => update({ lock })}
        options={{ free: '自由形成', land: '必留陸橋', water: '必通海峽', split: '必分陸塊' }} />
      <Select label="交通偏好" value={c.mode} onChange={mode => update({ mode })}
        options={{ balance: '兩者平衡', land: '陸路優先', water: '通航優先', natural: '自然生成' }} />
      <p className={css.hint}>在「山川」指定核心。區域關係優先於交通偏好。</p>
    </Section>
  </>
}

function GeologyFields({ value: c, update }: PageProps) {
  const forced = c.version.startsWith('0.6.') && needsSea(c.style)
  const off = c.islandCount === 0
  const cores = Array.from({ length: engine.core.regions(c) }, (_, i) => [i + 1, '核心 ' + (i + 1)])
  return <>
    <Section title="山脈與丘陵">
      <Slider label="山脈高度" value={c.relief} onChange={relief => update({ relief })} />
      <Slider label="每條主脊的鞍部" value={c.passes} unit=" 處" max={5} onChange={passes => update({ passes })} />
      <Seed label="山脈" value={c.ridgeSeed} onChange={ridgeSeed => update({ ridgeSeed })} />
    </Section>
    <Section title="降雨與河湖">
      <Slider label="可見支流密度" value={c.density} onChange={density => update({ density })} />
      <Slider label="河道最大筆寬" value={c.riverWidth} unit=" 格" min={1} max={5}
        onChange={riverWidth => update({ riverWidth })} />
      <Seed label="降雨" value={c.rainSeed} onChange={rainSeed => update({ rainSeed })} />
    </Section>
    <Section title="輪廓與海岸">
      <Slider label="大陸起伏" value={c.shape} onChange={shape => update({ shape })} />
      <Slider label="半島與灣岸" value={c.arms} onChange={arms => update({ arms })} />
      <Slider label="岸線細節" value={c.detail} onChange={detail => update({ detail })} />
      <Seed label="岸線" value={c.coastSeed} onChange={coastSeed => update({ coastSeed })} />
    </Section>
    <Section title="水域與交通">
      <Select label="水域格局" value={c.bay} disabled={forced} onChange={bay => update({ bay })}
        options={{ none: '不指定海灣', double: '相對雙灣', inner: '內海與外灣' }} />
      {forced && <p className={css.hint}>地中海主構圖或指定內海時，先保留出海口。</p>}
      <Select label="指定區域" value={c.focus} options={Object.fromEntries(cores)} onChange={focus => update({ focus })} />
      {engine.atlas.supports(c.version) && c.bay === 'inner' && <>
        <Select label="內海沿岸" value={c.seaLayout} onChange={seaLayout => update({ seaLayout })}
          options={{ auto: '自動', single: '單一大陸環抱', shared: '多塊大陸共圍' }} />
        {c.seaLayout === 'shared' && c.count < 2 && <p className={css.warning}>共圍需要至少兩塊主要大陸。</p>}
      </>}
      <Slider label="海灣深入程度" value={c.depth} disabled={c.bay === 'none'} onChange={depth => update({ depth })} />
      <Slider label="陸橋保留寬度" value={c.bridge} min={1} max={15} unit=" 格" onChange={bridge => update({ bridge })} />
      <Slider label="海峽開挖寬度" value={c.channel} min={1} max={15} unit=" 格" onChange={channel => update({ channel })} />
    </Section>
    {engine.atlas.hasIslands(c.version) && <Section title="大型島嶼">
      <Select label="規劃數量" value={c.islandCount} onChange={islandCount => update({ islandCount })}
        options={{ '-1': '自動', 0: '關閉', 1: '指定 1 座', 2: '指定 2 座', 3: '指定 3 座', 4: '指定 4 座' }} />
      <Select label="相對規模" value={c.islandScale} disabled={off} onChange={islandScale => update({ islandScale })}
        options={{ mixed: '隨機分布', compact: '偏小 1～1.5%', regular: '適中 1.5～3%', large: '偏大 3～5%', giant: '巨型 6～8%' }} />
      <Select label="離岸傾向" value={c.islandRange} disabled={off} onChange={islandRange => update({ islandRange })}
        options={{ mixed: '混合', near: '近岸', offshore: '一般離島', far: '外海', remote: '遠洋' }} />
      <Check label="優先保留連續腹地" value={c.islandPlain} disabled={off} onChange={islandPlain => update({ islandPlain })} />
      <p className={css.hint}>面積以所屬大陸為準。自動規劃可能沒有大島，近岸小島可在「世界」調整。</p>
    </Section>}
  </>
}
