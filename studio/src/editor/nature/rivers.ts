import type { Cell } from '../area'
import { estimatedZ } from '../brushTypes'
import { topology, type TerrainPath } from '../path'
import { atHeight, clamp, coastDistance, keyOf, noise } from './landUtil'
import { distance, nearest, point, trail } from './trail'
import { HEIGHT, WATER, type Context } from './types'

const sea=(c:Context,i:number)=>!!c.materials[c.ink[i]].sea&&!c.wet[i]
const depth=(k:number)=>clamp(k,1,3)
const index=(c:Context,p:{x:number,y:number})=>p.x<0||p.x>=c.w||p.y<0||p.y>=c.h?-1:p.y*c.w+p.x
const water=(ink:number,z:number,wet=1):Cell=>({ink,z,wet,plant:false,ice:false})

class Queue {
  ids:number[]=[]
  costs:number[]=[]
  push(id:number,cost:number) {
    let j=this.ids.length
    while(j>0){
      const parent=(j-1)>>1
      if(this.costs[parent]<=cost)break
      this.ids[j]=this.ids[parent]
      this.costs[j]=this.costs[parent]
      j=parent
    }
    this.ids[j]=id
    this.costs[j]=cost
  }
  pop() {
    const next=this.ids[0],id=this.ids.pop()!,cost=this.costs.pop()!
    const n=this.ids.length
    if(!n)return next
    let j=0
    while(j*2+1<n) {
      let child=j*2+1
      if(child+1<n&&this.costs[child+1]<this.costs[child])child++
      if(cost<=this.costs[child])break
      this.ids[j]=this.ids[child]
      this.costs[j]=this.costs[child]
      j=child
    }
    this.ids[j]=id
    this.costs[j]=cost
    return next
  }
}

// 四向 A*。費用包含逆坡、離開引導廊道的距離與蜿蜒偏移；高度取自河床下方，
// 否則原河道自身的低谷會讓改道後的解仍然黏在舊河道上。
function planner(c:Context,floor:Int32Array) {
  const {w,h,o,z,wet}=c,n=z.length
  const offsets=[0,-1,1,-w,w]
  const previous=new Int8Array(n),cost=new Float32Array(n),touched:number[]=[]
  const terrain=o.riverPriority==='terrain',free=o.riverPriority==='free'
  const key=keyOf(c,52),bend=o.bends/100
  let budget=3600000
  return (from:number,to:number)=>{
    if(from<0||to<0||budget<0)return
    if(!wet[from]&&!sea(c,from)&&!c.allows(from,water(3,floor[from])))return
    const ocean=sea(c,to),offshore=sea(c,from)
    const barrier=Math.max(7100,floor[from]+600,floor[to]+600)
    for(const i of touched)previous[i]=0
    touched.length=0
    const a=point(from,w),b=point(to,w),dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)
    const queue=new Queue()
    queue.push(from,0)
    previous[from]=5
    cost[from]=0
    touched.push(from)
    const reach=Math.min(c.radius,Math.max(2,length*(terrain?.6:.36)))
    const amplitude=Math.min(reach,length*.24)*bend
    const wave=Math.max(4,Math.min(20,length*.26))
    let limit=Math.min(300000,Math.ceil(160+(length+4)*(reach+2)*5))
    while(queue.ids.length) {
      const i=queue.pop()
      if(previous[i]<0)continue
      if(i===to){
        const chain=[i]
        for(let j=i;j!==from;){
          j-=offsets[Math.abs(previous[j])]
          chain.push(j)
        }
        return chain.reverse()
      }
      if(--budget<0||--limit<0){
        if(budget===-1)c.warn('河網較密集，達到尋路上限，剩餘河段保留原貌。')
        return
      }
      previous[i]*=-1
      const x=i%w
      for(let dir=1;dir<=4;dir++) {
        const j=i+offsets[dir]
        if(j<0||j>=w*h||dir===1&&!x||dir===2&&x===w-1||previous[j]<0)continue
        const u=j%w,v=Math.floor(j/w),project=((u-a.x)*dx+(v-a.y)*dy)/length
        const cross=((v-a.y)*dx-(u-a.x)*dy)/length
        if(Math.abs(cross)>reach+.75||project< -reach||project>length+reach)continue
        const power=c.power(j,WATER)
        // 河口可以點在海岸的第二格以外。入海後只沿水面到終點，不得再從海上登陸。
        const waterway=sea(c,j)
        if(waterway&&!ocean&&!offshore||!waterway&&ocean&&sea(c,i))continue
        if(!waterway&&!wet[j]&&!power)continue
        if(terrain&&floor[j]>barrier&&!waterway)continue
        const rise=floor[j]-floor[i],high=Math.max(0,floor[j]-4400)
        const slope=free?0:Math.max(0,rise)/(terrain?300:4400)+high/(terrain?820:27000)
        const target=amplitude*power*noise(key,project/wave,from%97)*Math.sin(Math.PI*project/length)
        const avoid=Math.abs(cross-target)*(terrain?.13:.82)
        const next=cost[i]+1+avoid+slope+.12*bend*noise(key+1,u/2,v/2)+.12*(dir!==-previous[i]?1:0)
        if(previous[j]&&cost[j]<=next)continue
        if(!wet[j]&&!waterway&&!c.allows(j,water(3,floor[j])))continue
        if(!previous[j])touched.push(j)
        previous[j]=dir
        cost[j]=next
        queue.push(j,next+.87*(Math.abs(u-b.x)+Math.abs(v-b.y)))
      }
    }
  }
}

