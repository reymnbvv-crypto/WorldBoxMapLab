import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { engine, type Variant } from '../engine'
import { useSmart } from './smartHook'
import { drawTip, Stroke, type Interaction } from '../viewport/brush'
import { clamp, type Camera, type Point } from '../viewport/camera'
import { outline } from '../viewport/SelectionOutline'
import type { Cell } from './area'
import { count, type Brush, type Sheet, type Tiles } from './model'
import { adjustSelection, bounds, byIndex, combine, connected, displace, fromLayer, marquee, polygon, whole,
  type Adjustment, type Combine, type Interval, type Tool, type Wand } from './selection'

type Paint=Pick<Brush,'shape'|'size'>&{tool:'paint'}
type Drag={start:Point; end:Point; operation:Combine; path:Point[]; stroke?:Stroke<Paint>}
type Polygon={points:Point[];operation:Combine}
const same=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y

function drawOutline(ctx:CanvasRenderingContext2D,c:Camera,points:Point[],vertices:boolean) {
  ctx.beginPath()
  for(const p of points) {
    const {x,y}=c.position(p)
    ctx.lineTo(x,y)
  }
  if (points.length>2) ctx.closePath()
  ctx.strokeStyle='#0d151ff0'
  ctx.lineWidth=3
  ctx.stroke()
  ctx.strokeStyle='#8ffbe4'
  ctx.lineWidth=1.5
  ctx.setLineDash([5,3])
  ctx.stroke()
  if (vertices) {
    ctx.setLineDash([])
    for (const p of points) {
      const {x,y}=c.position(p)
      ctx.fillStyle='#141b24'
      ctx.fillRect(x-4,y-4,8,8)
      ctx.fillStyle=p===points[0]?'white':'#60ebcd'
      ctx.fillRect(x-3,y-3,6,6)
    }
  }
}

