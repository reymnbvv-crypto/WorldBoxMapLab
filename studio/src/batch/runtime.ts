import { engine, selectedOf, type World } from '../engine'
import { run } from '../worker'
import type { Preview } from '../editor/nature/recipe'
import { recommend } from '../editor/nature/recommend'
import { enable, level } from '../editor/nature/options'
import { freshLayer, install } from '../editor/nature/display'
import { steps } from '../editor/nature/types'
import { layerLimit } from '../editor/layerOps'
import { traced } from '../geo/trace'
import { activeLayer, composite, defaultBrush, fresh, initialView, type Sheet } from '../editor/model'
import { imageFor, readProject, verifyBase, writeProject, type Frame } from '../editor/project'
import { packProject, unpackProject } from '../editor/storage'
import { oldLocks } from '../geo/oldLocks'
import { controlsOf } from '../rebuild/plan'
import { nextSheet } from '../geo/nextSheet'
import { defaults, type Request, type Result } from '../geo/types'
import { settingsFor, type Recipe } from './recipes'
import type { Book, Info, Row } from './catalog'
import type { Surface } from './surface'

export type Loaded={world:World,sheet:Sheet|null,picture?:ReturnType<typeof imageFor>,past?:Frame[]}
export function asMap(value:Loaded,id:string,name:string):Surface {
  const {world}=value,base=selectedOf(world),{data}=base
  const sheet=value.sheet??fresh(data.name,data.w,data.h)
  return {id,name,base,sheet,settings:controlsOf(world,sheet),oldLocks:oldLocks(sheet,world,'')}
}
export function frame(v:Loaded,label:string):Frame {
  return {snapshot:v.world.snapshot,sheet:v.sheet,label:label.slice(0,90)}
}
export async function encode(v:Loaded,label:string) {
  const {sheet,world}=v,base=selectedOf(world).data
  const view=initialView(sheet?.w??base.w,sheet?.h??base.h)
  const value=await writeProject({past:v.past??[],present:frame(v,label),future:[],brush:defaultBrush,view},base,false,v.picture)
  return packProject(value)
}
export async function seal(v:Loaded,label:string) {
  const blob=await encode(v,label)
  return new Promise<string>((resolve,reject)=>{
    const r=new FileReader()
    r.onerror=()=>reject(r.error)
    r.onload=()=>resolve((r.result as string).split(',')[1])
    r.readAsDataURL(blob)
  })
}
export function fileFrom(s:string){
  const bytes:Uint8Array<ArrayBuffer>[]=[]
  for(let i=0;i<s.length;i+=65536)bytes.push(Uint8Array.from(atob(s.slice(i,i+65536)),c=>c.charCodeAt(0)))
  return new Blob(bytes,{type:'application/gzip'})
}
export async function decode(blob:Blob,signal:AbortSignal):Promise<Loaded> {
  const {present,past,base,picture}=await readProject(await unpackProject(blob))
  const world=await run({kind:'restore',snapshot:present.snapshot},signal)
  verifyBase(selectedOf(world).data,base)
  return {world,sheet:present.sheet,picture,past:past.map(f=>f.snapshot===present.snapshot?{...f,snapshot:world.snapshot}:f)}
}

// 分析和地理運算只複製讀取地格必需的欄位，保留主視窗的 ArrayBuffer。
function thin(s:Surface) {
  const {data,land,wet,z}=s.base
  return {...s,base:{data,land,wet,z}}
}
function request<T>(message:unknown,signal:AbortSignal,job:'geo'|'nature'|'batch'='batch') {
  return new Promise<T>((resolve,reject)=>{
    signal.throwIfAborted()
    const worker=job==='nature'?new Worker(new URL('../editor/nature/nature.worker.ts',import.meta.url),{type:'module'}):
      job==='geo'?new Worker(new URL('../geo/geo.worker.ts',import.meta.url),{type:'module'}):
      new Worker(new URL('./batch.worker.ts',import.meta.url),{type:'module'})
    const stop=()=>{worker.terminate();signal.removeEventListener('abort',cancel)}
    const cancel=()=>{stop();reject(signal.reason)}
    signal.addEventListener('abort',cancel,{once:true})
    worker.onerror=e=>{stop();e.preventDefault();reject(Error(e.message||'背景分析中斷。'))}
    worker.onmessage=({data})=>{
      if(job==='nature'?data.step!==undefined:data.value!==undefined)return
      stop()
      if(data.error)reject(Error(data.error))
      else resolve(job==='nature'?data.value:data.result)
    }
    try {worker.postMessage(message)} catch(e){stop();reject(e)}
  })
}
export function inspect(value:Loaded,original:Loaded,notes:string[],signal:AbortSignal) {
  const map=thin(asMap(value,'',''))
  return request<Info>({map,initial:value===original?map:thin(asMap(original,'','')),
    notes,variant:engine.generate.names[value.world.snapshot.variant]},signal)
}

