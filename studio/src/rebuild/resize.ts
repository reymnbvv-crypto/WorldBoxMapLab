import { getMask, readLayer, setCell, setMask } from '../editor/area'
import { visit } from '../editor/constraints'
import { dimensions, type Layer, type Sheet, type Tiles } from '../editor/model'
import { remap, stamp } from '../editor/nature/recipe'
import { parsePath, shiftPath, type TerrainPath } from '../editor/path'

// 以格心做最近鄰取樣，反求一個來源格要寫入的新格範圍，只走訪有資料的分頁。
function intervals(n:number,size:number,scale:boolean,offset:number) {
  const edge=new Int32Array(n+1)
  for(let i=0;i<=n;i++)edge[i]=scale?Math.ceil((2*i*size-n)/(2*n)):i+offset
  return edge
}

export function resizeSheet(s:Sheet,w:number,h:number,method:'scale'|'frame',dx:number,dy:number):Sheet {
  dimensions(w/64,h/64)
  const scale=method==='scale'
  if(scale)dx=dy=0
  if(!Number.isInteger(dx)||!Number.isInteger(dy))throw Error('地格位移必須是整數。')
  const same=w===s.w&&h===s.h&&!dx&&!dy
  const next:Sheet={...s,w,h,ox:0,oy:0,cut:undefined,padding:undefined,
    fill:same&&s.fill.every(v=>!v)?s.fill:Array(w*h/4096).fill(0)}
  if(same)return next
  const o=s.origin
  if(o)next.origin=scale?{...o,x:Math.round(o.x*w/s.w),y:Math.round(o.y*h/s.h),
    w:Math.max(1,Math.round(o.w*w/s.w)),h:Math.max(1,Math.round(o.h*h/s.h))}:{...o,x:o.x+dx,y:o.y+dy}
  next.trace=undefined
  next.lastKind=undefined

  const xs=intervals(s.w,w,scale,dx),ys=intervals(s.h,h,scale,dy)
  const sx=scale?w/s.w:1,sy=scale?h/s.h:1
  const projected=(i:number,k:number)=>Math.floor((i+.5)*k)
  const size=(v:number,hi:number,lo=1)=>Math.min(hi,Math.max(lo,Math.round(v*Math.sqrt(sx*sy))))
  const aligned=!scale&&dx%64===0&&dy%64===0
  // 分頁數上限與工程讀取一致。放大多層地圖時，預覽階段就停止過大的配置。
  let allocated=0
  function budget(pages:Tiles,detail?:Layer['detail']){
    allocated+=Object.keys(pages).length+(detail?4*Object.keys(detail).length:0)
    if(allocated>24576)throw Error('縮放後的圖層與遮罩超出工程容量，請縮小尺寸或先合併圖層。')
  }
  function translate<T>(pages:Record<number,T>) {
    const out:Record<number,T>={}
    for(const key in pages){
      const x=(+key%(s.w/64))*64+dx,y=Math.floor(+key/(s.w/64))*64+dy
      if(x>=0&&x<w&&y>=0&&y<h)out[(y/64)*(w/64)+x/64]=pages[key]
    }
    return out
  }
  function move(src:Tiles,write:(i:number,dest:number,value:number,extra:boolean)=>void){
    visit(src,s.w,(i,value)=>{
      const x=i%s.w,y=Math.floor(i/s.w)
      let a=xs[x],b=xs[x+1],c=ys[y],d=ys[y+1]
      // 縮小時，細線或 1 格標記可能沒有任何格心命中。補到最近的格子，
      // 已取樣的實色優先，保護與固定遮罩則合併最強限制。
      const extra=a===b||c===d
      if(a===b){a=projected(x,sx);b=a+1}
      if(c===d){c=projected(y,sy);d=c+1}
      for(let j=Math.max(c,0);j<Math.min(d,h);j++)
        for(let k=Math.max(a,0);k<Math.min(b,w);k++)write(i,j*w+k,value,extra)
    })
  }
  const cache=new Map<Tiles,Tiles>()
  function mask(src:Tiles):Tiles {
    const found=cache.get(src)
    if(found)return found
    const out:Tiles=aligned?translate(src):{}
    if(!aligned)move(src,(_,dest,value)=>setMask(out,dest,w,Math.max(value,getMask(out,dest,w))))
    if(!aligned)budget(out)
    cache.set(src,out)
    return out
  }
  function path(p:TerrainPath) {
    if(!scale)return parsePath(shiftPath(p,dx,dy))
    return parsePath({...p,ridge:size(p.ridge,257),bankWidth:size(p.bankWidth,64),
      nodes:p.nodes.map(n=>({...n,x:projected(n.x,sx),y:projected(n.y,sy),width:size(n.width,257),
        pass:n.pass?size(n.pass,257):0}))})
  }
  function shift(layer:Layer):Layer {
    const recipe=layer.recipe&&remap(layer.recipe,mask)
    if(recipe&&scale){
      const o=recipe.options
      recipe.radius=size(recipe.radius,256)
      recipe.options={...o,riverWidth:size(o.riverWidth,257),mountainWidth:size(o.mountainWidth,257),
        offset:o.offset?size(o.offset,128):0}
    }
    const out:Layer={...layer,recipe,path:layer.path&&path(layer.path),
      tiles:aligned?translate(layer.tiles):{},detail:aligned&&layer.detail?translate(layer.detail):undefined}
    if(!aligned)move(layer.tiles,(i,dest,_,extra)=>{
      if(!extra||!getMask(out.tiles,dest,w))setCell(out,dest,w,readLayer(layer,i,s.w)!)
    })
    if(!aligned)budget(out.tiles,out.detail)
    return out
  }
  const relocate=<T extends {mask:Tiles}>(list?:T[])=>list?.map(v=>({...v,mask:mask(v.mask)}))
    .filter(v=>Object.keys(v.mask).length)
  next.layers=s.layers.map(shift)
  next.retained=s.retained&&shift(s.retained)
  next.named=relocate(s.named)?.map(item=>{
    if(!item.anchor)return item
    const a=item.anchor,x=scale?projected(a.x,sx):a.x+dx,y=scale?projected(a.y,sy):a.y+dy
    return {...item,anchor:x>=0&&x<w&&y>=0&&y<h?{...a,x,y}:undefined}
  })
  next.zones=relocate(s.zones)
  const selection=s.selection&&mask(s.selection)
  next.selection=selection&&Object.keys(selection).length?selection:undefined
  // 原先未過期的配方與來源一起移動，不應出現額外的來源變更警告。
  for(const layer of next.layers) {
    const r=layer.recipe
    if(r&&r.fingerprint===stamp(s,r.sources))r.fingerprint=stamp(next,r.sources)
  }
  return next
}
