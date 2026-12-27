import { remap, type Recipe } from './nature/recipe'
import { type Detail, type Zone, type Cell, block, getMask, plain, readLayer } from './area'
import type { GameMap, Variant } from '../engine'
import type { Reconstruction } from '../settings/types'
import type { Anchor } from './smartTypes'
import { measure, type Measured } from '../saves/codec'

import { inks } from './catalog'
import { defaultPrecision, type Precision } from './brushTypes'
import { shiftPath, type TerrainPath } from './path'
export { inks, inkInfo } from './catalog'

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
  detail?:Detail
  path?:TerrainPath
  recipe?:Recipe
}
export interface Rect {x:number,y:number,w:number,h:number}
export interface Sheet {
  origin?:{x:number,y:number,w:number,h:number,seed:string}
  trace?:Tiles
  lastKind?:import('../geo/trace').EditKind
  name:string
  w:number
  h:number
  ox:number
  oy:number
  fill:number[] // 每 64×64 區塊的底色，0 使用底圖
  layers:Layer[]
  active:string
  selection?:Tiles
  named?:{name:string,mask:Tiles,anchor?:Anchor}[]
  zones?:Zone[]
  // 裁切後，生成底圖可只剩下不對齊區塊的長方形，其餘是固定填色。
  cut?:Rect
  padding?:Tiles
  retained?:Layer
  // 另建生成圖層時，仍須保留原始底圖的快照與參數。
  generation?:Pick<Reconstruction,'mode'|'keep'|'controls'> & {water:boolean,lakes:number}
}
export interface Brush {
  tool:'paint'|'erase'|'release'|'sample'
  ink:number
  size:number
  shape:'circle'|'square'|'diamond'|'ellipse'
  precision:Precision
  penOnly:boolean
}
export const defaultBrush:Brush={tool:'paint',ink:land,size:1,shape:'circle',penOnly:false,precision:defaultPrecision}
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
  return l.kind==='layer' && !l.path && !l.recipe && visible(s,l) && !l.locked && (!l.parent || !s.layers.find(p=>p.id===l.parent)?.locked)
}