export async function generate(input:Loaded,r:Recipe,signal:AbortSignal) {
  const {world,sheet,picture}=input
  const current=asMap(input,'',''),previous=world.snapshot.settings
  const {base,settings:baseline,oldLocks:locked}=current
  const {data,z,land,wet,terrain}=base
  const settings=settingsFor(baseline,r),notes:string[]=[]
  if(r.nature){
    const s=current.sheet,{subject,level:style}=r.nature
    if(s.w*s.h>299*4096)throw Error('自然化上限 299 區塊。較大工程請選擇「分區地理連動」。')
    if(s.layers.length>=layerLimit)throw Error('圖層已達上限，請先合併圖層。')
    const {recipe}=recommend(s,activeLayer(s),r.seed.slice(0,48),base)
    if(subject!=='auto')recipe.options={...recipe.options,enabled:subject==='all'?enable(...steps):enable(subject)}
    recipe.options=level(recipe.options,style)
    if(recipe.options.enabled.river)recipe.options.riverMode='points'
    recipe.version=3
    recipe.fields=255^r.plan.keep
    const guard=locked?{...s,zones:[...s.zones??[],{name:'保護',mask:locked,fields:255,manual:false,generation:true,enabled:true}]}:s
    const v={data,z,land,wet,climate:base.climate}
    const result=await request<Preview>({sheet:guard,v,recipe,target:freshLayer(s,'自然化'),total:1},signal,'nature')
    const next=traced(s,install(s,result.layer),'自然化')
    return {value:{world,sheet:next,picture},notes:result.messages}
  }
  if(r.target==='expand'||r.target==='local'){
    const s=current.sheet
    const options={...defaults(s,r.seed),widen:false,preserve:r.plan.policy!=='rebuild'}
    const page=r.target==='expand'?'expand':'link'
    const guard=r.plan.keep&&page==='link'&&s.selection?
      {...s,zones:[...s.zones??[],{name:'本批保留',mask:s.selection,fields:r.plan.keep,manual:false,generation:true,enabled:true}]}:s
    const task:Request={page,sheet:guard,base:{data,z,land,wet},settings,oldLocks:locked,extension:r.extension,
      options:{...options,scope:'strict',source:'selection'},plants:composite(s,data).plantCount??0}
    const result=await request<Result>(task,signal,'geo')
    const {expanded:next}=nextSheet(s,result,task)
    if(result.outside)notes.push('將改動原世界 '+result.outside.toLocaleString()+' 格。')
    if(result.blocked)notes.push('保留或受阻 '+result.blocked.toLocaleString()+' 格。')
    return {value:{world,sheet:next,picture},notes:[...notes,...result.notes]}
  }
  const plan=r.plan
  const forms=world.result.forms as {locked?:boolean,body:number[]}[]|undefined
  const answer=await run({kind:'rebuild',previous,current:{data,land,z,wet,terrain:terrain&&{depth:terrain.depth}},
    settings,baseline,sheet,variant:world.snapshot.variant,plan,lockedIslands:forms?.filter(f=>f.locked).map(f=>f.body)},signal)
  if(answer.blocked)notes.push('保留 '+answer.blocked.toLocaleString()+' 格。')
  if(answer.conflicts)notes.push('手繪海陸衝突 '+answer.conflicts.toLocaleString()+' 格。')
  const next=plan.target==='layer'?world:answer.world
  return {value:{world:next,sheet:answer.sheet,picture},notes:[...notes,...answer.notes]}
}

// 每輪共享來源只解壓一次。重開及切換時不信任已儲存的縮圖，逐格核對重播結果。
export function library(book:Book,signal:AbortSignal){
  let last:{key:string,input:Loaded}|undefined
  async function source(key:string) {
    if(last?.key===key)return last.input
    last=undefined
    const input=await decode(fileFrom(key),signal)
    last={key,input}
    return input
  }
  async function load(row:Row) {
    if(!row.info)throw Error('候選尚未生成。')
    const round=book.rounds.find(r=>r.rows.some(c=>c.id===row.id))!
    const value=row.file?await decode(fileFrom(row.file),signal):
      (await generate(await source(round.sources[row.source].file),row.recipe!,signal)).value
    const map=thin(asMap(value,row.id,row.name))
    const check=await request<string>({map},signal)
    if(check!==row.info.check)throw Error(row.name+' 重算結果不一致，請恢復原版本或使用先前的收藏工程。')
    return value
  }
  return {load,source}
}
