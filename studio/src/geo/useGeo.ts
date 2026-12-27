import { useEffect, useRef, useState } from 'react'
import { engine, selectedOf, type World } from '../engine'
import { useStudio } from '../store'
import { controlsOf } from '../rebuild/plan'
import { count, extend, groundInk, usesSource, type Sheet, type Tiles, type View as Camera } from '../editor/model'
import { getMask, setMask } from '../editor/area'
import { byIndex, combine } from '../editor/selection'
import { defaultsExtension, type Extension } from './extend'
import { defaults, issues, keys, type GeoOptions, type Issue, type Page, type Repair, type Request, type Result, type View } from './types'

function oldLocks(s:Sheet,world:World,keep:string) {
  const saved=keep==='selection'?s.selection:s.named?.[Number(keep.slice(1))]?.mask
  const mask:Tiles={}
  if(keep&&saved)for(const k in saved)mask[k]=saved[k].slice()
  const workshop=world.snapshot.settings.workshop as {guards?:unknown[]}|undefined
  const forms=world.result.forms as {locked:boolean,body:number[]}[]|undefined
  if(usesSource(s)&&(workshop?.guards?.length||forms?.some(f=>f.locked))){
    const {data}=selectedOf(world)
    const api=engine as unknown as {remodel:{mask:(g:{w:number,h:number},guards:unknown[])=>Uint8Array}}
    const fixed=api.remodel.mask(data,workshop?.guards??[])
    for(const f of forms??[])if(f.locked)for(const i of f.body)fixed[i]=1
    for(let i=0;i<fixed.length;i++)if(fixed[i]){
      const x=i%data.w+s.ox,y=Math.floor(i/data.w)+s.oy,j=y*s.w+x
      if(x>=0&&y>=0&&x<s.w&&y<s.h&&!groundInk(s,j))setMask(mask,j,s.w)
    }
  }
  return Object.keys(mask).length?mask:undefined
}

function nextSheet(s:Sheet,result:Result,r:Request) {
  const l=result.layer!
  let before=s
  if(r.page==='expand'){
    const {edges,seed}=r.extension!
    before=extend(s,...edges,1)
    before.origin={x:edges[3]*64,y:edges[2]*64,w:s.w,h:s.h,...before.origin,seed:seed.trim()?seed:s.origin?.seed??r.settings.seed}
  }
  const source=r.repair?byIndex(s.w,r.repair.cells):r.options.source==='selection'?s.selection:undefined
  const left=source&&s.trace?combine(s.trace,source,'subtract'):r.page==='expand'?before.trace:undefined
  const trace=left&&count(left)?left:undefined
  const expanded={...before,layers:[l,...before.layers],active:l.id,trace,lastKind:trace?s.lastKind:undefined}
  return {...result,expanded,before}
}

function repairOptions(o:GeoOptions,kind:Issue) {
  const enabled={...o.enabled}
  for(const k of keys)enabled[k]=false
  if(kind==='gap'||kind==='rise')enabled.river=true
  else if(kind==='ridge')enabled.range=true
  else if(kind==='biome'||kind==='climate')enabled.life=true
  else if(kind==='strait'||kind==='shore')enabled.sea=true
  else enabled.relief=true
  const radius=kind==='gap'||kind==='rise'||kind==='ridge'?4:kind==='strait'||kind==='traffic'?1:0
  return {...o,enabled,overrides:{},scope:'strict' as const,radius,strength:100,mountain:'join' as const,water:kind==='gap'&&o.water==='carve'&&o.priority==='river'?'carve' as const:'detour' as const}
}

