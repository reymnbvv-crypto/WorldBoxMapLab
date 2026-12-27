import { useMemo, useRef, useState } from 'react'
import type { Variant } from '../engine'
import type { Interaction } from '../viewport/brush'
import { clamp, type Point } from '../viewport/camera'
import { layerViolations } from './constraints'
import { addLayer, options } from './layerOps'
import { activeLayer, reader, type Layer, type Sheet } from './model'
import { initialPath, hitEdge, insert, maxNodes, pointChange, remove, shiftPath, simplify,
  topology, type PathKind, type PathNode, type TerrainPath } from './path'
import { pathResult } from './pathRaster'
import { drawPath, pathPreview } from './pathView'

interface Setup {
  sheet:Sheet|null
  variant:Variant|undefined
  commit:(sheet:Sheet,label:string)=>Sheet|null
  notify:(text:string,error?:boolean)=>void
  active:boolean
  ignore:boolean
  warnings:boolean
}
interface Step {path:TerrainPath;index:number}
interface Session {
  sheet:Sheet|null
  original?:Layer
  now:Step
  past:Step[]
  future:Step[]
}
interface Drag {
  mode:'node'|'edge'|'new'|'move'
  index:number
  start:Point
  end:Point
  trace:Point[]
}
const equal=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y
const defaultStyle=(kind:PathKind)=>kind==='mountain'?{width:25,ink:9}:{width:3,ink:3}
function session(sheet:Sheet|null,kind:PathKind,original?:Layer):Session{
  const path=original?.path??initialPath(kind)
  return {sheet,original,now:{path,index:path.nodes.length-1},past:[],future:[]}
}
function pathName(sheet:Sheet,kind:PathKind){
  const prefix=kind==='river'?'河流 ':'山脈 '
  let i=1
  while(sheet.layers.some(l=>l.name===prefix+i))i++
  return prefix+i
}

