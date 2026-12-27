import { engine, type Variant } from '../engine'
import type { Settings } from '../settings/types'
import { extend, reader, visible, type Layer, type Sheet, type Tiles } from '../editor/model'
import { layerLimit } from '../editor/layerOps'
import { baseInk, catalog, isSea } from '../editor/catalog'
import { estimatedZ } from '../editor/brushTypes'
import { getMask, limits, pack, setCell, setMask, type Cell } from '../editor/area'
import { conflicts } from '../editor/protection'
import { clamp } from '../editor/nature/landUtil'
import { relief } from './extendLand'
import { water } from './extendWater'
import { climate } from './extendLife'

export const styles={auto:'自動延續',land:'延續大陸',ocean:'延續海洋',continent:'新大陸',islands:'群島',mountain:'山系',custom:'自訂'}
export type Extension={
  edges:[number,number,number,number]
  style:keyof typeof styles
  blend:'keep'|'seam'|'link'
  band:number
  seed:string
  land:number
  relief:number
  scale:number
}
export function defaultsExtension(sheet:Sheet,seed:string):Extension {
  const east=sheet.w<8192&&(sheet.w+64)*sheet.h<=2048*4096
  return {edges:east?[0,1,0,0]:[1,0,0,0],style:'auto',blend:'keep',band:12,
    seed:sheet.origin?.seed??seed,land:54,relief:50,scale:50}
}

export interface Grid {
  w:number,h:number
  left:number,right:number,bottom:number,top:number // 內含四個邊界
  origin:NonNullable<Sheet['origin']>
  o:Extension,key:number,span:number
  read:(i:number)=>Cell
  z:Uint16Array,wet:Uint8Array
  inside:(x:number,y:number)=>boolean
  distance:(x:number,y:number)=>number
  progress:(n:number)=>void
}

function newLayer(s:Sheet):Layer {
  if(s.layers.length>=layerLimit)throw Error('自然延伸需要一個新圖層。請先合併或刪除一個圖層。')
  let n=1
  while(s.layers.some(l=>l.id==='extend-'+n||l.recipe?.sources.includes('extend-'+n)||l.name==='自然延伸 '+n))n++
  return {id:'extend-'+n,name:'自然延伸 '+n,visible:true,locked:false,kind:'layer',parent:null,tiles:{}}
}

// 原世界透過 model.extend 整塊平移。後續計算只讀原資料，所有差異另寫入一張新圖層。
export function extension(old:Sheet,v:Pick<Variant,'data'|'land'|'z'|'wet'>,settings:Settings,o:Extension,
  progress:(n:number)=>void=()=>{},oldLocks?:Tiles) {
  const layer=newLayer(old),before=extend(old,...o.edges,1)
  const {w,h}=before,[north,east,south,west]=o.edges
  const left=west*64,bottom=south*64,top=bottom+old.h-1,right=left+old.w-1
  const seed=o.seed.trim()?o.seed:old.origin?.seed??settings.seed
  if(!seed.trim()||seed.length>64||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(seed))throw Error('延伸種子最多 64 字，不可含有控制字元。')
  const origin=before.origin={x:left,y:bottom,w:old.w,h:old.h,...before.origin,seed}
  const key=(engine.core as unknown as {seed:(c:{seed:string},name:string)=>number}).seed({seed},'extend')
  const span=clamp(Math.min(origin.w,origin.h)*.32,40,155)
  const z=new Uint16Array(w*h),wet=new Uint8Array(w*h)
  const read=reader(before,v)
  const inside=(x:number,y:number)=>x>=left&&x<=right&&y>=bottom&&y<=top
  const distance=(x:number,y:number)=>Math.min(east?right-x:Infinity,west?x-left:Infinity,
    north?top-y:Infinity,south?y-bottom:Infinity)
  let trees=0
  for(let y=bottom;y<=top;y++)for(let i=y*w+left;i<=y*w+right;i++){
    const c=read(i)
    if(c.plant)trees++
    wet[i]=c.wet??0
    if(c.wet||!isSea(c.ink))z[i]=Math.max(1,c.z??(c.wet?240:estimatedZ[baseInk(c.ink)]??1200))
  }
  progress(.08)
  const g:Grid={w,h,left,right,bottom,top,origin,o,key,span,read,z,wet,inside,distance,progress}
  const changed:Tiles={},blocked:Tiles={},notes:string[]=[]
  const layers:Layer[]=[],guides:{mask:Tiles,bit:number}[]=[]
  for(const l of before.layers)if(l.kind==='layer'&&visible(before,l)){
    const auto=l.recipe||/^(world|geo|extend)-\d+$/.test(l.id)
    if(!auto||l.locked||l.parent&&before.layers.find(p=>p.id===l.parent)?.locked)layers.push(l)
    l.recipe?.guides.forEach((mask,j)=>{if(Object.keys(mask).length)guides.push({mask,bit:1<<j})})
  }
  if(before.retained)layers.push(before.retained)
  const guards=limits(before,'generation')
  const locked=(i:number,c:Cell)=>{
    if(catalog[c.ink].experimental||layers.some(l=>getMask(l.tiles,i,w)))return 255
    if(oldLocks&&getMask(oldLocks,(Math.floor(i/w)-bottom)*old.w+i%w-left,old.w))return 255
    let fields=getMask(guards,i,w)
    for(const guide of guides)if(getMask(guide.mask,i,w)===101)fields|=guide.bit
    return fields
  }
  relief(g,locked,blocked)
  progress(.43)
  const connections=water(g,before,settings)
  if(connections)notes.push('已銜接 '+connections+' 處跨界河道。')
  progress(.55)
  let planted=0
  climate(g,settings,(i,c)=>{
    if(inside(i%w,Math.floor(i/w))){
      const a=read(i)
      if(a.ink===c.ink&&pack(a)===pack(c))return
      const fields=locked(i,a)
      if(conflicts(a,c,fields)||((fields&2)&&a.z!==c.z)){
        setMask(blocked,i,w)
        return
      }
      if(a.plant)trees--
    }
    if(c.plant)planted++
    setCell(layer,i,w,c)
    setMask(changed,i,w)
  })
  // 只稀疏新生成的植被，等距抽樣避免在最後算到的一側突然出現大片空地。
  const room=Math.max(0,180000-trees)
  if(planted>room){
    let remainder=0
    for(const page of Object.values(layer.detail??{}))for(let j=0;j<4096;j++)if(page[j]&1){
      remainder+=room
      if(remainder>=planted)remainder-=planted
      else page[j]&=~1
    }
    notes.push('為符合匯出上限，已稀疏新生成的植被。')
  }
  const sheet:Sheet={...before,layers:[layer,...before.layers],active:layer.id,trace:undefined,lastKind:undefined}
  progress(1)
  return {sheet,before,changed,blocked,notes}
}
