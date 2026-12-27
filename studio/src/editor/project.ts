import { engine, type Snapshot, type GameMap } from '../engine'
import { original } from '../importer/original'
import { api } from '../sources/sourceEngine'
import { dimensions, inks, type Brush, type Layer, type Sheet, type Tiles, type View } from './model'
import { layerLimit, nameLimit } from './layerOps'

export interface Frame {
  snapshot:Snapshot
  sheet:Sheet|null
  label:string
}
export interface Timeline {
  past:Frame[]
  present:Frame
  future:Frame[]
  brush:Brush
  view:View
}
export const format='WorldBoxMapLab.project'
type Picture=NonNullable<typeof original.current>
const sameSource=(snapshot:Snapshot,picture?:Picture)=>{
  const recipe=snapshot.settings.imageImport as {source?:Picture['source']}|undefined
  const origin=recipe?.source
  return !!origin&&!!picture&&origin.w===picture.source.w&&origin.h===picture.source.h&&
    origin.size===picture.source.size&&origin.crc===picture.source.crc
}
export const imageFor=(snapshot:Snapshot)=>sameSource(snapshot,original.current)?original.current:undefined

// 保持圖塊、底圖及圖層共用。工程檔只寫入一次被多個歷史步驟引用的資料。
function pool<T extends object,U>(convert:(value:T)=>U) {
  const ids=new Map<T,number>(), table:U[]=[]
  function ref(value:T) {
    const id=ids.get(value)
    if (id!==undefined) return id
    const index=table.length
    ids.set(value,index)
    table.push(convert(value))
    return index
  }
  return {ref,table}
}
function encode(a:Uint8Array) {
  let raw=''
  for(let i=0;i<a.length;i+=16384) raw+=String.fromCharCode(...a.subarray(i,i+16384))
  return btoa(raw)
}
function decode(text:string) {
  const raw=atob(text)
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<bytes.length;i++) bytes[i]=raw.charCodeAt(i)
  return bytes
}
// 把當前生成底圖也封進完整工程。每格兩個位元組，第一個是地格索引，第二個存冰雪與植被。
function capture(data:GameMap) {
  check(data.map.length<=256,'底圖種類數')
  const cells=new Uint8Array(data.tiles.length*2)
  for(let i=0;i<data.tiles.length;i++) {
    cells[2*i]=data.tiles[i]
    cells[2*i+1]=(data.ice.has(i)?2:0)+(data.plants?.[i]??0)
  }
  return {w:data.w,h:data.h,codes:data.map,cells:encode(cells)}
}
export function verifyBase(data:GameMap,stored:ReturnType<typeof capture>|undefined) {
  if (!stored) return
  check(data.w===stored.w&&data.h===stored.h&&Array.isArray(stored.codes)&&stored.codes.length===data.map.length&&
    data.map.every((code,i)=>code===stored.codes[i])&&capture(data).cells===stored.cells,'生成底圖比對')
}
export async function writeProject(t:Timeline,source:GameMap,compact=false) {
  const snapshots=pool((s:Snapshot)=>s), pages=pool(encode)
  const layers=pool((l:Layer)=>({...l,tiles:Object.entries(l.tiles).map(([k,a])=>[+k,pages.ref(a)])}))
  const fills=pool((f:number[])=>f)
  const frames=pool((s:Sheet)=>({...s,fill:fills.ref(s.fill),layers:s.layers.map(layers.ref)}))
  const record=(f:Frame)=>({snapshot:snapshots.ref(f.snapshot),sheet:f.sheet?frames.ref(f.sheet):null,label:f.label})
  const present=record(t.present),past=compact?[]:t.past.map(record),future=compact?[]:t.future.map(record)
  const picture=compact?undefined:imageFor(t.present.snapshot)
  return {format,version:1,base:compact?undefined:capture(source),inks,present,past,future,brush:t.brush,view:t.view,
    snapshots:snapshots.table,sheets:frames.table,layers:layers.table,fills:fills.table,pages:pages.table,
    picture:picture?encode(new Uint8Array(await picture.blob.arrayBuffer())):undefined}
}

