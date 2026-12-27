import { useMemo, useState } from 'react'
import { Pin, RotateCw } from 'lucide-react'
import { format } from '../engine'
import { Section, Slider } from '../settings/Fields'
import type { ToolMap } from '../toolMap'
import type { Point } from '../viewport/camera'
import { active, api, dice, message, type Quick, type Model } from './model'
import { Action, islandOverlay, show, type Apply } from './controls'
import shared from '../settings/Settings.module.css'
import css from './Workshop.module.css'

const parts: [Quick,string,string][] = [
  ['coast','海岸細節','更新岸線與離島'],['shelf','近岸島群','保留大陸及大島'],
  ['ridge','山脈與丘陵','連動水系與氣候'],['river','河流與湖泊','保留原高度與降雨'],
  ['climate','氣候與群系','保留山脈與河網'],['plant','植被','只改植被分布'],
]
const {adjust} = api
interface Draft { center?: Point; r: number; seed: number }

function preview(m: Model, {center,r,seed}: Draft) {
  if (!center) return {hint:'請點選海面，可再次點選來移動中心。'}
  const point = {...center,r,seed}
  const outlines: {body:number[]}[] = []
  try {
    const outline = adjust.shape(m.r.b,point)
    outlines.push(outline)
    adjust.check(m.r.b,outline.body,m.r.shore)
    for (const v of m.r.list) adjust.check(m.r.b,outline.body,v.land,active(v).protect)
    return {point,hint:'預計新增 '+format(outline.body.length)+' 格陸地。可再點海面移動中心。',
      overlay:islandOverlay(m,point,true,r,outlines)}
  } catch (err) {
    return {hint:message(err),overlay:islandOverlay(m,point,false,r,outlines)}
  }
}

export function useQuick(m: Model, apply: Apply, focus: (p: Point) => void) {
  const [draft,set] = useState<Draft>()
  const view = useMemo(() => draft && preview(m,draft), [m,draft])
  const cancel = () => { set(undefined); return true }
  const islands = m.c.adjust?.islands ?? []
  const limit = islands.length >= adjust.limit
  if (!draft || !view) {
    const controls = <div id="adjustments">
      <Section title="快速重抽">
        <p id="adjustHint" className={shared.hint}>保留世界種子和選定方案，點選類別即可重算。</p>
        <div id="rerolls" className={css.parts}>
          {parts.map(([key,title,hint]) => {
            const reason = key === 'shelf' && !m.c.islands ? '請到「世界」提高近岸島群' :
              key === 'plant' && !m.c.environment.vegetation ? '請到「環境」提高植被密度' : ''
            return <button key={key} data-part={key} type="button" disabled={!!reason}
              onClick={() => apply(() => adjust.reroll(m.r,key,1+dice()%9999999),title,
                key === 'plant' ? 'plants' : key === 'climate' ? 'biomes' : 'terrain')}>
              <RotateCw size={14}/>{title}<span>{reason || hint}</span>
            </button>
          })}
        </div>
      </Section>
      <Section title="指定位置新增島嶼">
        <p className={shared.hint}>在海面點選中心，再調整大小。新島會增加陸地，並更新降雨、河湖、生態和交通評分。</p>
        <span className={css.summary} id="islandCount">已加 {islands.length} / {adjust.limit} 座</span>
        <Action id="addIsland" disabled={limit} onClick={() => {
          set({r:14,seed:dice()}); show('terrain')
        }}><Pin size={15}/>新增島嶼</Action>
        <div id="addedIslands" className={css.list}>
          {islands.map(({x,y,r},i) => <Action key={i} onClick={() => focus({x,y})}>
            定位島嶼 {i+1} · ({x}, {y}) · 半徑 {r}
          </Action>)}
        </div>
      </Section>
    </div>
    return {controls, cancel, map:{} as ToolMap}
  }
  const map: ToolMap = {
    locked:true, placing:true, overlay:view.overlay, onCancel:cancel,
    onPlace(x,y) { set({...draft,center:{x,y}}); return true },
  }
  const controls = <Section title="新增島嶼" id="islandEditor">
    <span className={css.summary} id="centerLabel">{draft.center ? 'X '+draft.center.x+'　Y '+draft.center.y : '請點選海面'}</span>
    <Slider id="islandRadius" label="島嶼半徑" unit=" 格" min={4} max={adjust.maxRadius(m.r.b)}
      value={draft.r} onChange={r => set({...draft,r})}/>
    <Action id="islandAgain" onClick={() => set({...draft,seed:dice()})}>重抽輪廓</Action>
    <p id="islandStatus" role="status" className={draft.center && !view.point ? shared.warning : shared.hint}>{view.hint}</p>
  </Section>
  const actions = <>
    <Action id="cancelIsland" onClick={cancel}>取消</Action>
    <Action id="confirmIsland" primary disabled={!view.point} onClick={() => {
      const point = view.point
      if (point) apply(() => adjust.add(m.r,point),'新增島嶼')
    }}>確認新增</Action>
  </>
  return {controls,actions,map,cancel}
}
