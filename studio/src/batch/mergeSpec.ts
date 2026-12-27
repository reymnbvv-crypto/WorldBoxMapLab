import type { Transform } from '../editor/clip'
import type { Layer, Sheet, Tiles } from '../editor/model'
import type { Variant } from '../engine'
import type { Surface } from './surface'
import { fields } from '../editor/area'
import { traced } from '../geo/trace'

export const modes={exact:'精確移植',fields:'分項移植',guide:'引導重建'}
export const fusions={strict:'嚴格保留',blend:'邊界融合',link:'地理連動',nature:'全面自然化'}
export interface MergePlan {
  mode:keyof typeof modes
  fusion:keyof typeof fusions
  transform:Transform
  rebuild:number
  seam:number
  strength:number
  preserve:boolean
  widen:boolean
  seed:string
}
export function mergePlan(seed:string):MergePlan {
  return {mode:'exact',fusion:'blend',rebuild:0,seam:4,strength:65,preserve:true,widen:false,seed:seed.slice(0,48),
    transform:{x:0,y:0,scale:100,angle:0,flipX:false,flipY:false,fields:255,mode:'all'}}
}
type Material=Omit<Surface,'base'>&{base:Pick<Variant,'data'|'z'|'land'|'wet'|'climate'>}
export type MergeJob={target:Material,donor:Material,plan:MergePlan}
export function material(m:Surface,source=false):Material {
  const {data,z,land,wet,climate}=m.base,{sheet:s}=m
  // 來源只取可見地格。不要把所有引導遮罩、命名選區及氣候陣列複製到背景執行緒。
  const layers=source?s.layers.map(l=>({...l,recipe:undefined,path:undefined})):s.layers
  const sheet={...s,layers,trace:undefined,named:undefined,generation:undefined,zones:source?undefined:s.zones}
  return {...m,sheet,oldLocks:source?undefined:m.oldLocks,base:{data,z,land,wet,climate:source?undefined:climate}}
}
export type Review={
  layer:Layer
  mask:Tiles
  changed:Tiles
  blocked:Tiles
  outside:number
  clipped:number
  incompatible:number
  missing:number
  total:number
  notes:string[]
  detail:string
}
export type Message={progress:string}|{review:Review}|{error:string}
export const attributes=(n:number)=>fields.filter((_,i)=>n&(1<<i)).join('、')||'無'
export function complete(s:Sheet,r:Review,name:string,guard:number):Sheet {
  const layer=r.layer
  let zones=s.zones
  if(guard){
    const prefix='組合 · '+name
    let label=prefix,n=2
    while(s.zones?.some(z=>z.name===label))label=prefix+' '+n++
    zones=[...s.zones??[],{name:label,mask:r.changed,enabled:true,fields:guard,manual:false,generation:true}]
  }
  // 只存差異圖層，保留原始選區、命名選區及下方可編輯路徑。
  return traced(s,{...s,name,active:layer.id,layers:[layer,...s.layers],zones},'組合地形')
}
