import { reader, visible, type Tiles } from '../editor/model'
import { getMask, limits, pack, setMask, unpack, type Cell } from '../editor/area'
import { baseInk, catalog, isSea } from '../editor/catalog'
import { conflicts } from '../editor/protection'
import { estimatedZ } from '../editor/brushTypes'
import { bounds } from '../editor/selection'
import { keys, scopeOf, localLimit, type Request, type Window } from './types'

function region(r:Request,source:Tiles|undefined,notes:string[]):Window {
  const {sheet:{w,h},options:o}=r
  if(w*h<=localLimit)return {x:0,y:0,w,h}
  if(!source||!r.repair&&r.page==='link'&&keys.some(m=>o.enabled[m]&&['world','mainland'].includes(scopeOf(o,m))))
    throw Error('全圖分析、整塊大陸連動限 299 區塊。大型工程請框選局部，改用嚴格、銜接、半徑或自動追蹤。')
  const {x0,x1,y0,y1}=bounds(source,w)
  const pad=64+Math.max(o.radius,o.seam)
  const x=Math.max(0,x0-pad),y=Math.max(0,y0-pad)
  const box={x,y,w:Math.min(x1+1+pad,w)-x,h:Math.min(y1+1+pad,h)-y}
  if(box.w*box.h>localLimit)throw Error('含周邊參考超過 299 區塊，請縮小選區或分次預覽。')
  notes.push('局部分析 '+box.w+' × '+box.h+' 格，流域、氣候、追蹤與評分僅涵蓋此分區，分區外不寫入。')
  return box
}

export function grid(r:Request,notes:string[]) {
  const {sheet:s,base,options:o}=r
  let source=o.source==='world'?undefined:s[o.source]
  if(r.repair){
    source={}
    for(const i of r.repair.cells)setMask(source,i,s.w)
  }else if(o.source!=='world'&&!source)throw Error('請先建立選區或繪製地形。')
  if(source&&bounds(source,s.w).x1<0)throw Error('範圍內沒有地格。')
  const area=region(r,source,notes),{w,h}=area,n=w*h
  const global=(i:number)=>(area.y+Math.floor(i/w))*s.w+area.x+i%w
  const raw=reader(s,base)
  const ink=new Uint8Array(n),z=new Uint16Array(n),land=new Uint8Array(n),wet=new Uint8Array(n)
  const records=new Uint32Array(n),locked=new Uint8Array(n),estimated=new Uint8Array(n),focus=new Uint8Array(n)
  const touched=new Uint8Array(n),failed=new Uint8Array(n)
  const zones=limits(s,'generation')
  const immutable:Tiles[]=[],guides:{mask:Tiles,field:number}[]=[]
  if(s.retained)immutable.push(s.retained.tiles)
  for(const l of s.layers)if(l.kind==='layer'&&visible(s,l)){
    if(l.locked||l.parent&&s.layers.find(v=>v.id===l.parent)?.locked||
      o.preserve&&!l.recipe&&!/^(world|geo|extend)-\d+$/.test(l.id))immutable.push(l.tiles)
    l.recipe?.guides.forEach((mask,j)=>{if(Object.keys(mask).length)guides.push({mask,field:1<<j})})
  }
  function write(i:number,c:Cell) {
    records[i]=pack(c)
    ink[i]=c.ink
    wet[i]=c.wet??0
    land[i]=Number(!!c.wet||!isSea(c.ink))
    z[i]=land[i]?c.z??(c.wet?240:estimatedZ[baseInk(c.ink)]??1200):0
    estimated[i]=Number(!!land[i]&&c.z===null)
  }
  for(let i=0;i<n;i++){
    const j=global(i),c=raw(j)
    write(i,c)
    focus[i]=source?getMask(source,j,s.w):255
    let fields=getMask(zones,j,s.w)
    if(catalog[c.ink]?.experimental||r.oldLocks&&getMask(r.oldLocks,j,s.w))fields=255
    for(const l of immutable)if(getMask(l,j,s.w)){fields=255;break}
    for(const g of guides)if(getMask(g.mask,j,s.w)===101)fields|=g.field
    locked[i]=fields
  }
  const read=(i:number)=>unpack(ink[i],records[i])
  const allowed=(i:number,c:Cell)=>{
    if(!locked[i])return true
    const old=raw(global(i))
    return !(locked[i]&2&&old.z!==c.z)&&!conflicts(old,c,locked[i])
  }
  const put=(i:number,c:Cell)=>{
    if(!allowed(i,c)){failed[i]=1;return false}
    write(i,c)
    touched[i]=1
    return true
  }
  return {area,w,h,n,global,raw,read,allowed,put,ink,z,land,wet,records,locked,estimated,focus,touched,failed}
}
export type Grid=ReturnType<typeof grid>

// 四向距離不穿越左右邊界。傳入非零集合時，輸出到最近集合元素的格數。
export function distance(set:Uint8Array,w:number) {
  const d=new Uint16Array(set.length).fill(30000)
  for(let i=0;i<d.length;i++)d[i]=set[i]?0:Math.min(i%w?d[i-1]+1:30000,i>=w?d[i-w]+1:30000)
  for(let i=d.length-1;i>=0;i--)d[i]=Math.min(d[i],(i+1)%w?d[i+1]+1:30000,i+w<d.length?d[i+w]+1:30000)
  return d
}
