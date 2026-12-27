import { getMask } from './area'
import { visible } from './model'
import { topology } from './path'
import { drainage, type Grid } from './smartGrid'
import type { Kind } from './smartTypes'

// Zhang–Suen 細化。只處理目前四向相連的一條河網，再把選中的河心分配回實際河寬。
// 預算限制巨大水面造成的重複掃描，避免誤把整片手繪海洋當成河道。
function center(g:Grid,river:Uint8Array) {
  const {w,h,n}=g
  const nodes=river.slice()
  let cells=0
  for(let i=0;i<n;i++)cells+=river[i]
  const list=new Int32Array(cells)
  for(let i=0,j=0;i<n;i++)if(river[i])list[j++]=i
  let budget=48_000_000
  for(;;){
    let removed=0
    for(let phase=0;phase<2;phase++){
      budget-=cells
      if(budget<0)throw Error('水域過寬，請先選「完整河流」或用水域工具標出河道。')
      let count=0
      for(let k=0;k<cells;k++){
        const i=list[k],x=i%w,y=Math.floor(i/w)
        const a=y+1<h?nodes[i+w]:0,c=x+1<w?nodes[i+1]:0,e=y?nodes[i-w]:0,r=x?nodes[i-1]:0
        if(phase?a*r*(c+e):c*e*(a+r))continue
        const b=x+1<w&&y+1<h?nodes[i+w+1]:0,d=x+1<w&&y?nodes[i-w+1]:0
        const f=x&&y?nodes[i-w-1]:0,l=x&&y+1<h?nodes[i+w-1]:0
        const sum=a+b+c+d+e+f+r+l
        if(sum>=2&&sum<=6&&sum-a*b-b*c-c*d-d*e-e*f-f*r-r*l-l*a===1)g.queue[count++]=i
      }
      if(count===cells)break
      for(let k=0;k<count;k++)nodes[g.queue[k]]=0
      if(count){
        let m=0
        for(let k=0;k<cells;k++)if(nodes[list[k]])list[m++]=list[k]
        cells=m;removed+=count
      }
    }
    if(!removed)return nodes
  }
}

function endpoints(g:Grid,river:Uint8Array) {
  const {sheet,at,w,n,land,frame,z,wet,neighbours}=g
  // 手繪路徑的源流及河口優先於預估。圖層被隱藏、被覆蓋或已裁切時不可誤取舊節點。
  for(const l of sheet.layers)if(visible(sheet,l)&&getMask(l.tiles,at,w)){
    if(l.path?.kind==='river'){
      const {source,outlet}=topology(l.path)
      const select=(index:number)=>{
        const {x,y}=l.path!.nodes[index]
        return x>=0&&x<w&&y>=0&&y<g.h&&river[y*w+x]?y*w+x:-1
      }
      const start=select(source),end=select(outlet)
      if(end>=0)return {start,end,known:true}
    }
    break
  }
  let end=-1,best=Infinity,water=false
  const shore=(j:number)=>{if(!land[j]&&!river[j]||wet[j]===2)water=true}
  for(let i=0;i<n;i++)if(river[i]){
    water=false
    neighbours(i,shore)
    const cost=(water?0:frame(i)?17000:34000)+z[i]
    if(cost<best){best=cost;end=i}
  }
  return {start:-1,end,known:false}
}

function split(g:Grid,river:Uint8Array,kind:Kind){
  const {n,w,queue,at,neighbours,nearest,spread,bit}=g
  const {start,end,known}=endpoints(g,river)
  const line=center(g,river),isLine=(i:number)=>!!line[i]
  const outlet=nearest(end,isLine)
  if(outlet<0)throw Error('河道太短，請改選完整河流。')
  // 以出水口為根的樹。遇到環形河道時以到出口的最短路徑消除循環。
  const parent=new Int32Array(n).fill(-1),children=new Uint8Array(n)
  parent[outlet]=outlet
  queue[0]=outlet
  let tail=1,current=0
  const add=(j:number)=>{
    if(parent[j]>=0||!line[j])return
    // 直角轉彎不可抄斜角，否則會多出單格假支流。
    if(Math.abs(j-current)!==1&&Math.abs(j-current)!==w&&
      (line[current+Math.sign(j%w-current%w)]||line[current+w*Math.sign(j-current)]))return
    parent[j]=current
    children[current]++
    queue[tail++]=j
  }
  for(let k=0;k<tail;k++){current=queue[k];neighbours(current,add,true)}
  const used=(i:number)=>parent[i]>=0
  const tip=start>=0?nearest(start,used):queue[tail-1]
  const seed=nearest(at,used)
  const labels=new Int32Array(n)
  for(let j=0;j<tail;j++)labels[queue[j]]=1
  function mark(start:number,stopAtFork=false){
    for(let i=start;;i=parent[i]){
      labels[i]=2
      if(i===outlet||stopAtFork&&i!==start&&children[i]>1)break
    }
  }
  if(kind==='up'){
    labels[seed]=2
    for(let j=1;j<tail;j++)if(labels[parent[queue[j]]]===2)labels[queue[j]]=2
  }else if(kind==='down')mark(seed)
  else if(kind==='segment'){
    mark(seed,true)
    for(let j=1;j<tail;j++){
      const i=queue[j],p=parent[i]
      if(labels[p]===2&&children[p]===1)labels[i]=2
    }
  }else mark(tip)
  spread(labels,river)
  const area=bit(i=>labels[i]===(kind==='branch'?1:2))
  return {area,detail:known?'已知 · 路徑流向，河心依地格推估':'推估 · 依河床高程及出口推估流向'}
}

export function watercourse(g:Grid,kind:Kind) {
  const {at,wet,land,bit,distance,flags,size}=g
  let river:Uint8Array
  let detail='已知 · 可見河道資料'
  if(wet[at]){
    river=g.flood(at,i=>wet[i]===wet[at])
    if(wet[at]===2&&kind!=='catchment')throw Error('這裡是湖泊，請點選與湖泊相接的河流。')
  }else if(kind==='catchment'&&land[at]){
    // 點到分水嶺內部時，先求出水匯往哪一段河道，再取完整流域。
    const {to}=drainage(g,new Uint8Array(g.n)),root=to[at]-1
    if(root<0||!wet[root])return {area:bit(i=>to[i]===to[at]),detail:'推估 · 依高程推估同一排水出口的集水區'}
    river=g.flood(root,i=>wet[i]===wet[root])
  }else if(!land[at]&&(flags[at]&8)){
    const water=bit(i=>!land[i]),depth=distance(water)
    const max=1+Math.round(size*6)
    const open=new Int32Array(g.n)
    for(let i=0;i<g.n;i++)if(depth[i]>max)open[i]=1
    g.spread(open,water,max)
    river=g.flood(at,i=>!land[i]&&!!(flags[i]&8)&&!open[i])
    detail='推估 · 未標明河流類別，依水面寬度推估'
    if(!river[at])throw Error('這片水面太寬，請點選標記河流或調高靈敏度。')
  }else throw Error('請點選河道。可用水域筆刷標示河流，或選「完整流域」後點陸地。')
  if(kind==='river')return {area:river,detail}
  if(kind==='catchment'||kind==='watershed'){
    if(kind==='watershed')river=split(g,river,'up').area
    const {to}=drainage(g,river)
    return {area:bit(i=>to[i]===-1),detail:'推估 · 依可見水系、地勢與溢流水位推估集水區'}
  }
  const part=split(g,river,kind)
  if(!wet[at])part.detail=detail+'，'+part.detail
  return part
}
