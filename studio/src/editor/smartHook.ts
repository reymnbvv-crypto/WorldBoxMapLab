import { useLayoutEffect, useRef, useState } from 'react'
import type { Variant } from '../engine'
import type { Camera, Point } from '../viewport/camera'
import { outline } from '../viewport/SelectionOutline'
import { visit } from './constraints'
import { count, type Sheet, type Tiles } from './model'
import { combine, type Combine, type Tool } from './selection'
import { titles, type Anchor, type SmartRequest, type SmartResult, type Target } from './smartTypes'

function compare(s:Sheet,index:number,result:SmartResult){
  const old=s.named![index].mask
  const added=combine(result.mask,old,'subtract'),removed=combine(old,result.mask,'subtract')
  const canvas=document.createElement('canvas')
  canvas.width=s.w;canvas.height=s.h
  const context=canvas.getContext('2d')!
  const image=context.createImageData(s.w,s.h)
  const color=(mask:Tiles,r:number,g:number,b:number)=>visit(mask,s.w,i=>{
    const offset=4*((s.h-1-Math.floor(i/s.w))*s.w+i%s.w)
    image.data[offset]=r
    image.data[offset+1]=g
    image.data[offset+2]=b
    image.data[offset+3]=195
  })
  color(added,55,255,186)
  color(removed,255,90,98)
  context.putImageData(image,0,0)
  return {sheet:s,index,result,add:count(added),remove:count(removed),canvas}
}

type Picked={mask?:Tiles,previous?:Tiles,operation:Combine,anchor:Anchor,detail:string}
export function useSmart(s:Sheet|null,variant:Variant|undefined,active:boolean,tool:Tool,
  commit:(s:Sheet,label:string)=>boolean,notify:(msg:string,error?:boolean)=>void){
  const [target,setTarget]=useState<Target>('auto')
  const [sensitivity,setSensitivity]=useState(50)
  const [busy,setBusy]=useState(false)
  const [pending,preview]=useState<ReturnType<typeof compare>>()
  const [picked,remember]=useState<Picked>()
  const running=useRef<Worker|null>(null)
  const last=picked&&s?.selection===picked.mask?picked:undefined
  const anchor=last?.mask&&(last.operation==='replace'||last.operation==='add'&&!last.previous)?last.anchor:
    s?.named?.find(n=>n.anchor&&n.mask===s.selection)?.anchor

  function stop(){
    running.current?.terminate()
    running.current=null
  }
  function cancel(){
    if(!pending&&!running.current)return false
    stop()
    setBusy(false)
    preview(undefined)
    return true
  }
  useLayoutEffect(()=>{
    setBusy(false)
    preview(undefined)
    return stop
  },[s,variant,active,tool])
  useLayoutEffect(()=>{remember(undefined)},[variant,active,tool])
  useLayoutEffect(()=>{if(!last&&picked)remember(undefined)},[last,picked])

  function run(query:SmartRequest['query'],operation:Combine,previous?:Tiles,index=-1){
    if(!s||!variant||!active)return
    cancel()
    setBusy(true)
    function finish(){
      stop()
      setBusy(false)
    }
    try{
      const {data,land,z,wet,climate}=variant
      const job:SmartRequest={base:{data,land,z,wet,humidity:climate?.humidity},query,sheet:{
        ...s,selection:undefined,named:undefined,zones:undefined,trace:undefined,
        layers:s.layers.map(l=>({...l,recipe:undefined})),
      }}
      const worker=new Worker(new URL('./smart.worker.ts',import.meta.url),{type:'module'})
      running.current=worker
      worker.onerror=()=>{
        if(running.current!==worker)return
        finish()
        notify('智慧選取未完成，請再試一次。',true)
      }
      worker.onmessage=({data:result}:MessageEvent<SmartResult|{error:string}>)=>{
        if(running.current!==worker)return
        finish()
        if('error' in result)return notify(result.error,true)
        if(index>=0){
          preview(compare(s,index,result))
          return
        }
        const next=combine(previous,result.mask,operation)
        const selection=count(next)?next:undefined
        if(commit({...s,selection},'智慧選取 · '+titles[result.anchor.kind])){
          remember({mask:selection,previous,operation,anchor:result.anchor,detail:result.detail})
          if(!selection)notify('組合後選區為空，已取消選取。')
        }
      }
      worker.postMessage(job)
    }catch(e){finish();notify((e as Error).message,true)}
  }
  function pick(p:Point,operation:Combine){
    run({x:p.x,y:p.y,kind:target,sensitivity},operation,s?.selection)
  }
  function retry(){
    if(last)run({...last.anchor,kind:target,sensitivity},last.operation,last.previous)
  }
  function refresh(index:number){
    const saved=s?.named?.[index]?.anchor
    if(saved)run(saved,'replace',undefined,index)
  }
  function apply(){
    if(!s||!pending||pending.sheet!==s||!s.named)return
    const {result,index}=pending
    const named=s.named.slice()
    named[index]={...named[index],mask:result.mask}
    // 保護區保有獨立遮罩，不跟著動態選區更新。
    if(commit({...s,named,selection:result.mask},'套用動態選區')){
      remember({mask:result.mask,operation:'replace',anchor:result.anchor,detail:result.detail})
      preview(undefined)
    }
  }
  function draw(ctx:CanvasRenderingContext2D,c:Camera){
    if(!pending||pending.sheet!==s)return
    ctx.save()
    ctx.imageSmoothingEnabled=false
    ctx.drawImage(pending.canvas,c.left,c.top,s.w*c.scale,s.h*c.scale)
    ctx.strokeStyle='#93ffdf'
    ctx.lineWidth=1.5
    outline(ctx,pending.result.mask,c)
    ctx.restore()
  }
  return {target,setTarget,sensitivity,setSensitivity,busy,pending,cancel,anchor,last,pick,retry,refresh,apply,draw}
}
