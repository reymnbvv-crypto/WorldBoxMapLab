import { useEffect, useMemo, useRef, useState } from 'react'
import { useStudio } from '../store'
import { imageFor } from '../editor/project'
import type { Sheet } from '../editor/model'
import { origin, type Plan } from '../rebuild/plan'
import { defaultsExtension } from '../geo/extend'
import { all, empty, replace, uid, updateRows, type Book, type Round, type Row, type Source } from './catalog'
import { asMap, decode, frame, generate, inspect, library, seal, type Loaded } from './runtime'
import { recipes, newRules, combinations, type Options } from './recipes'
import { exportRows, type Format, type Output } from './exports'

const blank=empty()
const currentBook=()=>useStudio.getState().book??blank
function save(book:Book){
  useStudio.setState(state=>({book:book.rounds.length?book:undefined,revision:state.revision+1}))
}
function patch(id:string,change:Partial<Row>){
  save(updateRows(currentBook(),new Map([[id,change]])))
}
const errorText=(e:unknown)=>e instanceof Error?e.message.slice(0,1000):'無法完成這項操作。'
type Stage={type:'compare'|'merge',items:{row:Row,value:Loaded}[]}
type Task=(signal:AbortSignal)=>Promise<string|void>
export function useBatches(plan:Plan,close:()=>void) {
  const book=useStudio(s=>s.book)??blank
  const {current,sheet}=useStudio.getState()
  const original=useMemo<Loaded>(()=>({world:current!,sheet,picture:imageFor(current!.snapshot)}),[current,sheet])
  const base=useMemo(()=>asMap(original,'','目前世界'),[original])
  const image=origin(current!.snapshot.settings,sheet)==='image'
  const round=book.rounds.find(r=>r.id===book.active)
  const [options,configure]=useState<Options>(()=>round?.options??({mode:'quick',plan:{...plan,fresh:false},count:6,rules:newRules('range'),
    target:plan.selection&&sheet?.selection?(sheet.w*sheet.h>299*4096?'local':'selection'):'world',
    nature:{subject:'auto',level:'blend'},extension:defaultsExtension(base.sheet,base.settings.seed),randomize:true}))
  const [message,setMessage]=useState('')
  const [error,warn]=useState('')
  const [busy,doing]=useState('')
  const [stage,display]=useState<Stage>()
  const [outputs,files]=useState<Output[]>([])
  const [chosen,mark]=useState<string[]>([])
  const operation=useRef<AbortController|null>(null)
  useEffect(()=>()=>operation.current?.abort(),[])
  useEffect(()=>{if(round?.options)configure(round.options)},[round?.id])
  const rows=all(book),picks=chosen.map(id=>rows.find(r=>r.id===id)).filter((r):r is Row=>!!r?.info)
  const kept=round?.rows.filter(c=>c.keep)??[]
  const incomplete=round?.rows.filter(c=>!c.info&&!c.error)??[]
  const update=(o:Partial<Options>)=>configure({...options,...o})
  function toggle(id:string){mark(old=>old.includes(id)?old.filter(k=>k!==id):[...old,id])}
  function stop(pause=false) {
    operation.current?.abort()
    setMessage(pause?'已暫停。繼續時沿用同一組設定。':'已停止，已完成的候選都會保留。')
  }
  function leave(){
    if(busy){stop();return}
    if(stage)display(undefined)
    else close()
  }
  async function task(label:string,fn:Task) {
    if(operation.current)return
    const c=new AbortController()
    operation.current=c
    doing(label);warn('');setMessage('')
    try{
      const msg=await fn(c.signal)
      if(!c.signal.aborted)setMessage(msg??'')
    }catch(e){
      if(!c.signal.aborted)warn(errorText(e))
    }finally{operation.current=null;doing('')}
  }
  async function process(group:Round,signal:AbortSignal,retry=false,prepared?:Loaded) {
    const {source}=library(currentBook(),signal)
    const queue=group.rows.filter(r=>!r.info&&(retry||!r.error))
    const start=performance.now()
    let complete=0,failed=0
    for(const row of queue){
      signal.throwIfAborted()
      const seconds=(performance.now()-start)/1000
      const eta=complete?' · 估計還需 '+Math.ceil(seconds*(queue.length-complete)/complete)+' 秒':''
      setMessage('生成 '+(complete+1)+' / '+queue.length+' · '+row.name+eta)
      try{
        const input=prepared??await source(group.sources[row.source].file)
        const {value,notes}=await generate(input,row.recipe!,signal)
        const info=await inspect(value,input,notes,signal)
        signal.throwIfAborted()
        patch(row.id,{info,error:undefined})
      }catch(e){
        signal.throwIfAborted()
        failed++
        patch(row.id,{error:errorText(e)})
      }
      complete++
    }
    return '完成 '+(complete-failed)+' / '+queue.length+' 案 · '+((performance.now()-start)/1000).toFixed(1)+' 秒'+
      (failed?' · '+failed+' 案未完成，可查看原因或重試。':'')
  }
  function start(kind:'draw'|'new'|'derive'|'continue'|'retry',parents=picks) {
    return task('generate',async signal=>{
      if((kind==='continue'||kind==='retry')&&round)return process(round,signal,kind==='retry')
      const sources:Source[]=[],slots:Row[]=[]
      const same=kind==='draw'&&round&&round.rows.some(c=>c.recipe)&&round.sources.length===1
      const redraw=same?round:undefined
      const inputs=kind==='derive'?parents:[undefined]
      if(!inputs.length)throw Error('請勾選要延續的候選。')
      const n=combinations(options).count
      if(inputs.length*n>100)throw Error('一批最多 100 案，請減少來源或調整每個來源的張數。')
      if(redraw&&kept.length>=n)throw Error('保留案已達指定數量，請增加張數或另開一批。')
      const used=new Set(rows.map(r=>r.seed))
      const {load}=library(book,signal)
      for(const [index,parent] of inputs.entries()){
        setMessage('封存來源 '+(index+1)+' / '+inputs.length)
        let source=redraw?.sources[0]
        if(!source){
          const input=parent?await load(parent):original
          const map=parent?asMap(input,'',''):base
          const name=(parent?.name??map.sheet.name).slice(0,96)
          const file=parent?.file??await seal(input,name)
          source={name,file,parent:parent?.id,seed:map.settings.seed,selection:!!map.sheet.selection}
        }
        if((options.target==='selection'||options.target==='local')&&!source.selection)throw Error('請先在來源世界建立選區。')
        sources.push(source)
        const jobs=recipes(options,source.seed!,used)
        const extras=redraw?.rows.slice(n).filter(r=>r.keep)??[]
        for(const [i,recipe] of jobs.entries()){
          const saved=redraw?.rows[i]?.keep?redraw.rows[i]:extras.shift()
          slots.push(saved??{id:uid(),source:index,seed:recipe.seed,name:'候選 '+String(slots.length+1).padStart(2,'0'),
            parents:source.parent?[source.parent]:[],recipe})
        }
      }
      signal.throwIfAborted()
      const id=redraw?.id??uid()
      const group={id,options,name:redraw?.name??'第 '+(book.rounds.length+1)+' 批',rows:slots,sources}
      save(replace(book,group))
      mark([])
      // 目前世界已在記憶體且批量期間唯讀。重開、派生與重抽才需解壓來源。
      return process(group,signal,false,!redraw&&kind!=='derive'?original:undefined)
    })
  }
  function favorite(row:Row) {
    if(row.keep){
      patch(row.id,{keep:false,file:row.recipe?undefined:row.file})
      return
    }
    return task('pin',async signal=>{
      const file=row.file??await seal(await library(book,signal).load(row),row.name)
      signal.throwIfAborted()
      patch(row.id,{keep:true,rejected:false,file})
      return '已收藏 '+row.name+'，完整成果會隨工程保存。'
    })
  }
  function show(type:Stage['type'],ids:string[]) {
    return task('load',async signal=>{
      if(type==='merge'&&ids.length!==2)throw Error('請先選底圖，再選來源，合計兩張。')
      const items:Stage['items']=[],{load}=library(book,signal)
      for(const id of ids){
        const row=rows.find(r=>r.id===id)!
        setMessage('核對 '+row.name+' · '+(items.length+1)+' / '+ids.length)
        items.push({row,value:await load(row)})
      }
      signal.throwIfAborted()
      display({type,items})
    })
  }
  function adopt(id:string) {
    return task('load',async signal=>{
      const row=rows.find(r=>r.id===id)!
      const {world,sheet,picture}=stage?.items.find(i=>i.row.id===id)?.value??await library(book,signal).load(row)
      signal.throwIfAborted()
      if(row.recipe?.extension?.blend&&row.recipe.extension.blend!=='keep'&&
        !confirm('此延伸候選包含原世界的變更，確定套用？'))return
      if(!useStudio.getState().adopt(world,sheet,'選用 '+row.name,picture))throw Error('無法寫入歷史，請先保存工程並檢查容量。')
      close()
    })
  }
  async function add(value:Loaded,name:string,signal:AbortSignal,parents:string[]=[],detail='',before=value){
    const file=await seal(value,name)
    const info=await inspect(value,before,[],signal)
    signal.throwIfAborted()
    const row:Row={id:uid(),source:0,name:name.slice(0,64),seed:asMap(value,'','').settings.seed,
      keep:true,file,parents,info,detail:detail.slice(0,1000)}
    const group={id:uid(),name:(parents.length?'組合 · ':'來源 · ')+row.name,rows:[row],sources:[{name:row.name,file:''}]}
    save(replace(currentBook(),group))
    mark(!parents.length&&picks.length===1?[picks[0].id,row.id]:[row.id]);display(undefined)
    return '已加入 '+row.name+'。可切換批次，繼續勾選比較或組合。'
  }
  function include(file?:File){
    return task('load',async signal=>{
      const input=file?await decode(file,signal):original
      return add(input,asMap(input,'','').sheet.name,signal)
    })
  }
  function merge(sheet:Sheet,name:string,detail:string){
    return task('merge',async signal=>{
      const [a,b]=stage!.items
      const value={...a.value,sheet,past:[...a.value.past??[],frame(a.value,a.row.name)]}
      return add(value,name,signal,[a.row.id,b.row.id],detail,a.value)
    })
  }
  function storeProject(write:(signal:AbortSignal)=>Promise<void>){
    return task('save',async signal=>{
      setMessage('正在壓縮工程與候選資料…')
      await write(signal)
      return '已下載工程。重開後可繼續比較或完成尚未生成的候選。'
    })
  }
  function output(format:Format,items:Row[]) {
    return task('export',signal=>{
      files([])
      return exportRows(book,items,format,signal,setMessage,o=>files(prev=>[...prev,o]))
    })
  }
  function remove(){
    if(!round||!confirm('刪除「'+round.name+'」及其中的收藏？其他批次和目前世界會保留。'))return
    const rest=book.rounds.filter(g=>g.id!==round.id)
    save({...book,rounds:rest,active:rest.at(-1)?.id??''})
    mark([])
  }
  return {book,round,options,base,image,update,chosen,picks,kept,incomplete,stage,outputs,message,error,busy,
    toggle,mark,stop,leave,start,include,save,storeProject,patch,show,adopt,merge,remove,output,favorite,display,warn,files}
}
export type Controller=ReturnType<typeof useBatches>
