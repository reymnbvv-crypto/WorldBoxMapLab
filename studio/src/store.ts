import { traced } from './geo/trace'
import { create } from 'zustand'
import { engine, selectedOf, type Result, type Variant, type World, type Snapshot, type VariantId } from './engine'
import type { Settings } from './settings/types'
import { run } from './worker'
import { defaultBrush, usesSource, type Sheet, type Brush, type View } from './editor/model'
import { type Frame, readProject, verifyBase, format as projectFormat } from './editor/project'
import { preserve } from './editor/constraints'
import { pushHistory } from './editor/history'
import { controlsOf, type Plan, type Trial } from './rebuild/plan'
import { original } from './importer/original'
import { unpackProject } from './editor/storage'
import type { Book } from './batch/catalog'

type Notice = { text:string, error:boolean }
type Commit = 'edit'|'undo'|'redo'|'init'
interface Workspace {
  current: World|null
  preview: World|null
  trial:Trial|null
  previewWorld:(plan:Plan,controls:Settings)=>Promise<boolean>
  cancelWorld:()=>void
  applyWorld:()=>boolean
  seaChange?: Uint8Array
  past: Frame[]
  future: Frame[]
  sheet: Sheet|null
  brush: Brush
  revision: number
  lastAction: string
  savedView?: View
  book?:Book
  adopt:(world:World,sheet:Sheet|null,label:string,picture:typeof original.current)=>boolean
  edit: (sheet:Sheet|null,label:string)=>boolean
  restoreProject: (value:unknown)=>Promise<boolean>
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
  function frame():Frame {
    const {current,sheet,lastAction}=get()
    return {snapshot:current!.snapshot,sheet,label:lastAction}
  }
  function push(next:Frame) {
    const {past,revision}=get()
    return pushHistory(past,frame(),next,revision>0)
  }
  function commit(next:World,kind:Commit='edit',record?:Frame,replace=false) {
    const {current,past,future,resetKey,layer,revision,sheet:oldSheet} = get()
    const old = current?.snapshot, c = next.result.c
    const reset = !old || old.settings.seed!==c.seed || !!old.settings.terrain!==!!c.terrain
    const sheet=record ? record.sheet : replace ? null :
      oldSheet && current ? preserve(oldSheet,selectedOf(current),selectedOf(next)) : oldSheet
    const changed = old && (!same(old,next.snapshot)||sheet!==oldSheet)
    const label=record?.label??(kind==='init'?'初始世界':'更新生成底圖')
    const present={snapshot:next.snapshot,sheet,label}
    let history:Frame[]
    try {
      history=kind==='undo'?past.slice(0,-1):kind==='redo'?[...past,frame()]:changed?push(present):past
    } catch(err) {
      if(get().busy) throw err
      get().notify((err as Error).message,true)
      return false
    }
    set({
      past:history,
      future:kind==='undo'?[...future,frame()]:kind==='redo'?future.slice(0,-1):changed?[]:future,
      current:next,preview:null,seaChange:undefined,dirty:false,draft:controlsOf(next,sheet),trial:null,
      sheet,lastAction:label,revision:revision?revision+1:0,savedView:undefined,
      resetKey:resetKey+Number(reset),layer:reset||layer==='seaDiff' ? 'terrain' : layer,
    })
    return true
  }

  async function openProject(value:unknown,signal:AbortSignal) {
    const {present,past,future,view,brush,picture,base,book}=await readProject(value)
    if(book)(await import('./batch/catalog')).checked(book)
    const world=await run({kind:'restore',snapshot:present.snapshot},signal)
    verifyBase(selectedOf(world).data,base)
    const canonical=(f:Frame)=>f.snapshot===present.snapshot?{...f,snapshot:world.snapshot}:f
    original.current=picture
    set({current:world,sheet:present.sheet,brush,book,past:past.map(canonical),future:future.map(canonical),
      lastAction:present.label,revision:get().revision+1,savedView:view,preview:null,seaChange:undefined,
      dirty:false,draft:controlsOf(world,present.sheet),trial:null,resetKey:get().resetKey+1,layer:'terrain'})
    get().notify('已還原工程、操作歷史與視角。')
  }

