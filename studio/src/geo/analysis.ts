import { riverDistance } from './seamsGraph'
import runtime from '../generated/engine.js'
import { engine, type Variant } from '../engine'
import { baseInk, inkInfo, inks, isSoil, mountainGrade } from '../editor/catalog'
import { clamp, groups, noise, geo } from '../editor/nature/landUtil'
import { assess } from '../rebuild/score'
import type { Settings } from '../settings/types'
import type { Grid } from './grid'
import type { Diagnostics, Issue, Metrics, Request } from './types'

type Frame={w:number,h:number,s:number}
type Runoff={sequence:Int32Array,down:Int32Array,filled:Uint16Array,q:Float64Array}
const api=runtime as {
  core:{seed:(c:Settings,k:string)=>number}
  hydro:{
    drain:(set:Uint8Array,w:number,h:number,z:Uint16Array,rain:Float32Array,r:null,regional:boolean)=>Runoff
    threshold:(c:Settings,b:Frame)=>number
  }
  climate:{
    latitude:(c:Settings)=>{from:number,to:number}
    precipitation:(b:Frame,l:Uint8Array,z:Uint16Array,v:Float32Array,e:Settings['environment'])=>Float32Array
    soil:(c:Settings,b:Frame,v:{rain:Float32Array,z:Uint16Array,wet:Uint8Array,types:Uint8Array})=>
      {temperature:Float32Array,humidity:Float32Array,bank:Float32Array}
  }
  routes:{diagnose:(w:number,h:number,l:Uint8Array,walk:Uint8Array,water:Uint8Array,p:null,b:Frame)=>Variant['t']}
}

export function runoff(g:Grid,r:Request) {
  const {w,h,z,land,area}=g,{settings:c,sheet}=r
  const origin=sheet.origin??{x:0,y:0,w:sheet.w,h:sheet.h}
  const s=Math.min(origin.w,origin.h),b={w,h,s,stages:{terrain:1,latitude:1},atlas:true}
  const seed=api.core.seed(c,'rain')
  const dx=area.x-origin.x,dy=area.y-origin.y
  const variation=new Float32Array(w*h)
  for(let i=0;i<variation.length;i++){
    const x=(i%w+dx)*6/s,y=(Math.floor(i/w)+dy)*6/s
    variation[i]=1+.6*noise(seed,x,y)+.27*noise(seed+1,2.5*x,2.5*y)
  }
  const rain=api.climate.precipitation(b,land,z,variation,c.environment)
  const f=api.hydro.drain(land,w,h,z,rain,null,land.includes(0))
  return {...f,q:Float32Array.from(f.q),rain,b,threshold:api.hydro.threshold(c,b),dx,dy,origin}
}

export function weather(g:Grid,r:Request,f:ReturnType<typeof runoff>) {
  const {w,z,wet,ink}=g,{b,rain,dx,dy,origin}=f,c=r.settings
  const types=ink.map((code,i)=>wet[i]?2:Math.max(0,Math.min(8,baseInk(code)-1)))
  const {temperature,humidity,bank}=api.climate.soil(c,b,{rain,z,wet,types})
  if(dx||dy||origin.h!==g.h||origin.w!==g.w){
    const {from,to}=api.climate.latitude(c),seed=api.core.seed(c,'climate')
    for(let i=0;i<z.length;i++){
      const x=i%w+dx,y=Math.floor(i/w)+dy
      const lat=Math.abs(from+(to-from)*(y+.5)/origin.h)
      const t=clamp(1.02-.86*lat**1.55-.63*z[i]/10000+(c.environment.heat-50)*.012+.068*noise(seed,x*5/b.s,y*5/b.s))
      if(types[i]>2)humidity[i]=clamp(humidity[i]+.105*(temperature[i]-t))
      temperature[i]=t
    }
  }
  return {temperature,humidity,bank,types}
}
export const biomeIds=inks.map(code=>engine.biomes.codes.findIndex(pair=>pair.includes(code)))
export type Climate=ReturnType<typeof weather>

