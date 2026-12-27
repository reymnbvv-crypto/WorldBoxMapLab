import { useMemo, useState } from 'react'
import { MapPin, RefreshCw, X } from 'lucide-react'
import { Check, Section, Select, Slider } from '../settings/Fields'
import type { Settings } from '../settings/types'
import type { ToolMap } from '../toolMap'
import type { Point } from '../viewport/camera'
import { Action, Numeric, show, type Apply, type Notify } from './controls'
import { api, dice, landPlan, roll, type Guard, type Layer, type Model, type Reshape } from './model'
import type { Tab } from './WorkshopPanel'
import shared from '../settings/Settings.module.css'
import css from './Workshop.module.css'

const layers: [Layer|'all', string, string][] = [
  ['ridge','山脈與丘陵','連動降雨、河湖與生態'], ['rain','降雨','保留海岸與高度'],
  ['river','河流與湖泊','保留原有雨量與高度'], ['climate','氣候與群系','保留地形與水系'],
  ['plant','植被','保留地格與冰雪'], ['all','全部可用圖層','保留海陸輪廓'],
]

function useGuards(m: Model, apply: Apply, focus: (p: Point) => void, notify: Notify, cancelPreview: () => void) {
  const {w,h} = m.r.b
  const saved = m.work.guards ?? []
  const [draft,set] = useState(saved)
  const [radius,size] = useState(Math.max(3,Math.round(Math.min(w,h)*.06)))
  const [placing,place] = useState(false)
  const [visible,display] = useState(true)
  const stop = () => { place(false); return true }
  function change(guards: Guard[]) {
    cancelPreview()
    set(guards)
    if (guards.length >= 32) stop()
  }
  const map: ToolMap = {
    placing,
    onCancel: placing ? stop : undefined,
    onPlace: placing ? (x,y) => {
      if (draft.length >= 32) return true
      display(true)
      change([...draft,{x,y,r:radius}])
      notify('已加入第 '+(draft.length+1)+' 處保護區草稿。')
      return true
    } : undefined,
    overlay: visible && draft.length ? (ctx,left,top,scale) => {
      ctx.save()
      ctx.beginPath()
      ctx.rect(left,top,w*scale,h*scale)
      ctx.clip()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#6bffe8'
      ctx.font = 'bold 12px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      draft.forEach((g,i) => {
        const x = left + (g.x+.5)*scale, y = top + (h-.5-g.y)*scale
        ctx.beginPath()
        ctx.arc(x,y,(g.r+.5)*scale,0,Math.PI*2)
        ctx.fillStyle = '#1db8ae30'
        ctx.fill()
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(x,y,10,0,Math.PI*2)
        ctx.fillStyle = '#13353e'
        ctx.fill()
        ctx.fillStyle = '#a2ffed'
        ctx.fillText(String(i+1),x,y)
      })
      ctx.restore()
    } : undefined,
  }
  const controls = <Section title={'保護區 · '+draft.length+' / 32'} id="shapeGuards">
    <p className={shared.hint}>保留重塑和水深調整前的地格。青色圓圈可重疊，最多 32 處。草稿可單獨套用，或隨重塑一起預覽。</p>
    <Slider id="guardRadius" label="新增半徑" min={1} max={Math.max(w,h)} value={radius} onChange={size} unit=" 格" />
    <div className={shared.row}>
      <Action id="placeGuard" aria-pressed={placing} disabled={draft.length>=32} onClick={() => {
        cancelPreview(); place(!placing); show('terrain')
        if (!placing) notify('可連續點選地圖，按 Esc 或「結束新增」停止。')
      }}>{placing?'結束新增':'點圖新增'}</Action>
      <Action id="toggleGuards" aria-pressed={visible} onClick={() => display(!visible)}>{visible?'隱藏範圍':'顯示範圍'}</Action>
    </div>
    <div id="guardList" className={css.list}>
      {draft.map(({x,y,r},i) => <div key={i} className={shared.row}>
        <Action title="定位保護區" onClick={() => focus({x,y})}>{i+1} · ({x}, {y}) · 半徑 {r}</Action>
        <button type="button" className={shared.dice} aria-label={'移除第 '+(i+1)+' 處保護區'}
          onClick={() => change(draft.filter((_,k) => i !== k))}><X size={16}/></button>
      </div>)}
    </div>
    <Action id="clearGuards" disabled={!draft.length} onClick={() => change([])}>清空草稿</Action>
    <Action id="saveGuards" disabled={JSON.stringify(draft)===JSON.stringify(saved)}
      onClick={() => { stop(); apply(() => m.combine({guards:draft}),'保護區') }}>只套用保護區</Action>
  </Section>
  return {map,controls,draft,stop}
}

