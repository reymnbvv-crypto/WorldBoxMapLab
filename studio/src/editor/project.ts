import { remap, sketches, validate } from './nature/recipe'
import { samePalette } from './catalog'
import { parsePath } from './path'
import { parseBrush } from './presets'
import { parseAnchor } from './smartTypes'
import { engine, type Snapshot, type GameMap } from '../engine'
import { original } from '../importer/original'
import { api } from '../sources/sourceEngine'
import { dimensions, inks, type Brush, type Layer, type Sheet, type Tiles, type View } from './model'
import type { Detail, Zone } from './area'
import { layerLimit, nameLimit } from './layerOps'
import type { Book } from '../batch/catalog'

export interface Frame {
  snapshot:Snapshot
  sheet:Sheet|null
  label:string
}
export interface Timeline {
  book?:Book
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
export async function writeProject(t:Timeline,source:GameMap,compact=false,photo:Picture|undefined=original.current) {
  const snapshots=pool((s:Snapshot)=>s), pages=pool(encode)
  const attributes=pool((page:Uint32Array)=>{
    const bytes=new Uint8Array(16384),view=new DataView(bytes.buffer)
    for(let i=0;i<4096;i++)view.setUint32(i*4,page[i],true)
    return encode(bytes)
  })
  const maskPages=pool(encode)
  const masks=pool((m:Tiles)=>Object.entries(m).map(([k,a])=>[+k,maskPages.ref(a)]))
  const mask=(m?:Tiles)=>m?masks.ref(m):undefined
  const layers=pool((l:Layer)=>({...l,recipe:l.recipe&&remap(l.recipe,masks.ref),tiles:Object.entries(l.tiles).map(([k,a])=>[+k,pages.ref(a)]),
    detail:l.detail&&Object.entries(l.detail).map(([k,a])=>[+k,attributes.ref(a)])}))
  const fills=pool((f:number[])=>f)
  const frames=pool((s:Sheet)=>({...s,fill:fills.ref(s.fill),layers:s.layers.map(layers.ref),
    retained:s.retained&&layers.ref(s.retained),padding:mask(s.padding),trace:mask(s.trace),selection:mask(s.selection),
    named:s.named?.map(n=>({name:n.name,mask:masks.ref(n.mask),anchor:n.anchor})),
    zones:s.zones?.map(z=>({...z,mask:masks.ref(z.mask)}))}))
  const record=(f:Frame)=>({snapshot:snapshots.ref(f.snapshot),sheet:f.sheet?frames.ref(f.sheet):null,label:f.label})
  const present=record(t.present),past=compact?[]:t.past.map(record),future=compact?[]:t.future.map(record)
  const picture=!compact&&sameSource(t.present.snapshot,photo)?photo:undefined
  const book=!compact&&t.book?.rounds.length?t.book:undefined
  return {format,version:book?5:4,book,base:compact?undefined:capture(source),inks,present,past,future,brush:t.brush,view:t.view,
    attributes:attributes.table,masks:masks.table,maskPages:maskPages.table,
    snapshots:snapshots.table,sheets:frames.table,layers:layers.table,fills:fills.table,pages:pages.table,
    picture:picture?encode(new Uint8Array(await picture.blob.arrayBuffer())):undefined}
}

function check(value:unknown,part:string):asserts value {
  if(!value) throw Error('工程檔的'+part+'無效，請檢查版本或改用備份。')
}
function integer(n:number,min:number,max:number) {return Number.isInteger(n)&&n>=min&&n<=max}
function title(s:string,n:number) {return typeof s==='string'&&s.trim()&&s.length<=n&&!/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/.test(s)}
export function matchSheet(s:Sheet,shot:Snapshot) {
  const {width,height}=shot.settings
  if(s.cut) {
    const {x,y,w,h}=s.cut
    check(integer(x,0,s.w-1)&&integer(y,0,s.h-1)&&integer(w,1,s.w-x)&&integer(h,1,s.h-y)&&
      !s.fill.includes(0)&&s.ox<=x&&s.oy<=y&&x+w-s.ox<=64*width&&y+h-s.oy<=64*height,'裁切底圖範圍')
    return
  }
  if (!s.fill.includes(0)) return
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
  check(p?.format===format&&[1,2,3,4,5].includes(p.version),'格式或版本')
  check(p.version===5?!!p.book:p.book===undefined,'候選版本')
  if(p.version===1){p.maskPages=[];p.attributes=[];p.masks=[]}
  check(samePalette(p.inks,p.version<3),'筆色表')
  for (const list of [p.sheets,p.layers,p.fills,p.pages,p.past,p.future,p.snapshots,p.maskPages,p.attributes,p.masks])
    check(Array.isArray(list)&&list.length<=100000,'資料表')
  check(p.pages.length+p.maskPages.length+4*p.attributes.length<=24576&&p.past.length+p.future.length<=30000,'歷史容量')
  const ref=<T,>(table:T[],index:number)=>{
    check(integer(index,0,table.length-1),'資料索引')
    return table[index]
  }
  p.snapshots.forEach(validSnapshot)
  const pages=p.pages.map(code=>{
    check(typeof code==='string'&&code.length===5464,'圖塊')
    const a=decode(code)
    check(a.length===4096&&a.every(v=>v<p.inks.length),'圖塊地格')
    return a
  })
  const attributes=p.attributes.map(code=>{
    check(typeof code==='string'&&code.length===21848,'地格屬性')
    const bytes=decode(code)
    check(bytes.length===16384,'地格屬性長度')
    const view=new DataView(bytes.buffer)
    return Uint32Array.from({length:4096},(_,i)=>view.getUint32(i*4,true))
  })
  const maskPages=p.maskPages.map(text=>{
    check(typeof text==='string'&&text.length===5464,'範圍資料')
    const a=decode(text)
    check(a.length===4096,'範圍長度')
    return a
  })
  const masks=p.masks.map(record=>{
    check(Array.isArray(record)&&record.length<=2048,'遮罩')
    const m:Tiles={}
    for(const row of record) {
      check(Array.isArray(row)&&row.length===2&&integer(row[0],0,2047)&&!m[row[0]],'遮罩位置')
      m[row[0]]=ref(maskPages,row[1])
    }
    return m
  })
  const ends=masks.map(m=>Math.max(-1,...Object.keys(m).map(Number)))
  const checked=new WeakSet<Uint8Array>()
  const layers=p.layers.map(l=>{
    check(typeof l?.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(l.id)&&title(l.name,nameLimit),'圖層名稱')
    check(['layer','group'].includes(l.kind)&&typeof l.locked==='boolean'&&typeof l.visible==='boolean'&&
      Array.isArray(l.tiles)&&l.tiles.length<=2048&&(l.kind!=='group'||(!l.tiles.length&&l.parent===null)),'圖層屬性')
    const tiles:Tiles={}
    for(const item of l.tiles) {
      check(Array.isArray(item)&&item.length===2&&integer(item[0],0,2047)&&!tiles[item[0]],'圖塊位置')
      tiles[item[0]]=ref(pages,item[1])
    }
    const detail:Detail={}
    if(l.detail!==undefined) {
      check(Array.isArray(l.detail)&&l.detail.length<=2048,'地格屬性表')
      for(const entry of l.detail) {
        check(Array.isArray(entry)&&entry.length===2&&integer(entry[0],0,2047)&&!detail[entry[0]]&&tiles[entry[0]],'地格屬性位置')
        const page=ref(attributes,entry[1]), colors=tiles[entry[0]]
        check(page.every((d,i)=>!d||(d<=1048591&&colors[i]>0&&
          (!(d&1)||(!(d&2)&&!!engine.ecology.assets.get(inks[colors[i]]))))),'地格屬性內容')
        detail[entry[0]]=page
      }
    }
    check(l.path===undefined||p.version>=3&&l.kind==='layer','路徑格式')
    const path=l.path===undefined?undefined:parsePath(l.path)
    check(l.recipe===undefined||p.version>=4&&!path&&l.kind==='layer','生成圖層格式')
    const recipe=l.recipe===undefined?undefined:validate(l.recipe,id=>ref(masks,id))
    if(recipe?.sketch)for(const page of Object.values(recipe.sketch))
      check(page.every(v=>Object.hasOwn(sketches,v)),'引導地形')
    if(recipe)for(const m of recipe.guides)for(const page of Object.values(m))if(!checked.has(page)) {
      check(page.every(v=>v<=101),'保留程度')
      checked.add(page)
    }
    return {path,recipe,id:l.id,kind:l.kind,parent:l.parent,locked:l.locked,visible:l.visible,name:l.name,tiles,detail:l.detail?detail:undefined}
  })
  for(const f of p.fills) check(Array.isArray(f)&&f.length<=2048&&f.every(v=>integer(v,0,p.inks.length-1)),'邊界填色')
  const maxKeys=layers.map(l=>{
    const pages=[l.tiles,...(l.recipe?.guides??[]),l.recipe?.area??{},l.recipe?.sketch??{}]
    return Math.max(-1,...pages.map(m=>Math.max(-1,...Object.keys(m).map(Number))))
  })
  const sheets=p.sheets.map((s):Sheet=>{
    check(s&&title(s.name,64)&&(s.cut?integer(s.ox,-8192,8192)&&integer(s.oy,-8192,8192):integer(s.ox/64,0,127)&&integer(s.oy/64,0,127)),'世界名稱或位置')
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
    const mask=(id:number)=>{
      const m=ref(masks,id)
      check(ends[id]<fill.length,'遮罩邊界')
      return m
    }
    const named=s.named?.map(n=>{
      check(title(n.name,96),'選區名稱')
      return {name:n.name,mask:mask(n.mask),anchor:parseAnchor(n.anchor,s.w,s.h)}
    })
    const zones:Zone[]|undefined=s.zones?.map(z=>{
      check(title(z.name,96)&&integer(z.fields,1,255)&&typeof z.enabled==='boolean'&&
        typeof z.manual==='boolean'&&typeof z.generation==='boolean'&&(z.manual||z.generation),'保護區設定')
      return {name:z.name,mask:mask(z.mask),fields:z.fields,enabled:z.enabled,manual:z.manual,generation:z.generation}
    })
    const selection=s.selection===undefined?undefined:mask(s.selection)
    const trace=s.trace===undefined?undefined:mask(s.trace)
    const {origin,lastKind}=s
    if(origin!==undefined)check(origin&&[origin.x,origin.y].every(v=>integer(v,-1e9,1e9))&&
      [origin.w,origin.h].every(v=>integer(v,1,1e9))&&title(origin.seed,128),'地理原點')
    if(lastKind!==undefined)check(['ridge','river','shore','terrain','plants'].includes(lastKind),'連動來源')
    const padding=s.padding===undefined?undefined:mask(s.padding)
    if(padding)check(Object.values(padding).every(page=>page.every(v=>v<p.inks.length)),'裁切填色')
    const retained=s.retained===undefined?undefined:ref(layers,s.retained)
    if(s.retained!==undefined)check(retained?.kind==='layer'&&maxKeys[s.retained]<fill.length,'保護底圖')
    let generation:Sheet['generation']
    if(s.generation!==undefined){
      const {mode,keep,controls,water,lakes}=s.generation
      check(['guided','faithful','free'].includes(mode)&&integer(keep,0,255)&&typeof water==='boolean'&&
        integer(lakes,0,100)&&controls?.version==='0.6.11'&&!controls.terrain&&!controls.workshop&&!controls.adjust,
        '世界生成設定')
      generation={mode,keep,controls:engine.generate.baseSettings(controls),water,lakes}
    }
    return {origin,trace,lastKind,w:s.w,h:s.h,ox:s.ox,oy:s.oy,name:s.name,active:s.active,layers:list,fill,
      cut:s.cut,retained,padding,selection,named,zones,generation}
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
  const brush=parseBrush(b,p.version<3)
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
  return {present,past,future,view,brush,picture,base:p.base,book:p.book}
}