export function useGeo(sheet:Sheet|null,world:World|null,active:boolean,plants:number) {
  const {edit,notify}=useStudio()
  const returnView=useRef<{sheet:Sheet,view:Camera}>(undefined)
  const worker=useRef<Worker|null>(null)
  const [busy,setBusy]=useState<{value:number,label:string}>()
  const [page,changePage]=useState<Page>('link')
  const [view,setView]=useState<View>('terrain')
  const [focus,locate]=useState<{x:number,y:number}>()
  const [advanced,more]=useState(false)
  const [accepted,approve]=useState(false)
  const [keep,setKeep]=useState('')
  const [options,update]=useState<GeoOptions>()
  const [extension,setExtension]=useState<Extension>()
  const [cache,store]=useState<Result>()
  const [preview,setPreview]=useState<Result>()
  const [kind,choose]=useState<Issue>('gap')
  const [index,jump]=useState(0)
  const [ignored,ignore]=useState<Partial<Record<Issue,Set<number>>>>({})
  const [repairing,repair]=useState<Repair>()
  const [error,message]=useState('')
  const current=useRef<Sheet|null>(null)
  const loaded=useRef<World|null>(null)
  const seed=world?.snapshot.settings.seed??'731'
  const config=options??(sheet?defaults(sheet,seed):undefined)
  const ext=extension??(sheet?defaultsExtension(sheet,seed):undefined)
  const pending=!!busy||!!preview
  function cancel(){
    worker.current?.terminate();worker.current=null
    setBusy(undefined);setPreview(undefined);approve(false);message('');repair(undefined)
    setView('terrain');locate(undefined)
  }
  useEffect(()=>{
    if(current.current===sheet&&loaded.current===world)return
    current.current=sheet;loaded.current=world;returnView.current=undefined
    cancel();store(undefined);setKeep('');update(undefined);setExtension(undefined);ignore({});jump(0)
  },[sheet,world])
  useEffect(()=>()=>{worker.current?.terminate();worker.current=null},[])
  function open(to:Page,edges?:Extension['edges']){
    if(pending||!sheet)return
    changePage(to);setView('terrain');locate(undefined);message('')
    if(edges)setExtension({...defaultsExtension(sheet,seed),edges})
  }
  function position(i:number){
    if(sheet&&i>=0)locate({x:i%sheet.w,y:Math.floor(i/sheet.w)})
  }
  function run(fix?:Repair,custom?:GeoOptions) {
    if(!world||!sheet||!config||worker.current)return
    const p=fix?'link':page
    const settings=controlsOf(world,sheet)
    const {data,z,wet,land}=selectedOf(world)
    const o=custom??config
    const request:Request={page:p,settings,sheet,base:{data,z,wet,land},options:fix?repairOptions(o,fix.kind):o,
      oldLocks:oldLocks(sheet,world,keep),repair:fix,extension:ext,plants}
    setBusy({value:0,label:'準備合成地圖'});approve(false);message('');repair(fix)
    function done(error?:string){
      worker.current?.terminate();worker.current=null;setBusy(undefined)
      if(error)message(error)
    }
    try{
      const task=worker.current=new Worker(new URL('./geo.worker.ts',import.meta.url),{type:'module'})
      task.onerror=e=>{if(task===worker.current)done(e.message||'計算失敗，請縮小範圍再試。')}
      task.onmessage=({data:d}:{data:{result?:Result,error?:string,value:number,label:string}})=>{
        if(task!==worker.current)return
        if(d.error){done(d.error);return}
        if(!d.result){setBusy({value:d.value,label:d.label});return}
        done()
        const result=d.result
        if(p==='inspect'){
          store(result);setView('problems');ignore({});jump(0)
          const first=Object.keys(result.metrics!.issues)[0] as Issue
          choose(first??'gap')
          locate(undefined)
        }else{
          setPreview(nextSheet(sheet,result,request))
          setView(result.outside?'impact':'terrain')
        }
      }
      task.postMessage(request)
    }catch(e){done((e as Error).message)}
  }
  const result=preview??(page==='inspect'?cache:undefined)
  const stats=result?.metrics?.stats
  const data=cache?.metrics?.issues
  function remaining(k:Issue) {
    const cells=data?.[k]??new Uint32Array()
    return ignored[k]?.size?cells.filter(i=>!ignored[k]!.has(i)):cells
  }
  const cells=remaining(kind),at=Math.min(Math.max(0,cells.length-1),index)
  function select(k:Issue,j=0){
    choose(k);jump(j);setView('problems')
    position(remaining(k)[j])
  }
  function skip(){
    ignore({...ignored,[kind]:new Set([...(ignored[kind]??[]),cells[at]])})
    position(cells[at+1]??cells[at-1])
  }
  function protect(s:Sheet,mask:Tiles,name:string,fields:number) {
    if(!name.trim()||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name)||!fields||!count(mask)){message('請指定名稱、保護屬性及地格。');return}
    return {...s,zones:[...s.zones??[],{name:name.trim(),mask,enabled:true,fields,manual:false,generation:true}]}
  }
  function target(mode:'one'|'selected'|'all') {
    if(mode==='one')return cells.slice(at,at+1)
    if(mode==='selected')return cells.filter(i=>sheet?.selection&&getMask(sheet.selection,i,sheet.w))
    return cells
  }
  function perform(action:'select'|'hold'|'repair',mode:'one'|'selected'|'all'){
    if(!sheet)return
    const list=target(mode)
    if(!list.length){message('範圍內沒有這類問題。');return}
    if(action==='repair'){run({kind,cells:list,selection:mode==='selected'});return}
    const mask=byIndex(sheet.w,list)
    const next=action==='hold'?protect(sheet,mask,'保留 · '+issues[kind],255):{...sheet,selection:mask}
    if(next&&edit(next,action==='hold'?'保護診斷位置':'選取診斷位置'))notify('已'+(action==='hold'?'保護':'選取')+' '+list.length+' 格。')
  }
  function apply(name?:string,fields=255){
    if(!preview?.expanded||!count(preview.changed)||preview.outside&&!accepted||busy||sheet!==current.current)return
    const s=name===undefined?preview.expanded:protect(preview.expanded,preview.changed,name,fields)
    const label=page==='expand'?'自然延伸':'地理連動'+(repairing?' · 修復'+issues[repairing.kind]:'')
    if(s&&edit(s,label)){
      notify('已套用'+label+'，新增圖層「'+preview.layer!.name+'」。可復原或切換顯示。')
      cancel()
    }
  }
  return {active,returnView,pending,preview,busy,page,open,run,cancel,apply,result,stats,advanced,more,accepted,approve,
    keep,setKeep,options:config!,update,extension:ext!,setExtension,view,setView,focus,kind,cells,at,select,skip,
    ignored,remaining,perform,target,repairing,error,cache}
}
export type Geo=ReturnType<typeof useGeo>
