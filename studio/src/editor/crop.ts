import { remap as remapRecipe } from './nature/recipe'
import { shiftPath } from './path'
import { readLayer, setCell, setMask } from './area'
import { visit } from './constraints'
import { contains, groundInk, type Layer, type Rect, type Sheet, type Tiles } from './model'

export function cropFrame(s:Sheet,r:Rect):Rect {
  const w=64*Math.ceil(r.w/64),h=64*Math.ceil(r.h/64)
  return {x:Math.min(r.x,s.w-w),y:Math.min(r.y,s.h-h),w,h}
}

// 邊界補足至 64 的倍數，保留原圖的格距。多餘範圍可捨棄原地形並指定填色。
export function crop(s:Sheet,rect:Rect,ink:number) {
  const frame=cropFrame(s,rect)
  const {x,y,w,h}=frame
  const area=ink?rect:frame
  function move(i:number) {
    const a=i%s.w,b=Math.floor(i/s.w)
    return contains(area,a,b)?(b-y)*w+a-x:-1
  }
  const memo=new Map<Tiles,Tiles>()
  function mask(src:Tiles) {
    const previous=memo.get(src)
    if(previous)return previous
    const out:Tiles={}
    visit(src,s.w,(i,v)=>{
      const dest=move(i)
      if(dest>=0)setMask(out,dest,w,v)
    })
    memo.set(src,out)
    return out
  }
  function shift(l:Layer) {
    const out:Layer={...l,tiles:{},detail:undefined,recipe:l.recipe&&remapRecipe(l.recipe,mask),path:l.path&&shiftPath(l.path,-x,-y)}
    visit(l.tiles,s.w,i=>{
      const dest=move(i)
      if(dest>=0)setCell(out,dest,w,readLayer(l,i,s.w)!)
    })
    return out
  }
  const filled=ink||1
  const fill=Array<number>(w*h/4096).fill(filled),padding:Tiles={}
  let left=w,right=-1,bottom=h,top=-1
  // 未裁切前的底圖是矩形，與裁切框的交集也必定是矩形。
  for(let b=area.y;b<area.y+area.h;b++)for(let a=area.x;a<area.x+area.w;a++){
    const code=groundInk(s,b*s.w+a)
    if(!code) {
      left=Math.min(left,a-x);right=Math.max(right,a-x)
      bottom=Math.min(bottom,b-y);top=Math.max(top,b-y)
    }else if(code!==filled)setMask(padding,(b-y)*w+a-x,w,code)
  }
  for(const k in padding) {
    const tile=padding[k][0]
    if(tile&&padding[k].every(v=>v===tile)) {
      fill[+k]=tile
      delete padding[k]
    }
  }
  const cut=right<0?undefined:{x:left,y:bottom,w:right-left+1,h:top-bottom+1}
  const remap=<T extends {mask:Tiles}>(list?:T[])=>list?.map(item=>({...item,mask:mask(item.mask)}))
    .filter(item=>Object.keys(item.mask).length)
  const origin=s.origin&&{...s.origin,x:s.origin.x-x,y:s.origin.y-y}
  const traced=s.trace&&mask(s.trace)
  const trace=traced&&Object.keys(traced).length?traced:undefined
  return {...s,origin,trace,lastKind:trace?s.lastKind:undefined,w,h,cut,fill,padding:Object.keys(padding).length?padding:undefined,
    ox:cut?s.ox-x:0,oy:cut?s.oy-y:0,layers:s.layers.map(shift),retained:s.retained&&shift(s.retained),
    selection:undefined,named:remap(s.named)?.map(n=>({...n,
      anchor:n.anchor&&contains(area,n.anchor.x,n.anchor.y)?{...n.anchor,x:n.anchor.x-x,y:n.anchor.y-y}:undefined})),
    zones:remap(s.zones)}
}
