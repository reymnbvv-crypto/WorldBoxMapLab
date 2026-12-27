import { useRef, useState } from 'react'
import type { Brush } from './model'
import { loadBook, maxPresets, readBrushFile, saveBook, standardBrushes, validateText, type Book, type Preset } from './presets'

type WindowName='catalog'|'presets'
const recent=<T,>(list:T[],v:T)=>[v,...list.filter(x=>x!==v)].slice(0,12)
const toggle=<T,>(list:T[],v:T)=>list.includes(v)?list.filter(x=>x!==v):[v,...list]
const uid=()=>crypto.getRandomValues(new Uint32Array(4)).join('-')
export function useLibrary(brush:Brush,apply:(b:Brush)=>void,notify:(message:string,error?:boolean)=>void) {
  const [book,replace]=useState(loadBook)
  const ref=useRef(book)
  const [panel,open]=useState<WindowName>()
  const entries=[...book.custom,...standardBrushes]
  const [error,report]=useState('')
  const [message,say]=useState('')
  function show(which?:WindowName){open(which);report('');say('')}
  function patch(delta:Partial<Book>,message='') {
    const next={...ref.current,...delta}
    replace(next)
    ref.current=next
    report('')
    say(message)
    try {saveBook(next)} catch {
      const msg='瀏覽器無法儲存此設定，目前僅在本分頁保留。請先下載筆刷。'
      report(msg)
      if(!panel)notify(msg,true)
    }
  }
  function mark(ink:number){patch({latest:recent(ref.current.latest,ink)})}
  function favorite(ink:number){patch({favorites:toggle(book.favorites,ink)})}
  function star(id:string){patch({starred:toggle(book.starred,id)})}
  function slot(id:string,n:number){
    patch({slots:book.slots.map((v,i)=>i===n?id:v===id?'':v)},n===-1?'已解除快捷鍵。':'按 Shift ＋ '+(n+1)+' 使用這支筆刷。')
  }
  function usePreset(id:string){
    const p=entries.find(a=>a.id===id)
    if(!p)return
    apply(p.brush)
    show()
    notify('已套用「'+p.name+'」。')
    patch({recent:recent(book.recent,id)})
  }
  function remove(id:string) {
    if(!confirm('刪除這支自訂筆刷？已畫的地形與工程檔不受影響。'))return
    patch({custom:book.custom.filter(p=>p.id!==id),recent:book.recent.filter(v=>v!==id),
      starred:book.starred.filter(v=>v!==id),slots:book.slots.map(v=>v===id?'':v)},'已刪除預設。')
  }
  function store(name:string,category:string,id?:string,source=brush) {
    const group=category.trim()||'我的筆刷'
    if(!validateText(name)||!validateText(group,24)){report('請輸入有效的名稱和分類。');return false}
    if(!id&&book.custom.length>=maxPresets){report('最多可保存 256 支自訂筆刷。');return false}
    if(book.custom.some(p=>p.id!==id&&p.name===name.trim())){report('名稱重複，請換個名稱。');return false}
    const entry={name:name.trim(),group,id:id??uid(),brush:source}
    patch({custom:id?book.custom.map(p=>p.id===id?entry:p):[entry,...book.custom]},'已儲存「'+entry.name+'」。')
    return true
  }
  async function importFile(file:File) {
    try {
      const imported=await readBrushFile(file)
      const prev=ref.current.custom
      if(imported.length+prev.length>maxPresets)throw Error('匯入後將超過 256 支筆刷，請先整理預設。')
      const names=new Set(prev.map(p=>p.name))
      const add:Preset[]=imported.map(p=>{
        let name=p.name,n=2
        while(names.has(name))name=p.name.slice(0,42)+' '+n++
        names.add(name)
        return {...p,id:uid(),name}
      })
      patch({custom:[...add,...prev]},'已匯入 '+add.length+' 支筆刷，原有同名預設仍保留。')
    } catch(e){report(e instanceof SyntaxError?'筆刷檔案損毀，無法讀取。':(e as Error).message)}
  }
  return {book,panel,show,brush,entries,error,message,mark,favorite,star,slot,remove,usePreset,store,importFile,
    warnings:(value:boolean)=>patch({warnings:value})}
}
export type Library=ReturnType<typeof useLibrary>