function check(value:unknown,part:string):asserts value {
  if(!value) throw Error('工程檔的'+part+'無效，請檢查版本或改用備份。')
}
function integer(n:number,min:number,max:number) {return Number.isInteger(n)&&n>=min&&n<=max}
function title(s:string,n:number) {return typeof s==='string'&&s.trim()&&s.length<=n&&!/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/.test(s)}
export function matchSheet(s:Sheet,shot:Snapshot) {
  if (!s.fill.includes(0)) return
  const {width,height}=shot.settings
  check(s.ox+64*width<=s.w&&s.oy+64*height<=s.h&&
    s.fill.every((ink,k)=>{
      const x=k%(s.w/64)-s.ox/64,y=Math.floor(k/(s.w/64))-s.oy/64
      return (ink===0)===(x>=0&&x<width&&y>=0&&y<height)
    }),'底圖範圍')
}
function validSnapshot(s:Snapshot) {
  check(s?.settings&&integer(s.settings.width,2,23)&&integer(s.settings.height,2,23)&&
    s.settings.width*s.settings.height<=299&&s.stages&&Object.hasOwn(engine.generate.names,s.variant),'生成設定')
}
export async function readProject(raw:unknown) {
  const p=raw as Awaited<ReturnType<typeof writeProject>>
  check(p?.format===format&&p.version===1,'格式或版本')
  check(Array.isArray(p.inks)&&p.inks.length===inks.length&&p.inks.every((code,i)=>code===inks[i]),'筆色表')
  for (const list of [p.sheets,p.layers,p.fills,p.pages,p.past,p.future,p.snapshots])
    check(Array.isArray(list)&&list.length<=100000,'資料表')
  check(p.pages.length<=24576&&p.past.length+p.future.length<=30000,'歷史容量')
  const ref=<T,>(table:T[],index:number)=>{
    check(integer(index,0,table.length-1),'資料索引')
    return table[index]
  }
  p.snapshots.forEach(validSnapshot)
  const pages=p.pages.map(code=>{
    check(typeof code==='string'&&code.length===5464,'圖塊')
    const a=decode(code)
    check(a.length===4096&&a.every(v=>v<inks.length),'圖塊地格')
    return a
  })
  const layers=p.layers.map(l=>{
    check(typeof l?.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(l.id)&&title(l.name,nameLimit),'圖層名稱')
    check(['layer','group'].includes(l.kind)&&typeof l.locked==='boolean'&&typeof l.visible==='boolean'&&
      Array.isArray(l.tiles)&&l.tiles.length<=2048&&(l.kind!=='group'||(!l.tiles.length&&l.parent===null)),'圖層屬性')
    const tiles:Tiles={}
    for(const item of l.tiles) {
      check(Array.isArray(item)&&item.length===2&&integer(item[0],0,2047)&&!tiles[item[0]],'圖塊位置')
      tiles[item[0]]=ref(pages,item[1])
    }
    return {id:l.id,kind:l.kind,parent:l.parent,locked:l.locked,visible:l.visible,name:l.name,tiles}
  })
  for(const f of p.fills) check(Array.isArray(f)&&f.length<=2048&&f.every(v=>integer(v,0,inks.length-1)),'邊界填色')
  const maxKeys=layers.map(l=>Math.max(-1,...Object.keys(l.tiles).map(Number)))
  const sheets=p.sheets.map((s):Sheet=>{
    check(s&&title(s.name,64)&&integer(s.ox/64,0,127)&&integer(s.oy/64,0,127),'世界名稱或位置')
    dimensions(s.w/64,s.h/64)
    const fill=ref(p.fills,s.fill)
    check(fill.length===s.w*s.h/4096&&Array.isArray(s.layers)&&s.layers.length<=layerLimit,'世界尺寸')
    const ids=new Set<string>()
    let parent:string|null=null
    const list=s.layers.map(index=>{
      const l=ref(layers,index)
      check(!ids.has(l.id)&&maxKeys[index]<fill.length,'圖層或邊界')
      if (l.parent===null) parent=l.kind==='group'?l.id:null
      else check(!!parent&&parent===l.parent,'群組')
      ids.add(l.id)
      return l
    })
    check(ids.has(s.active)&&list.some(l=>l.kind==='layer'),'目前圖層')
    return {w:s.w,h:s.h,ox:s.ox,oy:s.oy,name:s.name,active:s.active,layers:list,fill}
  })
  const frame=(item:typeof p.present):Frame=>{
    check(item&&title(item.label,96),'操作記錄')
    const snapshot=ref(p.snapshots,item.snapshot)
    const sheet=item.sheet===null?null:ref(sheets,item.sheet)
    if(sheet) matchSheet(sheet,snapshot)
    return {snapshot,sheet,label:item.label}
  }
  const present=frame(p.present),past=p.past.map(frame),future=p.future.map(frame)
  const {view:v,brush:b}=p
  check(b&&['paint','erase','release','sample'].includes(b.tool)&&integer(b.ink,1,inks.length-1)&&
    integer(b.size,1,129)&&typeof b.penOnly==='boolean'&&['square','diamond','circle'].includes(b.shape),'筆刷')
  check(v&&Number.isFinite(v.cx)&&Number.isFinite(v.cy)&&Number.isFinite(v.zoom)&&
    v.zoom>=.5&&v.zoom<=8192&&typeof v.grid==='boolean','視角')
  let picture:Picture|undefined
  if(p.picture!==undefined) {
    check(typeof p.picture==='string'&&p.picture.length<=32*1024*1024,'圖片容量')
    const file=new File([decode(p.picture)],'source')
    const {bitmap,blob,source}=await api.image.decode(file)
    bitmap.close()
    picture={blob,source}
    check(sameSource(present.snapshot,picture),'原圖校驗')
  }
  const view={cx:v.cx,cy:v.cy,zoom:v.zoom,grid:v.grid}
  const brush={ink:b.ink,tool:b.tool,size:b.size,shape:b.shape,penOnly:b.penOnly}
  return {present,past,future,view,brush,picture,base:p.base}
}