export function analyse(g:Grid,r:Request,f=runoff(g,r)):Metrics {
  const {area,w,h,n,land,ink,z,wet,records,estimated,global}=g
  const {b,rain,q,filled}=f,{temperature,humidity,types}=weather(g,r,f)
  const walk=types.map(t=>+(t>=3&&t<7)),water=types.map(t=>+(t<=2))
  const traffic=r.page==='inspect'||r.options.enabled.traffic||r.repair?.kind==='traffic'
  const t=traffic?api.routes.diagnose(w,h,land,walk,water,null,b):undefined
  const routes=t?walk.map((v,i)=>t.port.ports[i]?3:t.sea[i]?2:v):new Uint8Array(0)
  const total=t?.landTotal??land.reduce((a,b)=>a+b,0)
  const plain=t?groups(ink.map(v=>+isSoil(v)),w,h).sizes.reduce((a,v)=>Math.max(a,v),0):0
  const v={...f,id:'natural',land,z,wet,types,walk,before:walk,water,t,ratio:total/n,edits:0,suppressed:0}
  const report=t?assess(r.settings,b,v as unknown as Variant):{scores:[],score:null,penalty:0,reasons:[]}
  const slope=new Uint16Array(n),dist=riverDistance(g)
  const list:Partial<Record<Issue,number[]>>={}
  let river=0,lake=0,mountains=0,trees=0,ice=0,guess=0,precip=0,moisture=0,heat=0
  const biomes=new Map<string,number>()
  for(let i=0;i<n;i++){
    const flag=(kind:Issue)=>{(list[kind]??=[]).push(global(i))}
    if(g.failed[i])flag('conflict')
    if(wet[i]===1)river++
    if(wet[i]===2)lake++
    if(mountainGrade(ink[i]))mountains++
    if(records[i]&1)trees++
    if(records[i]&2)ice++
    if(estimated[i])guess++
    const k=biomeIds[ink[i]],row=geo.biomes.rows[k]
    if(land[i]){
      precip+=rain[i];moisture+=humidity[i];heat+=temperature[i]
      if(row){
        const name=inkInfo[ink[i]].label.split(' · ')[0]
        biomes.set(name,(biomes.get(name)??0)+1)
        if(Math.abs(row[1]-temperature[i])>.6||k!==5&&Math.abs(row[2]-humidity[i])>.68)flag('climate')
      }
    }
    let rise=false,same=0,sea=0,high=0,low=0
    for(const j of [i-1,i+1,i-w,i+w])if(j>=0&&j<n&&Math.abs(i%w-j%w)<=1){
      slope[i]=Math.max(slope[i],Math.abs(z[i]-z[j]))
      if(dist[i]&&dist[j]&&dist[i]>dist[j]&&z[i]+100<z[j])rise=true
      if(k>=0&&biomeIds[ink[j]]===k)same++
      if(!land[j])sea++
      if(z[j]>z[i]+4400)high++
      if(z[j]+4400<z[i])low++
    }
    if(rise)flag('rise')
    if(i<w||i>=n-w||!((i+1)%w)||!(i%w))continue
    if(!land[i]){
      if(sea===0)flag('shore')
      if(sea===2&&(land[i-1]===land[i+1]))flag('strait')
      continue
    }
    if(wet[i])continue
    if(high===4||low===4)flag('height')
    if(k>=0&&!same&&!sea&&isSoil(ink[i-1])&&isSoil(ink[i+1])&&isSoil(ink[i-w])&&isSoil(ink[i+w]))flag('biome')
    if(filled[i]>z[i]+700&&q[i]>Math.min(40,f.threshold))flag('sink')
    for(const d of [1,w]){
      const a=i-d,b=i+d,j=d===1?w:1
      if(wet[a]===1&&wet[b]===1&&!wet[i-j]&&!wet[i+j]){flag('gap');break}
      if(!mountainGrade(ink[i])&&mountainGrade(ink[a])>=8&&mountainGrade(ink[b])>=8){flag('ridge');break}
      if(traffic&&walk[i]&&walk[a]&&walk[b]&&!walk[i-j]&&!walk[i+j]){flag('traffic');break}
    }
  }
  // 只標示會阻礙該項修復的鎖定，正常的保護區不構成地理錯誤。
  const conflicts=new Set(list.conflict)
  for(const [kind,positions] of Object.entries(list)){
    const fields=kind==='ridge'?10:kind==='rise'?2:kind==='gap'||kind==='sink'?16:kind==='biome'||kind==='climate'?32:
      kind==='shore'?5:kind==='height'?2:0
    if(fields)for(const j of positions){
      const i=(Math.floor(j/r.sheet.w)-area.y)*w+j%r.sheet.w-area.x
      if(g.locked[i]&fields)conflicts.add(j)
    }
  }
  if(conflicts.size)list.conflict=[...conflicts]
  const issues:Diagnostics={}
  for(const kind of Object.keys(list) as Issue[])issues[kind]=Uint32Array.from(list[kind]!)
  const l=Math.max(total,1)
  return {area,z,slope,wet,flow:q,rain,routes,estimated,issues,
    heat:Uint8Array.from(temperature,x=>Math.round(x*100)),moisture:Uint8Array.from(humidity,x=>Math.round(x*100)),
    stats:{...report,land:total,continents:t?.counts[1]??0,islands:t?.islands??0,reach:t?.reach??0,open:t?.open??0,
      harbors:t?.port.count??0,plain,river,lake,mountains,trees,ice,estimated:guess,rain:precip/l,humidity:moisture/l,
      temperature:heat/l,biomes:[...biomes].sort((a,b)=>b[1]-a[1])}}
}