// 歷史共用未改動區塊。每次落筆只複製命中的區塊，不複製整張地圖。
export function paint(s:Sheet,indices:Uint32Array,value:number,release=false) {
  let changed=false
  const layers=s.layers.map(l=>{
    if ((!release && l.id!==s.active)||!writable(s,l)) return l
    const old=l.tiles
    const edits:Tiles={}
    const detail:Detail={}
    const cols=s.w/64
    for (const i of indices) {
      const x=i%s.w, y=Math.floor(i/s.w)
      const k=(y>>6)*cols+(x>>6), j=(y&63)*64+(x&63)
      if ((old[k]?.[j]??0)===value&&!l.detail?.[k]?.[j]) continue
      if(l.detail?.[k]?.[j]) {
        const info=detail[k]??(detail[k]=l.detail[k].slice())
        info[j]=0
      }
      const page=edits[k]??(edits[k]=old[k]?.slice()??new Uint8Array(4096))
      page[j]=value
    }
    if (!Object.keys(edits).length) return l
    const tiles={...old,...edits}
    if (!value) for (const k in edits) if (!edits[k].some(Boolean)) delete tiles[k]
    changed=true
    if(!Object.keys(detail).length) return {...l,tiles}
    const rest={...l.detail,...detail}
    for(const k in detail) if(!detail[k].some(Boolean))delete rest[k]
    return {...l,tiles,detail:rest}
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
  function shift<T>(pages:Record<number,T>) {
    const moved:Record<number,T>={}
    for(const k in pages) moved[to(+k)]=pages[k]
    return moved
  }
  const relocate=(l:Layer)=>({...l,tiles:shift(l.tiles),detail:l.detail&&shift(l.detail),
    recipe:l.recipe&&remap(l.recipe,shift),path:l.path&&shiftPath(l.path,west*64,south*64)})
  const origin=s.origin&&{...s.origin,x:s.origin.x+west*64,y:s.origin.y+south*64}
  return {...s,origin,trace:s.trace&&shift(s.trace),w:w*64,h:h*64,ox:s.ox+west*64,oy:s.oy+south*64,fill,layers:s.layers.map(relocate),
    selection:s.selection&&shift(s.selection),
    named:s.named?.map(n=>({...n,mask:shift(n.mask),anchor:n.anchor&&{
      ...n.anchor,x:n.anchor.x+west*64,y:n.anchor.y+south*64}})),
    zones:s.zones?.map(z=>({...z,mask:shift(z.mask)})),
    retained:s.retained&&relocate(s.retained),padding:s.padding&&shift(s.padding),
    cut:s.cut&&{...s.cut,x:s.cut.x+west*64,y:s.cut.y+south*64}}
}

export const usesSource=(s:Sheet)=>!!s.cut||s.fill.includes(0)
export function contains(r:Rect,x:number,y:number) {
  return x>=r.x&&y>=r.y&&x<r.x+r.w&&y<r.y+r.h
}
export function groundInk(s:Sheet,i:number) {
  if(s.cut&&contains(s.cut,i%s.w,Math.floor(i/s.w))) return 0
  return (s.padding&&getMask(s.padding,i,s.w))||s.fill[block(i,s.w)]
}

// 讀取保留的高程與河湖類型。普通手繪只有地格，不能由顏色反推原始高程。
export function reader(s:Sheet,v:Pick<Variant,'data'|'z'|'land'|'wet'>,baseOnly=false) {
  const data=v.data,colors=data.map.map(code=>inks.indexOf(code))
  const layers=baseOnly?[]:s.layers.filter(l=>l.kind==='layer'&&visible(s,l))
  if(s.retained) layers.push(s.retained)
  return (i:number):Cell=>{
    for(const l of layers){
      const c=readLayer(l,i,s.w)
      if(c)return c
    }
    const fill=groundInk(s,i)
    if(fill)return plain(fill)
    const j=(Math.floor(i/s.w)-s.oy)*data.w+i%s.w-s.ox
    return {ink:colors[data.tiles[j]],z:v.land[j]?v.z[j]:null,wet:v.wet[j],
      plant:!!data.plants?.[j],ice:data.ice.has(j)}
  }
}

// 工坊、預覽、統計、匯出共用相同的合成規則。底圖保持唯讀，擦除時連同冰雪和植被復原。
export function composite(s:Sheet,source:GameMap,baseOnly=false):Measured {
  const {w,h,ox,oy,fill,cut}=s
  const useBase=usesSource(s)
  const map=useBase?source.map.slice():[], ids=inks.map(code=>map.indexOf(code))
  function id(ink:number) {
    if (ids[ink]<0) ids[ink]=map.push(inks[ink])-1
    return ids[ink]
  }
  const tiles=new Uint16Array(w*h), ice=new Set<number>(), plants=new Uint8Array(w*h)
  const start=(k:number)=>Math.floor(k/(w/64))*64*w+k%(w/64)*64
  for (let k=0;k<fill.length;k++) {
    const offset=start(k), ink=fill[k]
    if (ink) for(let y=offset;y<offset+w*64;y+=w) tiles.fill(id(ink),y,y+64)
    const pad=s.padding?.[k]
    if(pad)for(let j=0;j<4096;j++) if(pad[j])tiles[offset+(j>>6)*w+(j&63)]=id(pad[j])
  }
  if (useBase) {
    const r=cut??{x:ox,y:oy,w:source.w,h:source.h}
    for(let y=r.y;y<r.y+r.h;y++) {
      const i=(y-oy)*source.w+r.x-ox,dest=y*w+r.x
      tiles.set(source.tiles.subarray(i,i+r.w),dest)
      if(source.plants)plants.set(source.plants.subarray(i,i+r.w),dest)
    }
    for(const i of source.ice) {
      const x=i%source.w+ox,y=Math.floor(i/source.w)+oy
      if(contains(r,x,y))ice.add(y*w+x)
    }
  }
  const stack=baseOnly?[]:s.layers.filter(l=>l.kind==='layer'&&visible(s,l)).reverse()
  if (s.retained) stack.unshift(s.retained)
  for (const l of stack) {
    for (const key in l.tiles) {
      const a=l.tiles[key], offset=start(+key), detail=l.detail?.[key]
      for (let j=0;j<4096;j++) if (a[j]) {
        const i=offset+(j>>6)*w+(j&63), d=detail?.[j]??0
        tiles[i]=id(a[j])
        plants[i]=d&1
        if(d&2)ice.add(i)
        else ice.delete(i)
      }
    }
  }
  const data={w,h,name:s.name,map,tiles,ice,plants,plantCount:plants.reduce((a,b)=>a+b,0),version:17,generated:true}
  return measure(data)
}