  return {
    sheet:null,trial:null,brush:defaultBrush,revision:0,lastAction:'初始世界',
    adopt(world,sheet,label,picture) {
      const ok=commit(world,'edit',{sheet,snapshot:world.snapshot,label})
      if(ok&&picture)original.current=picture
      return ok
    },
    edit(sheet,label) {
      if (!get().current||get().busy||get().preview||get().dirty) return false
      const {current,revision}=get()
      try {
        if(sheet)sheet=traced(get().sheet,sheet,label)
        const past=push({snapshot:current!.snapshot,sheet,label})
        set({sheet,draft:controlsOf(current!,sheet),past,future:[],revision:revision+1,lastAction:label,layer:'terrain',savedView:undefined})
        return true
      } catch(err) {get().notify((err as Error).message,true);return false}
    },
    restoreProject(value) {
      return job('還原工程',signal=>openProject(value,signal))
    },
    current:null,preview:null,past:[],future:[],dirty:false,draft:defaults,busy:null,
    notice:null,layer:'terrain',resetKey:0,
    notify:(text,error=false)=>set({notice:{text,error}}),
    change(draft) {
      const {current,sheet}=get()
      set({draft,dirty:!same(draft,current?controlsOf(current,sheet):defaults)})
    },
    revert() {
      const {current,sheet}=get()
      set({draft:current?controlsOf(current,sheet):defaults,dirty:false})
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
      if(!commit({result:{...result,c,...ranked},snapshot:{...snapshot,settings:c}})) return
      get().notify('已重新評分，保留選定方案與地格。')
    },
    generate(settings,initial=false) {
      const {sheet,current}=get()
      const previous=current?.snapshot.settings
      const replace=!!sheet && (!usesSource(sheet)||previous?.width!==settings.width||previous.height!==settings.height)
      if(replace&&!confirm('目前使用空白底圖或尺寸不同。另建世界會換下手繪圖層，可用復原回到工程。繼續嗎？'))
        return Promise.resolve(false)
      return job(settings.terrain ? '依圖片建立世界' : '生成世界與分析地形',async signal => {
        const world = await run({kind:'generate',settings},signal)
        const previous=get().current?.snapshot
        if (previous&&preserveVariant(previous.settings,world.result.c)&&world.result.list.some(v=>v.id===previous.variant))
          world.snapshot.variant=previous.variant
        commit(world,initial ? 'init' : 'edit',undefined,replace)
        const reasons=selectedOf(world).reasons
        if (reasons.length) get().notify('目前方案無法匯出。'+reasons.join('、')+'，請檢查分析評分。',true)
      })
    },
    load(value) {
      return job('還原設定與選定方案',async signal => {
        let snapshot:unknown=value
        if (value instanceof File) {
          if (/\.wblab$/i.test(value.name)) return openProject(await unpackProject(value),signal)
          if (value.size>engine.terrain.fileLimit) throw Error('地形設定檔超出 24 MiB。')
          const json = JSON.parse(await value.text())
          if (json?.format===projectFormat) return openProject(json,signal)
          if (value.size>65536 && !json?.settings?.terrain && !json?.settings?.workshop)
            throw Error('一般設定檔超出 64 KiB。')
          snapshot=json
        }
        const world=await run({kind:'restore',snapshot},signal)
        commit(world,'edit',undefined,true)
        get().notify('已還原設定與選定方案。')
      })
    },
    async history(direction) {
      const {past,future,current,revision}=get()
      const record=(direction==='undo' ? past : future).at(-1)
      if (!record||!current||get().busy||get().preview||get().dirty) return false
      const {snapshot,sheet,label}=record
      if (snapshot===current.snapshot) {
        set({sheet,draft:controlsOf(current,sheet),revision:revision+1,lastAction:label,savedView:undefined,layer:'terrain',
          past:direction==='undo'?past.slice(0,-1):[...past,frame()],
          future:direction==='undo'?[...future,frame()]:future.slice(0,-1)})
        return true
      }
      return job(direction==='undo' ? '復原上一步' : '重做變更',async signal => {
        const world=await run({kind:'restore',snapshot},signal)
        // 還原後沿用同一底圖的參照，下一筆復原不必重跑生成器。
        commit({...world,snapshot},direction,record)
      })
    },
    previewWorld(plan,settings) {
      const {current,sheet}=get()
      if(!current||get().trial)return Promise.resolve(false)
      const {land,z,wet,data,terrain}=selectedOf(current)
      const forms=current.result.forms as {locked:boolean,body:number[]}[]|undefined
      return job('計算世界預覽',async signal=>{
        const trial=await run({kind:'rebuild',settings,plan,previous:current.snapshot.settings,sheet,
          current:{land,z,wet,data,terrain:terrain&&{depth:terrain.depth}},variant:current.snapshot.variant,
          baseline:controlsOf(current,sheet),lockedIslands:forms?.filter(i=>i.locked).map(i=>i.body)},signal)
        // Worker 會複製輸入。相同尺寸的手繪與選區可沿用先前物件，避免每次預覽都增加整份歷史。
        const next=trial.sheet
        if(next&&sheet&&sheet.w===next.w&&sheet.h===next.h){
          if(plan.target==='layer')trial.sheet={...sheet,layers:[next.layers[0],...sheet.layers],
            active:next.active,generation:next.generation}
          else{
            if(plan.policy!=='rebuild')next.layers=sheet.layers
            next.selection=sheet.selection
            next.named=sheet.named
            if(next.zones?.length===sheet.zones?.length)next.zones=sheet.zones
          }
        }
        set({trial,layer:'terrain'})
      })
    },
    cancelWorld:()=>set({trial:null,layer:'terrain'}),
    applyWorld(){
      const {current,trial}=get()
      if(!trial||!current||get().busy)return false
      const extra=trial.plan.target==='layer'
      const next=extra?current:trial.world
      const label=extra?'新增世界生成圖層':trial.plan.fresh?'建立全新世界':'重建目前世界'
      const did=commit(next,'edit',{snapshot:next.snapshot,sheet:trial.sheet,label})
      if(did)get().notify('已'+label+'，可復原或重做。')
      return did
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
      if(!commit(preview)) return
      set({seaChange,layer:'terrain'})
      get().notify('已套用水深，可用復原回到調整前。')
    },
  }
})
