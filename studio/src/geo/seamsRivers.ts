import { plain, type Cell } from '../editor/area'
import { heightInk } from '../editor/brushTypes'
import { isSoil, mountainGrade } from '../editor/catalog'
import { distance } from '../editor/nature/trail'
import type { Region } from './seams'
import type { Trace } from './seamsGraph'

// 退水後的舊河道採用附近的土壤與岸高。一般筆畫不一定還有可回復的原始床面。
function bank(c:Region,i:number,bed:number) {
  const {w,z,ink,wet}=c
  for(let k=1;k<=5;k++){
    for(const j of [i-k*w,i+k*w,i-k,i+k]){
      if(Math.abs(j%w-i%w)>k||!isSoil(ink[j])||wet[j]||z[j]<bed)continue
      return {...plain(ink[j]),z:z[j],wet:0}
    }
  }
  const h=Math.min(4600,bed+230)
  return {...plain(heightInk(h)),z:h,wet:0}
}

// 每個截面的中心由尋路給定，左右岸沿用上、下游河寬，偶數寬度只補一側。
function strip(c:Region,line:number[],half:(k:number)=>number,visit:(j:number,k:number,d:number)=>void){
  const {w,h}=c
  for(let k=0;k<line.length;k++){
    const i=line[k],x=i%w,y=Math.floor(i/w),r=Math.min(12,half(k))
    const lo=-Math.floor(r),hi=Math.ceil(r)-1
    for(let b=lo;b<=hi;b++)for(let a=lo;a<=hi;a++){
      if(x+a<0||y+b<0||x+a>=w||y+b>=h)continue
      const j=i+a+b*w
      if(c.scope[j]&&c.land[j]&&a*a+b*b<=r*r)visit(j,k,Math.sqrt(a*a+b*b))
    }
  }
}

// 改道前，以候選河床從頭至尾走一遍四向鄰接，並確認碰到舊床的支流仍可匯入。
// 若舊床經過不允許改動的地格，或原匯流點會孤立，整段保留。
function connected(c:Region,start:number,old:Set<number>,channel:Map<number,Cell>) {
  const {wet,w}=c
  const fringe=new Set<number>()
  for(const i of old)if(!channel.has(i))for(const j of [i-w,i+w,i-1,i+1]){
    if(wet[j]&&!old.has(j)&&Math.abs(j%w-i%w)<=1)fringe.add(j)
  }
  const queue=[start],seen=new Set(queue)
  for(let k=0;k<queue.length;k++){
    const i=queue[k]
    fringe.delete(i)
    for(const j of [i-w,i+w,i-1,i+1])if(Math.abs(j%w-i%w)<=1&&!seen.has(j)&&(channel.has(j)||fringe.has(j))){
      seen.add(j);queue.push(j)
    }
  }
  return !fringe.size&&seen.size>=channel.size&&[...channel.keys()].every(i=>seen.has(i))
}

export function stream(c:Region,t:Trace):void {
  const {z,w,wet,fixed,scope}=c
  const {path,a,b,widths}=t,breakage=!path.length
  const reject=(i:number)=>c.failed(i)
  if(!breakage&&z[a.i]<z[b.i]&&!b.mouth&&(b.flow??0)<=0&&(a.flow??0)>=0){
    return stream(c,{...t,a:b,b:a,path:path.slice().reverse()})
  }
  if(z[a.i]<z[b.i])return c.failed(b.i,'出口逆坡')
  if(c.repair&&!breakage){
    if(!path.some((i,k)=>k&&z[i]>z[path[k-1]]))return
    // 逆坡修復不可順便改道。由下游最低允許高度約束上游，固定兩端。
    let level=z[a.i]
    const edits=new Map<number,Cell>()
    for(const i of path){
      level=Math.max(z[b.i],Math.min(level,z[i]))
      if(level===z[i])continue
      const cell={...c.read(i),z:level}
      if(!scope[i]||fixed[i]||!c.allows(i,cell))return reject(i)
      edits.set(i,cell)
    }
    edits.forEach((cell,i)=>c.put(i,cell))
    return
  }
  // 未穿越邊界的微小水格或只有一個有效格寬的緊鄰節點無需改道。
  if(path.length===2||!breakage&&distance(a.i,b.i,w)<2||!breakage&&!wet[a.i])return
  if(!breakage&&path.length*widths[a.i]>90000)return c.limited()
  adjust(c,t)
}

