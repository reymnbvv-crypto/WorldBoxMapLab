import { engine, type GameMap } from '../engine'
import { measure, type Measured } from '../saves/codec'

// 0 表示透明，1 起為工程格式 v1 的筆色。使用遊戲的地格字串，不能用各張地圖自己的索引。
export const inks = ['', 'deep_ocean','close_ocean','shallow_waters','sand','soil_low:grass_low',
  'soil_high:grass_high','hills','mountains','summit']
for (const code of engine.biomes.codes.flat()) {
  if (engine.ecology.assets.has(code) && !inks.includes(code)) inks.push(code)
}
export const inkInfo = inks.map(code => engine.palette.info(code))
export const land = 5, sea = 1
export type Tiles = Record<number, Uint8Array>
export interface Layer {
  id:string
  name:string
  visible:boolean
  locked:boolean
  kind:'layer'|'group'
  parent:string|null
  tiles:Tiles
}
export interface Sheet {
  name:string
  w:number
  h:number
  ox:number
  oy:number
  fill:number[] // 每 64×64 區塊的底色，0 使用底圖
  layers:Layer[]
  active:string
}
export interface Brush {
  tool:'paint'|'erase'|'release'|'sample'
  ink:number
  size:number
  shape:'circle'|'square'|'diamond'
  penOnly:boolean
}
export const defaultBrush:Brush={tool:'paint',ink:land,size:1,shape:'circle',penOnly:false}
export const initialView = (w:number,h:number) => ({cx:w/2,cy:h/2,zoom:1,grid:false})
export type View = ReturnType<typeof initialView>
export function dimensions(w:number,h:number) {
  if (![w,h].every(n=>Number.isInteger(n)&&n>=1&&n<=128)||w*h>2048)
    throw Error('每邊可設 1～128 區塊，總計最多 2,048 區塊。')
}
export function fresh(name:string,w:number,h:number,ink=0):Sheet {
  dimensions(w/64,h/64)
  return {name,w,h,ox:0,oy:0,fill:Array(w*h/4096).fill(ink),active:'first',
    layers:[{id:'first',name:'手繪 1',kind:'layer',parent:null,visible:true,locked:false,tiles:{}}]}
}
export const activeLayer=(s:Sheet)=>s.layers.find(l=>l.id===s.active)!
export function visible(s:Sheet,l:Layer) {
  return l.visible && (!l.parent || !!s.layers.find(p=>p.id===l.parent)?.visible)
}
export function writable(s:Sheet,l:Layer) {
  return l.kind==='layer' && visible(s,l) && !l.locked && (!l.parent || !s.layers.find(p=>p.id===l.parent)?.locked)
}

// 歷史共用未改動區塊。每次落筆只複製命中的區塊，不複製整張地圖。
export function paint(s:Sheet,indices:Uint32Array,value:number,release=false) {
  let changed=false
  const layers=s.layers.map(l=>{
    if ((!release && l.id!==s.active)||!writable(s,l)) return l
    const old=l.tiles
    const edits:Tiles={}
    const cols=s.w/64
    for (const i of indices) {
      const x=i%s.w, y=Math.floor(i/s.w)
      const k=(y>>6)*cols+(x>>6), j=(y&63)*64+(x&63)
      if ((old[k]?.[j]??0)===value) continue
      const page=edits[k]??(edits[k]=old[k]?.slice()??new Uint8Array(4096))
      page[j]=value
    }
    if (!Object.keys(edits).length) return l
    const tiles={...old,...edits}
    if (!value) for (const k in edits) if (!edits[k].some(Boolean)) delete tiles[k]
    changed=true
    return {...l,tiles}
  })
  return changed?{...s,layers}:s
}
const counts=new WeakMap<Uint8Array,number>()
export function count(tiles:Tiles) {
  let n=0
  for (const a of Object.values(tiles)) {
    if (!counts.has(a)) counts.set(a,a.reduce((sum,x)=>sum+Number(!!x),0))
    n+=counts.get(a)!
  }
  return n
}

export function extend(s:Sheet,n:number,e:number,south:number,west:number,ink:number) {
  if (![n,e,south,west].every(v=>Number.isInteger(v)&&v>=0)||!(n+e+south+west)) throw Error('請至少向外增加一個區塊。')
  const cols=s.w/64, w=cols+west+e, h=s.h/64+n+south
  dimensions(w,h)
  const to=(k:number)=>(Math.floor(k/cols)+south)*w+west+k%cols
  const fill=Array<number>(w*h).fill(ink)
  s.fill.forEach((x,k)=>{fill[to(k)]=x})
  return {...s,w:w*64,h:h*64,ox:s.ox+west*64,oy:s.oy+south*64,fill,layers:s.layers.map(l=>{
    const tiles:Tiles={}
    for (const key in l.tiles) tiles[to(+key)]=l.tiles[key]
    return {...l,tiles}
  })}
}

// 工坊、預覽、統計、匯出共用相同的合成規則。底圖保持唯讀，擦除時連同冰雪和植被復原。
export function composite(s:Sheet,source:GameMap,baseOnly=false):Measured {
  const {w,h,ox,oy,fill}=s
  const useBase=fill.includes(0)
  const map=useBase?source.map.slice():[], ids=inks.map(code=>map.indexOf(code))
  function id(ink:number) {
    if (ids[ink]<0) ids[ink]=map.push(inks[ink])-1
    return ids[ink]
  }
  const tiles=new Uint16Array(w*h), ice=new Set<number>(), plants=new Uint8Array(w*h)
  const start=(k:number)=>Math.floor(k/(w/64))*64*w+k%(w/64)*64
  for (let k=0;k<fill.length;k++) {
    const offset=start(k), ink=fill[k]
    for(let y=offset;y<offset+w*64;y+=w) {
      if (ink) tiles.fill(id(ink),y,y+64)
      else {
        const i=(Math.floor(y/w)-oy)*source.w+y%w-ox
        tiles.set(source.tiles.subarray(i,i+64),y)
        if (source.plants) plants.set(source.plants.subarray(i,i+64),y)
      }
    }
  }
  if (useBase) for (const i of source.ice) ice.add((Math.floor(i/source.w)+oy)*w+i%source.w+ox)
  if (!baseOnly) for (const l of [...s.layers].reverse()) {
    if (l.kind!=='layer'||!visible(s,l)) continue
    for (const key in l.tiles) {
      const a=l.tiles[key], offset=start(+key)
      for (let j=0;j<4096;j++) if (a[j]) {
        const i=offset+(j>>6)*w+(j&63)
        tiles[i]=id(a[j])
        plants[i]=0
        ice.delete(i)
      }
    }
  }
  const data={w,h,name:s.name,map,tiles,ice,plants,plantCount:plants.reduce((a,b)=>a+b,0),version:17,generated:true}
  return measure(data)
}
