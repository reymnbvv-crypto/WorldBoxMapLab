import { useLayoutEffect, useRef } from 'react'
import { engine, format, percent, selectedOf, type Result, type Variant, type World } from '../engine'
import type { ToolMap } from '../toolMap'
import type { Settings } from '../settings/types'
import type { Point } from '../viewport/camera'
import { useStudio } from '../store'
import { run } from '../worker'
import { contourUI, divisionUI, environmentUI, sourceReport, envIds } from '../generated/terrain.js'
import template from '../generated/terrain.html?raw'
import '../generated/terrain.css'
import './panel.css'

interface Props {
  world:World
  active:boolean
  onAccept:(result:Result,selected:Variant)=>void
  onMap:(tools:ToolMap|null)=>void
  notify:(msg:string,error?:boolean)=>void
}

type State={view?:string,focus?:number,panel?:string}
type Overlay=NonNullable<ToolMap['overlay']>
interface Divisions {
  load:(plan:Result['divisions'],focus?:number,generated?:boolean)=>void
  sync:(layer:string)=>void
  analysing:(layer:string)=>boolean
  detail:(index:number)=>string
  canvas:(layer:string)=>HTMLCanvasElement
  overlay:Overlay
  place:(point:Point)=>boolean
}
interface Contours {
  load:(result:Result,state?:State)=>void
  changed:()=>void
  resize:(mass:unknown,count:number|null)=>void
  selected:()=>string|undefined
  submit:()=>void
  overlay:Overlay
  detail:(i:number)=>string
  mask?:Uint8Array
  delta?:Int16Array
}
interface Environment {
  draw:(ctx:CanvasRenderingContext2D,x:number,y:number,s:number,h:number)=>void
  cancel:()=>void
  place:(point:Point)=>boolean
}

