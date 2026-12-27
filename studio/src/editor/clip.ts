import { isSea } from './catalog'
import { activeLayer, count, visible, writable, paint, type Layer, type Sheet, type Tiles } from './model'
import { block, getMask, limits, pack, plain, readLayer, setCell, setMask, type Cell, type Zone } from './area'
import { combinePaste, conflicts } from './protection'
import { layerLimit } from './layerOps'

export type Source='visible'|'layer'|'group'|'base'
export type Mode='all'|'land'|'water'
export interface CopyOptions {
  source:Source
  structure:boolean
  fields:number
  zones:boolean
}
export interface Fragment {
  x:number
  y:number
  w:number
  h:number
  name:string
  mask:Tiles
  layers:Layer[]
  zones:Zone[]
  fields:number
}
export interface Target {
  sheet:Sheet
  read:(index:number)=>Cell
  readBase:(index:number)=>Cell
  ignore:boolean
}
export interface Transform {
  // 未旋轉前的原點，旋轉保持中心，避免奇偶長寬交錯時每轉一次偏移半格。
  x:number
  y:number
  angle:number
  scale:number
  flipX:boolean
  flipY:boolean
  mode:Mode
  fields:number
}
export const stride=(width:number)=>Math.ceil(width/64)*64
export const clipBytes=64*1024*1024
const large='這份地形超過 64 MiB，請縮小範圍、減少圖層或改用合成結果。'
const uid=()=>crypto.getRandomValues(new Uint32Array(4)).join('-')
const blank=(name:string):Layer=>({id:uid(),kind:'layer',name,visible:true,locked:false,parent:null,tiles:{}})
const eq=(a:Cell,b:Cell)=>a.ink===b.ink&&pack(a)===pack(b)

// 只走訪選區內非零的地格。可讀取跨越多個區塊、中央中空的地形片段。
function visit(mask:Tiles,w:number,fn:(x:number,y:number,value:number)=>void) {
  const cols=w>>6
  for (const key in mask) {
    const page=mask[key],x=(+key%cols)*64,y=Math.floor(+key/cols)*64
    for(let i=0;i<4096;i++) if(page[i]) fn(x+(i&63),y+(i>>6),page[i])
  }
}
function budget() {
  let used=0
  const check=(amount:number)=>{
    used+=amount
    if(used>clipBytes)throw Error(large)
  }
  function write(layer:Layer,i:number,w:number,c:Cell) {
    const k=block(i,w)
    if(!layer.tiles[k])check(4096)
    if(!layer.detail?.[k]&&pack(c))check(16384)
    setCell(layer,i,w,c)
  }
  function mark(mask:Tiles,i:number,w:number,v:number) {
    if(!mask[block(i,w)])check(4096)
    setMask(mask,i,w,v)
  }
  return {write,mark}
}
function sourceLayers(s:Sheet,source:Source) {
  const current=activeLayer(s)
  if(source==='layer'){
    if(current.kind!=='layer')throw Error('請選取一個繪圖層，或將來源切換為目前群組。')
    return [current]
  }
  if(source==='group'){
    const id=current.kind==='group'?current.id:current.parent
    if(!id)throw Error('請先選取群組或群組中的圖層。')
    return s.layers.filter(l=>l.id===id||l.parent===id&&l.visible)
  }
  if(source==='base')return []
  return s.layers.filter(l=>visible(s,l))
}
function indexLayers(layers:Layer[]) {
  const index:Record<number,Layer[]>={}
  for(const l of layers) for(const k in l.tiles) (index[k]??=[]).push(l)
  return index
}
function newLayers(original:Layer[]) {
  const id=new Map(original.map(l=>[l.id,uid()]))
  return original.map((l):Layer=>({id:id.get(l.id)!,name:l.name,kind:l.kind,tiles:{},
    parent:l.parent?id.get(l.parent)??null:null,locked:l.locked,visible:true}))
}
export function capture(target:Target,opts:CopyOptions):Fragment {
  const {sheet:s,read,readBase}=target
  const {source,fields}=opts
  if(!s.selection||!count(s.selection))throw Error('請先選取要複製的地形。')
  if(!fields)throw Error('請至少勾選一項地理屬性。')
  let x=s.w,y=s.h,right=0,top=0
  visit(s.selection,s.w,(a,b)=>{
    x=Math.min(a,x);y=Math.min(b,y);right=Math.max(right,a);top=Math.max(top,b)
  })
  const w=right-x+1,h=top-y+1,width=stride(w),mask:Tiles={}
  const original=sourceLayers(s,source),keep=opts.structure&&source!=='base'
  const layers=keep?newLayers(original):[]
  const byId=new Map(original.map((l,i)=>[l.id,layers[i]]))
  const pages=indexLayers(original)
  const back=blank(keep?'底圖地形':'貼上地形')
  if(!keep||source==='visible')layers.push(back)
  const zones:Zone[]=opts.zones?(s.zones??[]).map(z=>({...z,mask:{}})):[]
  const {write,mark}=budget()
  visit(s.selection,s.w,(a,b,weight)=>{
    const i=b*s.w+a,j=(b-y)*width+a-x
    let present=false
    if(keep||source==='group'||source==='layer') {
      for(const l of pages[block(i,s.w)]??[]) {
        const cell=readLayer(l,i,s.w)
        if(!cell)continue
        write(keep?byId.get(l.id)!:back,j,width,cell)
        present=true
        if(!keep)break
      }
    }
    if(source==='visible'||source==='base') {
      const c=keep||source==='base'?readBase(i):read(i)
      if(c.ink<=0)throw Error('選區內有未知地格，請縮小選區後再複製。')
      write(back,j,width,c)
      present=true
    }
    if(!present)return
    mark(mask,j,width,weight)
    for(let n=0;n<zones.length;n++) {
      const amount=getMask(s.zones![n].mask,i,s.w)
      if(amount)mark(zones[n].mask,j,width,amount)
    }
  })
  if(!count(mask)) throw Error('這個來源在選區內沒有可複製的地格。')
  const parents=new Set(layers.filter(l=>Object.keys(l.tiles).length).map(l=>l.parent))
  const name=source==='group'?original[0].name:source==='layer'?activeLayer(s).name:'地形片段'
  return {x,y,w,h,name,fields,mask,zones:zones.filter(z=>count(z.mask)),
    layers:layers.filter(l=>l.kind==='group'?parents.has(l.id):Object.keys(l.tiles).length)}
}

