import { useMemo, useRef, useLayoutEffect, useState } from 'react'
import { Dialog } from '../Dialogs'
import { useStudio } from '../store'
import { codec, measure } from '../saves/codec'
import type { GameMap } from '../engine'
import { limits } from './area'
import { bounds } from './selection'
import { visit } from './constraints'
import { contains, count, inkInfo, type Rect, type Sheet } from './model'
import { crop, cropFrame } from './crop'
import css from './Editor.module.css'

export function CropDialog({sheet:s,image,ignore,close}:{
  sheet:Sheet,image:GameMap,ignore:boolean,close:(changed?:boolean)=>void
}) {
  const [rect,resize]=useState<Rect>(()=>{
    if(!s.selection||!count(s.selection))return {x:0,y:0,w:s.w,h:s.h}
    const b=bounds(s.selection,s.w)
    return {x:b.x0,y:b.y0,w:b.x1-b.x0+1,h:b.y1-b.y0+1}
  })
  const [ink,fill]=useState(0)
  const {x,y,w,h}=rect
  const valid=[x,y,w,h].every(Number.isInteger)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=s.w&&y+h<=s.h
  const frame=cropFrame(s,rect)
  const area=ink?rect:frame
  const same=area.w===s.w&&area.h===s.h
  const preview=useRef<HTMLCanvasElement>(null)
  const map=useMemo(()=>codec.palette.render(measure(image)),[image])
  const blocked=useMemo(()=>{
    if(!valid)return 0
    let n=0
    visit(limits(s),s.w,i=>{if(!contains(area,i%s.w,Math.floor(i/s.w)))n++})
    return n
  },[s,area.x,area.y,area.w,area.h,valid])
  useLayoutEffect(()=>{
    const canvas=preview.current!,ctx=canvas.getContext('2d')!
    ctx.clearRect(0,0,canvas.width,canvas.height)
    if(!valid)return
    const k=Math.min(canvas.width/frame.w,canvas.height/frame.h)
    const dx=(canvas.width-frame.w*k)/2,dy=(canvas.height-frame.h*k)/2
    ctx.imageSmoothingEnabled=false
    if(ink) {
      ctx.fillStyle=inkInfo[ink].color
      ctx.fillRect(dx,dy,k*frame.w,k*frame.h)
    }
    ctx.drawImage(map,area.x,s.h-area.y-area.h,area.w,area.h,dx+k*(area.x-frame.x),
      dy+k*(frame.y+frame.h-area.y-area.h),area.w*k,area.h*k)
    ctx.strokeStyle='#fff'
    ctx.lineWidth=2
    ctx.setLineDash([6,5])
    ctx.strokeRect(dx+k*(x-frame.x),dy+k*(frame.y+frame.h-y-h),w*k,h*k)
  },[rect,ink,valid,map])
  function apply() {
    if(!valid||same||(!ignore&&blocked))return
    const next=crop(s,rect,ink)
    if(useStudio.getState().edit(next,'裁切世界'))close(true)
  }
  return <Dialog title="裁切世界" close={()=>close()}>
    <form className={css.form} onSubmit={ev=>{ev.preventDefault();apply()}}>
      <p>以選區外框為初始範圍，座標從左下角 0 開始。可直接調整位置及尺寸。</p>
      <div className={css.fields}>{([['x','起點 X'],['y','起點 Y'],['w','寬度'],['h','高度']] as const).map(([f,label])=>
        <label key={f}>{label}（格）<input id={'crop-'+f} type="number" min={f==='x'||f==='y'?0:1} required
          value={Number.isFinite(rect[f])?rect[f]:''} onChange={ev=>resize({...rect,[f]:ev.target.valueAsNumber})}/></label>)}</div>
      <label>區塊補齊方式<select id="cropFill" value={ink} onChange={ev=>fill(+ev.target.value)}>
        <option value="0">保留外框周圍的原地形</option>
        {[1,2,3,4,5,6,7,8,9].map(i=><option key={i} value={i}>填入{inkInfo[i].label}</option>)}
      </select></label>
      <canvas id="cropPreview" width={800} height={364} ref={preview} style={{width:'100%',background:'#12171c',borderRadius:6}}/>
      {valid?<div className={css.summary}>輸出 {frame.w/64} × {frame.h/64} 區塊<strong>{frame.w} × {frame.h} 格</strong></div>:
        <p role="alert">請輸入原世界範圍內的整數座標和正寬高。</p>}
      {valid&&same?<p>補齊後仍為原圖，可縮小範圍或改用指定填色。</p>:
        <p>虛線為指定外框。裁切會移除保留範圍外所有圖層與命名區域的內容，包含鎖定圖層。可一次復原。</p>}
      {blocked>0&&<p role="alert">將移除 {blocked.toLocaleString()} 個受保護地格。{ignore?'已忽略手動保護。':'請先調整範圍或保護設定。'}</p>}
      <button id="applyCrop" className="primary" disabled={!valid||same||(!ignore&&!!blocked)}>套用裁切</button>
    </form>
  </Dialog>
}
