import { useMemo, useRef, useState } from 'react'
import { useStudio } from '../store'
import { selectedOf } from '../engine'
import { download } from '../Dialogs'
import type { BrushInput } from '../viewport/Viewport'
import { activeLayer, composite, fresh, initialView, inkInfo, inks, paint, writable, type Brush, type View } from './model'
import { writeProject } from './project'
import { packProject } from './storage'

export function useEditor(active:boolean,pan:boolean,setPan:(pan:boolean)=>void) {
  const state=useStudio()
  const {current,sheet:stored,notify,brush,revision}=state
  const [drawing,setDrawing]=useState(false)
  const [saving,setSaving]=useState(false)
  const [opacity,setOpacity]=useState(50)
  const view=useRef<View | undefined>(undefined)
  const source=current&&selectedOf(current).data
  const sheet=useMemo(()=>stored??(source?fresh(source.name,source.w,source.h):null),[stored,source])
  const composed=useMemo(()=>stored&&source?composite(stored,source):null,[stored,source])
  const target=composed??source
  const title=target?.name??''
  const filename=title.replace(/[\\/:*?"<>|]/g,'_')
  const selected=sheet&&activeLayer(sheet)
  const unlocked=!!sheet && !!selected && writable(sheet,selected)
  const color=inkInfo[brush.ink].color
  function setBrush(delta:Partial<Brush>) {
    useStudio.setState(s=>({brush:{...s.brush,...delta},revision:s.revision?s.revision+1:0}))
  }
  function pick(tool:Brush['tool'],ink=brush.ink) {
    setPan(false)
    setBrush({tool,ink})
    useStudio.setState({layer:'terrain'})
  }
  const input:BrushInput={
    ...brush,color,layerId:sheet?.active,enabled:unlocked&&state.layer!=='editorBase'&&!state.busy,
    onBlocked:()=>notify(state.layer==='editorBase'?'目前正在查看底圖。請切回「遊戲地格」繪製。':
      selected?.kind==='group'?'請選取或新增繪圖層。':'請先顯示並解鎖目前圖層和群組。'),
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
      const next=paint(sheet,indices,ink,release)
      if (next!==sheet) state.edit(next,release?'交回生成':ink?'繪製'+inkInfo[ink].label:'擦除手繪')
      else if(release) notify('範圍內沒有可交回的手繪內容。鎖定及隱藏的圖層會保留。')
    },
  }
  function create(compact=false) {
    if(!current||!sheet) throw Error('請先開啟世界。')
    return writeProject({past:state.past,future:state.future,present:{sheet,snapshot:current.snapshot,label:state.lastAction},
      brush,view:view.current??initialView(sheet.w,sheet.h)},selectedOf(current).data,compact)
  }
  async function save(compact=false) {
    if (saving||drawing||!sheet) return
    setSaving(true)
    try {
      const value=await create(compact)
      const file=compact?new Blob([JSON.stringify(value)],{type:'application/json'}):await packProject(value)
      if (compact&&file.size>24*1024*1024) throw Error('設定超過 24 MiB，請改用儲存工程。')
      download(file,filename+(compact?'.json':'.wblab'))
      notify(compact?'已下載手繪設定，不含操作歷史與原圖。':'已下載工程檔，包含圖層與操作歷史。')
    } catch(e) {notify((e as Error).message,true)}
    finally {setSaving(false)}
  }
  return {active,sheet,source,target,title,input,pan,composed,selected,unlocked,drawing,saving,revision,view,
    opacity,setOpacity,create,save,pick,setBrush}
}
export type Editor = ReturnType<typeof useEditor>