function adjust(c:Region,t:Trace) {
  const {a,b,path,widths}=t
  const {z,wet,fixed,scope,ink}=c,carve=c.priority==='river'&&c.water==='carve'
  const reject=(i:number)=>c.failed(i)
  const line=c.route(t)
  if(!line)return c.failed(path[path.length>>1]??a.i,'無法避開地勢或保護區')
  const old=new Set<number>(),channel=new Map<number,Cell>(),edges=new Map<number,Cell>()
  // 不可擦掉交界截面或匯流點。寬度以原河道的邊緣距離估計。
  strip(c,path,k=>Math.max(.5,widths[path[k]]-.12,Math.min(a.width,b.width)/2),j=>{
    if(c.feature[j]&&!fixed[j]&&wet[j]===1)old.add(j)
  })
  const keep=(i:number)=>channel.set(i,c.read(i))
  keep(a.i);keep(b.i)
  let level=z[a.i]
  const radius=(k:number)=>Math.max(.5,(a.width+(b.width-a.width)*k/(line.length-1))/2)
  for(let k=1;k<line.length-1;k++){
    const i=line[k]
    const target=z[a.i]+(z[b.i]-z[a.i])*k/(line.length-1)
    // 沿可用低地下降，避免中途改道後抬升河床。外側河段和兩端高程不改。
    level=Math.min(level,Math.max(z[b.i],Math.round(.62*target+.38*Math.min(target,z[i]))))
    const cell={ink:wet[i]?ink[i]:3,z:level,wet:1,plant:false,ice:!!wet[i]&&c.read(i).ice}
    if(fixed[i]&&z[i]!==level)return c.failed(i,'交界或匯流點高度不合')
    if(!scope[i]||!c.allows(i,cell))return reject(i)
    channel.set(i,cell)
  }
  strip(c,line,k=>radius(k)+(carve?3:0),(j,k,d)=>{
    if(fixed[j]||channel.has(j)||wet[j]&&!old.has(j))return
    const bed=channel.get(line[k])!.z??z[line[k]]
    if(d<radius(k)||d===radius(k)&&j<line[k]){
      if(!carve&&!wet[j]&&(mountainGrade(ink[j])||z[j]>Math.max(4650,bed+1200)))return
      const cell={ink:wet[j]?ink[j]:3,z:bed,wet:1,plant:false,ice:!!wet[j]&&c.read(j).ice}
      if(c.allows(j,cell))channel.set(j,cell)
    }else if(carve&&!wet[j]){
      const target=bed+850+1200*Math.max(0,d-radius(k))**1.4
      const fade=c.power?Math.min(1,c.power(j,true)*100/c.strength):1
      const cap=Math.round(z[j]+fade*(target-z[j]))
      if(z[j]<=cap||(edges.get(j)?.z??Infinity)<=cap)return
      const cell={...plain(heightInk(cap)),z:cap,wet:0}
      if(c.allows(j,cell))edges.set(j,cell)
    }
  })
  if(!connected(c,a.i,old,channel))return c.failed(a.i,'支流或原河段無法銜接')
  for(const j of old)if(!channel.has(j)){
    const cell=bank(c,j,z[j])
    if(!c.allows(j,cell))return reject(j)
    edges.set(j,cell)
  }
  // 一條完整候選河段都通過檢核後才交給上層寫入。
  edges.forEach((cell,i)=>{if(!channel.has(i))c.put(i,cell)})
  channel.forEach((cell,i)=>{if(i!==a.i&&i!==b.i&&!fixed[i])c.put(i,cell)})
}
