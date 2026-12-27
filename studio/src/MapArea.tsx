import { useCallback, useMemo, useState, type ComponentProps } from 'react'
import { LocateFixed } from 'lucide-react'
import { engine, percent, selectedOf, type World } from './engine'
import { layersFor, describe, drawOverlay } from './map'
import { useStudio } from './store'
import { Viewport } from './viewport/Viewport'
import type { ToolMap } from './toolMap'
import type { BiomeZone } from './settings/types'
import type { ImportPanel } from './sources'
import css from './Shell.module.css'

export type ImagePreview = Parameters<ComponentProps<typeof ImportPanel>['onPreview']>[0]
export type Point = {x:number,y:number}
interface MapProps {
  world:World
  image:ImagePreview
  tools?:ToolMap|null
  pan:boolean
  focusCell?:Point
  zones:BiomeZone[]
  onPlace?:(x:number,y:number)=>void
}
export function MapArea({world,image,pan,focusCell,zones,onPlace,tools}:MapProps) {
  const {preview,seaChange,layer:active,resetKey,dirty}=useStudio()
  const displayed=preview??world
  const v=selectedOf(displayed)
  const layers=image ? [{id:'image',label:image.label}] : layersFor(displayed)
  if (tools?.layers) for (const item of tools.layers) if (!layers.some(l=>l.id===item.id)) layers.push(item)
  if (!image&&(preview||seaChange)) layers.push({id:'seaDiff',label:'水深差異'})
  const layer=layers.find(l=>l.id===active) ?? layers[0]
  const key=layer.id
  const difference=key==='seaDiff'
  const source=useMemo(()=>{
    if (image) return image.source
    const alternate=tools?.render?.(key)
    if (alternate) return alternate
    if (key!=='seaDiff') return engine.view.render(displayed.result,v,key)
    if (!preview&&seaChange) return engine.view.render(displayed.result,v,'changes',seaChange)
    const original=selectedOf(world)
    const mask=v.land.map((land,i)=>Number(!land && original.types[i]!==v.types[i]))
    return engine.view.render(displayed.result,v,'changes',mask)
  },[image,displayed,v,key,world,tools,preview,seaChange])
  const before=useMemo(()=>image?.before ?? (preview&&key!=='seaDiff'?engine.view.render(world.result,selectedOf(world),key):undefined),
    [preview,world,key,image])
  const overlay=useCallback((ctx:CanvasRenderingContext2D,x:number,y:number,s:number)=>{
    if (!image && !(key==='routes' && v.survey)) drawOverlay(ctx,displayed,v,key,zones,x,y,s)
    tools?.overlay?.(ctx,x,y,s)
  },[displayed,image,v,key,zones,tools])
  const [cell,inspect]=useState<{x:number|null,y:number|null,detail:string}>({x:null,y:null,detail:''})
  return <>
    <Viewport source={source} before={before} layer={key} layers={layers} resetKey={resetKey}
      comparisonLabels={image ? ['原始圖片',image.label] : ['套用前','調整預覽']}
      describe={image ? image.describe ?? (()=>image.label) : (x,y)=>difference ?
        preview ? describe(world,'ocean',x,y)+' → '+describe(displayed,'ocean',x,y)
          : describe(world,'ocean',x,y)+(seaChange?.[y*v.data.w+x]?' · 水深級別改變':' · 級別未改變')
        : tools?.describe?.(key,y*v.data.w+x) ?? describe(displayed,key,x,y)}
      beforeDescribe={image ? ()=> '原始圖片' : preview ? (x,y)=>describe(world,key,x,y) : undefined}
      pan={pan} onInspect={(x,y,detail)=>inspect({x,y,detail})} focusCell={focusCell}
      overlay={overlay} onLayer={layer=>{useStudio.setState({layer});tools?.onLayer?.(layer)}}
      onPlace={image?.onPlace??tools?.onPlace??onPlace}
      legend={difference ? '金色為改變水深級別的海格' : image?.label ?? tools?.legend?.(key) ?? engine.view.legends[key]}/>
    <footer className={css.status}>
      <span className={css.coords}><LocateFixed size={15}/> X <b id="coordX">{cell.x??'—'}</b> Y <b id="coordY">{cell.y??'—'}</b></span>
      <span id="tileInfo" className={css.tile}>{cell.detail||'移至地圖查看地格'}</span>
      <span className={css.stats}>
        <span>{source.width} × {source.height} 格</span>
        {!image&&<><span>成圖陸地率 {percent(v.ratio)}</span><span>主要大陸 {v.t.counts[1]} 塊</span></>}
      </span>
      <span className={css.version} data-warning={!!(dirty||preview)}>
        {dirty?'設定未套用':preview?'水深預覽':layer.label} <small>v{__STUDIO_VERSION__}</small>
      </span>
    </footer>
  </>
}
