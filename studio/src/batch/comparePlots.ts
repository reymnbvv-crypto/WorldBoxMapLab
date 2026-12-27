import { useEffect, useState } from 'react'
import { legend, shade } from '../geo/GeoViewport'
import { defaults, views, type Metrics, type Request, type Result } from '../geo/types'
import { frame, layers, raster, type DrawRequest, type Layer, type Plot } from './compare'
import type { Surface } from './surface'

const derived=['height','slope','rain','heat','moisture','flow','routes'] as const
type Measure=typeof derived[number]
export type View=Layer|Measure
export const options:[string,string][]=[...Object.entries(layers),...derived.map((k):[string,string]=>[k,views[k]])]
const hints:Record<Layer,string>={
  terrain:'遊戲地格代表色',relief:'地勢示意，手繪缺值依地格推估',ocean:'水深由淺至深，按海水地格分級',
  biomes:'同群系的高土與低土同色',plants:'亮綠為植被，白色為凍結山地',
}
export const hint=(view:View)=>isLayer(view)?hints[view]:legend[view]
const isLayer=(v:View):v is Layer=>Object.hasOwn(layers,v)

type Frame=ReturnType<typeof frame>
export type Draw={image:ImageBitmap|HTMLCanvasElement,area:{x:number,y:number,w:number,h:number},
  describe?:(x:number,y:number)=>string,diff?:Plot['diff']}

function geographic(m:Metrics,view:Measure):Draw {
  const a=m.area,canvas=document.createElement('canvas')
  canvas.width=a.w;canvas.height=a.h
  const ctx=canvas.getContext('2d')!,img=ctx.createImageData(a.w,a.h),data=img.data
  for(let y=a.h-1,k=0;y>=0;y--)for(let i=y*a.w;i<(y+1)*a.w;i++){
    const c=shade(m,i,view)
    data[k++]=c>>16;data[k++]=c>>8&255;data[k++]=c&255;data[k++]=255
  }
  ctx.putImageData(img,0,0)
  // 每案只留當前圖層的讀值。切換或離開時釋放其餘分析資料。
  const values=view==='height'?m.z:m[view]
  const estimate=view==='height'?m.estimated:undefined
  return {image:canvas,area:a,describe:(x,y)=>{
    const u=x-a.x,v=y-a.y,i=v*a.w+u
    if(u<0||v<0||u>=a.w||v>=a.h)return '分區外'
    if(view==='routes')return ['障礙','可通行','航道','港口'][values[i]]
    const value=view==='flow'||view==='rain'?values[i].toFixed(2):values[i]
    return (estimate?.[i]?'推估':'')+views[view]+' '+value+(['heat','moisture'].includes(view)?'%':'')
  }}
}

export type Plan={maps:Surface[],view:View,frame:Frame,field:number}
type Load={plan:Plan,draws:Draw[],error?:string}
export function usePlots(plan:Plan){
  const [state,set]=useState<Load>()
  useEffect(()=>{
    const {view,maps,field}=plan
    const list=field?[maps[1]]:maps
    const draws:Draw[]=[]
    let task:Worker|undefined
    function fail(error:string){
      task?.terminate()
      set({plan,draws:[],error})
    }
    // 輪流讀取各案，避免四張全尺寸流場、保護遮罩與統計同時駐留。
    function next(){
      set({plan,draws:draws.slice()})
      const s=list[draws.length]
      if(!s){task?.terminate();return}
      try {
        if(isLayer(view)){
          const worker=task??=new Worker(new URL('./compare.worker.ts',import.meta.url),{type:'module'})
          worker.onmessage=({data:d}:{data:Plot&{error?:string}})=>{
            if(d.error){fail(d.error);return}
            draws.push({...d,area:{x:0,y:0,w:s.sheet.w,h:s.sheet.h}})
            next()
          }
          const request:DrawRequest={s:raster(s),layer:view,field,offsets:plan.frame.offsets,
            reference:field?raster(maps[0]):undefined}
          worker.postMessage(request)
        }else{
          const worker=task??=new Worker(new URL('../geo/geo.worker.ts',import.meta.url),{type:'module'})
          worker.onmessage=({data}:{data:{result?:Result,error?:string}})=>{
            if(data.error){fail(data.error);return}
            if(!data.result?.metrics)return
            draws.push(geographic(data.result.metrics,view))
            next()
          }
          const request:Request={...raster(s),settings:s.settings,page:'inspect',plants:s.base.data.plantCount??0,
            options:defaults(s.sheet,s.settings.seed)}
          worker.postMessage(request)
        }
        task.onerror=e=>fail(e.message||'無法讀取比較圖層，請切回遊戲地格。')
      }catch(e){fail((e as Error).message)}
    }
    next()
    return ()=>{
      task?.terminate()
      for(const d of draws)if('close' in d.image)d.image.close()
      else d.image.width=0
    }
  },[plan])
  return state?.plan===plan?state:{plan,draws:[]}
}