export function usePath({sheet,variant,commit,notify,active,ignore,warnings}:Setup) {
  const [editing,setSession]=useState<Session>()
  const [live,setLive]=useState<Step>()
  const [styles,setStyles]=useState({mountain:defaultStyle('mountain'),river:defaultStyle('river')})
  const [moving,setMoving]=useState(false)
  const [branch,setBranch]=useState(false)
  const [handles,setHandles]=useState(true)
  const scale=useRef(1)
  const gesture=useRef<Drag|null>(null)
  const last=useRef<{at:number;point:Point}|undefined>(undefined)
  // 整次套用才寫進工程歷史。草稿只保留控制點的歷史，不保留預覽像素。
  const current=useMemo(()=>{
    if(editing&&editing.sheet===sheet)return editing
    const selected=sheet&&activeLayer(sheet)
    return session(sheet,editing?.now.path.kind??'mountain',selected?.path?selected:undefined)
  },[sheet,editing])
  const {original,now,past,future}=current
  const {path,index}=live??now
  const node=path.nodes[index],style=styles[path.kind]
  const dirty=active&&(original?now.path!==original.path:!!now.path.nodes.length)
  const graph=useMemo(()=>topology(path),[path])
  const snapSurface=useMemo(()=>active&&sheet&&variant&&path.kind==='river'&&path.snap?
    reader(original?{...sheet,layers:sheet.layers.filter(l=>l!==original)}:sheet,variant):null,
    [sheet,variant,original,path.kind,path.snap,active])
  const target=useMemo(()=>active&&sheet?(original?sheet:addLayer(sheet,'layer')):null,[sheet,original,active])
  const position=target?target.layers.indexOf(activeLayer(target)):-1
  const locked=!!(sheet&&original&&!options(sheet.layers,original).canEdit)
  const result=useMemo(()=>active&&sheet&&variant&&path.nodes.length>=2&&!locked?
    pathResult(sheet,variant,path,graph,original,position,ignore):null,
    [active,sheet,variant,path,graph,original,position,ignore,locked])
  const error=locked?'請先顯示並解鎖路徑及其群組。':target===sheet&&sheet&&!original?
    '已達圖層容量上限。':result?.error
  const preview=useMemo(()=>result&&!result.error&&sheet&&(dirty||live)?pathPreview(result,sheet.w):null,
    [result,sheet,dirty,live])

  function start(next:Session) {
    if(dirty&&!confirm('此路徑尚未套用。要捨棄草稿嗎？'))return false
    gesture.current=null
    last.current=undefined
    setMoving(false)
    setBranch(false)
    setHandles(true)
    const kind=next.now.path.kind
    setStyles(v=>({...v,[kind]:defaultStyle(kind)}))
    setLive(undefined)
    setSession(next)
    return true
  }
  function begin(kind:PathKind){return start(session(sheet,kind))}
  function edit(){
    if(!sheet)return false
    const item=activeLayer(sheet)
    if(!item.path){notify('請先選取山脈或河流路徑圖層。');return false}
    return start(session(sheet,item.path.kind,item))
  }
  function escape() {
    if(!dirty&&!moving&&!branch)return false
    gesture.current=null
    setSession(session(sheet,path.kind,original))
    setMoving(false)
    setBranch(false)
    setLive(undefined)
    last.current=undefined
    return true
  }
  function undo(){
    if(!past.length)return false
    setSession({...current,now:past[past.length-1],past:past.slice(0,-1),future:[now,...future]})
    return true
  }
  function redo(){
    if(!future.length)return false
    setSession({...current,now:future[0],past:[...past,now],future:future.slice(1)})
    return true
  }
  function choose(i:number){
    setSession({...current,now:{...now,index:i}})
  }
  function record(next:TerrainPath,idx=index) {
    if(locked)return
    if(next.nodes.length>maxNodes){notify('單一路徑最多 4,096 個控制點。請分段繪製。',true);return}
    if(next===now.path){choose(idx);return}
    setSession({...current,now:{path:next,index:idx},past:[...past.slice(-63),now],future:[]})
  }
  function setting(delta:Partial<Omit<TerrainPath,'kind'|'nodes'>>){
    if(Object.entries(delta).some(([k,v])=>path[k as keyof TerrainPath]!==v))record({...path,...delta})
  }
  function properties(delta:Partial<PathNode>){
    if(!node){setStyles(v=>({...v,[path.kind]:{...style,...delta}}));return}
    record(pointChange(path,index,delta))
  }
  function unify(){
    if(node)record({...path,nodes:path.nodes.map(n=>({...n,ink:node.ink,width:node.width}))})
  }
  function removePoint(){
    if(index<0)return false
    record(remove(path,index),Math.min(index,path.nodes.length-2))
    return true
  }
  function nudge(dx:number,dy:number) {
    if(!sheet||!node)return false
    if(moving)record(shiftPath(path,dx,dy))
    else properties({x:clamp(node.x+dx,0,sheet.w-1),y:clamp(node.y+dy,0,sheet.h-1)})
    return true
  }
  function apply(){
    if(!sheet||!variant||!target||!result||error){
      notify(error||'請先放置兩個控制點。',true)
      return false
    }
    if(!dirty){notify('路徑已儲存，可選取控制點繼續修改。');return false}
    const layer={...result.layer,id:target.active,parent:activeLayer(target).parent,
      name:original?.name??pathName(sheet,path.kind)}
    const next={...target,layers:target.layers.map(l=>l.id===layer.id?layer:l)}
    if(!ignore&&layerViolations(sheet,next,variant)){
      notify('變更會影響受保護地格，請先調整保護範圍。',true)
      return false
    }
    const saved=commit(next,(original?'修改':'建立')+layer.name)
    if(!saved)return false
    setSession({...session(saved,path.kind,layer),now:{path:layer.path!,index}})
    setMoving(false)
    setBranch(false)
    notify('已套用「'+layer.name+'」共 '+result.count.toLocaleString()+' 格。'+
      (result.skipped?'略過 '+result.skipped+' 個受保護地格。':''))
    return true
  }
  function enter(){apply();return true}
  function flatten(){
    if(!sheet||!original||dirty||locked)return
    const layers=sheet.layers.map(l=>l===original?{...l,path:undefined}:l)
    const next={...sheet,layers}
    const saved=commit(next,'路徑轉為地格')
    if(saved) {
      start(session(saved,path.kind))
      notify('已轉為一般圖層，可切換筆刷逐格修改。')
    }
  }
  function snap(p:Point){
    if(!snapSurface||!sheet)return p
    let best=10,out=p
    for(let y=Math.max(0,p.y-3);y<=Math.min(sheet.h-1,p.y+3);y++){
      for(let x=Math.max(0,p.x-3);x<=Math.min(sheet.w-1,p.x+3);x++){
        const d=(x-p.x)**2+(y-p.y)**2
        if(d<best&&snapSurface(y*sheet.w+x).wet===1){
          best=d;out={x,y}
        }
      }
    }
    return out
  }
  function next(d:Drag):Step {
    const {path,index}=now
    if(d.mode==='move')return equal(d.end,d.start)?now:
      {path:shiftPath(path,d.end.x-d.start.x,d.end.y-d.start.y),index}
    const p=snap(d.end)
    if(d.mode==='node')return {
      path:equal(d.start,d.end)?path:pointChange(path,d.index,p),index:d.index}
    if(d.mode==='edge')return {path:insert(path,d.index,p),index:d.index}
    const tip=path.nodes[index]??style
    const trace=path.mode==='free'?simplify(d.trace):equal(d.start,d.end)?[d.end]:[d.start,d.end]
    const nodes=path.nodes.slice()
    let parent=index
    for(let i=0;i<trace.length;i++){
      const pos=i===trace.length-1?p:i===0?snap(trace[i]):trace[i]
      if(nodes[parent]&&equal(nodes[parent],pos))continue
      nodes.push({x:pos.x,y:pos.y,width:tip.width,ink:tip.ink,parent,pass:0})
      parent=nodes.length-1
    }
    return {path:nodes.length===path.nodes.length?path:{...path,nodes},index:parent}
  }
  function travel(p:Point){
    const d=gesture.current
    if(!d||equal(d.end,p))return
    d.end=p
    if(path.mode==='free'&&d.trace.length<maxNodes)d.trace.push(p)
    else if(path.mode==='free')d.trace[d.trace.length-1]=p
    setLive(next(d))
  }
  const interaction:Interaction={
    key:'path-'+path.kind,cursor:moving?'move':'crosshair',
    start:(p,keys)=>{
      if(!sheet||locked){if(error)notify(error);return}
      const threshold=clamp(7/scale.current,.4,6)
      let hit=-1,distance=threshold
      if(!keys.shift&&handles)path.nodes.forEach((n,i)=>{
        const d=Math.hypot(n.x-p.x,n.y-p.y)
        if(d<=distance){distance=d;hit=i}
      })
      const edge=hit<0&&!keys.shift&&handles?hitEdge(graph.segments,p,threshold*.65):-1
      const mode=moving||keys.alt?'move':branch?'new':hit>=0?'node':edge>=0?'edge':'new'
      gesture.current={mode,index:hit>=0?hit:edge,start:p,end:p,trace:[p]}
    },
    move:travel,
    end:p=>{
      const d=gesture.current
      if(!d)return
      travel(p)
      gesture.current=null
      setLive(undefined)
      const click=last.current
      last.current=undefined
      if(equal(d.start,d.end)){
        if(click&&equal(click.point,p)&&performance.now()-click.at<420&&now.path.nodes.length>=2){
          enter();return
        }
        last.current={at:performance.now(),point:p}
      }
      const step=next(d)
      setBranch(false)
      record(step.path,step.index)
    },
    cancel:()=>{gesture.current=null;setLive(undefined)},
    draw:(ctx,c,hover)=>{
      scale.current=c.scale
      preview?.(ctx,c)
      if(handles)drawPath(ctx,c,path,graph,index,hover)
    },
    resize:delta=>properties({width:clamp((node??style).width+delta,1,257)})
  }
  return {interaction,begin,edit,escape,enter,apply,removePoint,nudge,undo,redo,dirty,flatten,
    path,index,node,original,style,result,error,warnings,locked,choose,setting,properties,unify,
    graph,canUndo:!!past.length,canRedo:!!future.length,moving,setMoving,branch,setBranch,handles,setHandles,sheet}
}
export type PathEditor=ReturnType<typeof usePath>
