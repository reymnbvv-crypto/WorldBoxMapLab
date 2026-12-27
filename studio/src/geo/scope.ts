import { getMask } from '../editor/area'
import { groups } from '../editor/nature/landUtil'
import { mountainGrade } from '../editor/catalog'
import { keys, scopeOf, type Matter, type Request } from './types'
import { distance, type Grid } from './grid'
import type { runoff } from './analysis'

// 由修改處往下游，再沿拓撲順序找出流入同一河段的支流。氣候另沿盛行風追蹤至海面。
function follow(g:Grid,r:Request,f:ReturnType<typeof runoff>,d:Uint16Array) {
  const {land,ink,w,h,focus}=g,{down,sequence}=f,o=r.options
  const water=focus.map((v,i)=>+(!!v&&land[i]===1))
  for(let k=sequence.length-1;k>=0;k--){
    const i=sequence[k]
    if(water[i]&&down[i]>=0)water[down[i]]=1
  }
  for(const i of sequence)if(water[down[i]])water[i]=1
  const m=groups(ink.map(k=>+!!mountainGrade(k)),w,h)
  const ids=new Set<number>()
  for(let i=0;i<d.length;i++)if(d[i]<=2&&m.labels[i])ids.add(m.labels[i])
  const ridge=distance(land.map((_,i)=>+ids.has(m.labels[i])),w)
  const wind=r.settings.environment.wind,along=wind==='W'||wind==='E',back=wind==='E'||wind==='N'
  const count=along?w:h,step=along?1:w,air=new Uint8Array(d.length)
  for(let a=0;a<(along?h:w);a++){
    let active=false
    for(let b=0;b<count;b++){
      const i=(along?a*w:a)+step*(back?count-b-1:b)
      active=d[i]<=2||active&&!!land[i]
      if(active)air[i]=1
    }
  }
  return (k:Matter,i:number)=>d[i]<=Math.min(o.radius,5)||
    (k==='climate'||k==='life')&&!!air[i]||(k==='life'||k==='river')&&!!water[i]||
    (k==='range'||k==='relief')&&ridge[i]<=o.radius||k==='sea'&&d[i]<=o.radius
}

export function scopes(g:Grid,r:Request,f:ReturnType<typeof runoff>,notes:string[]) {
  const {w,h,focus,land}=g,o=r.options
  const d=distance(focus,w),edge=distance(focus.map(v=>+!v),w)
  const seam=o.seam||Math.min(16,Math.max(2,Math.round(Math.min(w,h)*.018)))
  const kind=r.repair?.kind
  const linked=keys.some(k=>o.enabled[k]&&scopeOf(o,k)==='trace')?follow(g,r,f,d):null
  const mass=keys.some(k=>o.enabled[k]&&scopeOf(o,k)==='mainland')?groups(land,w,h):null
  const ids=new Set<number>()
  if(mass)for(let i=0;i<d.length;i++)if(!d[i]&&mass.labels[i])ids.add(mass.labels[i])
  const codes=new Uint8Array(d.length)
  const masks={} as Record<Matter,Uint8Array>
  for(const k of keys){
    const scope=scopeOf(o,k)
    const mask=masks[k]=new Uint8Array(d.length)
    if(!o.enabled[k]||k==='traffic')continue
    for(let i=0;i<mask.length;i++){
      const include=kind?d[i]<=o.radius:!!focus[i]||scope==='world'||scope==='radius'&&d[i]<=o.radius||
        scope==='blend'&&o.widen&&d[i]<=seam||scope==='mainland'&&ids.has(mass!.labels[i])||scope==='trace'&&linked!(k,i)
      if(!include||r.repair?.selection&&r.sheet.selection&&!getMask(r.sheet.selection,g.global(i),r.sheet.w))continue
      mask[i]=1
      const band=!kind&&scope==='blend'&&(focus[i]?edge[i]<=seam:d[i]<=seam)
      codes[i]=Math.max(codes[i],band?2:focus[i]?1:3)
    }
  }
  const power=(k:Matter,i:number)=>{
    if(!masks[k][i])return 0
    let t=(focus[i]||255)/255*o.strength/100
    if(!kind&&scopeOf(o,k)==='blend'){
      if(d[i]>0)t*=1-d[i]/(seam+1)
      else if(!o.widen)t*=Math.min(1,(edge[i]+.5)/(seam+.5))
    }
    return t
  }
  if(!kind&&keys.some(k=>o.enabled[k]&&scopeOf(o,k)==='blend'))notes.push('銜接帶 '+seam+' 格，'+(o.widen?'可向外融合。':'只向範圍內融合。'))
  return {codes,masks,power}
}
export type Scopes=ReturnType<typeof scopes>
