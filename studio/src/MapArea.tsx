import { GeoViewport } from './geo/GeoViewport'
import { getMask } from './editor/area'
import { visit } from './editor/constraints'
import { inks } from './editor/catalog'
import { useCallback, useMemo, useState, type ComponentProps } from 'react'
import { LocateFixed } from 'lucide-react'
import { engine, percent, selectedOf, type World } from './engine'
import { layersFor, describe, drawOverlay } from './map'
import { useStudio } from './store'
import type { Editor } from './editor/useEditor'
import { QuickBrush } from './editor/QuickBrush'
import { composite } from './editor/model'
import { codec, measure } from './saves/codec'
import { Viewport } from './viewport/Viewport'
import type { ToolMap } from './toolMap'
import type { BiomeZone } from './settings/types'
import type { ImportPanel } from './sources'
import css from './Shell.module.css'

export type ImagePreview = Parameters<ComponentProps<typeof ImportPanel>['onPreview']>[0]
export type Point = {x:number,y:number}
interface MapProps {
  editor:Editor
  showFinal:boolean
  detached:boolean
  world:World
  image:ImagePreview
  tools?:ToolMap|null
  pan:boolean
  focusCell?:Point
  zones:BiomeZone[]
  onPlace?:(x:number,y:number)=>void
}
export function MapArea(props:MapProps) {
  if(props.editor.geo.active)return <GeoViewport editor={props.editor}/>
  return <StandardMap {...props}/>
}
function StandardMap({world,image,pan,focusCell,zones,onPlace,tools,editor,showFinal,detached}:MapProps) {
  const {preview,trial,seaChange,layer:active,resetKey,savedView,dirty}=useStudio()
  const displayed=trial?.world??preview??world
  const v=selectedOf(displayed)
  const editing=editor.active
  const nature=editor.nature
  const base=editing&&!nature.active&&active==='editorBase'
  const fade=editing&&!nature.active&&active==='editorFade'
  const comparison=!!trial&&(active==='worldDiff'||active==='worldLocks')
  const final=trial?active==='terrain'||comparison:!image&&!preview&&(editing||(!!editor.composed&&showFinal&&(active==='terrain'||detached)))
  const projectMap=useMemo(()=>{
    if(!final) return null
    if(trial){
      const data=trial.plan.target==='layer'?selectedOf(world).data:v.data
      return trial.sheet?composite(trial.sheet,data):measure(data)
    }
    if(nature.map)return nature.map
    if(base&&editor.sheet) return composite(editor.sheet,v.data,true)
    return editor.composed??measure(v.data)
  },[editor.composed,editor.sheet,v,final,base,nature.map,trial,world])
  const layers=nature.active||detached&&!trial?[{id:'terrain',label:'遊戲地格'}]:editing?[{id:'terrain',label:'遊戲地格'},{id:'editorBase',label:'未手繪的底圖'},{id:'editorFade',label:'圖層透視'}]:image ? [{id:'image',label:image.label}] : layersFor(displayed)
  if(trial)layers.push({id:'worldDiff',label:'生成差異'},{id:'worldLocks',label:'保護與手繪衝突'})
  if (tools?.layers) for (const item of tools.layers) if (!layers.some(l=>l.id===item.id)) layers.push(item)
  if (!image&&!editing&&(preview||seaChange)) layers.push({id:'seaDiff',label:'水深差異'})
  const layer=layers.find(l=>l.id===active) ?? layers[0]
  const key=layer.id
  const difference=key==='seaDiff'
  const rendered=useMemo(()=>{
    if(projectMap){
      const canvas=codec.palette.render(projectMap)
      if(trial&&comparison){
        const ctx=canvas.getContext('2d')!,{w,h}=projectMap
        ctx.fillStyle='#0c1424a3';ctx.fillRect(0,0,w,h)
        const mark=(i:number)=>ctx.fillRect(i%w,h-1-Math.floor(i/w),1,1)
        if(key==='worldDiff'){
          ctx.fillStyle='#e96bb9d8'
          visit(trial.changedMask,w,mark)
        }else{
          ctx.fillStyle='#49aaff'
          visit(trial.blockedMask,w,mark)
          ctx.fillStyle='#ff784f'
          visit(trial.conflictMask,w,mark)
        }
      }
      return canvas
    }
    if (image) return image.source
    const alternate=tools?.render?.(key)
    if (alternate) return alternate
    if (key!=='seaDiff') return engine.view.render(displayed.result,v,key)
    if (!preview&&seaChange) return engine.view.render(displayed.result,v,'changes',seaChange)
    const original=selectedOf(world)
    const mask=v.land.map((land,i)=>Number(!land && original.types[i]!==v.types[i]))
    return engine.view.render(displayed.result,v,'changes',mask)
  },[image,displayed,v,key,world,tools,preview,seaChange,projectMap,trial,comparison])
  // 只在預覽混合畫面。上層的實際地格、取樣及輸出永遠使用離散的完整碼。
  const underneath=useMemo(()=>{
    const sheet=editor.sheet
    if (!fade||!sheet) return
    const layers=sheet.layers.map(l=>l.id===sheet.active?{...l,visible:false}:l)
    return codec.palette.render(composite({...sheet,layers},v.data))
  },[fade,editor.sheet,v])
  const source=useMemo(()=>{
    if(!underneath) return rendered
    const blended=document.createElement('canvas')
    blended.width=rendered.width
    blended.height=rendered.height
    const ctx=blended.getContext('2d')!
    ctx.drawImage(underneath,0,0)
    ctx.globalAlpha=editor.opacity/100
    ctx.drawImage(rendered,0,0)
    return blended
  },[underneath,rendered,editor.opacity])
  const before=useMemo(()=>trial&&key==='terrain'?codec.palette.render(measure(trial.original)):nature.active&&nature.mode==='split'&&nature.map?
    codec.palette.render(editor.composed??measure(v.data)):image?.before ?? (preview&&key!=='seaDiff'?engine.view.render(world.result,selectedOf(world),key):undefined),
    [preview,trial,world,key,image,nature.map,nature.mode,nature.active,editor.composed,v])
  const overlay=useCallback((ctx:CanvasRenderingContext2D,x:number,y:number,s:number)=>{
    if (!image && !(key==='routes' && v.survey)) drawOverlay(ctx,displayed,v,key,zones,x,y,s)
    tools?.overlay?.(ctx,x,y,s)
  },[displayed,image,v,key,zones,tools])
  const [cell,inspect]=useState<{x:number|null,y:number|null,detail:string}>({x:null,y:null,detail:''})
  return <>
    <Viewport topTools={editing?<QuickBrush editor={editor}/>:undefined} brush={editing?editor.input:undefined}
      savedView={final&&!trial?savedView??(editing&&editor.geo.returnView.current?.sheet===editor.sheet?editor.geo.returnView.current.view:undefined):undefined} onView={view=>{if (!trial&&!image&&(final||!editor.composed)) editor.view.current=view}}
      source={source} before={before} layer={key} layers={layers} resetKey={resetKey}
      comparisonLabels={trial?['套用前','生成結果']:nature.active?['原圖','候選']:image ? ['原始圖片',image.label] : ['套用前','調整預覽']}
      describe={projectMap?(x,y)=>{
        const i=y*projectMap.w+x
        if(trial&&comparison)return key==='worldDiff'?(getMask(trial.changedMask,i,projectMap.w)?'重建變更':'未變更'):
          getMask(trial.conflictMask,i,projectMap.w)?'手繪與地形衝突':getMask(trial.blockedMask,i,projectMap.w)?'保留原有屬性':'不受限制'
        const cell=editing?(base?editor.readBase:nature.read??editor.read)(i):null
        return engine.palette.info(projectMap.map[projectMap.tiles[i]]).label+
          (projectMap.ice.has(i)?' · 凍結':projectMap.plants?.[i]?' · 植被':'')+
          (cell?.wet===1?' · 河流':cell?.wet===2?' · 湖泊':'')+
          (cell?.z!=null?' · 高程 '+cell.z:'')+(nature.active?nature.describe(i):'')
      }:image ? image.describe ?? (()=>image.label) : (x,y)=>difference ?
        preview ? describe(world,'ocean',x,y)+' → '+describe(displayed,'ocean',x,y)
          : describe(world,'ocean',x,y)+(seaChange?.[y*v.data.w+x]?' · 水深級別改變':' · 級別未改變')
        : tools?.describe?.(key,y*v.data.w+x) ?? describe(displayed,key,x,y)}
      beforeDescribe={trial?(x,y)=>engine.palette.info(trial.original.map[trial.original.tiles[y*source.width+x]]).label:nature.active?(x,y)=>'原圖 · '+engine.palette.info(inks[editor.read(y*source.width+x).ink]).label:image ? ()=> '原始圖片' : preview ? (x,y)=>describe(world,key,x,y) : undefined}
      pan={pan||nature.active&&!nature.advanced&&!nature.marking} onInspect={(x,y,detail)=>inspect({x,y,detail})} focusCell={focusCell}
      overlay={final&&(!zones.length||editing||!!trial)?undefined:overlay} onLayer={layer=>{useStudio.setState({layer});tools?.onLayer?.(layer)}}
      onPlace={image?.onPlace??tools?.onPlace??onPlace}
      legend={comparison?(key==='worldDiff'?'粉紅色為重建變更，包含高度、水系及生態':'藍色為保留，橘色為手繪與地形衝突'):fade?'預覽目前圖層 '+editor.opacity+'% · 匯出仍使用完整地格':base?'僅檢視底圖，切回遊戲地格即可繪製':difference ? '金色為改變水深級別的海格' : image?.label ?? tools?.legend?.(key) ?? engine.view.legends[key]}/>
    <footer className={css.status}>
      <span className={css.coords}><LocateFixed size={15}/> X <b id="coordX">{cell.x??'—'}</b> Y <b id="coordY">{cell.y??'—'}</b></span>
      <span id="tileInfo" className={css.tile}>{cell.detail||'移至地圖查看地格'}</span>
      <span className={css.stats}>
        <span>{source.width} × {source.height} 格</span>
        {projectMap?<span>成圖陸地率 {percent(1-projectMap.water/(projectMap.w*projectMap.h))}</span>:!image&&<><span>成圖陸地率 {percent(v.ratio)}</span><span>主要大陸 {v.t.counts[1]} 塊</span></>}
      </span>
      <span className={css.version} data-warning={!!(dirty||preview||trial||nature.pending)}>
        {trial?'世界預覽':nature.pending?'自然化預覽':dirty?'設定未套用':preview?'水深預覽':editing?layer.label:editor.composed&&!image?(final?'含手繪圖層':'生成底圖 · '+layer.label):layer.label} <small>v{__STUDIO_VERSION__}</small>
      </span>
    </footer>
  </>
}