type Route=ReturnType<typeof planner>
type Reach={line:number[],start:number,end:number}
interface Mouth {id:number,up:number,kind:TerrainPath['outlet']}

// 依 5C 的父節點和流向還原匯流點。自動尋路只省略沒有分支的中間控制點。
function reaches(c:Context,p:TerrainPath,main:Set<number>,route:Route) {
  const {nodes}=p,result:Reach[]=[]
  const children=nodes.map(()=>0)
  for(let i=1;i<nodes.length;i++)children[nodes[i].parent]++
  for(let i=1;i<nodes.length;i++) {
    const auto=c.o.riverMode==='auto'
    if(auto&&children[i]===1)continue
    let parent=nodes[i].parent
    while(auto&&parent>0&&children[parent]===1)parent=nodes[parent].parent
    const downstream=main.has(i)&&!p.reverse
    const start=downstream?parent:i,end=downstream?i:parent
    const line=route(index(c,nodes[start]),index(c,nodes[end]))
    if(!line)return
    result.push({line,start,end})
  }
  return result
}

function heightOf(c:Context,base:Cell) {
  const material=c.materials[base.ink]
  return base.z??estimatedZ[material.mountain||material.sea||base.ink]??(material.high?3600:1200)
}

// 沒有河流路徑時，自動模式在可用陸地選高且不貼岸的源頭，尋找最近的
// 低地出口。海岸、既有水面優先，整片陸地則容許河流出界。
function headwaters(c:Context,route:Route) {
  const {w,h,z,wet}=c
  const land=wet.map((v,i)=>Number(!v&&!sea(c,i)&&c.power(i,WATER)>0))
  const depth=coastDistance(land,w,h)
  let from=-1,best=-1
  for(let i=0;i<land.length;i++)if(land[i]){
    const x=i%w,y=Math.floor(i/w),d=Math.min(depth[i],x+1,y+1,w-x,h-y)
    const score=Math.sqrt(d)*(1+Math.min(8400,z[i])/1900)*(.95+.1*c.random(x,y))
    if(score>best){best=score;from=i}
  }
  if(from<0)return
  let to=-1,lowest=Infinity,ocean=false
  for(let i=0;i<land.length;i++)if(land[i]&&i!==from) {
    const x=i%w,y=Math.floor(i/w)
    const edge=!x||x===w-1||!y||y===h-1
    if(!edge&&depth[i]>1)continue
    const shore=x>0&&sea(c,i-1)||x<w-1&&sea(c,i+1)||y>0&&sea(c,i-w)||y<h-1&&sea(c,i+w)
    const score=distance(i,from,w)+z[i]/230+(shore?0:w+h)
    if(score<lowest){lowest=score;to=i;ocean=shore}
  }
  if(to<0)return
  const line=route(from,to)
  if(line)return {line,ocean}
}

interface Channels {
  width:Uint16Array
  ink:Uint8Array
  bottom:Uint16Array
  restore:Uint8Array
  mouths:Mouth[]
}

