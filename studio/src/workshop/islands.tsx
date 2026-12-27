import { useMemo, useState } from 'react'
import { LocateFixed, MapPin, RotateCw } from 'lucide-react'
import { format } from '../engine'
import { Check, Section, Select, Slider } from '../settings/Fields'
import type { ToolMap } from '../toolMap'
import { clamp, type Point } from '../viewport/camera'
import { api, dice, message, type Form, type Group, type Model } from './model'
import { Action, Numeric, islandOverlay, show, type Apply, type Notify } from './controls'
import shared from '../settings/Settings.module.css'
import css from './Workshop.module.css'

const {islands} = api
const patterns = Object.fromEntries(Object.entries(islands.patterns).map(([k,v]) => [k,v[0]]))
interface Draft {
  index: number
  group: Group
  area: boolean
  axis: false | true | Point
}

function preview(m: Model, draft: Draft) {
  const {group, index, axis} = draft
  const {w,h} = m.r.b
  if (axis) return {hint: axis === true ? '點地圖上的起點。' : '再點地圖上的終點。', invalid: false,
    overlay: axis === true ? undefined : islandOverlay(m, axis, true, undefined, [])}
  if (!Number.isInteger(group.x) || !Number.isInteger(group.y)) return {hint:'請設定中心座標 X 和 Y。', invalid:false}
  const g = {...group}
  if (g.type !== 'single' || !draft.area) g.area = 0
  else if (g.area) g.r = clamp(Math.round(Math.sqrt(g.area / 2)), 2, islands.maxRadius(m.r.b))
  try {
    const next = m.work.groups.slice()
    next[index] = g
    const groups = islands.validate(next, w, h)
    const outlines = api.workshop.preview(m.r, groups).filter(f => f.group === index)
    const area = outlines.reduce((sum,f) => sum + f.body.length, 0)
    const removed: number[] = []
    if (index < m.work.groups.length) {
      const cells = new Uint8Array(w*h)
      for (const f of outlines) for (const i of f.body) cells[i] = 1
      for (const f of m.forms) if (f.group === index) for (const i of f.body) if (!cells[i]) removed.push(i)
    }
    const hint = '預覽 ' + outlines.length + ' 座島嶼，共 ' + format(area) + ' 格陸地。' +
      (removed.length ? '橘色標示將移除的舊輪廓。' : '')
    return {groups, hint, invalid:false, overlay:islandOverlay(m,g,true,undefined,outlines,removed)}
  } catch (e) {
    let invalid: Form[] = []
    try { invalid = islands.build(m.r.b, islands.validate([g], w, h)) } catch { /* 輪廓本身不成立 */ }
    return {hint:message(e), invalid:true, overlay:islandOverlay(m,g,false,undefined,invalid)}
  }
}

