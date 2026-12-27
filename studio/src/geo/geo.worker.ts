import { getMask, setMask } from '../editor/area'
import { visit } from '../editor/constraints'
import { count, type Tiles } from '../editor/model'
import { extension } from './extend'
import { reconstruct } from './reconstruct'
import type { Request, Result } from './types'

function progress(value:number,label:string){self.postMessage({value,label})}
function run(r:Request):Result {
  if(r.page!=='expand')return reconstruct(r,progress)
  const o=r.extension!
  const {sheet,changed,blocked,notes}=extension(r.sheet,r.base,r.settings,o,v=>progress(v,'延伸海岸、山河與生態'),r.oldLocks)
  const impact:Tiles={},left=64*o.edges[3],bottom=64*o.edges[2]
  let outside=0
  visit(changed,sheet.w,i=>{
    const x=i%sheet.w-left,y=Math.floor(i/sheet.w)-bottom
    const prior=x>=0&&x<r.sheet.w&&y>=0&&y<r.sheet.h
    if(prior)outside++
    setMask(impact,i,sheet.w,prior?3:1)
  })
  visit(blocked,sheet.w,i=>{if(!getMask(changed,i,sheet.w))setMask(impact,i,sheet.w,4)})
  // 回傳新增圖層，保留既有區塊的共用關係，避免在歷史再存一份原世界。
  return {page:r.page,layer:sheet.layers[0],changed,notes,blocked:count(blocked),impact,outside}
}
self.onmessage=({data}:{data:Request})=>{
  try{self.postMessage({result:run(data)})}
  catch(e){self.postMessage({error:(e as Error).message})}
}
