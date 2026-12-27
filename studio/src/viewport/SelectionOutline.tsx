import { useLayoutEffect, useRef } from 'react'
import { getMask } from '../editor/area'
import type { Tiles } from '../editor/model'
import type { Camera } from './camera'
import { context } from './paint'
import css from './Viewport.module.css'

// 合併同一直線的邊，並只掃描視野相交的區塊。虛線在視窗邊緣不會產生假的外框。
export function outline(ctx: CanvasRenderingContext2D, mask: Tiles, c: Camera, dx=0, dy=0) {
  const {width:w,height:h,scale:s}=c
  const left=c.left+dx*s, bottom=c.top+(h-dy)*s
  const cols=w/64
  const at=(x:number,y:number)=>x>=0&&x<w&&y>=0&&y<h&&getMask(mask,y*w+x,w)
  ctx.beginPath()
  let edges=0
  for (const key in mask) {
    const x0=(+key%cols)*64, y0=Math.floor(+key/cols)*64
    if (left+x0*s>c.viewportWidth+2 || left+(x0+64)*s< -2 ||
      bottom-y0*s< -2 || bottom-(y0+64)*s>c.viewportHeight+2) continue
    const page=mask[key]
    for (let j=0;j<4096;j++) {
      if (!page[j]) continue
      const x=x0+(j&63), y=y0+(j>>6)
      for (const d of [-1,1]) {
        if (!at(x,y+d) && (x===x0 || !page[j-1] || at(x-1,y+d))) {
          let a=x+1
          while (a<x0+64 && page[j+a-x] && !at(a,y+d)) a++
          const py=bottom-(y+Number(d>0))*s
          ctx.moveTo(left+x*s,py)
          ctx.lineTo(left+a*s,py)
          edges++
        }
        if (!at(x+d,y) && (y===y0 || !page[j-64] || at(x+d,y-1))) {
          let b=y+1
          while (b<y0+64 && page[j+(b-y)*64] && !at(x+d,b)) b++
          const px=left+(x+Number(d>0))*s
          ctx.moveTo(px,bottom-y*s)
          ctx.lineTo(px,bottom-b*s)
          edges++
        }
      }
      if (edges>=8192) {ctx.stroke();ctx.beginPath();edges=0}
    }
  }
  ctx.stroke()
}

// 選區只在相機或內容變化時描邊。用 source-atop 滑動黑白條紋，動畫不必重畫地格。
export function SelectionOutline({mask,camera}:{mask:Tiles,camera:Camera}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    if (!camera.scale) return
    const {viewportWidth:w,viewportHeight:h}=camera
    const ctx=context(canvas.current!,w,h)
    ctx.strokeStyle='#101419'
    ctx.lineWidth=1.75
    ctx.lineCap='square'
    outline(ctx,mask,camera)
    const stripes=document.createElement('canvas')
    stripes.width=stripes.height=10
    const pattern=stripes.getContext('2d')!
    pattern.fillStyle='#101419'
    pattern.fillRect(0,0,10,10)
    pattern.fillStyle='white'
    for(let y=0;y<10;y++) {
      pattern.fillRect(-y,y,5,1)
      pattern.fillRect(10-y,y,5,1)
    }
    ctx.fillStyle=ctx.createPattern(stripes,'repeat')!
    let shift=0
    function animate() {
      if(document.hidden) return
      ctx.save()
      ctx.globalCompositeOperation='source-atop'
      ctx.translate(shift,0)
      ctx.fillRect(-shift,0,w,h)
      ctx.restore()
      shift=(shift+1)%10
    }
    animate()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer=window.setInterval(animate,105)
    return ()=>window.clearInterval(timer)
  },[mask,camera])
  return <canvas id="selectionOutline" aria-hidden="true" className={css.brush} ref={canvas}/>
}
