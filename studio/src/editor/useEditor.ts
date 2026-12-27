import { useGeo } from '../geo/useGeo'
import { useNature } from './nature/useNature'
import { rememberStroke } from './nature/recommend'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStudio } from '../store'
import { selectedOf } from '../engine'
import { download } from '../Dialogs'
import type { BrushInput } from '../viewport/Viewport'
import { useSelection } from './useSelection'
import { useLibrary } from './useLibrary'
import { usePrecision } from './usePrecision'
import { usePath } from './usePath'
import { useClipboard } from './useClipboard'
import { plain, getMask } from './area'
import { blockedCells, layerViolations, zoneImage } from './constraints'
import type { Point } from '../viewport/camera'
import { type Sheet, reader, activeLayer, composite, fresh, initialView, inkInfo, inks, paint, writable, type Brush, type View } from './model'
import { writeProject } from './project'
import { packProject } from './storage'

export type Section='draw'|'select'|'protect'|'clip'|'path'|'nature'|'geo'
export function useEditor(active:boolean,pan:boolean,setPan:(pan:boolean)=>void,showPanel:()=>void) {
  const state=useStudio()
  const {current,sheet:stored,notify,brush,revision}=state
  const [drawing,setDrawing]=useState(false)
  const [saving,setSaving]=useState(false)
  const [opacity,setOpacity]=useState(50)
  const view=useRef<View | undefined>(undefined)
  const variant=current&&selectedOf(current)
  const source=variant?.data
  const sheet=useMemo(()=>stored??(source?fresh(source.name,source.w,source.h):null),[stored,source])
  // 只改變選區或保護設定時，沿用現有的遊戲地格與統計。
  const composed=useMemo(()=>stored&&source?composite(stored,source):null,
    [source,stored?.layers,stored?.retained,stored?.w,stored?.h,stored?.ox,stored?.oy,
      stored?.fill,stored?.cut,stored?.padding,stored?.name])
  const target=composed??source
  const [section,switchSection]=useState<Section>('draw')
  const [ignore,setIgnore]=useState(false)
  const [show,setShow]=useState(true)
  const [strength,setStrength]=useState(34)
  const read=useMemo(()=>sheet&&variant?reader(sheet,variant):()=>plain(1),[sheet,variant])
  const readBase=useMemo(()=>sheet&&variant?reader(sheet,variant,true):()=>plain(1),[sheet,variant])
  const mask=useMemo(()=>active&&sheet&&show&&sheet.zones?.some(z=>z.enabled)?zoneImage(sheet):null,
    [active,sheet?.zones,sheet?.w,sheet?.h,show])
  const conflict=useMemo(()=>!ignore&&sheet&&variant?blockedCells(sheet,variant,brush):undefined,[ignore,sheet,variant,brush])
  const selection=useSelection(sheet,read,state.edit,notify,variant??undefined,active)
  const geo=useGeo(sheet,current,active&&section==='geo',target?.plantCount??0)
  const clip=useClipboard({sheet,read,readBase,commit:state.edit,notify,ignore,show:()=>{
    selection.escape()
    switchSection('clip');setPan(false);showPanel();useStudio.setState({layer:'terrain'})
  }})
  const library=useLibrary(brush,b=>{go('draw');setBrush(b)},notify)
  const warnings=library.book.warnings
  const path=usePath({sheet,variant:variant??undefined,notify,ignore,active:active&&section==='path',warnings,
    // 累積地理修改會產生新的工程狀態，路徑草稿必須跟隨真正寫入歷史的那一份。
    commit:(next,label)=>state.edit(next,label)?useStudio.getState().sheet:null})
  const nature=useNature({sheet,variant:variant??undefined,seed:current?.snapshot.settings.seed??'731',
    active:active&&section==='nature',notify,commit:state.edit,back:()=>{switchSection('draw');setPan(false)}})
  function go(page:Section) {
    if(geo.pending&&page!=='geo')return
    if(nature.pending&&page!=='nature')return
    if(clip.active && page!=='clip')clip.cancel()
    if(page!==section||page==='draw')selection.escape()
    if(page==='nature'||page==='geo')setIgnore(false)
    switchSection(page)
    setPan(false)
    useStudio.setState({layer:'terrain'})
  }
  function resetTools() {
    go('draw')
    setIgnore(false)
  }
  useEffect(()=>{if(!active)setIgnore(false)},[active])
  function changeLayers(next:Sheet,label:string) {
    if(!ignore&&sheet&&variant) {
      const n=layerViolations(sheet,next,variant)
      if(n){notify('此操作會改變 '+n+' 個受保護的地格，已取消。可到「保護」調整設定。');return false}
    }
    return state.edit(next,label)
  }
  const origin=useRef<Point|null>(null)
  function drag(p:Point) {
    const previous=origin.current
    if(previous&&(p.x!==previous.x||p.y!==previous.y)) clip.drag(p.x-previous.x,p.y-previous.y)
    origin.current=p
  }
  const interaction:BrushInput['interaction']=clip.active?{
    key:'floating',cursor:'move',start:p=>{origin.current=p},move:drag,
    end:p=>{drag(p);origin.current=null},cancel:()=>{origin.current=null},
  }:section==='path'?path.interaction:section==='nature'||section==='geo'?undefined:section!=='draw'?selection.interaction:undefined
  const title=target?.name??''
  const filename=title.replace(/[\\/:*?"<>|]/g,'_')
  const selected=sheet&&activeLayer(sheet)
  const unlocked=!!sheet && !!selected && writable(sheet,selected)
  const color=inkInfo[brush.ink].color
  function setBrush(delta:Partial<Brush>) {
    useStudio.setState(s=>({brush:{...s.brush,...delta},revision:s.revision?s.revision+1:0}))
  }
  function pick(tool:Brush['tool'],ink?:number) {
    go('draw')
    if(ink && tool==='paint') {
      library.mark(ink)
      setBrush({tool,ink,precision:{...brush.precision,mode:'tile'}})
    } else setBrush({tool})
    useStudio.setState({layer:'terrain'})
  }
  const enabled=unlocked&&state.layer!=='editorBase'&&!state.busy
  const precision=usePrecision({sheet,brush,read,commit:(next,label)=>{
    const ok=state.edit(next,label)
    if(ok)rememberStroke(next,brush)
    return ok
  },notify,ignore,warnings,setBrush,unlocked:enabled,plantCount:target?.plantCount??0})
  const input:BrushInput={
    ...brush,color,interaction,selection:sheet?.selection,conflict,
    overlay:(ctx,camera)=>{
      const {left,top,scale}=camera
      if(mask) {
        ctx.save()
        ctx.globalAlpha=strength/100
        ctx.imageSmoothingEnabled=false
        ctx.drawImage(mask,left,top,mask.width*scale,mask.height*scale)
        ctx.restore()
      }
      if(clip.active)clip.overlay(ctx,left,top,scale)
    },
    layerId:sheet?.active,enabled,
    onBlocked:()=>notify(state.layer==='editorBase'?'目前正在查看底圖。請切回「遊戲地格」繪製。':
      selected?.recipe?'這是生成圖層，可在自然化面板重調或轉為手繪。':selected?.path?'這是路徑圖層。可編輯路徑，或新增繪圖層再下筆。':selected?.kind==='group'?'請選取或新增繪圖層。':'請先顯示並解鎖目前圖層和群組。'),
    onSize:size=>setBrush({size}),
    onDrawing:setDrawing,
    onSample:i=>{
      if(!target||!sheet||!source) return
      const map=state.layer==='editorBase'?composite(sheet,source,true):target
      const code=map.map[map.tiles[i]], ink=inks.indexOf(code)
      if(ink<1) return notify('這個地格尚未支援取樣。')
      pick('paint',ink)
      notify('已取樣 '+inkInfo[ink].label)
    },
    onStroke:indices=>{
      if(!sheet||!unlocked||state.layer==='editorBase'||!indices.length||useStudio.getState().sheet!==stored)return
      const release=brush.tool==='release',ink=brush.tool==='paint'?brush.ink:0
      let blocked=0
      const allowed=indices.filter(i=>{
        if(sheet.selection&&!getMask(sheet.selection,i,sheet.w))return false
        if(conflict?.(i)){blocked++;return false}
        return true
      })
      if(blocked)notify('略過 '+blocked+' 個受保護地格，其餘 '+allowed.length+' 格可編輯。')
      if(!allowed.length) {
        if(!blocked)notify('筆畫在選區外。按 Ctrl+D 可解除選取。')
        return
      }
      const next=paint(sheet,allowed,ink,release)
      if (next!==sheet) state.edit(next,release?'交回生成':ink?'繪製'+inkInfo[ink].label:'擦除手繪')
      else if(release) notify('範圍內沒有可交回的手繪內容。鎖定及隱藏的圖層會保留。')
    },
    ...precision.input,
    ...(nature.active?nature.input:{}),
  }
  function create(compact=false) {
    if(!current||!sheet) throw Error('請先開啟世界。')
    return writeProject({book:state.book,past:state.past,future:state.future,present:{sheet,snapshot:current.snapshot,label:state.lastAction},
      brush,view:view.current??initialView(sheet.w,sheet.h)},selectedOf(current).data,compact)
  }
  async function save(compact=false,signal?:AbortSignal) {
    if (saving||drawing||!sheet) return
    setSaving(true)
    try {
      const value=await create(compact)
      const file=compact?new Blob([JSON.stringify(value)],{type:'application/json'}):await packProject(value)
      if (compact&&file.size>24*1024*1024) throw Error('設定超過 24 MiB，請改用儲存工程。')
      signal?.throwIfAborted()
      download(file,filename+(compact?'.json':'.wblab'))
      notify(compact?'已下載手繪設定，不含操作歷史與原圖。':'已下載工程檔，包含圖層與操作歷史。')
    } catch(e) {
      if(signal)throw e
      notify((e as Error).message,true)
    } finally {setSaving(false)}
  }
  return {active,sheet,source,target,title,input,pan,composed,selected,unlocked,drawing,saving,revision,view,
    opacity,setOpacity,create,save,pick,setBrush,section,go,selection,clip,library,precision,path,nature,geo,ignore,setIgnore,show,setShow,
    strength,setStrength,resetTools,changeLayers,read,readBase}
}
export type Editor = ReturnType<typeof useEditor>