function trace(c:Context,g:Channels,floor:Int32Array,route:Route) {
  const {wet,source,w,o}=c,{width,ink,bottom,restore,mouths}=g
  const {band,axis}=trail(c)
  const paths=c.paths.filter(p=>p.kind==='river')
  const drawn=wet.some((v,i)=>!!v&&!!source[i])
  // 未指定河道來源時仍可沿目前可見的河湖修飾。沒有向量控制點的水面
  // 原樣保留，避免把手繪湖泊當成一條筆畫而把整個湖移走。
  for(let i=0;i<wet.length;i++)if(wet[i]&&(drawn?source[i]:!paths.length)){
    width[i]=1
    bottom[i]=c.z[i]
  }
  let blocked=0,gaps=0
  for(const p of paths){
    const graph=topology(p),{nodes}=p,outlet=nodes[graph.outlet]
    const id=index(c,outlet)
    let up=-1,movable=o.riverMode!=='exact',change:Reach[]|undefined
    const old:number[]=[],missing:number[]=[]
    function remember(i:number) {
      if(!source[i]||source[i]!==c.ink[i]||restore[i])return
      if(!wet[i]&&source[i]!==p.bank&&!(p.carve&&source[i]===6))return
      const under=c.under(i)
      if(wet[i]&&(!c.allows(i,under)||c.power(i,WATER)<o.strength*.001)){movable=false;return}
      restore[i]=2
      old.push(i)
      floor[i]=heightOf(c,under)
    }
    for(const {a,b,index:k,start,end} of graph.segments){
      const A=nodes[nodes[k].parent],B=nodes[k]
      const size=(t:number)=>Math.round(A.width+(B.width-A.width)*(start+t*(end-start)))
      if(movable) {
        const bank=p.bank?p.bankWidth:0,rim=p.carve?Math.max(3,bank+2):bank
        band(a,b,Math.max(size(0),size(1))/2+rim,(i,d,t,left)=>{
          const r=size(t)/2+rim
          if(d<r||d===r&&!left)remember(i)
        })
      }
      axis(a,b,i=>{
        // 斜向 1 格寬河道的四向補點可能在筆幅外，改道時也要還原。
        if(movable&&wet[i])remember(i)
        if(!wet[i]&&!sea(c,i))missing.push(i)
        if(id>=0&&graph.main.has(k)){
          const d=distance(i,id,w)
          const back=Math.max(6,outlet.width*2)
          if(d>=back&&d<back+1)up=i
        }
      })
    }
    if(movable)change=reaches(c,p,graph.main,route)
    if(!change){
      for(const i of old)restore[i]=0
      if(o.riverMode!=='exact')blocked++
      for(const i of missing) {
        if(!c.power(i,WATER)||!c.allows(i,water(3,floor[i]))){gaps++;continue}
        if(!width[i]){
          width[i]=1
          ink[i]=3
          bottom[i]=o.riverPriority==='carve'?Math.min(1200,floor[i]):floor[i]
        }
      }
    }else{
      // 整條路徑的所有河段都找到可走的解後，才還原舊河床和舊河岸。
      for(const i of old){
        restore[i]=1
        if(!ink[i]&&wet[i])width[i]=0
      }
      // 由支流往匯流點，再由主線源頭往河口。開谷時下游承接上游最低河床，
      // 避免經過控制點後高程又突然抬升。反向河流的每段都往較小索引流。
      const order=(r:Reach)=>!p.reverse&&graph.main.has(r.end)&&graph.main.has(r.start)?r.start:-r.start
      change.sort((a,b)=>order(a)-order(b))
      const bed=new Uint16Array(nodes.length).fill(1200)
      for(const {line,start,end} of change){
        const a=nodes[start],b=nodes[end]
        let level=bed[start]
        for(let k=0;k<line.length;k++){
          const i=line[k],t=k/Math.max(1,line.length-1)
          const size=Math.round(a.width+(b.width-a.width)*t)
          level=Math.min(level,floor[i],ink[i]?bottom[i]:1200)
          if(width[i]>size){
            if(o.riverPriority==='carve')bottom[i]=level
            continue
          }
          width[i]=size
          ink[i]=Math.round(a.ink+(b.ink-a.ink)*t)
          bottom[i]=o.riverPriority==='carve'?level:floor[i]
        }
        bed[end]=Math.min(level,bed[end])
        if(end===graph.outlet)up=line[Math.max(0,line.length-1-Math.max(6,b.width*2))]
      }
    }
    if(id>=0)mouths.push({id,up,kind:p.outlet})
  }
  if(gaps)c.warn('部分河道中心被其他圖層或保護區截斷，請檢查引導路徑。')
  if(blocked)c.warn('有 '+blocked+' 條河道受地形、選區或保護限制，無法全段連通，已保留原河道。')
  if(!paths.length&&o.riverMode==='points'&&width.some(Boolean))c.warn('沒有河流控制點，本次沿現有河湖修飾。')
  if(!paths.length&&o.riverMode==='auto'&&!width.some(Boolean)){
    const source=headwaters(c,route)
    if(!source)return
    const {line,ocean}=source
    let level=1200
    for(let k=0;k<line.length;k++){
      const i=line[k]
      width[i]=Math.max(1,Math.round(o.riverWidth*(.6+.4*k/line.length)))
      ink[i]=3
      level=Math.min(level,floor[i])
      bottom[i]=o.riverPriority==='carve'?level:floor[i]
    }
    mouths.push({id:line[line.length-1],up:line[Math.max(0,line.length-7)],kind:ocean?'ocean':'channel'})
  }
}

