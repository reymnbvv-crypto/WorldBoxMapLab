import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { History, Mountain, RefreshCw, ShieldCheck, SlidersHorizontal, TreePalm, Waves, type LucideIcon } from 'lucide-react'
import { engine, selectedOf, type Result, type Snapshot, type Variant, type World } from '../engine'
import type { Settings } from '../settings/types'
import { Select } from '../settings/Fields'
import { Panel } from '../sources/Fields'
import { useStudio } from '../store'
import type { ToolMap } from '../toolMap'
import type { Point } from '../viewport/camera'
import { run } from '../worker'
import { comparison, difference, previewText, type Baseline, type Diff, type Trial } from './comparison'
import { Action, show, type Apply, type Notify } from './controls'
import { api, message, model } from './model'
import { Restore } from './Restore'
import { useIslands } from './islands'
import { useQuick } from './quick'
import { useTerrain } from './terrain'
import shared from '../settings/Settings.module.css'
import css from './Workshop.module.css'

export type Tab = 'rolls' | 'islands' | 'coast' | 'remodel' | 'guards' | 'restore' | 'adjust'
const panels: Record<Tab,[string,LucideIcon]> = {
  rolls:['分層重算',RefreshCw], islands:['自訂島嶼',TreePalm], coast:['海岸自然化',Waves],
  remodel:['大陸重塑',Mountain], guards:['保護區',ShieldCheck], restore:['恢復與比較',History], adjust:['局部重算',SlidersHorizontal],
}

interface Props {
  world: World
  tab: Tab | null
  onMap: (map: ToolMap | null) => void
  onAccept: (result: Result, selected: Variant) => void
  notify: Notify
  onTab: (tab: Tab | 'water') => void
}

type Step = { after: Result; id: string; origin: Settings; before: Snapshot; diff: Diff; label: string; scope: string; island: number }

// 選定世界或方案已改變時，捨棄尚未套用的預覽。切換工具仍保留錨點、保護圈及本次差異。
export const WorkshopPanel = memo(function WorkshopPanel(props: Props) {
  const {world,tab} = props
  const [session,setSession] = useState({world,sequence:0})
  const [step,remember] = useState<Step>()
  if (session.world !== world) {
    setSession({world,sequence:session.sequence+1})
    if (step?.after !== world.result || step.id !== world.snapshot.variant) remember(undefined)
  }
  if (!tab) return null
  const [title,Icon] = panels[tab]
  if (world.result.c.version !== '0.6.11' || (tab === 'adjust' && world.result.c.terrain))
    return <Panel title={title} Icon={Icon} actions={null}>
      <div className={shared.intro}><p className={shared.hint}>請先建立 v0.6.11 地形{tab === 'adjust'?'的隨機世界':'的世界'}。舊版設定仍可重現和匯出。</p></div>
    </Panel>
  return <Editor key={session.sequence} {...props} tab={tab} step={step} remember={remember}/>
}, (a,b) => a.world === b.world && a.tab === b.tab && a.onMap === b.onMap)