export function startTransform(clip:Fragment,s:Sheet):Transform {
  const offset=(x:number,w:number,W:number)=>x+w<=W?x:Math.floor((W-w)/2)
  return {x:offset(clip.x,clip.w,s.w),y:offset(clip.y,clip.h,s.h),angle:0,scale:100,
    flipX:false,flipY:false,mode:'all',fields:clip.fields}
}
export function bounds(c:Fragment,t:Transform) {
  const angle=t.angle*Math.PI/180,cs=Math.cos(angle),sn=Math.sin(angle),scale=t.scale/100
  const w=Math.max(1,Math.round((c.w*Math.abs(cs)+c.h*Math.abs(sn))*scale))
  const h=Math.max(1,Math.round((c.h*Math.abs(cs)+c.w*Math.abs(sn))*scale))
  const x=t.x+Math.floor((c.w-w)/2),y=t.y+Math.floor((c.h-h)/2)
  return {x,y,w,h,cs,sn,scale}
}

// 從目的地格中心反查來源。直角旋轉和鏡射可逐格對應，任意角度使用最近鄰，不產生無效地格碼。
export function project(c:Fragment,t:Transform) {
  const {w,h,cs,sn,scale}=bounds(c,t)
  if(w*h>8388608||Math.max(w,h)>8192)throw Error('變形範圍超過編輯器容量，請縮小倍率。')
  const width=stride(c.w),pages=indexLayers(c.layers)
  const slots=new Uint32Array(w*h)
  let total=0,missing=0
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const dx=(i+.5-w/2)/scale,dy=(j+.5-h/2)/scale
    let x=Math.floor(cs*dx-sn*dy+c.w/2+1e-9)
    let y=Math.floor(sn*dx+cs*dy+c.h/2+1e-9)
    if(x<0||y<0||x>=c.w||y>=c.h) continue
    if(t.flipX)x=c.w-1-x
    if(t.flipY)y=c.h-1-y
    const src=y*width+x
    if(!getMask(c.mask,src,width))continue
    for(const l of pages[block(src,width)]??[]) {
      const cell=readLayer(l,src,width)
      if(!cell)continue
      if(t.mode==='all'||(t.mode==='water')===(isSea(cell.ink)||!!cell.wet)) {
        slots[j*w+i]=src+1
        if(cell.z===null||cell.wet===null) missing++
        total++
      }
      break
    }
  }
  return {w,h,width,pages,slots,total,missing}
}
export type Projection=ReturnType<typeof project>

export interface Changes {
  written:number
  skipped:number
  outside:number
  incompatible:number
  same:number
}
export type Draw=(x:number,y:number,c:Cell,blocked:boolean)=>void