function attach(root:HTMLElement,{onMap,notify,onAccept}:Props) {
  // 表單僅來自固定的建置範本，不解析玩家上傳的文字。
  root.innerHTML=template
  const $=(id:string)=>root.querySelector<HTMLElement>('#'+(envIds.has(id)?'source-'+id:id==='modal'?'sourceModal':id))!
  const dialog=$('modal') as HTMLDialogElement
  dialog.querySelector('button')!.onclick=()=>dialog.close()
  function modal(title:string,body:string) {
    dialog.querySelector('h2')!.textContent=title
    // 固定群系列表、數量與操作欄位，由 v0.16 的 environmentUI 建立。
    dialog.querySelector('article')!.innerHTML=body
    dialog.showModal()
  }
  let result:Result, active=false, dirty=false, busy='', layer='terrain',focusCell:Point|undefined
  let pending:State|undefined, controller:AbortController|undefined, alive=true, loading=false
  const layerId=()=>layer
  const dice=()=>crypto.getRandomValues(new Uint32Array(1))[0]
  async function generateWorld(settings:Settings) {
    return (await run({kind:'generate',settings},controller!.signal)).result
  }
  async function restoreWorld(snapshot:unknown) {
    const world=await run({kind:'restore',snapshot},controller!.signal)
    return {result:world.result,selected:selectedOf(world)}
  }
  async function job(message:string,task:()=>void|Promise<void>) {
    if (controller) return
    controller=new AbortController()
    busy=message;redraw()
    try {
      await task()
    } catch (e) {
      if (alive) notify(e instanceof Error ? e.message : String(e),true)
    } finally {
      busy='';controller=undefined
      if (alive) redraw()
    }
  }
  function accept(next:Result,selected:Variant|null,state:State) {
    pending=state
    onAccept(next,selected??next.pick)
  }
  function remember() {
    // 純海陸圖只更新分區設定，保留世界及畫面；輪廓圖與高度圖則由 commit 重算。
    onAccept(result,result.pick)
  }
  function locate(i:number) {
    focusCell={x:i%result.b.w,y:Math.floor(i/result.b.w)}
    redraw()
  }
  function setView(id:string) {
    layer=id
    if (active) useStudio.setState({layer})
    divisions.sync(layer)
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-height-view]'))
      b.setAttribute('aria-pressed',String(b.dataset.heightView===id))
    if (result.pick.survey && !divisions.analysing(id)) {
      const {summary:s}=result.pick.survey as {summary:{rivers:number,lakes:number,mountains:number}}
      $('divisionKey').textContent='山地與山峰 '+format(s.mountains)+' 格　河 '+format(s.rivers)+' 格　湖 '+format(s.lakes)+' 格'
    }
    redraw()
  }
  const fields={root,$,layerId}
  const environment:Environment=environmentUI(fields)({update:()=>contours.changed(),modal,notify,setView,
    current:()=>result.pick,redraw})
  const divisions:Divisions=divisionUI({...fields,remember})({notify,job,setView,locate,
    clearFocus:()=>{focusCell=undefined},onSelect:()=>contours.selected(),
    onResize:(m:unknown,n:number|null)=>contours.resize(m,n)})
  const contours:Contours=contourUI({...fields,generateWorld,restoreWorld})({current:()=>result,
    divisions,environment,accept,job,notify,setView,locate,dice,redraw,
    setDirty:(value:boolean)=>{dirty=value;redraw()}})
  const placing=()=>$('addZone').getAttribute('aria-pressed')==='true'
  function cancel() {
    if (!placing()) return false
    environment.cancel();redraw()
    return true
  }
  $('addZone').addEventListener('click',redraw)
  $('submitMap').onclick=()=>contours.submit()
  $('contourReturn').onclick=()=>{
    if (dirty&&!confirm('回到預設世界會捨棄還沒套用的修改，確定繼續？'))return
    void useStudio.getState().generate(engine.generate.defaults)
  }
  function redraw() {
    if (!alive||!active||loading) return
    const v=result.pick
    const layers=[{id:'divisions',label:'大陸分區'},{id:'spine',label:'輪廓骨架'}]
    if (v.survey) layers.push({id:'routes',label:'陸路與水路'})
    if (contours.mask) layers.push({id:'changes',label:'上一步差異'})
    if (contours.delta) layers.push({id:'heightDelta',label:'上一步高度差'})
    const session=result
    onMap({
      focusCell,placing:placing(),locked:dirty||!!busy,busy,layers,
      onLayer:setView,onCancel:cancel,
      onPlace:(x,y)=>busy?true:divisions.place({x,y})||environment.place({x,y}),
      render:key=>{
        if (divisions.analysing(key)) return divisions.canvas(key)
        if (key==='changes'||key==='heightDelta') return engine.view.render(session,v,key,contours.mask,contours.delta)
      },
      describe:(key,i)=>{
        if (divisions.analysing(key)) return divisions.detail(i)
        if (key==='changes') return contours.detail(i)
        if (key==='heightDelta'&&v.land[i]&&contours.delta) {
          const d=contours.delta[i]
          return d?'工作高程 '+(d>0?'+':'')+(100*d/engine.elevation.top).toFixed(3)+'%（相對換算上限）':'工作高程與上一步相同'
        }
      },
      legend:key=>divisions.analysing(key)?$('divisionKey').textContent??undefined:undefined,
      overlay:(ctx,x,y,s)=>{
        if (divisions.analysing(layer)) divisions.overlay(ctx,x,y,s)
        if (layer==='routes'&&v.survey) contours.overlay(ctx,x,y,s)
        environment.draw(ctx,x,y,s,session.b.h)
      },
    })
  }
  return {
    update(world:World,visible:boolean) {
      const next=world.result
      const changed=result!==next
      const opening=!active&&visible
      active=visible
      if (changed) {
        loading=true
        result=next;dirty=false;focusCell=undefined
        const {c,pick:v}=result
        environment.cancel()
        $('terrainInfo').hidden=false
        $('environment').hidden=true
        const enabled=!!(c.contour||c.elevation)
        $('submitMap').hidden=!enabled
        $('warning').hidden=true
        divisions.load(result.divisions,pending?.focus,!!v.survey)
        contours.load(result,pending)
        sourceReport(result,v,$,format,percent)
        layer=pending?.view??'terrain'
        pending=undefined
        loading=false
      }
      if (active&&(opening||changed)) setView(layer)
      if (!active) {environment.cancel();onMap(null)}
    },
    dispose() {
      alive=false
      controller?.abort()
      dialog.close()
      onMap(null)
      root.replaceChildren()
    },
  }
}

export function TerrainPanel(props:Props) {
  const root=useRef<HTMLElement>(null)
  const session=useRef<ReturnType<typeof attach>|null>(null)
  useLayoutEffect(()=>{
    const panel=attach(root.current!,props)
    session.current=panel
    return ()=>panel.dispose()
  },[props.onMap,props.notify,props.onAccept])
  useLayoutEffect(()=>session.current!.update(props.world,props.active),[props.world,props.active])
  return <section id="sourcePanel" ref={root} aria-label="圖片地形與分區" hidden={!props.active}/>
}