interface Props {
  m: Model
  tab: Tab
  linked: boolean
  chain: boolean
  apply: Apply
  preview: (input: Settings, label: string) => void
  cancelPreview: () => void
  focus: (p: Point) => void
  notify: Notify
  water: () => void
  initialScope?: string
}

export function useTerrain({m,tab,linked,chain,apply,preview,cancelPreview,focus,notify,water,initialScope}: Props) {
  const {c,work,v,r} = m
  const land = useMemo(() => landPlan(m),[m])
  const [scope,select] = useState(() =>
    initialScope && Object.hasOwn(land.options(initialScope),initialScope) ? initialScope : 'all')
  const [choosing,pick] = useState(false)
  const [coast,setCoast] = useState(() => coastAt(land.scope(scope).at))
  const [shape,setShape] = useState(() => shapeAt(land.scope(scope).at))
  const guards = useGuards(m,apply,focus,notify,cancelPreview)
  const target = land.scope(scope)
  const {synthetic,all,at,allow} = target
  const empty = !land.plan.total
  const noCoast = !!(empty || synthetic || at >= 0 && v.sourceLand && !v.sourceLand[at])
  const noShape = !!(empty || synthetic || at >= 0 && v.remodelLand && !v.remodelLand[at])
  const rows = work.reshapes ?? []
  function fresh(pos: number) { return {...api.remodel.defaults(pos),coastSeed:dice(),landSeed:dice()} }
  function shapeAt(pos: number) { return work.reshapes?.find(a => a.at === pos) ?? fresh(pos) }
  function coastAt(pos: number) {
    const entry = work.coasts.find(a => a.at === pos)
    return {strength:entry?.strength ?? 45,shelf:entry?.shelf ?? 0,keepIslands:entry?.keepIslands ?? true}
  }
  function change(next: string) {
    const {at} = land.scope(next)
    cancelPreview(); pick(false); select(next)
    setCoast(coastAt(at)); setShape(shapeAt(at))
  }
  const stop = () => { pick(false); guards.stop(); return true }
  const map: ToolMap = choosing ? {
    placing:true, onCancel:stop,
    onPlace(x,y) {
      const next = land.keyAt(y*r.b.w+x)
      if (next) change(next)
      else notify('請點選要調整的陸地。')
      return true
    },
  } : tab === 'remodel' || tab === 'guards' ? guards.map : {}

  const description = empty ? '全圖為水域，請先匯入或選取有陸地的世界。' :
    tab === 'remodel' ? noShape ? '請選擇原有陸塊，手動島嶼請在「島嶼」編輯。' :
      all ? '全圖重塑會取代各陸塊的重塑設定，保留原始圖和手動島嶼。' : '可在全圖重塑後細調單一陸塊。' :
    target.locked ? '請先在「島嶼」解除鎖定。' :
    tab === 'coast' && noCoast ? '手動島嶼請到「島嶼」編輯，自動伴島請調整母島或全圖。' :
    tab === 'coast' && all ? '全圖預覽會取代各陸塊的自然化設定，套用前可取消。' :
    tab === 'coast' && land.plan.sizes[target.k] < Math.max(32,land.plan.total*.1) ? '要改小島海岸，請取消「保留原有小島輪廓」。' :
    tab === 'coast' && work.coasts[0]?.at === -1 ? '保留全圖自然化，另外調整這塊陸地。' :
    all ? '點圖指定陸塊，或在清單選擇整組島嶼。' : synthetic ? '保留主島與伴島位置，只調整選中的島嶼。' :
    '依河湖生成前四向相連的陸格判定範圍。'

  const scopeControls = <div className={shared.intro}>
    <Select id="workScope" label="調整範圍" options={land.options(scope)} value={scope} onChange={change}/>
    <Action id="workPoint" aria-pressed={choosing} onClick={() => {
      cancelPreview(); guards.stop(); pick(!choosing); show('land')
      if (!choosing) notify('請在地圖點選一塊陸地。')
    }}><MapPin size={15}/>{choosing?'取消選取':'點圖選取'}</Action>
    <p id="workNote" className={shared.hint}>{description}</p>
  </div>

  function tryCoast(randomize: boolean) {
    const previous = work.coasts.find(a => a.at === at)
    const coasts = all ? [] : work.coasts.filter(a => a.at !== at)
    if (coast.strength || coast.shelf) {
      if (coasts.length >= 12) return notify('已達 12 筆自然化設定，請先將其他範圍的強度和密度歸零。',true)
      coasts.push({...coast,at,seed:!randomize && previous ? previous.seed : dice(),
        shelfSeed:!randomize && previous ? previous.shelfSeed : dice()})
    }
    stop(); preview(m.combine({coasts,linked}),'自然化')
  }
  const seedValid = [shape.coastSeed,shape.landSeed].every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff)
  function tryShape(coastSeed = shape.coastSeed, landSeed = shape.landSeed) {
    const reshapes = all ? [] : rows.filter(a => a.at !== at)
    const row = {...shape,coastSeed,landSeed}
    if (row.coast || row.interior || row.water !== 'inherit') {
      if (reshapes.length >= 12) return notify('已達 12 筆重塑設定，請先移除其他範圍的重塑。',true)
      reshapes.push(row)
    }
    stop(); setShape(row)
    preview(m.combine({reshapes,chain,guards:guards.draft}),'重塑')
  }
  const edit = (patch: Partial<Reshape>) => { cancelPreview(); setShape({...shape,...patch}) }
  const adjust = (patch: Partial<typeof coast>) => { cancelPreview(); setCoast({...coast,...patch}) }
  const disabled = noShape || !seedValid

  const controls = tab === 'guards' ? guards.controls : <>
    {scopeControls}
    {tab === 'rolls' && <Section title="重抽圖層">
      <div id="workParts" className={css.parts}>
        {layers.map(([key,name,hint]) => <button type="button" key={key} data-work-roll={key}
          disabled={empty || target.locked || !allow[key]} onClick={() => {
            stop(); apply(() => roll(m,land,target,key,linked),'重抽'+name)
          }}><RefreshCw size={14}/>{name}<span>{hint}</span></button>)}
      </div>
      <p id="workRollNote" className={shared.hint}>
        {!allow.ridge && '原圖高度固定，請放寬高度約束，或改選手動島嶼。'}
        {!allow.river && '此範圍的河湖已關閉或鎖定。'}
        {!allow.plant && '植被密度為零。'}
        {all && '全圖重算會略過鎖定的手動島嶼。'}
      </p>
    </Section>}
    {tab === 'coast' && <Section title="海岸自然化">
      <Slider id="workStrength" label="海岸自然化" value={coast.strength} onChange={strength => adjust({strength})}/>
      <Slider id="workShelf" label="近岸伴島密度" value={coast.shelf} onChange={shelf => adjust({shelf})}/>
      <Check id="workKeep" label="保留原有小島輪廓" value={coast.keepIslands} onChange={keepIslands => adjust({keepIslands})}/>
      <p className={shared.hint}>保護狹窄海峽、地峽、內湖、指定通道與手動島嶼。從底圖重算，同一範圍不會反覆侵蝕。</p>
      <div className={shared.row}>
        <Action id="tryCoast" disabled={noCoast} onClick={() => tryCoast(false)}>預覽差異</Action>
        <Action id="rollCoast" disabled={noCoast} onClick={() => tryCoast(true)}>重抽預覽</Action>
      </div>
      <Action id="toOcean" onClick={water}>只調整水深</Action>
    </Section>}
    {tab === 'remodel' && <>
      <Section title="大陸重塑">
        <Slider id="keepCoast" label="海岸保真度" value={100-shape.coast} onChange={n => edit({coast:100-n})}/>
        <Slider id="keepHeight" label="內陸高度保真度" value={100-shape.interior} onChange={n => edit({interior:100-n})}/>
        <p className={shared.hint}>100% 保留輪廓或高度。降低保真度可讓灣岬深入、山系重新分布。保留狹窄通道與手動島嶼。</p>
        <Select id="shapeStyle" label="地形風格" value={shape.style} onChange={style => edit({style})}
          options={{inherit:'沿用世界',A:'中原',B:'歐洲',C:'東亞',D:'地中海',E:'自然'}}/>
        <Select id="shapeWater" label="河流與湖泊" value={shape.water} onChange={water => edit({water})}
          options={{inherit:'沿用設定',on:'依新地勢生成',off:'停止生成'}}/>
        <Check id="shapeIslands" label="保留原有小島輪廓" value={shape.keepIslands} onChange={keepIslands => edit({keepIslands})}/>
        {!!(c.elevation || c.terrain?.layers.z || c.terrain?.layers.minZ) && <div id="shapeLimitsBox" className={css.list}>
          <Check id="shapeLimits" label="遵守原圖高度與誤差限制" value={shape.limits} onChange={limits => edit({limits})}/>
          <p id="shapeLimitNote" className={shape.limits ? shared.hint : shared.warning}>
            {!shape.limits ? '已放寬高度限制，重塑可超出原標尺的誤差範圍。原始取樣仍會保留。' :
              c.heightPlan?.limits || c.terrain?.layers.minZ ? '高度只在各格允許的範圍內變化。' :
              '保留原圖高度。若要重塑已有陸地的山系，請取消勾選。'}
          </p>
        </div>}
        <p id="shapeHint" className={seedValid ? shared.hint : shared.warning}>
          {!seedValid ? '請使用 0 至 4,294,967,295 的整數種子。' :
            shape.water === 'on' ? '新河湖可能占用原始陸格，保護區內不變。' : '沿新地勢重算降雨、河湖與生態，套用前可取消。'}
        </p>
        <div className={shared.row}>
          <Action id="tryShape" disabled={disabled} onClick={() => tryShape()}>預覽重塑</Action>
          <Action id="rollShape" disabled={noShape} onClick={() => tryShape(dice(),dice())}>重抽預覽</Action>
        </div>
        <Action id="resetShape" onClick={() => edit(fresh(at))}>重設參數</Action>
        {!noShape && (all ? !!rows.length : rows.some(a => a.at === at)) &&
          <Action id="removeShape" onClick={() => apply(() => m.combine({reshapes:all ? [] : rows.filter(a => a.at !== at)}),'移除重塑')}>
            {all?'移除全部進階重塑':'移除此陸塊的重塑'}
          </Action>}
      </Section>
      <Section id="shapeSeeds" title="海岸與內陸種子" collapsed>
        <Numeric id="shapeCoastSeed" label="海岸種子" value={shape.coastSeed} onChange={coastSeed => edit({coastSeed})}/>
        <Numeric id="shapeLandSeed" label="內陸種子" value={shape.landSeed} onChange={landSeed => edit({landSeed})}/>
        <div className={shared.row}>
          <Action id="rollShapeCoast" disabled={disabled} onClick={() => tryShape(dice())}>重抽海岸</Action>
          <Action id="rollShapeLand" disabled={disabled} onClick={() => tryShape(shape.coastSeed,dice())}>重抽內陸</Action>
        </div>
      </Section>
      {guards.controls}
    </>}
  </>
  return {controls,map,stop,scope}
}
