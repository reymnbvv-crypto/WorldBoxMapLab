import type { Variant } from '../engine'
import { getMask, limits, pack, plain, setCell } from './area'
import { combine, conflicts } from './protection'
import { reader, writable, type Brush, type Layer, type Sheet, type Tiles, usesSource } from './model'

export function visit(mask:Tiles,width:number,fn:(i:number,strength:number)=>void) {
  for(const key in mask) {
    const page=mask[key],cols=width/64
    const offset=Math.floor(+key/cols)*64*width+(+key%cols)*64
    for(let j=0;j<4096;j++)if(page[j])fn(offset+(j>>6)*width+(j&63),page[j])
  }
}

// 每次以新的生成底圖為起點。只保存需要覆蓋的差異，解除後要等下次生成才改變地形。
export function preserve(s:Sheet,before:Variant,after:Variant) {
  if(!usesSource(s)||before.data===after.data)return s
  const fresh=s.retained?{...s,retained:undefined}:s
  if(!s.zones?.some(z=>z.enabled&&z.generation))return fresh
  const old=reader(s,before,true),candidate=reader(fresh,after,true)
  const retained:Layer={id:'retained',kind:'layer',name:'保護的底圖',visible:true,locked:true,parent:null,tiles:{}}
  let saved=0
  visit(limits(s,'generation'),s.w,(i,fields)=>{
    const a=old(i),b=candidate(i)
    if(!conflicts(a,b,fields))return
    const result=combine(b,a,fields)
    // 同一地格的多個條件無法並存時，保留原始地格與其附屬資料。
    const keep=conflicts(a,result,fields)?a:result
    if(keep.ink!==b.ink||pack(keep)!==pack(b)) {
      setCell(retained,i,s.w,keep)
      saved++
    }
  })
  return saved?{...s,retained}:fresh
}

// 擦除和交回必須檢查將露出的下層，不能把透明視為海洋。
export function blockedCells(s:Sheet,v:Variant,b:Brush) {
  const mask=limits(s)
  if(!Object.keys(mask).length||b.tool==='sample')return
  const before=reader(s,v)
  const below=reader({...s,layers:s.layers.filter(l=>b.tool==='release'?!writable(s,l):l.id!==s.active)},v)
  const ink=plain(b.ink)
  return (i:number)=>{
    const fields=getMask(mask,i,s.w)
    if(!fields)return false
    const candidate=b.tool==='paint'?ink:below(i)
    return conflicts(before(i),candidate,fields)
  }
}

export function layerViolations(s:Sheet,next:Sheet,v:Variant) {
  if(!s.zones?.length||s.layers===next.layers)return 0
  const before=reader(s,v),after=reader(next,v)
  let n=0
  visit(limits(s),s.w,(i,fields)=>{if(conflicts(before(i),after(i),fields))n++})
  return n
}

// 不把保護顏色混入地格預覽或匯出。橙色限制手繪，藍色限制生成，紫色同時保護。
export function zoneImage(s:Sheet) {
  const canvas=document.createElement('canvas')
  canvas.width=s.w
  canvas.height=s.h
  const ctx=canvas.getContext('2d')!
  const image=ctx.createImageData(s.w,s.h)
  const manual=limits(s),gen=limits(s,'generation')
  const put=(i:number,r:number,g:number,b:number)=>{
    const off=4*((s.h-1-Math.floor(i/s.w))*s.w+i%s.w)
    image.data[off]=r
    image.data[off+1]=g
    image.data[off+2]=b
    image.data[off+3]=255
  }
  visit(gen,s.w,i=>put(i,61,191,255))
  visit(manual,s.w,i=>getMask(gen,i,s.w)?put(i,201,119,255):put(i,255,174,61))
  ctx.putImageData(image,0,0)
  return canvas
}
