import { create } from 'zustand'
import { engine, selectedOf, type Result, type Variant, type World, type Snapshot, type VariantId } from './engine'
import type { Settings } from './settings/types'
import { run } from './worker'

type Notice = { text:string, error:boolean }
type Commit = 'edit'|'undo'|'redo'|'init'
interface Workspace {
  current: World|null
  preview: World|null
  seaChange?: Uint8Array
  past: Snapshot[]
  future: Snapshot[]
  draft: Settings
  dirty: boolean
  busy: {title:string,controller:AbortController}|null
  notice: Notice|null
  layer: string
  resetKey: number
  notify: (text:string,error?:boolean)=>void
  change: (draft:Settings)=>void
  revert: ()=>void
  accept: (result:Result,selected:Variant)=>void
  choose: (variant:VariantId)=>void
  weights: (weights:number[]|null)=>void
  generate: (settings:Settings,initial?:boolean)=>Promise<boolean>
  load: (value:File|Snapshot)=>Promise<boolean>
  history: (direction:'undo'|'redo')=>Promise<boolean>
  trySea: (settings:Settings)=>Promise<void>
  cancelSea: ()=>void
  applySea: ()=>void
}
const defaults = engine.generate.defaults
const same = (a:unknown,b:unknown) => JSON.stringify(a) === JSON.stringify(b)

// 只留可重播的設定。大圖的壓縮資料仍可能很大，另設字元預算。
function push(list:Snapshot[],shot:Snapshot) {
  const out = [...list.slice(-11), shot]
  let units = 0
  for (let i=out.length-1;i>=0;i--) {
    units += JSON.stringify(out[i]).length
    if (units > 24 * 1024 * 1024) return out.slice(i+1)
  }
  return out
}
export function randomSettings(draft:Settings, old?:Settings) {
  const input = {...draft}
  delete input.workshop
  delete input.adjust
  if (old && !old.terrain && input.seed===old.seed && input.width===old.width &&
      input.height===old.height && input.version===old.version) {
    if (old.workshop) input.workshop = old.workshop
    if (old.adjust) {
      const crossing = ['count','distribution','focus','bridge','bay','lock','depth','coastSeed',
        'detail','shape','arms','land','boundary','style'] as const
      const keep = crossing.every(k => same(old[k],input[k]))
      input.adjust = {...old.adjust,bridgeLine:keep ? old.adjust.bridgeLine : 0}
    }
  }
  return input
}

// 舊版在只改評分，或只改水文下游的生態時會沿用現有方案。
// Worker 不共用原先的物件，改以相同的設定依賴判斷。
function preserveVariant(previous:Settings,next:Settings) {
  if (previous.terrain||next.terrain||previous.workshop||next.workshop) return false
  const terrain=({mode,style,...rest}:Settings)=>[rest,{...style,weights:null}]
  const upstream=({environment:e,latitude,...base}:Settings)=>[base,e.wind,e.rainfall,e.shadow]
  return previous.style&&next.style&&same(terrain(previous),terrain(next))||
    previous.environment&&next.environment&&same(upstream(previous),upstream(next))
}

