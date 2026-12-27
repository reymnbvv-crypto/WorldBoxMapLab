import { useEffect, useMemo, useRef, useState } from 'react'
import { getMask } from '../editor/area'
import { isSea } from '../editor/catalog'
import { visit } from '../editor/constraints'
import { composite, inkInfo, reader, type Sheet, type Tiles } from '../editor/model'
import type { Selection } from '../editor/useSelection'
import { codec } from '../saves/codec'
import type { Interaction } from '../viewport/brush'
import type { Point } from '../viewport/camera'
import { Viewport, type BrushInput } from '../viewport/Viewport'
import type { Box } from './MergeControls'
import type { MergePlan, Review } from './mergeSpec'
import type { Surface } from './surface'
import css from './Merge.module.css'

const noop=()=>{}
function stamp(s:Sheet,v:Surface['base'],image:HTMLCanvasElement,box:Box,mode:string) {
  const {x0,y0,x1,y1}=box,w=x1-x0+1,h=y1-y0+1
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  const ctx=canvas.getContext('2d')!
  ctx.drawImage(image,x0,s.h-1-y1,w,h,0,0,w,h)
  const region=ctx.getImageData(0,0,w,h),read=reader(s,v)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y+y0)*s.w+x+x0
    let value=getMask(s.selection!,i,s.w)
    if(value&&mode!=='all'){
      const c=read(i)
      if((mode==='water')!==!!(isSea(c.ink)||c.wet))value=0
    }
    region.data[((h-1-y)*w+x)*4+3]=value
  }
  ctx.putImageData(region,0,0)
  return canvas
}

function changes(source:HTMLCanvasElement,r:Review) {
  const {width:w,height:h}=source
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  const ctx=canvas.getContext('2d')!
  ctx.drawImage(source,0,0)
  ctx.fillStyle='#080f1bc0'
  ctx.fillRect(0,0,w,h)
  const a=ctx.getImageData(0,0,w,h)
  const color=(m:Tiles,key:(i:number)=>number)=>visit(m,w,i=>{
    const j=((h-1-Math.floor(i/w))*w+i%w)*4,v=key(i)
    a.data[j]=v>>16
    a.data[j+1]=v>>8&255
    a.data[j+2]=v&255
  })
  color(r.changed,i=>getMask(r.mask,i,w)?0x45e6ae:0xfab944)
  color(r.blocked,()=>0xfc5b77)
  ctx.putImageData(a,0,0)
  return canvas
}

const idle:BrushInput={tool:'paint',size:1,shape:'square',color:'#64edc0',enabled:false,penOnly:false,
  onSize:noop,onBlocked:noop,onSample:noop,onStroke:noop}
interface Props {
  target:Surface
  donor:Surface
  source:Sheet
  q:Selection
  plan:MergePlan
  change:(delta:Partial<MergePlan>)=>void
  choosing:boolean
  pan:boolean
  result?:Review
}
export function MergeMap({target,donor,source:s,q,plan:p,change,choosing,pan,result:r}:Props){
  const [info,inspect]=useState('')
  const [layer,set]=useState('terrain')
  const drag=useRef<Point|null>(null)
  useEffect(()=>{if(!r)set('terrain')},[r])
  const t=p.transform,show=!!r&&layer==='diff'
  // 同一來源不因選區更新重新合成，也不修改原本的工程。
  const image=useMemo(()=>codec.palette.render(composite(donor.sheet,donor.base.data)),[donor])
  const under=useMemo(()=>codec.palette.render(composite(target.sheet,target.base.data)),[target])
  const sheet=useMemo(()=>r?{...target.sheet,layers:[r.layer,...target.sheet.layers]}:target.sheet,[target,r])
  const before=useMemo(()=>reader(target.sheet,target.base),[target])
  const read=useMemo(()=>choosing?reader(donor.sheet,donor.base):reader(sheet,target.base),[donor,choosing,sheet,target])
  const final=useMemo(()=>r?codec.palette.render(composite(sheet,target.base.data)):under,[r,sheet,target,under])
  const visible=useMemo(()=>choosing?image:show?changes(final,r):final,[choosing,image,final,r,show])
  const sample=useMemo(()=>{
    if(choosing||r||!q.box)return
    if(t.mode==='all'&&q.total===s.w*s.h&&!q.feathered)return image
    return stamp(s,donor.base,image,q.box,t.mode)
  },[choosing,r,s,q.box,q.total,q.feathered,donor,image,t.mode])
  const setLocation=(a:Point,b:Point)=>change({transform:{...t,x:t.x+b.x-a.x,y:t.y+b.y-a.y}})
  const action:Interaction={
    key:'merge-transform',cursor:'move',
    start:a=>{drag.current=a},
    move:b=>{if(drag.current)setLocation(drag.current,b)},
    end:b=>{if(drag.current)setLocation(drag.current,b);drag.current=null},
    cancel:()=>{if(drag.current)change({transform:t});drag.current=null},
    draw:(ctx,c)=>{
      if(!sample)return
      const {width:w,height:h}=sample,f=t.scale/100,r=t.angle*Math.PI/180
      const a=Math.abs(Math.cos(r)),b=Math.abs(Math.sin(r))
      // 與 5B 的反向取樣共用整格外接框，奇偶尺寸切換時不偏移半格。
      const W=Math.max(1,Math.round((a*w+b*h)*f)),H=Math.max(1,Math.round((a*h+b*w)*f))
      const x=t.x+Math.floor((w-W)/2)+W/2,y=t.y+Math.floor((h-H)/2)+H/2
      ctx.translate(c.left+x*c.scale,c.top+(c.height-y)*c.scale)
      ctx.rotate(r)
      ctx.scale((t.flipX?-1:1)*f*c.scale,(t.flipY?-1:1)*f*c.scale)
      ctx.imageSmoothingEnabled=false
      ctx.globalAlpha=.68
      ctx.drawImage(sample,-w/2,-h/2)
      ctx.globalAlpha=1
      ctx.strokeStyle='#c2ffe9'
      ctx.lineWidth=1.4/(c.scale*f)
      ctx.setLineDash([4/(c.scale*f),3/(c.scale*f)])
      ctx.strokeRect(-w/2,-h/2,w,h)
    },
  }
  const brush=choosing?{...idle,interaction:q.interaction,selection:s.selection}:r?idle:{...idle,interaction:action}
  const stage=choosing?s:target.sheet
  const layers=[{id:'terrain',label:'遊戲地格'}]
  if(r)layers.push({id:'diff',label:'變更與保護'})
  const dims=stage.w+' × '+stage.h
  return <div className={css.map}>
    <Viewport idPrefix="mg-" resetKey={choosing?1:2} source={visible} before={r&&!show?under:undefined} pan={!!r||pan} brush={brush}
      comparisonLabels={['底圖','組合']} layer={show?'diff':'terrain'} layers={layers} onLayer={set}
      legend="綠色為移植，橙色為外部連動，紅色為保護或不相容"
      describe={(x,y)=>inkInfo[read(y*stage.w+x).ink]?.label??''} beforeDescribe={(x,y)=>inkInfo[before(y*stage.w+x).ink]?.label??''}
      onInspect={(x,y,label)=>inspect(x===null?'':'('+x+', '+y+') '+label)}/>
    <div className={css.status}>
      <span>{info||(r?'拖曳地圖平移 · 滾輪縮放':(choosing?'左鍵選取':'左鍵移動來源')+' · 右鍵平移 · 滾輪縮放')}</span>
      <b>{dims} 格</b>
    </div>
  </div>
}
