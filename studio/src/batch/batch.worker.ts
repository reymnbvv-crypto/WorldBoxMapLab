import { analyseCandidate } from './score'
import { drawSurface } from './compare'
import type { Surface } from './surface'
import type { Info, Thumb } from './catalog'
import { pack } from '../editor/area'
import { reader } from '../editor/model'

// 高程、河湖及植被也要核對，縮圖一致不足以驗證單格覆寫。
function signature(s:Surface){
  const {w,h}=s.sheet,read=reader(s.sheet,s.base)
  let a=w,b=h
  for(let i=0;i<w*h;i++){
    const c=read(i)
    a=Math.imul(a^c.ink,16777619)
    b=Math.imul(b^pack(c),16777619)
  }
  return [w,h,a,b].join('-')
}
async function thumb(s:Surface,key:Thumb) {
  const map=drawSurface(s,key)
  const k=Math.min(1,400/map.width,260/map.height)
  const canvas=new OffscreenCanvas(Math.max(1,Math.round(map.width*k)),Math.max(1,Math.round(map.height*k)))
  const ctx=canvas.getContext('2d')!
  ctx.imageSmoothingEnabled=false
  ctx.drawImage(map,0,0,canvas.width,canvas.height)
  map.width=0
  const blob=await canvas.convertToBlob({type:'image/png'})
  const bytes=new Uint8Array(await blob.arrayBuffer())
  let raw=""
  for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return "data:image/png;base64,"+btoa(raw)
}

self.onmessage=async({data}:{data:{map:Surface,initial?:Surface,notes:string[],variant:string}})=>{
  try{
    const {map,initial,notes,variant}=data,check=signature(map)
    if(!initial){self.postMessage({result:check});return}
    const summary=analyseCandidate(map,initial)
    const images={} as Info['images']
    for(const key of ['terrain','relief','biomes'] as const)images[key]=await thumb(map,key)
    const result:Info={images,summary,check,notes,variant}
    self.postMessage({result})
  }catch(e){self.postMessage({error:(e as Error).message})}
}
