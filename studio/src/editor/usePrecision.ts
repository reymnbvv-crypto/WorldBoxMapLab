import { useRef } from 'react'
import type { BrushInput, Stroke } from '../viewport/brush'
import { type Camera } from '../viewport/camera'
import { useStudio } from '../store'
import { type Brush, type Sheet, count } from './model'
import { inkInfo } from './catalog'
import { precisionModes, type Precision } from './brushTypes'
import { isRamp, precisionPaint, sampling, simpleColor, type PaintSource } from './precision'
import { visit } from './constraints'

interface Params extends Omit<PaintSource,'sheet'> {
  sheet:Sheet|null
  commit:(s:Sheet,label:string)=>boolean
  notify:(msg:string,error?:boolean)=>void
  warnings:boolean
  setBrush:(d:Partial<Brush>)=>void
  unlocked:boolean
}

const colors=inkInfo.map(info=>parseInt(info.color.slice(1),16))
export function usePrecision(o:Params) {
  const {sheet,brush,ignore,read,plantCount,setBrush,notify,unlocked}=o
  const p=brush.precision,source=sheet?{sheet,brush,read,ignore,plantCount}:null
  const input:Partial<BrushInput>={}
  const surface=useRef<HTMLCanvasElement|null>(null)
  const update=(delta:Partial<Precision>)=>setBrush({tool:'paint',precision:{...p,...delta}})

  function sample(i:number) {
    const z=read(i).z
    if(z==null)return notify('此格無高程資料，請取樣其他地格。')
    update({height:z,heightAction:'flatten'})
    notify('已取樣高程 '+z+'，可繼續平坦化。')
  }

  // 只在這一筆的外框繪製，直接使用離散地格顏色。植被以綠色標出操作位置。
  function preview(ctx:CanvasRenderingContext2D,c:Camera,stroke:Stroke) {
    if(!source)return
    const indices=stroke.indices()
    if(!indices.length)return
    let x0=c.width,x1=0
    const y0=Math.floor(indices[0]/c.width),y1=Math.floor(indices[indices.length-1]/c.width)
    for(const i of indices){x0=Math.min(x0,i%c.width);x1=Math.max(x1,i%c.width)}
    const canvas=surface.current??(surface.current=document.createElement('canvas'))
    const w=x1-x0+1,h=y1-y0+1
    if(canvas.width!==w)canvas.width=w
    if(canvas.height!==h)canvas.height=h
    const painter=canvas.getContext('2d')!,image=painter.createImageData(w,h)
    precisionPaint(source,indices,stroke,(i,cell)=>{
      const rgb=p.mode==='vegetation'&&cell.plant?0x43e78d:cell.ice?0xfcfdfd:colors[cell.ink]
      const j=4*((y1-Math.floor(i/c.width))*w+i%c.width-x0)
      image.data[j]=rgb>>16
      image.data[j+1]=rgb>>8&255
      image.data[j+2]=rgb&255
      image.data[j+3]=255
    })
    painter.putImageData(image,0,0)
    ctx.drawImage(canvas,c.left+x0*c.scale,c.top+(c.height-1-y1)*c.scale,w*c.scale,h*c.scale)
    ctx.fillStyle='transparent'
  }

  function stroke(indices:Uint32Array,line?:Stroke,fill=false) {
    if(!source||!unlocked||!indices.length||useStudio.getState().layer==='editorBase')return
    const current=useStudio.getState().sheet
    if(current&&current!==source.sheet)return
    if(isRamp(p)&&(!line?.origin||!line.end||line.origin.x===line.end.x&&line.origin.y===line.end.y))
      return notify('請從起點拖曳到另一格，設定漸變方向。')
    const r=precisionPaint(source,indices,line)
    const notes:string[]=[]
    if(r.blocked)notes.push('略過 '+r.blocked+' 個受保護地格')
    if(r.capped)notes.push('植被上限 180,000 株，已略過 '+r.capped+' 格')
    if(r.incompatible)notes.push('地形不適用 '+r.incompatible+' 格')
    if(o.warnings&&r.unusual)notes.push('有 '+r.unusual+' 格跨越海陸或氣候界線，已保留你的設定')
    if(r.sheet===sheet) {
      if(notes.length)return notify(notes.join('。')+'。')
      if(r.outside===indices.length)return notify('筆畫在選區外。按 Ctrl+D 可解除選取。')
      return notify('沒有變動，請檢查筆刷條件或目前地格。')
    }
    const label=(fill?'填充':'繪製')+(p.mode==='tile'?inkInfo[brush.ink].label:precisionModes[p.mode])
    if(!o.commit(r.sheet,label))return
    if(notes.length||fill)notify([label+' '+r.written.toLocaleString()+' 格',...notes].join('。')+'。')
  }
  function fill() {
    if(!sheet?.selection||!unlocked||isRamp(p)||sampling(p))return
    // 依世界座標排序，避免不同選區建構順序影響植被間距。
    const indices=new Uint32Array(count(sheet.selection))
    let n=0
    visit(sheet.selection,sheet.w,i=>{indices[n++]=i})
    stroke(indices.sort(),undefined,true)
  }
  if(brush.tool==='paint'){
    input.onStroke=stroke
    if(sampling(p)) {
      input.tool='sample'
      input.onSample=sample
    }else if(!simpleColor(p)) {
      input.paintPreview=preview
      // 原有單色筆刷的保護判定只比較一個筆色，複合筆畫應按每格操作結果比較。
      input.conflict=undefined
    }
  }
  return {input,p,brush,update,fill,unlocked,selected:sheet?.selection?count(sheet.selection):0}
}
export type PrecisionTools=ReturnType<typeof usePrecision>
