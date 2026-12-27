import { coastDistance } from '../editor/nature/landUtil'
import type { Cell } from '../editor/area'
import { mountainGrade } from '../editor/catalog'
import { findGaps, reaches, type Trace } from './seamsGraph'
import { connector } from './seamsRoute'
import { mountainChain } from './seamsRidges'
import { stream } from './seamsRivers'
import { fix } from './seamsRepair'

export interface SeamInput {
  w:number
  h:number
  ink:Uint8Array
  z:Uint16Array
  wet:Uint8Array
  land:Uint8Array
  down:Int32Array
  q:Float32Array
  range:Uint8Array
  river:Uint8Array
  locked:Uint8Array
  seed:string
  strength:number
  mountain:'join'|'split'|'pass'|'end'
  water:'keep'|'detour'|'carve'
  priority:'mountain'|'river'
  repair:boolean
  fault?:string
  focus?:Uint8Array
  power?:(i:number,waterway:boolean)=>number
  read:(i:number)=>Cell
  allows:(i:number,c:Cell)=>boolean
  put:(i:number,c:Cell)=>boolean
}

export interface Region extends SeamInput {
  waterway:boolean
  scope:Uint8Array
  feature:Uint8Array
  widths:Float32Array
  fixed:Uint8Array
  key:number
  route:ReturnType<typeof connector>
  failed:(i:number,reason?:string)=>void
  limited:()=>void
}

// 只追蹤有授權的項目。分析可以讀取周邊，交界定位、銜接或保留皆不得改寫遮罩外的格子。
export function seams(c:SeamInput):{notes:string[],blocked:number[]} {
  const notes:string[]=[],blocked:number[]=[]
  let limited=false,key=0
  for(let i=0;i<c.seed.length;i++)key=(Math.imul(key,31)+c.seed.charCodeAt(i))|0
  const budget={left:2600000}
  function trace(waterway:boolean){
    const scope=waterway?c.river:c.range
    if(!scope.includes(1)||waterway&&c.water==='keep')return
    const feature=c.ink.map((k,i)=>+(waterway?c.wet[i]===1:!!mountainGrade(k)&&!c.wet[i]))
    if(!feature.includes(1))return
    const failures=new Map<string,number>()
    const area:Region={...c,waterway,scope,feature,key,widths:coastDistance(feature,c.w,c.h),fixed:new Uint8Array(feature.length),
      failed:(i,reason='保護限制')=>{
        failures.set(reason,1+(failures.get(reason)??0))
        if(blocked.length<120)blocked.push(i)
      },
      limited:()=>{limited=true},route:connector(c,scope,waterway,key,budget)}
    const repair=(t:Trace)=>waterway?stream(area,t):mountainChain(area,t)
    // 先找真正的斷口，再處理連通的河段與山脊。斷口兩側成為後續的固定接點。
    if(c.repair&&c.fault&&c.focus)fix(area,c.fault,c.focus)
    else{
      if(waterway||c.mountain==='join'||c.mountain==='split')findGaps(area,repair)
      if(waterway||!c.repair)reaches(area,repair)
    }
    if(failures.size){
      const causes=[...failures].map(([cause,n])=>cause+' '+n+' 處').join('、')
      notes.push('已保留受阻'+(waterway?'河道':'山脊')+'（'+causes+'）。可預覽較大範圍，或調整山河優先順序。')
    }
  }
  if(c.strength>0){
    trace(c.priority==='river')
    trace(c.priority==='mountain')
  }
  if(limited)notes.push('山河過於密集，保留未處理區域。可縮小範圍後分段重建。')
  return {notes,blocked}
}
