import { useEffect, useMemo, useState } from 'react'
import { count, type Sheet } from './model'
import type { Cell } from './area'
import { bounds, capture, place, project, removeSource, startTransform, type CopyOptions,
  type Fragment, type Source, type Transform } from './clip'
import { previewCut, previewPaste, render } from './clipPreview'

interface Options {
  sheet:Sheet|null
  read:(i:number)=>Cell
  readBase:(i:number)=>Cell
  commit:(s:Sheet,label:string)=>boolean
  notify:(msg:string,error?:boolean)=>void
  ignore:boolean
  show:()=>void
}
type Action='paste'|'move'|'cut'
interface Session {
  initial:Sheet
  action:Action
  fragment:Fragment
  source:Source
  transform:Transform
}
const error=(e:unknown)=>e instanceof Error?e.message:'地形片段處理失敗。'
const clamp=(n:number)=>Math.round(Math.min(8192,Math.max(-8192,n)))

// 剪貼簿保存獨立的稀疏副本，可跨工程使用。只有尚未確認的預覽綁定原工程。
export function useClipboard({sheet,read,readBase,commit,notify,ignore,show}:Options) {
  const [options,setOptions]=useState<CopyOptions>({source:'visible',fields:255,structure:false,zones:false})
  const [item,store]=useState<Fragment>()
  const [pending,open]=useState<Session>()
  const [opacity,setOpacity]=useState(82)
  const [fill,setFill]=useState(0)
  const target=useMemo(()=>sheet?{sheet,read,readBase,ignore}:null,[sheet,read,readBase,ignore])
  const preview=pending&&pending.initial===sheet?pending:null
  useEffect(()=>{if(pending&&!preview)open(undefined)},[pending,preview])
  const c=preview?.fragment,t=preview?.transform,action=preview?.action,source=preview?.source
  const shape=useMemo(()=>{
    if(!c||!t||action==='cut')return {}
    try {return {geometry:project(c,t)}} catch(e) {return {error:error(e)}}
  },[c,action,t?.scale,t?.angle,t?.flipX,t?.flipY,t?.mode])
  const removed=useMemo(()=>target&&c&&source&&action!=='paste'?previewCut(target,c,source,fill):undefined,
    [target,c,source,action,fill])
  const pasted=useMemo(()=>target&&c&&t&&shape.geometry?previewPaste(target,c,t,shape.geometry):undefined,
    [target,c,t,shape])
  const warning=shape.error||
    (removed?.blocked?'原址有鎖定或受保護的地格，無法整批剪下。':null)||
    (removed&&!removed.removed?'只有底圖，請改選原址填色。':null)||
    (pasted?.outside?'部分地格超出地圖，請移回範圍內或縮小。':null)||
    (action==='move'&&pasted?.skipped?'目的地有保護衝突，請移到其他位置。':null)||
    (t&&!t.fields?'請至少選擇一項屬性。':null)||
    (pasted&&!pasted.written?'沒有符合條件的地格可貼上。':null)
  const selected=sheet?.selection?count(sheet.selection):0

  function copy() {
    if(!target||preview)return
    try {
      const clip=capture(target,options)
      store(clip)
      show()
      notify('已複製 '+count(clip.mask).toLocaleString()+' 格，可切換世界後貼上。')
    }catch(e){notify(error(e),true)}
  }
  function duplicate() {
    if(!target||preview)return
    try {
      const clip=capture(target,options)
      const tr=startTransform(clip,target.sheet),g=project(clip,tr)
      const {changes,sheet:next}=place(target,clip,tr,g)
      if(!changes.written)throw Error('沒有符合條件的地格可複製。')
      if(commit(next,'複製至新圖層'))notify('已複製至新圖層，共 '+changes.written+' 格。')
    }catch(e){notify(error(e),true)}
  }
  function begin(kind:Action) {
    if(!target||!sheet)return
    if(preview) {
      if(kind==='move'&&preview.action==='cut') open({...preview,action:'move'})
      return
    }
    try {
      // 剪下與搬移會影響原址，使用完整地形以免丟失未勾選的屬性。
      const clip=kind==='paste'?item:capture(target,{...options,fields:255})
      if(!clip)throw Error('剪貼簿為空，請先複製選區或匯入地形片段。')
      open({initial:sheet,fragment:clip,source:options.source,action:kind,transform:startTransform(clip,sheet)})
      show()
    }catch(e){notify(error(e),true)}
  }
  function confirm() {
    if(!preview||!target)return
    if(warning){notify(warning,true);return}
    const {action,fragment,transform,source}=preview
    try {
      let next=target.sheet
      if(action!=='paste') {
        const result=removeSource(target,fragment,source,fill)
        if(result.blocked||!result.removed)throw Error('無法更動選區內的地形。')
        next=result.sheet
      }
      if(action!=='cut') {
        const result=place({...target,sheet:next},fragment,transform,shape.geometry!)
        if(!result.changes.written||result.changes.outside||action==='move'&&result.changes.skipped)
          throw Error('地形未放置，請檢查保護區與地圖邊界。')
        next=result.sheet
      }
      const label={paste:'貼上地形',cut:'剪下地形',move:'移動地形'}[action]
      if(commit(next,label)) {
        if(action==='cut')store(fragment)
        open(undefined)
        notify('已'+label+'。'+(pasted?.skipped?'略過 '+pasted.skipped+' 格保護衝突。':''))
      }
    }catch(e){notify(error(e),true)}
  }
  function update(patch:Partial<Transform>) {
    open(prev=>prev?{...prev,transform:{...prev.transform,...patch}}:undefined)
  }
  function shift(dx:number,dy:number) {
    open(prev=>{
      if(!prev||prev.action==='cut')return prev
      const a=prev.transform
      return {...prev,transform:{...a,x:clamp(a.x+dx),y:clamp(a.y+dy)}}
    })
  }
  function center() {
    if(!sheet||!c||!t)return
    const b=bounds(c,t)
    shift(Math.floor((sheet.w-b.w)/2)-b.x,Math.floor((sheet.h-b.h)/2)-b.y)
  }
  function overlay(ctx:CanvasRenderingContext2D,x:number,y:number,scale:number) {
    if(!sheet)return
    if(removed)render(ctx,x,y,scale,sheet.h,removed,100,!pasted)
    if(pasted)render(ctx,x,y,scale,sheet.h,pasted,opacity,true)
  }
  return {copy,cut:()=>begin('cut'),paste:()=>begin('paste'),move:()=>begin('move'),duplicate,confirm,
    cancel:()=>open(undefined),shift,drag:shift,overlay,active:!!preview,hasClip:!!item,options,setOptions,
    item,store,selected,preview,removed,pasted,warning,opacity,setOpacity,fill,setFill,update,center,
    missing:shape.geometry?.missing??0,ignore,notify}
}
export type Clipboard=ReturnType<typeof useClipboard>
