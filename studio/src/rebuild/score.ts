import runtime from '../generated/engine.js'
import type { Result, Variant } from '../engine'
import type { Settings } from '../settings/types'
import type { Report } from './plan'
import { geo, masses } from './layoutCoast'

type Grid=Result['b']
type Land=ReturnType<typeof masses>
type Region=Land['regions'][number]
type Flow={down:Int32Array,sequence:Int32Array,filled:Uint16Array,q:Variant['q']}
type Basin={i:number,x:number,y:number,region:number,radius:number}
type Sea={enclosed:boolean,mouth:boolean,valid:boolean}
type Evaluated=Variant&{analysis:NonNullable<Variant['analysis']>,penalty:number}
const api=runtime as {
  core:{distance:(mask:Uint8Array,w:number,h:number)=>Uint16Array}
  hydro:{drain:(land:Uint8Array,w:number,h:number,z:Variant['z'],rain:Variant['rain'],runoff:null,regional:boolean)=>Flow}
  routes:{path:(mask:Variant['walk'],w:number,a:number,b:number)=>Variant['t']['road']|null}
  morphology:{measure:(b:Grid,v:Variant,flow:Flow)=>Variant['form']}
  strategy:{
    drainage:(b:Grid,v:Variant,flow:Flow,wet:Variant['wet'],model:{basins:Basin[]})=>{basins:{valid:boolean}[]}
    analyse:(c:Settings,b:Grid,list:Variant[],sea:Sea|null)=>void
    rank:(c:Settings,list:Variant[])=>{list:Evaluated[]}
  }
}

// 外部海岸沒有事先規劃的內海中心或出口。只以原始海水辨識，不讓橫越陸地的河道充當出口。
export function innerSea(c:Settings,{w,h,s}:Grid,land:Uint8Array,g:Land):Sea|null {
  if(!g.total||g.total===w*h)return null
  const water=land.map(x=>1-x)
  const open=(labels:Int32Array)=>{
    const frame=new Set<number>()
    for(let x=0;x<w;x++){frame.add(labels[x]);frame.add(labels[(h-1)*w+x])}
    for(let y=0;y<h;y++){frame.add(labels[y*w]);frame.add(labels[(y+1)*w-1])}
    return frame
  }
  const raw=geo.core.groups(water,w,h),outer=open(raw.labels)
  const room=api.core.distance(water,w,h)
  // 逐步閉合狹口。只有原先通海、閉口後仍保有足夠面積且被大陸包圍的水域才成立。
  for(let r=1;r<=Math.ceil(.1*s);r=Math.ceil(1.5*r)){
    const {labels,sizes}=geo.core.groups(water.map((v,i)=>+(v&&room[i]>r)),w,h)
    const outside=open(labels),seen=new Set<number>()
    const minimum=Math.max(24,Math.round(.0015*s*s),2*r*r)
    for(let i=0;i<labels.length;i++){
      const id=labels[i]
      if(!id||outside.has(id)||sizes[id]<minimum||seen.has(id)||!outer.has(raw.labels[i])||room[i]<2*r)continue
      seen.add(id)
      const shores=new Set<number>()
      let hits=0
      for(let k=0;k<32;k++){
        const dx=Math.cos(k*Math.PI/16),dy=Math.sin(k*Math.PI/16)
        for(let t=r;;t++){
          const x=Math.round(i%w+dx*t),y=Math.round(Math.floor(i/w)+dy*t)
          if(x<0||x>=w||y<0||y>=h)break
          const key=g.labels[y*w+x]
          if(key&&g.sizes[key]>=.1*g.total){shores.add(key);hits++;break}
        }
      }
      if(hits>=22&&(c.seaLayout==='auto'||(c.seaLayout==='shared'?shores.size>=2:shores.size===1)))
        return {enclosed:true,mouth:true,valid:true}
    }
  }
  return null
}