export function useIslands(m: Model, linked: boolean, apply: Apply, focus: (point: Point) => void, notify: Notify, initialIndex = 0) {
  const {groups} = m.work, {w,h} = m.r.b
  const [selected, select] = useState(initialIndex)
  const [draft, edit] = useState<Draft>()
  const max = islands.maxRadius(m.r.b)
  const view = useMemo(() => draft && preview(m, draft), [draft,m])
  const save = (next: Group[], label: string) => apply(() => m.withGroups(next,linked), label)
  function start(index: number, type: string) {
    const original = groups[index]
    if (original?.locked) return notify('請先解鎖這組島嶼。')
    const group = original ?? {...islands.defaults(type,dice()), x:NaN, y:NaN,
      r:type === 'single' ? 14 : clamp(Math.round(Math.min(w,h)/36),4,12)}
    edit({group:{...group,area:group.area || Math.min(Math.floor(max*max*1.1),2*group.r*group.r)},
      index, area:!!group.area, axis:false})
    show('terrain')
  }
  const cancel = () => { edit(undefined); return true }
  if (!draft || !view) {
    const index = Math.max(0,Math.min(groups.length-1,selected))
    const g = groups[index], full = groups.length >= islands.limit
    const controls = <div id="isManage">
      <Section title="手動島嶼">
        <p id="isSummary" className={css.summary}>{groups.length} 組 · {groups.reduce((n,item) => n+item.count+item.companions,0)} 座</p>
        <p className={shared.hint}>選擇單島或群島，再點選海面。確認前可移動和重抽，最多 32 組、128 座。</p>
        <div className={shared.row}>
          <Action id="isNew" disabled={full} onClick={() => start(groups.length,'single')}>新增單島</Action>
          <Action id="isGroup" disabled={full} onClick={() => start(groups.length,'arc')}>新增群島</Action>
        </div>
      </Section>
      {g && <Section title="已加入的島嶼">
        <Select label="選擇島嶼" id="isList" value={index} onChange={select}
          options={Object.fromEntries(groups.map((item,j) => [j,(j+1)+' · '+islands.title(item)+(item.locked?' · 已鎖定':'')]))} />
        <p id="isInfo" className={shared.hint}>中心 ({g.x}, {g.y}) · {islands.terrains[g.terrain]} · 主島 {g.count} 座 · 伴島 {g.companions} 座</p>
        <div className={shared.grid}>
          <Action id="isLocate" onClick={() => focus({x:g.x,y:g.y})}><LocateFixed size={15}/>定位</Action>
          <Action id="isEdit" disabled={g.locked} onClick={() => start(index,g.type)}>移動／編輯</Action>
          <Action id="isLock" onClick={() => save(groups.map((a,i) => i === index ? {...a,locked:!a.locked} : a),
            g.locked?'解鎖島嶼':'鎖定島嶼')}>{g.locked?'解鎖':'鎖定'}</Action>
          <Action id="isDelete" disabled={g.locked} onClick={() => save(groups.filter((_,j) => j !== index),'刪除島嶼')}>刪除</Action>
        </div>
        <p className={shared.hint}>鎖定後須先解鎖才能移動、編輯或刪除。主島和伴島會一起調整。</p>
      </Section>}
    </div>
    return {controls, cancel, map: {} as ToolMap,index}
  }

  const {group:g, index, axis} = draft
  const single = g.type === 'single', companions = g.companions > 0
  function change(patch: Partial<Group>) {
    edit(old => old && {...old,group:{...old.group,...patch}})
  }
  function preset(type: string) {
    const {count,companions,density,bend,rough} = islands.defaults(type,g.seed)
    change({type,count,companions,density,bend,rough})
  }
  const map: ToolMap = {
    placing:true, locked:true, overlay:view.overlay, onCancel:cancel,
    onPlace(x,y) {
      if (!axis) change({x,y})
      else if (axis === true) edit({...draft, axis:{x,y}})
      else if (axis.x === x && axis.y === y) notify('起點與終點需選不同位置。')
      else {
        const next = {...g, x:Math.round((x+axis.x)/2), y:Math.round((y+axis.y)/2),
          angle:(360+Math.round(Math.atan2(y-axis.y,x-axis.x)*180/Math.PI))%360}
        if (g.type === 'arc' || g.type === 'linear') {
          const spacing = 2.84 - .0109*g.density
          const radius = (Math.hypot(x-axis.x,y-axis.y) - (g.count-1)*g.gap)/(2+Math.max(0,g.count-1)*spacing*.9)
          next.r = clamp(Math.round(radius),2,max)
        }
        edit({...draft,group:next,axis:false})
      }
      return true
    },
  }
  const numeric = (key: keyof Group, label: string, min = 0, limit = 0xffffffff) =>
    <Numeric id={'is'+key[0].toUpperCase()+key.slice(1)} label={label} min={min} max={limit}
      value={Number(g[key])} onChange={n => change({[key]:n})} />
  const slider = (key: keyof Group, label: string) =>
    <Slider id={'is'+key[0].toUpperCase()+key.slice(1)} label={label} value={Number(g[key])} onChange={n => change({[key]:n})} />
  const controls = <div id="isDraft">
    <Section title={index < groups.length ? '編輯第 '+(index+1)+' 組' : '新增島嶼'}>
      <p className={shared.hint} id="isGuide">{axis ? view.hint : '在海面點選中心，或輸入左下起算的座標。綠色是主島，金色是伴島，紅色表示衝突。'}</p>
      <div className={shared.grid}>{numeric('x','中心 X',0,w-1)}{numeric('y','中心 Y',0,h-1)}</div>
      <Action id="isPick" onClick={() => Number.isFinite(g.x+g.y) ? focus({x:g.x,y:g.y}) : notify('請在海面點選中心。')}>
        <MapPin size={15}/>到地圖</Action>
      <div className={shared.grid}>
        <Select id="isType" label="排列方式" options={patterns} value={g.type} onChange={preset} />
        <Select id="isTerrain" label="地勢" options={islands.terrains} value={g.terrain} onChange={terrain => change({terrain})}/>
        <Select id="isShape" label="輪廓" options={islands.shapes} value={g.shape} onChange={shape => change({shape})} />
        {single && draft.area ? numeric('area','主島面積（格）',10,Math.floor(max*max*1.1)) : numeric('r','主島半徑（格）',2,max)}
        {!single && numeric('count','主島數量',1,10)}
        {numeric('companions','伴島數量',0,24)}
        {(!single || companions) && numeric('gap','水道（格）',1,5)}
      </div>
      {single && <Check id="isByArea" label="指定主島面積" value={draft.area} onChange={area => edit({...draft,area})}/>}
      <div className={shared.row}>
        <Action id="isAgain" onClick={() => change({seed:dice(),companionSeed:dice()})}><RotateCw size={14}/>{single&&!companions?'重抽輪廓':'整組重抽'}</Action>
        {companions && <Action id="isCompanionsAgain" onClick={() => change({companionSeed:dice()})}>只重抽伴島</Action>}
      </div>
    </Section>
    <Section id="isTuning" title="方向、密度與種子" collapsed>
      {numeric('angle','方向（度）',-1,359)}
      <Action id="isAxis" aria-pressed={!!axis} onClick={() => edit({...draft,axis:!axis})}>{axis?'取消定向':'點兩端定方向'}</Action>
      <p className={shared.hint}>−1 隨機，0° 向東，90° 向北。以兩端中點為中心，弧形和線形島鏈會依距離估算主島半徑。</p>
      {slider('rough','海岸複雜度')}
      {(!single || companions) && <>{slider('density','分布密度')}{slider('variation','大小差異')}</>}
      {!single && slider('scatter','排列不規則度')}
      {!single && g.type !== 'linear' && slider('bend','彎曲程度')}
      {numeric('seed','主島種子')}{companions && numeric('companionSeed','伴島種子')}
    </Section>
  </div>
  const actions = <div className={css.actions}>
    <p id="isStatus" className={view.invalid ? shared.warning : shared.hint} role="status">{view.hint}</p>
    <div className={shared.row}>
      <Action id="isCancel" onClick={cancel}>取消</Action>
      <Action id="isApply" primary disabled={!view.groups} onClick={() => {
        if (view.groups) { select(index); save(view.groups, index<groups.length?'更新島嶼':'新增島嶼') }
      }}>{index<groups.length?'確認更新':'確認新增'}</Action>
    </div>
  </div>
  return {controls, actions, map, cancel, index}
}
