import { defaultPrecision, parsePrecision, type Precision } from './brushTypes'
import { inks } from './catalog'
import type { Brush } from './model'

// 預設與工程共用驗證，舊版筆色沿用原索引。只取已知欄位，避免載入無關資料。
export function parseBrush(raw:unknown,legacy=false):Brush {
  const b=raw as Brush
  if(!b||!['paint','erase','release','sample'].includes(b.tool)||!Number.isInteger(b.ink)||
    b.ink<1||b.ink>=(legacy?54:inks.length)||!Number.isInteger(b.size)||b.size<1||b.size>(legacy?129:257)||
    typeof b.penOnly!=='boolean'||!['square','diamond','circle','ellipse'].includes(b.shape)||
    (legacy&&b.shape==='ellipse'))throw Error('筆刷格式無效，請檢查檔案。')
  return {ink:b.ink,size:b.size,shape:b.shape,tool:b.tool,penOnly:b.penOnly,
    precision:legacy?defaultPrecision:parsePrecision(b.precision)}
}
export interface Preset {id:string,name:string,group:string,brush:Brush}
function builtin(id:string,name:string,size:number,delta:Partial<Precision>,ink=5,shape:Brush['shape']='circle'):Preset {
  return {id,name,group:'內建',brush:{size,ink,shape,tool:'paint',penOnly:false,precision:{...defaultPrecision,...delta}}}
}
export const standardBrushes=[
  builtin('single','精細修圖',1,{},5,'square'),
  builtin('island','大陸塑形',65,{edge:'soft',hardness:65}),
  builtin('uplift','山脈隆起',21,{mode:'height',heightAction:'raise',strength:35,edge:'soft',hardness:45}),
  builtin('forest','森林散布',17,{mode:'vegetation',density:45,gap:1}),
  builtin('stream','單格溪流',1,{mode:'depth',waterAction:'river'},3),
  builtin('river','狹窄河道',2,{mode:'depth',waterAction:'river'},3),
  builtin('snow','北方雪線',15,{mode:'frost',surface:'peak'},8),
  builtin('coast','海岸修整',5,{surface:'land'},4),
  builtin('steppe','乾燥荒原',17,{mode:'mix'},14),
]
export const maxPresets=256
export const presetFormat='WorldBoxMapLab.brush'
export function validateText(v:unknown,n=48):v is string {
  return typeof v==='string'&&!!v.trim()&&v.length<=n&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)
}
export function parsePreset(raw:unknown):Preset {
  const p=raw as Preset
  if(!p||!validateText(p.name)||!validateText(p.group,24)||!validateText(p.id,80))throw Error('預設名稱或分類無效。')
  return {id:p.id,name:p.name.trim(),group:p.group.trim(),brush:parseBrush(p.brush)}
}
export async function readBrushFile(file:File) {
  if(file.size>2*1024*1024)throw Error('筆刷檔案超過 2 MiB。')
  const raw=JSON.parse(await file.text())
  if(raw?.format!==presetFormat||raw.version!==1||!Array.isArray(raw.items)||!raw.items.length||
    raw.items.length>maxPresets)throw Error('無法辨識筆刷檔案。')
  return raw.items.map((item:unknown)=>parsePreset(item)) as Preset[]
}
export interface Book {
  custom:Preset[]
  starred:string[]
  recent:string[]
  slots:string[]
  favorites:number[]
  latest:number[]
  warnings:boolean
}
const key='WorldBoxMapLab.brushes.1'
const empty:Book={custom:[],starred:[],recent:[],slots:standardBrushes.map(a=>a.id),favorites:[],latest:[],warnings:true}
export function loadBook():Book {
  try {
    const text=localStorage.getItem(key)
    if(!text)return empty
    const v=JSON.parse(text) as Book
    const tiles=(a:number[])=>a.filter(i=>Number.isInteger(i)&&i>=1&&i<inks.length)
    const custom=v.custom.slice(0,maxPresets).map(parsePreset)
    const ids=new Set([...standardBrushes,...custom].map(p=>p.id))
    return {custom,starred:v.starred.filter(id=>ids.has(id)),recent:v.recent.filter(id=>ids.has(id)),
      slots:empty.slots.map((_,i)=>ids.has(v.slots[i])?v.slots[i]:''),favorites:tiles(v.favorites),
      latest:tiles(v.latest),warnings:v.warnings!==false}
  } catch {return empty}
}
export function saveBook(book:Book) {
  localStorage.setItem(key,JSON.stringify(book))
}