export function useSelection(s:Sheet|null,read:(i:number)=>Cell,commit:(s:Sheet,label:string)=>boolean,
  notify:(msg:string,error?:boolean)=>void,variant?:Variant,active=true) {
  const [tool,setTool]=useState<Tool>('rect')
  const [mode,setMode]=useState<Combine>('replace')
  const [wand,setWand]=useState<Wand>('surface')
  const [height,setHeight]=useState<Interval>([0,engine.elevation.top])
  const [depth,setDepth]=useState<Interval>([1,3])
  const [size,resize]=useState(1)
  const [shape,setShape]=useState<Brush['shape']>('circle')
  const [radius,setRadius]=useState(1)
  const [draft,setDraft]=useState<Polygon>()
  const drag=useRef<Drag|null>(null)
  const smart=useSmart(s,variant,active,tool,commit,notify)
  const mask=s?.selection
  const named=s?.named??[]
  const total=mask?count(mask):0
  const box=useMemo(()=>s&&mask&&total?bounds(mask,s.w):undefined,[mask,s?.w,total])
  const feathered=useMemo(()=>mask&&Object.values(mask).some(page=>page.some(v=>v!==0&&v!==255)),[mask])
  const setSize=(n:number)=>resize(clamp(Math.round(n)||1,1,129))
  useLayoutEffect(()=>{
    drag.current=null
    setDraft(undefined)
  },[s,tool])

  function change(next:Tiles|undefined,label:string,op:Combine='replace') {
    if (!s) return false
    setDraft(undefined)
    const updated=next&&combine(mask,next,op)
    const selection=updated&&count(updated)?updated:undefined
    if (!selection && next) notify('選取結果為空，已取消選取。')
    if (selection===mask) return false
    return commit({...s,selection},label)
  }
  function selectAll() {return !!s&&change(whole(s),'全選')}
  function clear() {return change(undefined,'取消選取')}
  function invert() {return !!s&&change(combine(whole(s),mask??{},'subtract'),'反向選取')}
  function adjust(op:Adjustment) {
    if(!s||!total)return
    const label={grow:'擴張',shrink:'收縮',smooth:'平滑',edge:'取邊界',holes:'填孔',feather:'羽化'}[op]
    change(adjustSelection(s,op,radius),label+'選區')
  }
  function layer() {
    if(!s)return
    const next=fromLayer(s)
    if(!count(next)) return notify('這個圖層或群組尚未繪製地格。')
    change(next,'從圖層選取',mode)
  }
  function load(index:number) {change(named[index].mask,'載入選區',mode)}
  function save(name:string,index=-1,overwrite=false,dynamic=false) {
    if(!s || (!mask && index<0)) return false
    const label=name.trim()
    if(!label || label.length>48 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(label)) {
      notify('請輸入 1～48 字的選區名稱。',true)
      return false
    }
    if(named.some((entry,i)=>i!==index&&entry.name===label)) {
      notify('已有同名選區，請改名或使用更新範圍。',true)
      return false
    }
    const list=named.slice()
    if(index===-1)list.push({name:label,mask:mask!,anchor:dynamic?smart.anchor:undefined})
    else list[index]={...named[index],name:label,mask:overwrite&&mask&&!named[index].anchor?mask:named[index].mask}
    return commit({...s,named:list},index<0?'儲存選區':overwrite?'更新選區範圍':'選區重新命名')
  }
  function remove(index:number) {
    if (s) commit({...s,named:named.filter((_,i)=>i!==index)},'刪除命名選區')
  }
  function offset(dx:number,dy:number) {
    if(!s||!box)return {x:0,y:0}
    return {x:clamp(dx,-box.x0,s.w-box.x1-1),y:clamp(dy,-box.y0,s.h-box.y1-1)}
  }
  function nudge(dx:number,dy:number) {
    if (!s||!total||draft) return false
    const {x,y}=offset(dx,dy)
    if (x||y) change(displace(s,x,y),'移動選區')
    return true
  }
  function enter() {
    if(!draft||!s)return false
    if(draft.points.length<3) notify('多邊形至少需要三個頂點。')
    else change(polygon(s.w,draft.points),'多邊形選取',draft.operation)
    return true
  }
  function escape() {
    if(smart.cancel())return true
    if(!draft)return false
    setDraft(undefined)
    return true
  }

  const tip:Paint={size,shape,tool:'paint'}
  function travel(p:Point) {
    const d=drag.current
    if (!d||same(d.end,p))return
    d.end=p
    d.stroke?.add(p)
    if(tool==='lasso')d.path.push(p)
  }
  const interaction:Interaction={
    key:'select-'+tool,
    cursor:tool==='move'?'move':'crosshair',
    resize:tool==='brush'?delta=>resize(n=>clamp(n+delta,1,129)):undefined,
    start:(p,keys)=>{
      if (!s) return
      const operation=keys.shift?(keys.alt?'intersect':'add'):keys.alt?'subtract':mode
      const d:Drag={start:p,end:p,path:[p],operation}
      if(tool==='brush') {
        d.stroke=new Stroke(tip,s.w,s.h)
        d.stroke.add(p)
      }
      drag.current=d
    },
    move:travel,
    cancel:()=>{drag.current=null},
    end:p=>{
      travel(p)
      const d=drag.current
      drag.current=null
      if(!d||!s)return
      switch(tool) {
        case 'rect':case 'ellipse':
          change(marquee(s.w,d.start,p,tool==='ellipse'),tool==='ellipse'?'橢圓選取':'矩形選取',d.operation)
          break
        case 'brush':change(byIndex(s.w,d.stroke!.indices()),'筆刷選取',d.operation);break
        case 'lasso':change(polygon(s.w,d.path),'套索選取',d.operation);break
        case 'polygon':{
          const points=draft?.points??[]
          if (draft && (same(points.at(-1)!,p)||(points.length>2&&same(points[0],p)))) enter()
          else setDraft({points:[...points,p],operation:draft?.operation??d.operation})
          break
        }
        case 'smart':smart.pick(p,d.operation);break
        case 'wand':{
          try {
            change(connected(s,p,read,wand,wand==='depth'?depth:height),'魔術棒選取',d.operation)
          } catch(e) {notify((e as Error).message,true)}
          break
        }
        case 'move':if(!nudge(p.x-d.start.x,p.y-d.start.y)) notify('請先選取地格。')
      }
    },
    draw:(ctx,c,hover)=>{
      smart.draw(ctx,c)
      const d=drag.current
      if (tool==='polygon'&&draft) {
        const p=d?.end??hover
        drawOutline(ctx,c,p?[...draft.points,p]:draft.points,true)
      }
      if (tool==='brush') {
        ctx.fillStyle='#76ebd255'
        d?.stroke?.draw(ctx,c)
        ctx.fillStyle='#76ebd2'
        if(hover)drawTip(ctx,c,{...tip,enabled:true},hover)
      }
      if (!d)return
      if (tool==='move'&&mask) {
        const {x,y}=offset(d.end.x-d.start.x,d.end.y-d.start.y)
        ctx.strokeStyle='#71f6cc'
        ctx.lineWidth=2
        outline(ctx,mask,c,x,y)
      } else if (tool==='lasso') drawOutline(ctx,c,d.path,false)
      else if (tool==='rect'||tool==='ellipse') {
        const a=c.position(d.start),b=c.position(d.end)
        const w=Math.abs(b.x-a.x)+c.scale,h=Math.abs(b.y-a.y)+c.scale
        ctx.beginPath()
        if(tool==='rect')ctx.rect(Math.min(a.x,b.x)-c.scale/2,Math.min(a.y,b.y)-c.scale/2,w,h)
        else ctx.ellipse((a.x+b.x)/2,(a.y+b.y)/2,w/2,h/2,0,0,Math.PI*2)
        ctx.lineWidth=3
        ctx.strokeStyle='#0e1924d9'
        ctx.stroke()
        ctx.lineWidth=1.5
        ctx.strokeStyle='#87f8d7'
        ctx.setLineDash([5,3])
        ctx.stroke()
      }
    }
  }
  return {smart,tool,setTool,mode,setMode,wand,setWand,height,setHeight,depth,setDepth,shape,setShape,radius,setRadius,size,setSize,
    box,total,feathered,named,load,save,remove,layer,adjust,vertices:draft?.points.length??0,
    selectAll,clear,invert,escape,enter,nudge,interaction}
}
export type Selection=ReturnType<typeof useSelection>
