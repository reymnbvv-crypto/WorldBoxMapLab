import { engine, type GameMap } from '../engine'
import { baseInk, depthInk, inks, isSea } from '../editor/catalog'
import { estimatedZ } from '../editor/brushTypes'
import { getMask, limits, setMask, type Cell } from '../editor/area'
import { fresh, groundInk, reader, usesSource, visible, type Tiles } from '../editor/model'
import { visit } from '../editor/constraints'
import { resizeSheet } from './resize'
import { shift, type Base, type Request } from './plan'

const oldTools=engine as unknown as {remodel:{mask:(b:{w:number,h:number},guards:unknown[])=>Uint8Array}}
const height=(cell:Cell)=>Math.min(16640,Math.max(0,Math.round(cell.z??estimatedZ[baseInk(cell.ink)]??1200)))
const dry=(cell:Cell)=>Number(!!cell.wet||!isSea(cell.ink))

// 所有底圖（含已裁切、已擴充或純手繪）轉到同一個座標系。與圖層一起採格心取樣。
export function surface(r:Request,notes:string[],migrate:boolean) {
  const {current:v,plan:p}=r
  const w=r.settings.width*64,h=r.settings.height*64,n=w*h
  const old=r.sheet??fresh(v.data.name,v.data.w,v.data.h)
  const [dx,dy]=shift(p,old.w,old.h,w,h)
  const resize=w!==old.w||h!==old.h
  const blank=!usesSource(old)
  const work=r.previous.workshop as {guards?:unknown[]}|undefined
  let zones=old.zones
  if(!blank&&migrate&&(work?.guards?.length||r.lockedIslands?.length)){
    const mask:Tiles={}
    const held=oldTools.remodel.mask(v.data,work?.guards??[])
    for(const body of r.lockedIslands??[])for(const i of body)held[i]=1
    for(let i=0;i<held.length;i++)if(held[i]){
      const x=i%v.data.w+old.ox,y=Math.floor(i/v.data.w)+old.oy,j=y*old.w+x
      if(x>=0&&y>=0&&x<old.w&&y<old.h&&!groundInk(old,j))setMask(mask,j,old.w)
    }
    if(Object.keys(mask).length){
      zones=[...zones??[],{name:'地圖調整保護區與鎖定島嶼',manual:false,generation:true,fields:255,enabled:true,mask}]
      notes.push('原有保護圈和鎖定島嶼已轉為生成保護區。')
    }
  }
  const sheet=resizeSheet({...old,zones},w,h,p.method,dx,dy)
  const base=reader(old,v,true)
  const z=new Uint16Array(n),land=new Uint8Array(n),wet=new Uint8Array(n)
  const depth=new Uint16Array(n),tiles=new Uint16Array(n),ice=new Set<number>(),plants=new Uint8Array(n)
  const map:string[]=[],ids=new Map<number,number>()
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const a=p.method==='frame'?x-dx:Math.floor((x+.5)*old.w/w)
    const b=p.method==='frame'?y-dy:Math.floor((y+.5)*old.h/h)
    const i=y*w+x,j=b*old.w+a
    const covered=a>=0&&a<old.w&&b>=0&&b<old.h
    const cell=covered?base(j):{ink:1,ice:false,plant:false,z:null,wet:0}
    if(!ids.has(cell.ink))ids.set(cell.ink,map.push(inks[cell.ink])-1)
    tiles[i]=ids.get(cell.ink)!
    if(cell.ice)ice.add(i)
    if(cell.plant)plants[i]=1
    land[i]=dry(cell)
    wet[i]=cell.wet??0
    z[i]=land[i]?height(cell):0
    if(!land[i]){
      const k=(b-old.oy)*v.data.w+a-old.ox
      const known=covered&&!groundInk(old,j)&&!v.land[k]?v.terrain?.depth?.[k]:undefined
      depth[i]=known??[0,3000,1000,100][depthInk(cell.ink)]
    }
  }
  const data:GameMap={w,h,tiles,ice,plants,name:old.name,map}
  const before:Base={land,data,wet,z}
  const mask=limits(sheet,'generation')
  const fixed=new Uint8Array(n),holdHeight=new Uint8Array(n),coast=land.slice(),heights=z.slice()
  const locked=new Uint8Array(n)
  for(const l of sheet.layers)if(visible(sheet,l)&&(l.locked||sheet.layers.some(g=>g.id===l.parent&&g.locked)))
    visit(l.tiles,w,i=>{locked[i]=1})
  const read=reader(sheet,before)
  for(let i=0;i<n;i++){
    const outside=p.selection&&(!sheet.selection||!getMask(sheet.selection,i,w))
    const fields=outside||locked[i]?255:p.keep|getMask(mask,i,w)
    const paint=read(i)
    // 含手繪地形的海岸與主脊也為下游的水文、生態提供依據。
    if(blank||p.policy==='rebuild'||locked[i]||fields===255){
      coast[i]=dry(paint)
      heights[i]=coast[i]?height(paint):0
    }
    fixed[i]=+!!(fields&1||coast[i]&&fields&2||!coast[i]&&fields&4)
    holdHeight[i]=+!!(fields&2)
  }
  if(resize)notes.push('尺寸 '+old.w+' × '+old.h+' → '+w+' × '+h+' 格。'+(p.method==='scale'?
    '以格心重新取樣，合併的細格可能無法同時保留。':'原點位移 ('+dx+', '+dy+')。裁掉的內容可用復原取回。'))
  return {sheet,before,coast,heights,depth,holdHeight,fixed}
}
export type Surface=ReturnType<typeof surface>