// 以實際主要陸塊的長軸尋找陸路兩端、相對的沿岸港口，以及逐區的低地。
// 盆地的環山、腹地比例與下游檢查沿用原本的 strategy.drainage。
function sample({w,h,s}:Grid,v:Variant,g:Land,r:Region|undefined,region:number) {
  const basins:Basin[]=[]
  if(!r)return {basins,road:undefined,ship:undefined}
  const radius=Math.max(3,Math.floor(.17*Math.min(s,r.b)))
  const stride=Math.max(radius,Math.ceil(Math.sqrt(w*h/512)))
  const lows=new Map<number,number>()
  let left=-1,right=-1,first=-1,last=-1
  let dl=Infinity,dr=Infinity,lo=Infinity,hi=-Infinity
  for(let i=0;i<v.land.length;i++){
    if(g.labels[i]!==r.id||!v.walk[i])continue
    const x=i%w,y=Math.floor(i/w)
    const along=(x-r.x)*r.cos+(y-r.y)*r.sin
    const across=(x-r.x)*r.sin-(y-r.y)*r.cos
    const soil=v.types[i]===4||v.types[i]===5
    const offset=across*across+(soil?0:radius*radius)
    const a=offset+(along+.58*r.a)**2,d=offset+(along-.58*r.a)**2
    if(a<dl){dl=a;left=i}
    if(d<dr){dr=d;right=i}
    if(soil&&x>=radius&&y>=radius&&x<w-radius&&y<h-radius){
      const key=Math.floor(y/stride)*w+Math.floor(x/stride)
      const low=lows.get(key)
      if(low===undefined||v.z[i]<v.z[low])lows.set(key,i)
    }
    if(v.t.port.ports[i])for(const j of [i-w,i+w,i-1,i+1]){
      if(v.land[j]||!v.t.sea[j]||Math.abs(j%w-x)>1)continue
      if(along<lo){lo=along;first=j}
      if(along>hi){hi=along;last=j}
    }
  }
  for(const i of lows.values())basins.push({i,x:i%w,y:Math.floor(i/w),radius,region})
  const road=left!==right?api.routes.path(v.walk,w,left,right)??undefined:undefined
  const ship=first!==last?api.routes.path(v.t.sea,w,first,last)??undefined:undefined
  return {basins,road,ship}
}

// 評分過程會寫入 analysis 與 reasons，全部寫入暫存副本。外部設定與舊工程維持原樣。
export function assess(c:Settings,b:Grid,v:Variant):Report {
  const {w,h,s}=b
  const map=masses(v.land,w,h),selected=map.regions[c.focus-1]
  const {basins,road,ship}=sample(b,v,map,selected??map.regions[0],c.focus-1)
  const raw=v as Variant&Partial<Flow>
  // Worker 內直接使用這次的實際流向。舊圖及已送往顯示端的資料只有高程和降雨。
  const flow:Flow=raw.down&&raw.sequence&&raw.filled?{down:raw.down,sequence:raw.sequence,filled:raw.filled,q:v.q}:
    api.hydro.drain(v.land,w,h,v.z,v.rain,null,map.total!==w*h)
  const grid={w,h,s,atlas:true,modern:true}
  const drain=api.strategy.drainage(grid,v,flow,v.wet,{basins:selected?basins:[]})
  drain.basins.sort((a,b)=>Number(b.valid)-Number(a.valid))
  const form=api.morphology.measure(grid,v,flow)
  const sea=c.bay==='inner'||c.style.sea||c.style.mix[3]||c.style.main==='D'?innerSea(c,b,v.land,map):null
  const reasons:string[]=[]
  if(c.strict&&map.counts[1]!==c.count)reasons.push('要求 '+c.count+' 塊主要大陸，實際 '+map.counts[1]+' 塊')
  if(!c.style.sea&&c.bay==='inner'&&!sea&&(geo.styles.lead(c.style)===3||c.seaLayout!=='auto'))
    reasons.push('未辨識到符合指定構圖且通往外海的內海')
  const shards=map.sizes.filter(n=>n>0&&n<Math.max(5,s*.036)).length
  const t={...v.t,road,ship,shards}
  const copy:Variant={...v,t,reasons,form,drain,before:v.before??v.walk,edits:v.edits??0}
  api.strategy.analyse(c,{w,h,s},[copy],sea)
  const [result]=api.strategy.rank(c,[copy]).list
  return {score:result.score,scores:result.analysis.scores,penalty:result.penalty,reasons}
}
