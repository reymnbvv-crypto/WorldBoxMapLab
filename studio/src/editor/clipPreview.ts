import { inkInfo } from './model'
import { bounds, place, removeSource, type Draw, type Fragment, type Projection, type Source, type Target, type Transform } from './clip'

const colors=inkInfo.map(it=>Number.parseInt(it.color.slice(1),16))
function surface(w:number,h:number) {
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  const ctx=canvas.getContext('2d')!
  const pixels=ctx.createImageData(w,h)
  const draw:Draw=(x,y,c,blocked)=>{
    const color=blocked?0xff4a53:c.ice?0xfcfdfd:colors[c.ink]
    const pos=((h-y-1)*w+x)*4
    pixels.data[pos]=color>>16
    pixels.data[pos+1]=(color>>8)&255
    pixels.data[pos+2]=color&255
    pixels.data[pos+3]=255
  }
  const finish=()=>{ctx.putImageData(pixels,0,0);return canvas}
  return {draw,finish}
}
export function previewCut(target:Target,c:Fragment,source:Source,fill:number) {
  const {draw,finish}=surface(c.w,c.h)
  const {removed,blocked,underlying}=removeSource(target,c,source,fill,draw)
  return {image:finish(),x:c.x,y:c.y,removed,blocked,underlying}
}
export function previewPaste(target:Target,c:Fragment,t:Transform,geometry:Projection) {
  const {draw,finish}=surface(geometry.w,geometry.h)
  const {changes}=place(target,c,t,geometry,draw)
  const {x,y,w,h}=bounds(c,t)
  return {image:finish(),x,y,w,h,...changes}
}

interface Overlay {image:HTMLCanvasElement,x:number,y:number}
export function render(ctx:CanvasRenderingContext2D,left:number,top:number,scale:number,height:number,
                       view:Overlay,opacity:number,outline:boolean) {
  const {image}=view
  const x=left+view.x*scale,y=top+(height-view.y-image.height)*scale
  const w=image.width*scale,h=image.height*scale
  ctx.save()
  ctx.globalAlpha=opacity/100
  ctx.imageSmoothingEnabled=false
  ctx.drawImage(image,0,0,image.width,image.height,x,y,w,h)
  if(outline) {
    ctx.globalAlpha=1
    ctx.lineWidth=1.5
    ctx.strokeStyle='#122323'
    ctx.strokeRect(x,y,w,h)
    ctx.strokeStyle='#60ebd1'
    ctx.setLineDash([5,4])
    ctx.strokeRect(x,y,w,h)
    ctx.fillStyle='#60ebd1'
    for(const a of [x,x+w])for(const b of [y,y+h])ctx.fillRect(a-2,b-2,4,4)
  }
  ctx.restore()
}