export const useStudio = create<Workspace>((set,get) => {
  async function job(title:string, execute:(signal:AbortSignal)=>Promise<void>) {
    if (get().busy) return false
    const controller = new AbortController()
    set({busy:{title,controller},notice:null})
    try {
      await execute(controller.signal)
      return true
    } catch (err) {
      if (controller.signal.aborted) get().notify('已停止，保留目前世界。')
      else get().notify(err instanceof SyntaxError ? '無法解析 JSON，請確認選擇的是地圖設定檔。'
        : err instanceof Error ? err.message : String(err),true)
      return false
    } finally {
      set({busy:null})
    }
  }
  function commit(next:World,kind:Commit='edit') {
    const {current,past,future,resetKey,layer} = get()
    const old = current?.snapshot, c = next.result.c
    const reset = !old || old.settings.seed!==c.seed || !!old.settings.terrain!==!!c.terrain
    const changed = old && !same(old,next.snapshot)
    set({
      past: kind==='undo' ? past.slice(0,-1) : changed ? push(past,old) : past,
      future: kind==='undo' && old ? push(future,old) : kind==='redo' ? future.slice(0,-1) : changed ? [] : future,
      current:next,preview:null,seaChange:undefined,dirty:false,draft:c.terrain ? defaults : c,
      resetKey:resetKey+Number(reset),layer:reset||layer==='seaDiff' ? 'terrain' : layer,
    })
  }

  return {
    current:null,preview:null,past:[],future:[],dirty:false,draft:defaults,busy:null,
    notice:null,layer:'terrain',resetKey:0,
    notify:(text,error=false)=>set({notice:{text,error}}),
    change(draft) {
      const c=get().current?.result.c
      set({draft,dirty:!same(draft,{...defaults,...(c?.terrain ? {} : c)})})
    },
    revert() {
      const c=get().current?.result.c
      set({draft:c && !c.terrain ? c : defaults, dirty:false})
    },
    accept(result,selected) {
      commit({result,snapshot:engine.generate.snapshot(result,selected)})
    },
    choose(variant) {
      const {current} = get()
      if (!current || current.snapshot.variant===variant) return
      commit({...current,snapshot:{...current.snapshot,variant}})
    },
    weights(weights) {
      const world = get().current
      if (!world || !selectedOf(world).analysis) return
      const {result,snapshot} = world
      const c = {...result.c, style:{...result.c.style,weights}}
      const ranked = engine.strategy.rank(c,result.list)
      commit({result:{...result,c,...ranked},snapshot:{...snapshot,settings:c}})
      get().notify('已重新評分，保留選定方案與地格。')
    },
    generate(settings,initial=false) {
      return job(settings.terrain ? '依圖片建立世界' : '生成世界與分析地形',async signal => {
        const world = await run({kind:'generate',settings},signal)
        const previous=get().current?.snapshot
        if (previous&&preserveVariant(previous.settings,world.result.c)&&world.result.list.some(v=>v.id===previous.variant))
          world.snapshot.variant=previous.variant
        commit(world,initial ? 'init' : 'edit')
        const reasons=selectedOf(world).reasons
        if (reasons.length) get().notify('目前方案無法匯出。'+reasons.join('、')+'，請檢查分析評分。',true)
      })
    },
    load(value) {
      return job('還原設定與選定方案',async signal => {
        let snapshot:unknown=value
        if (value instanceof File) {
          if (value.size>engine.terrain.fileLimit) throw Error('地形設定檔超出 24 MiB。')
          const json = JSON.parse(await value.text())
          if (value.size>65536 && !json?.settings?.terrain && !json?.settings?.workshop)
            throw Error('一般設定檔超出 64 KiB。')
          snapshot=json
        }
        const world=await run({kind:'restore',snapshot},signal)
        commit(world)
        get().notify('已還原設定與選定方案。')
      })
    },
    async history(direction) {
      const snapshot=(direction==='undo' ? get().past : get().future).at(-1)
      if (!snapshot) return false
      return job(direction==='undo' ? '復原上一步' : '重做變更',async signal => {
        const world=await run({kind:'restore',snapshot},signal)
        commit(world,direction)
      })
    },
    async trySea(settings) {
      const {current} = get()
      if (!current) return
      await job('準備水深預覽',async signal => {
        if (!selectedOf(current).land.includes(0)) throw Error('這張地圖沒有可調整的海域。')
        const preview=await run({kind:'generate',settings},signal)
        preview.snapshot.variant=current.snapshot.variant
        set({preview,layer:'ocean'})
      })
    },
    cancelSea:()=>set(s=>({preview:null,layer:s.layer==='seaDiff'?'terrain':s.layer})),
    applySea() {
      const {preview,current} = get()
      if (!preview||!current) return
      const from=selectedOf(current),to=selectedOf(preview)
      const seaChange=to.land.map((t,i)=>Number(!t&&from.types[i]!==to.types[i]))
      commit(preview)
      set({seaChange,layer:'terrain'})
      get().notify('已套用水深，可用復原回到調整前。')
    },
  }
})
