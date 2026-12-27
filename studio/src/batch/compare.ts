import { engine, type Result, type Variant } from '../engine'
import { conflicts } from '../editor/protection'
import { type Cell } from '../editor/area'
import { composite, reader, type Sheet } from '../editor/model'
import { baseInk, inks, isSea } from '../editor/catalog'
import { estimatedZ } from '../editor/brushTypes'
import { codec } from '../saves/codec'
import type { Point } from '../viewport/camera'

export const layers={terrain:'遊戲地格',relief:'地勢著色',biomes:'群系分布',plants:'植被及冰雪',ocean:'水深級別'}
export type Layer=keyof typeof layers
export type Raster={sheet:Sheet,base:Pick<Variant,'data'|'land'|'wet'|'z'>}
export function raster({sheet,base:{data,z,land,wet}}:Raster):Raster {
  return {sheet,base:{data,z,land,wet}}
}
const ids=inks.map(code=>engine.biomes.codes.findIndex(pair=>pair.includes(code)))

// 縮圖與完整解析度比較共用同一份合成結果。保留實際手繪及保護格，只有地勢圖補估缺值。
export function drawSurface({sheet,base}:Raster,layer:Layer):HTMLCanvasElement {
  const data=composite(sheet,base.data)
  if(layer==='terrain')return codec.palette.render(data)
  const {w,h}=sheet,n=w*h,read=reader(sheet,base)
  const types=new Uint8Array(n),field=new Uint8Array(n),wet=new Uint8Array(n)
  const z=new Uint16Array(n),land=new Uint8Array(n)
  for(let i=0;i<n;i++){
    const c=read(i),grade=baseInk(c.ink)
    types[i]=c.wet?2:Math.max(0,Math.min(8,grade-1))
    field[i]=ids[c.ink] // -1 在位元組中為 255，表示無對應群系
    wet[i]=c.wet??0
    land[i]=Number(!!c.wet||!isSea(c.ink))
    z[i]=land[i]?c.z??(c.wet?240:estimatedZ[grade]??1200):0
  }
  const variant={data,types,land,z,wet,area:{field}}
  return engine.view.render({b:{w,h,s:Math.min(w,h)}} as Result,variant as unknown as Variant,layer)
}

// 由左下角對齊格距。在相同原世界上分別向西或南擴圖時，補回舊原點位移。
export function frame(sheets:Sheet[],align=true){
  const roots=sheets.map(s=>s.origin??{x:0,y:0,w:s.w,h:s.h})
  const aligned=align&&roots.every(o=>o.w===roots[0].w&&o.h===roots[0].h)
  const west=Math.max(...roots.map(o=>o.x)),south=Math.max(...roots.map(o=>o.y))
  const offsets=roots.map(o=>aligned?{x:west-o.x,y:south-o.y}:{x:0,y:0})
  const w=Math.max(...sheets.map((s,i)=>s.w+offsets[i].x))
  const h=Math.max(...sheets.map((s,i)=>s.h+offsets[i].y))
  return {w,h,offsets,shifted:offsets.some(p=>p.x||p.y),first:{w:sheets[0].w,h:sheets[0].h}}
}
export type Frame=ReturnType<typeof frame>

export function different(a:Cell,b:Cell,field:number) {
  if(field===255)return conflicts(a,b,field)
  // 分層保護對新舊地形有方向性。雙向比較後，新增、移除群系或水體都能辨識。
  return conflicts(a,b,field)||conflicts(b,a,field)
}
export interface Difference {changed:number,overlap:number,onlyA:number,onlyB:number}
export function diffImage(a:Raster,b:Raster,offsets:Point[],field:number){
  const canvas=drawSurface(b,'terrain'),ctx=canvas.getContext('2d')!
  const {w,h}=b.sheet,{w:aw,h:ah}=a.sheet
  const dx=offsets[1].x-offsets[0].x,dy=offsets[1].y-offsets[0].y
  const img=ctx.getImageData(0,0,w,h),p=img.data
  const before=reader(a.sheet,a.base),after=reader(b.sheet,b.base)
  let changed=0,overlap=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x+dx,v=y+dy,k=4*((h-1-y)*w+x)
    if(u<0||v<0||u>=aw||v>=ah){
      p[k]=45;p[k+1]=179;p[k+2]=154
      continue
    }
    overlap++
    if(different(before(v*aw+u),after(y*w+x),field)){
      p[k]=255;p[k+1]=115;p[k+2]=173
      changed++
    }else{
      p[k]*=.48;p[k+1]*=.48;p[k+2]*=.48
    }
  }
  ctx.putImageData(img,0,0)
  return {canvas,diff:{changed,overlap,onlyA:aw*ah-overlap,onlyB:w*h-overlap}}
}
export type Plot={image:ImageBitmap,diff?:Difference}
export type DrawRequest={s:Raster,layer:Layer,reference?:Raster,field:number,offsets:Point[]}