// 預覽及提交共用規則。確認時才配置目的圖層，絕不修改來源的共享區塊。
export function place(target:Target,c:Fragment,t:Transform,geometry:Projection,draw?:Draw) {
  const {sheet:s,read,ignore}=target
  const {w,width,pages,slots}=geometry
  const {x,y}=bounds(c,t)
  const {write,mark}=budget()
  const guard=ignore?null:limits(s)
  const layers=newLayers(c.layers),byId=new Map(c.layers.map((l,i)=>[l.id,layers[i]]))
  const zones:Zone[]=c.zones.map(z=>({...z,mask:{}})),selection:Tiles={}
  const changes:Changes={written:0,skipped:0,outside:0,incompatible:0,same:0}
  for(let k=0;k<slots.length;k++) {
    const from=slots[k]-1
    if(from<0)continue
    const dx=x+k%w,dy=y+Math.floor(k/w)
    const outside=dx<0||dy<0||dx>=s.w||dy>=s.h
    const dest=dy*s.w+dx
    const attrs=guard&&!outside?getMask(guard,dest,s.w):0
    const original=!outside&&(attrs||t.fields!==255)?read(dest):null
    let top=true
    for(const l of pages[block(from,width)]) {
      const cell=readLayer(l,from,width)
      if(!cell)continue
      const after=original&&t.fields!==255?combinePaste(original,cell,t.fields):cell
      if(!after) {
        if(top) {
          draw?.(k%w,Math.floor(k/w),cell,true)
          changes.incompatible++
          break
        }
        continue
      }
      if(top) {
        top=false
        const blocked=!!(attrs&&original&&conflicts(original,after,attrs))
        draw?.(k%w,Math.floor(k/w),after,blocked||outside)
        if(outside) { changes.outside++; break }
        if(blocked) { changes.skipped++; break }
        if(original&&t.fields!==255&&eq(original,after)) { changes.same++; break }
        changes.written++
        if(draw)break
        mark(selection,dest,s.w,getMask(c.mask,from,width))
        for(let n=0;n<zones.length;n++) {
          const value=getMask(c.zones[n].mask,from,width)
          if(value)mark(zones[n].mask,dest,s.w,value)
        }
      }
      write(byId.get(l.id)!,dest,s.w,after)
    }
  }
  if(draw)return {changes,sheet:s}
  const parents=new Set(layers.filter(l=>Object.keys(l.tiles).length).map(l=>l.parent))
  const written=layers.filter(l=>l.kind==='group'?parents.has(l.id):Object.keys(l.tiles).length)
  if(s.layers.length+written.length>layerLimit)throw Error('圖層與群組總數會超過 128，請先合併圖層。')
  const added=zones.filter(z=>count(z.mask))
  const names=new Set(s.zones?.map(z=>z.name))
  for(const z of added) {
    const original=z.name.slice(0,39)
    let n=2
    while(names.has(z.name))z.name=original+' '+n++
    names.add(z.name)
  }
  const sheet={...s,selection,layers:[...written,...s.layers],active:written.find(l=>l.kind==='layer')?.id??s.active}
  if(added.length)sheet.zones=[...s.zones??[],...added]
  return {changes,sheet}
}

// 剪下或搬移均先檢查整個來源。下層未手繪的地格不會被「恢復下層」抹掉。
export function removeSource(target:Target,c:Fragment,source:Source,fill:number,draw?:Draw) {
  const {sheet:s,read,readBase,ignore}=target
  const list=sourceLayers(s,source).filter(l=>l.kind==='layer')
  const group=source==='group'||source==='layer' ? list[0]?.parent : null
  const at=source==='base'?s.layers.length:source==='visible'?0:
    source==='group'?s.layers.findIndex(l=>l.id===group):s.layers.indexOf(list[0])
  const chosen=new Set(list.map(l=>l.id))
  const locked=new Set(list.filter(l=>!writable(s,l)).map(l=>l.id))
  const guard=ignore?null:limits(s)
  const chosenPages=indexLayers(list)
  const remaining=indexLayers(s.layers.filter(l=>l.kind==='layer'&&visible(s,l)&&!chosen.has(l.id)))
  const indices=draw?null:new Uint32Array(count(c.mask))
  const back=blank('原址填色')
  if(source==='layer')back.parent=group
  const order=new Map(s.layers.map((l,i)=>[l,i]))
  let blocked=0,removed=0,underlying=0
  visit(c.mask,stride(c.w),(x,y)=>{
    const i=(c.y+y)*s.w+x+c.x
    const first=(layers:Layer[])=>layers.find(l=>getMask(l.tiles,i,s.w))
    const selected=chosenPages[block(i,s.w)]??[]
    const other=first(remaining[block(i,s.w)]??[])
    const below=(other&&readLayer(other,i,s.w))||readBase(i)
    const next=fill&&(!other||(order.get(other)??0)>=at)?plain(fill):below
    const attrs=guard?getMask(guard,i,s.w):0
    if(selected.some(l=>locked.has(l.id)&&getMask(l.tiles,i,s.w))||
      attrs&&conflicts(read(i),next,attrs)) {
      draw?.(x,y,next,true)
      blocked++
      return
    }
    if(!fill&&!first(selected)) {underlying++;return}
    draw?.(x,y,next,false)
    if(indices) {
      indices[removed]=i
      if(fill)setCell(back,i,s.w,plain(fill))
    }
    removed++
  })
  let sheet=s
  if(!draw&&indices&&!blocked) {
    const partial={...s,layers:s.layers.filter(l=>chosen.has(l.id)||l.kind==='group')}
    const cleared=paint(partial,indices.subarray(0,removed),0,true)
    const replaced=new Map(cleared.layers.map(l=>[l.id,l]))
    const layers=s.layers.map(l=>replaced.get(l.id)??l)
    if(fill)layers.splice(at,0,back)
    if(layers.length>layerLimit)throw Error('原址填色需要一個圖層，請先合併其他圖層。')
    sheet={...s,layers,selection:undefined}
  }
  return {sheet,blocked,removed,underlying}
}