function Editor({world,tab,notify,onMap,onAccept,onTab,step,remember}: Props & {
  tab: Tab; step?: Step; remember: (step: Step | undefined) => void
}) {
  const m = useMemo(() => model(world,step?.origin),[world,step])
  const [trial,setTrial] = useState<Trial>()
  const [baseline,saveBaseline] = useState<Baseline>()
  const [busy,setBusy] = useState<string>()
  const [focusCell,locate] = useState<Point>()
  const [linked,link] = useState(m.work.linked)
  const [chain,chainShape] = useState(!!m.work.chain)
  const job = useRef<AbortController | null>(null)
  const [title,Icon] = panels[tab]
  const focus = (point: Point) => { show('terrain'); locate(point) }
  function cancelPreview() {
    if (!trial) return false
    setTrial(undefined); show('terrain')
    return true
  }
  async function execute(label: string, task: (signal: AbortSignal) => Promise<void>) {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    setBusy(label)
    try {
      await task(controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) notify(message(error),true)
    } finally {
      job.current = null
      setBusy(undefined)
    }
  }
  function commit(next: Trial, layer = 'terrain') {
    const {result,variant,diff,label} = next
    remember({after:result, id:variant.id, origin:m.origin, before:world.snapshot, diff, label, scope:terrain.scope, island:islands.index})
    onAccept(result,variant)
    show(layer)
    notify('已套用'+label+'。'+diff.message)
  }
  function build(input: () => Settings, label: string, preview: boolean, layer?: string) {
    void execute((preview?'正在預覽':'正在重建')+label+'…',async signal => {
      const {result} = await run({kind:'generate',settings:input()},signal)
      const variant = result.list.find(v => v.id === m.v.id) ?? result.pick
      const next = {result,variant,label,diff:difference(m.v.data,variant.data)}
      if (preview) {
        setTrial(next)
        show(label === '自然化' ? 'workDiff' : 'workPreview')
      } else commit(next,layer)
    })
  }
  const apply: Apply = (input,label,layer) => build(input,label,false,layer)
  function original(layer: string) {
    if (baseline) { show(layer); return }
    void execute('正在比對初始地圖…', async signal => {
      const {result} = await run({kind:'generate',settings:api.workshop.initial(m.c,m.origin)},signal)
      const v = result.list.find(a => a.id === m.v.id) ?? result.pick
      saveBaseline({image:engine.view.render(result,v,'terrain'),diff:difference(v.data,m.v.data)})
      show(layer)
    })
  }
  function undo() {
    if (!step) return
    // 一般復原與工具列共用歷史，保留重做。超過歷史容量的快照仍可復原最近的調整。
    const studio = useStudio.getState()
    if (studio.past.at(-1)?.snapshot === step.before && studio.current?.snapshot!==step.before) {
      void studio.history('undo').then(ok => { if (ok) { show('terrain'); notify('已復原上一步。') } })
      return
    }
    void execute('正在還原調整前的地圖…',async signal => {
      const before = await run({kind:'restore',snapshot:step.before},signal)
      remember(undefined)
      onAccept(before.result,selectedOf(before))
      show('terrain')
      notify('已復原上一步。')
    })
  }
  const terrain = useTerrain({m,tab,linked,chain,apply,cancelPreview,focus,notify,initialScope:step?.scope,water:() => onTab('water'),
    preview:(input,label) => build(() => input,label,true)})
  const islands = useIslands(m,linked,apply,focus,notify,step?.island)
  const quick = useQuick(m,apply,focus)
  const page = tab === 'islands' ? islands : tab === 'adjust' ? quick : undefined
  const map = page?.map ?? terrain.map

  useLayoutEffect(() => () => {
    job.current?.abort()
    onMap(null)
  }, [onMap])
  useLayoutEffect(() => {
    terrain.stop()
    locate(undefined)
    if (tab !== 'islands') islands.cancel()
    if (tab !== 'adjust') quick.cancel()
    cancelPreview()
    saveBaseline(undefined)
  },[tab])
  useLayoutEffect(() => {
    onMap({
      ...comparison(m,trial,step?.diff,baseline), ...map, focusCell, busy,
      locked:!!(trial || map.locked || busy),
      onCancel:() => {
        if (job.current) { job.current.abort(); return true }
        return map.onCancel?.() || cancelPreview()
      },
    })
  },[onMap,m,trial,step,baseline,busy,focusCell,map.placing,map.locked,map.overlay,map.onPlace,map.onCancel])

  const chaining = tab === 'remodel'
  const full = chaining ? chain : linked
  const footer = trial ? <div id="coastActions" className={css.actions}>
    <p id="coastStats" role="status" className={shared.hint}>{previewText(trial)}</p>
    <div className={shared.row}>
      <Action id="previewTiles" onClick={() => show('workPreview')}>遊戲地格</Action>
      <Action id="previewSea" onClick={() => show('workSeaView')}>水深圖</Action>
      <Action id="previewDelta" onClick={() => show('workDiff')}>看差異</Action>
    </div>
    <div className={shared.row}>
      <Action id="cancelCoast" onClick={cancelPreview}>取消</Action>
      <Action id="commitCoast" primary onClick={() => commit(trial)}>套用{trial.label}</Action>
    </div>
  </div> : page?.actions ?? <div className={css.actions}>
    {step && <p id="workStatus" className={shared.hint}>{step.label} · {step.diff.message}</p>}
    <div className={shared.row}>
      <Action id="workChanges" disabled={!step} onClick={() => show(useStudio.getState().layer === 'workDiff' ? 'terrain' : 'workDiff')}>查看差異</Action>
      <Action id={tab === 'adjust'?'undoAdjust':'workUndo'} disabled={!step} onClick={undo}>復原上一步</Action>
    </div>
  </div>
  return <Panel key={tab} title={title} Icon={Icon} actions={footer}>
    <div id="workshop" className={css.editor}>
      {tab === 'restore' ? <>
        <Restore m={m} original={original} apply={apply}/>
        {baseline && <p className={css.note}>{baseline.diff.message}</p>}
      </> : page?.controls ?? terrain.controls}
      {['rolls','coast','remodel','islands'].includes(tab) &&
        <div className={shared.intro}>
          <Select id="workLinked" label="環境連動" value={full?'full':'local'}
            options={{local:'局部更新',full:'完整連動'}} onChange={value => {
              cancelPreview()
              if (chaining) chainShape(value === 'full')
              else link(value === 'full')
            }} />
          <p id="linkNote" className={shared.hint}>{full ? '套用後連動全圖降雨、水系及生態，其他陸塊也可能改變。' :
            '套用後只更新受影響的陸塊與附近水深，全圖重新檢查交通。'}</p>
        </div>}
    </div>
  </Panel>
}