function tributaries(c:Context,g:Channels,floor:Int32Array,route:Route) {
  const {w,h,o,random}=c,{width,ink,bottom}=g
  if(!o.streams||c.radius<3)return
  const target=Math.min(c.radius,Math.max(6,Math.min(w,h)*.09))
  // 依目標河長留出匯流間距，寬河的相鄰格不會同時長出多條支流。
  const joints:number[]=[],spacing=Math.ceil(target*.68)
  const cols=Math.ceil(w/spacing),bins=new Int32Array(cols*Math.ceil(h/spacing)).fill(-1)
  for(let i=0;i<width.length;i++)if(width[i]&&c.wet[i]!==2&&!sea(c,i)){
    const {x,y}=point(i,w)
    if(random(x,y,60)>=.0011*o.streams*clamp(o.strength/55))continue
    const bx=Math.floor(x/spacing),by=Math.floor(y/spacing)
    let close=false
    for(let u=bx-1;u<=bx+1;u++)for(let v=by-1;v<=by+1;v++){
      const j=bins[v*cols+u]
      if(j>=0&&distance(i,j,w)<spacing)close=true
    }
    if(!close){joints.push(i);bins[by*cols+bx]=i}
  }
  if(!joints.length)return
  const existing=nearest(c,width)
  for(const j of joints) {
    const {x,y}=point(j,w)
    let best=0,from=-1
    for(let k=0;k<12;k++) {
      const angle=random(x,y,61+k)*2*Math.PI,r=target*(.48+.52*random(x,y,80+k))
      const a=Math.round(x+Math.cos(angle)*r),b=Math.round(y+Math.sin(angle)*r)
      const i=index(c,{x:a,y:b})
      if(i<0||width[i]||sea(c,i)||!c.power(i,WATER))continue
      const away=distance(i,existing[i],w)-width[existing[i]]/2
      if(away<target*.42)continue
      const score=away*(.6+Math.min(floor[i],7600)/4400)
      if(score>best){best=score;from=i}
    }
    if(from<0)continue
    const stream=route(from,j)
    if(!stream)continue
    // 在第一個交會處匯入，避免沿下游平行再開第二條水道。
    let level=1200
    for(const i of stream){
      if(width[i])break
      width[i]=Math.max(1,Math.min(Math.round(width[j]*.5),o.riverWidth))
      ink[i]=3
      level=Math.min(level,floor[i])
      bottom[i]=o.riverPriority==='carve'?level:floor[i]
    }
  }
}

