import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ChevronsLeftRight } from 'lucide-react'
import { Camera, clamp, type Point } from '../viewport/camera'
import { context, gridStep } from '../viewport/paint'
import type { Frame } from './compare'
import type { Draw } from './comparePlots'
import css from './Compare.module.css'

export type Pose=Pick<Camera,'cx'|'cy'|'zoom'>
export type Mark=Point&{label:string}
interface Scene {
  frame:Frame
  index:number
  pose:Pose
  cursor:Point|null
  grid:boolean
  split:boolean
  draws:Draw[]
  marks:Mark[][]
  select?:(p:Point,index:number)=>void
  inspect:(cell:Point|null)=>void
  move:(p:Pose)=>void
  activate:()=>void
}
function paint(canvas:HTMLCanvasElement,c:Camera,s:Scene,divider:number) {
  const {scale,left,top,viewportWidth:w,viewportHeight:h}=c
  if(!scale)return
  const ctx=context(canvas,w,h)
  function paintOne(index:number){
    const d=s.draws[index]
    if(!d)return
    const offset=s.frame.offsets[d.diff?1:index],a=d.area
    if(d.diff?.onlyA){
      const before=s.frame.offsets[0],size=s.frame
      ctx.fillStyle='#625da9'
      ctx.fillRect(left+before.x*scale,top+(c.height-before.y-size.first.h)*scale,size.first.w*scale,size.first.h*scale)
    }
    ctx.drawImage(d.image,left+(offset.x+a.x)*scale,top+(c.height-offset.y-a.y-a.h)*scale,a.w*scale,a.h*scale)
    const i=d.diff?1:index
    for(const mark of s.marks[i]){
      const {x,y}=c.position({x:offset.x+mark.x,y:offset.y+mark.y})
      ctx.beginPath();ctx.arc(x,y,9,0,2*Math.PI)
      ctx.fillStyle='AB'.includes(mark.label)?'#ffce7e':'#84deff';ctx.fill()
      ctx.strokeStyle='#132231';ctx.lineWidth=1.5;ctx.stroke()
      ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.fillStyle='#132231'
      ctx.fillText(mark.label,x,y+4)
    }
  }
  if(s.split){
    const boundary=divider*w
    for(let i=0;i<2;i++){
      ctx.save();ctx.beginPath()
      ctx.rect(i?boundary:0,0,i?w-boundary:boundary,h)
      ctx.clip();paintOne(i);ctx.restore()
    }
  }else paintOne(s.index)
  if(s.grid){
    const step=gridStep(scale)*scale
    ctx.lineWidth=Math.min(.9,step/4)
    ctx.strokeStyle=step>=5?'#eaf6ff58':'#0b162942'
    ctx.beginPath()
    for(let x=left%step;x<w;x+=step){ctx.moveTo(x,0);ctx.lineTo(x,h)}
    for(let y=top%step;y<h;y+=step){ctx.moveTo(0,y);ctx.lineTo(w,y)}
    ctx.stroke()
  }
  if(s.cursor){
    const {x,y}=c.position(s.cursor),radius=Math.max(5,scale/2)
    ctx.beginPath()
    ctx.rect(x-radius,y-radius,2*radius,2*radius)
    ctx.moveTo(x-radius-8,y);ctx.lineTo(x-radius,y)
    ctx.moveTo(x+radius,y);ctx.lineTo(x+radius+8,y)
    ctx.moveTo(x,y-radius-8);ctx.lineTo(x,y-radius)
    ctx.moveTo(x,y+radius);ctx.lineTo(x,y+radius+8)
    ctx.strokeStyle='#061826';ctx.lineWidth=3;ctx.stroke()
    ctx.strokeStyle='white';ctx.lineWidth=1.4;ctx.stroke()
  }
}