function mouths(c:Context,g:Channels,floor:Int32Array,route:Route) {
  const {o,w}=c,{width,ink,bottom}=g
  const pools=new Uint8Array(width.length)
  for(const {id,up,kind} of g.mouths) {
    if(kind==='lake'){
      pools[id]=1
      if(o.lakes)width[id]=Math.max(width[id],Math.min(2*c.radius,Math.ceil(width[id]*1.6+4)))
      continue
    }
    if(kind!=='ocean'||!o.delta||up<0||id===up)continue
    const {x,y}=point(id,w),p=point(up,w),span=distance(id,up,w)
    const spread=Math.min(c.radius,Math.max(2,span*.78))
    for(const side of [-1,1]){
      const tip=index(c,{x:Math.round(x+side*(y-p.y)/span*spread),y:Math.round(y-side*(x-p.x)/span*spread)})
      if(tip<0)continue
      const line=route(up,tip)
      if(!line)continue
      for(const k of line)if(!width[k]&&!sea(c,k)){
        width[k]=1
        ink[k]=3
        bottom[k]=o.riverPriority==='carve'?Math.min(floor[k],800):floor[k]
      }
    }
  }
  return pools
}

function banks(c:Context,mask:Uint8Array) {
  const {w,h,z,o}=c
  const carve=o.riverPriority==='carve'&&o.valley>0
  if(!o.banks&&!carve)return
  const key=keyOf(c,74),d=coastDistance(mask,w,h)
  const span=Math.min(c.radius,1+o.valley*.09)
  for(let i=0;i<d.length;i++){
    if(!d[i]||d[i]>Math.max(2,span)||c.wet[i]||sea(c,i))continue
    const power=c.power(i,HEIGHT)
    if(!power)continue
    const {x,y}=point(i,w),edge=noise(key,x/4,y/4),old=c.get(i)
    const bank=o.banks&&d[i]<=1.54+.64*edge
    const depth=carve?clamp((1-d[i]/(span+.7))*(.9+.3*o.valley/100)):0
    const lowered=Math.round(z[i]-Math.max(0,z[i]-950)*depth*power)
    const cell=lowered!==z[i]?atHeight(c,old,lowered):{...old}
    if(bank&&edge>-.11&&power>.16&&lowered<=2440){
      cell.ink=4
      cell.plant=false
      cell.ice=false
      if(carve)cell.z=Math.min(lowered,360)
    }
    if(cell.z!==old.z||cell.ink!==old.ink)c.put(i,cell)
  }
}

export function rivers(c:Context) {
  const {o,w,wet,z}=c,n=wet.length
  const g:Channels={width:new Uint16Array(n),ink:new Uint8Array(n),bottom:new Uint16Array(n),
    restore:new Uint8Array(n),mouths:[]}
  const floor=z.slice(),route=planner(c,floor)
  trace(c,g,floor,route)
  const {width,ink,bottom,restore}=g
  if(!width.some(Boolean)){
    c.warn('找不到可連通的河湖，請畫出河道，或在可用陸地選擇自動尋路。')
    return
  }
  tributaries(c,g,floor,route)
  const pools=mouths(c,g,floor,route)
  const near=nearest(c,width),mask=new Uint8Array(n).fill(1),key=keyOf(c,88)
  for(let i=0;i<n;i++){
    const j=near[i],d=distance(i,j,w),x=i%w,y=Math.floor(i/w)
    const lake=!!pools[j]||!ink[j]&&wet[j]===2
    let r=width[j]/2
    if(lake&&o.lakes)r=Math.max(1.35,r)*(1+.38*noise(key,x/3,y/3))
    if(d>r&&!restore[i])continue
    const p=c.power(i,WATER)
    // 編輯強度與保留程度限制擴張，中心軸仍有一格。偶數河寬只取一側邊界。
    if(!restore[i]&&d>0)r=.5+(r-.5)*clamp(p/.53)
    const steep=o.riverPriority==='terrain'&&floor[i]>Math.max(7100,floor[j]+600)
    const inside=(d<r||d===r&&i>j)&&!steep
    if(inside&&!sea(c,i)&&(!wet[i]||restore[i])&&p>0){
      const lowered=o.riverPriority==='carve'?Math.min(floor[i],bottom[j]):floor[i]
      const level=Math.round(floor[i]+(lowered-floor[i])*clamp(c.power(i,HEIGHT)/.6))
      c.put(i,water(ink[j]||depth(c.ink[j]),level,lake?2:1))
    }else if(!inside&&restore[i]&&p>0)c.put(i,c.under(i))
    if(inside&&wet[i])mask[i]=0
  }
  banks(c,mask)
}