function pointer(e:{clientX:number,clientY:number},canvas:HTMLCanvasElement):Point{
  const box=canvas.getBoundingClientRect()
  return {x:e.clientX-box.left,y:e.clientY-box.top}
}
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const middle=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
export function CompareCanvas(scene:Scene){
  const {frame,pose,index,split}=scene
  const map=useRef<HTMLCanvasElement>(null)
  const latest=useRef(scene)
  const [divider,slide]=useState(.5)
  const [camera]=useState(()=>new Camera(frame.w,frame.h))
  const drag=useRef(new Map<number,Point>())
  const tap=useRef<Point|null>(null)
  const [moving,show]=useState(false)
  const [size,resize]=useState({w:0,h:0})
  function update(p?:Point){
    const {cx,cy,zoom}=camera
    latest.current.move({cx,cy,zoom})
    latest.current.inspect(p?camera.cellAt(p):null)
  }
  useLayoutEffect(()=>{
    latest.current=scene
    Object.assign(camera,pose,{viewportWidth:size.w,viewportHeight:size.h})
    paint(map.current!,camera,scene,divider)
  })
  useLayoutEffect(()=>{
    const canvas=map.current!
    function fit(){
      const {width:w,height:h}=canvas.getBoundingClientRect()
      if(w&&h)resize({w,h})
    }
    function wheel(e:WheelEvent){
      if(!e.deltaY)return
      e.preventDefault()
      const p=pointer(e,canvas)
      camera.magnify(e.deltaY<0?1.2:1/1.2,p)
      update(p)
    }
    const observer=new ResizeObserver(fit)
    observer.observe(canvas);fit()
    window.addEventListener('resize',fit)
    canvas.addEventListener('wheel',wheel,{passive:false})
    return ()=>{
      observer.disconnect()
      window.removeEventListener('resize',fit)
      canvas.removeEventListener('wheel',wheel)
    }
  },[])
  function start(e:PointerEvent<HTMLCanvasElement>){
    if(e.button>2)return
    const canvas=e.currentTarget
    canvas.setPointerCapture(e.pointerId)
    canvas.focus({preventScroll:true})
    const p=pointer(e,canvas)
    drag.current.set(e.pointerId,p)
    tap.current=scene.select&&e.button===0&&drag.current.size===1?p:null
    scene.activate();scene.inspect(camera.cellAt(p));show(true)
  }
  function travel(e:PointerEvent<HTMLCanvasElement>){
    const previous=drag.current.get(e.pointerId)
    const p=pointer(e,e.currentTarget)
    if(!previous){scene.inspect(camera.cellAt(p));return}
    if(tap.current){
      if(distance(tap.current,p)<5)return
      tap.current=null
    }
    // 支援同時移動及縮放。使用相鄰事件的差值，拖到邊界後仍可立即反向平移。
    const other=[...drag.current.values()].find(v=>v!==previous)
    drag.current.set(e.pointerId,p)
    const a=other?middle(previous,other):previous,b=other?middle(p,other):p
    camera.pan(b.x-a.x,b.y-a.y)
    if(other&&distance(other,previous)>2&&distance(other,p)>2)
      camera.magnify(distance(other,p)/distance(other,previous),b)
    update(b)
  }
  function stop(e:PointerEvent<HTMLCanvasElement>){
    if(tap.current&&e.type==='pointerup'&&scene.select){
      const cell=camera.cellAt(tap.current)
      const target=split?Number(tap.current.x>divider*size.w):scene.draws[0]?.diff?1:index
      if(cell)scene.select(cell,target)
    }
    tap.current=null
    drag.current.delete(e.pointerId)
    if(!drag.current.size)show(false)
  }
  function slideTo(e:PointerEvent) {
    if(size.w)slide(clamp(pointer(e,map.current!).x/size.w,.01,.99))
  }
  return <div className={css.stage}>
    <canvas id={'compare-map-'+index} ref={map} tabIndex={0} data-zoom={pose.zoom}
      data-center={pose.cx+','+pose.cy} data-ready={!!scene.draws[index]}
      aria-label="比較地圖，拖曳平移、滾輪縮放、方向鍵移動、0 還原視角"
      style={{cursor:moving?'grabbing':scene.select?'crosshair':'grab'}}
      onContextMenu={e=>e.preventDefault()} onFocus={scene.activate}
      onPointerDown={start} onPointerMove={travel} onPointerUp={stop}
      onPointerCancel={stop} onLostPointerCapture={stop}
      onPointerLeave={()=>{if(!drag.current.size)scene.inspect(null)}}
      onKeyDown={e=>{
        if(e.key==='ArrowLeft')camera.pan(32,0)
        else if(e.key==='ArrowRight')camera.pan(-32,0)
        else if(e.key==='ArrowUp')camera.pan(0,32)
        else if(e.key==='ArrowDown')camera.pan(0,-32)
        else if(e.key==='+'||e.key==='=')camera.magnify(1.4)
        else if(e.key==='-')camera.magnify(1/1.4)
        else if(e.key==='0')camera.fit()
        else return
        e.preventDefault();update()
      }}/>
    {split&&<div className={css.handle} role="slider" tabIndex={0} id="compare-divider"
      aria-label="左右比對分隔線" aria-valuemin={1} aria-valuemax={99} aria-valuenow={Math.round(divider*100)}
      style={{left:(100*divider)+'%'}}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);slideTo(e)}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))slideTo(e)}}
      onKeyDown={e=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
          e.preventDefault();slide(clamp(divider+(e.key==='ArrowRight'?.02:-.02),.01,.99))
        }
      }}>
      <span><ChevronsLeftRight/></span>
    </div>}
  </div>
}
