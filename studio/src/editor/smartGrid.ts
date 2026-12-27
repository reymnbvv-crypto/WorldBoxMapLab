import { engine } from '../engine'
import { baseInk, isSea, mountainGrade } from './catalog'
import { estimatedZ } from './brushTypes'
import { reader } from './model'
import type { SmartRequest } from './smartTypes'

const core=(engine as unknown as {core:{
  distance:(mask:Uint8Array,w:number,h:number,edge?:boolean)=>Uint16Array
  groups:(mask:Uint8Array,w:number,h:number)=>{labels:Int32Array,sizes:number[],total:number}
}}).core

// 所有選取操作都只讀當前可見的合成世界。高程缺值留在分析暫存，永不寫回圖層。
export function grid({sheet,base,query}:SmartRequest){
  const {w,h}=sheet,n=w*h,at=query.y*w+query.x
  const ink=new Uint8Array(n),land=new Uint8Array(n),wet=new Uint8Array(n),high=new Uint8Array(n)
  const z=new Uint16Array(n),flags=new Uint8Array(n)
  const read=reader(sheet,base)
  for(let i=0;i<n;i++){
    const c=read(i)
    ink[i]=c.ink
    high[i]=mountainGrade(c.ink)
    land[i]=+(!isSea(c.ink)||!!c.wet)
    wet[i]=c.wet??0
    z[i]=c.z??(c.wet?240:estimatedZ[baseInk(c.ink)]??1200)
    flags[i]=+c.ice+2*(+c.plant)+4*(+(c.z===null))+8*(+(c.wet===null))
  }
  const size=query.sensitivity/100
  const frame=(i:number)=>i<w||i>=n-w||i%w===0||i%w===w-1
  const distance=(mask:Uint8Array,edge=false)=>core.distance(mask,w,h,edge)
  const groups=(mask:Uint8Array)=>core.groups(mask,w,h)
  const bit=(test:(i:number)=>boolean)=>{
    const area=new Uint8Array(n)
    for(let i=0;i<n;i++)area[i]=+test(i)
    return area
  }
  const queue=new Int32Array(n)
  const neighbours=(i:number,visit:(j:number)=>void,diag=false)=>{
    const x=i%w
    if(x)visit(i-1)
    if(x<w-1)visit(i+1)
    if(i>=w)visit(i-w)
    if(i<n-w)visit(i+w)
    if(!diag)return
    if(x&&i>=w)visit(i-w-1)
    if(x&&i<n-w)visit(i+w-1)
    if(x<w-1&&i>=w)visit(i-w+1)
    if(x<w-1&&i<n-w)visit(i+w+1)
  }
  function nearest(p:number,test:(i:number)=>boolean,max=Infinity){
    let hit=-1,best=max*max
    const x=p%w,y=Math.floor(p/w)
    for(let i=0;i<n;i++)if(test(i)){
      const d=(x-i%w)**2+(y-Math.floor(i/w))**2
      if(d<=best){hit=i;best=d}
    }
    return hit
  }
  // 共用暫存佇列。每個命中的格子只入列一次。
  function flood(p:number,test:(i:number)=>boolean,diag=false){
    const out=new Uint8Array(n)
    let tail=0
    const add=(i:number)=>{
      if(!out[i]&&test(i)){out[i]=1;queue[tail++]=i}
    }
    if(p>=0)add(p)
    for(let head=0;head<tail;head++)neighbours(queue[head],add,diag)
    return out
  }
  function choose(test:(i:number)=>boolean,radius=0,diag=false) {
    return flood(test(at)?at:radius?nearest(at,test,radius):-1,test,diag)
  }
  // 從多個來源同時擴張，歸屬最近的山脊、河心或水域核心。
  function spread(labels:Int32Array,allowed:Uint8Array,limit=n) {
    let tail=0
    for(let i=0;i<n;i++)if(labels[i])queue[tail++]=i
    let head=0,label=0
    const add=(i:number)=>{
      if(allowed[i]&&!labels[i]){labels[i]=label;queue[tail++]=i}
    }
    while(head<tail&&limit-->0){
      const end=tail
      while(head<end){const i=queue[head++];label=labels[i];neighbours(i,add)}
    }
    return labels
  }
  return {w,h,n,at,size,sheet,base,ink,land,wet,high,flags,z,frame,distance,groups,bit,queue,
    neighbours,nearest,flood,choose,spread}
}
export type Grid=ReturnType<typeof grid>

// 半島和海灣由狹窄地峽或水口與主體區隔。收縮再沿原圖擴張分配各自的邊界。
export function lobes(g:Grid,mask:Uint8Array,radius:number,ocean:boolean){
  const {groups,frame,distance,spread,bit,n,at}=g
  const d=distance(mask)
  const {labels,sizes}=groups(bit(i=>d[i]>radius))
  const outside=new Set<number>()
  if(ocean)for(let i=0;i<n;i++)if(labels[i]&&frame(i))outside.add(labels[i])
  let largest=0
  for(let i=1;i<sizes.length;i++)if(sizes[i]>sizes[largest])largest=i
  if(!outside.size)outside.add(largest)
  spread(labels,mask,radius*3+2)
  return {labels,outside,id:labels[at]}
}

// 從河湖、海岸與邊界按溢流水位由低至高淹水。每格只需儲存集水出口和佇列後繼。
// 海域不加入佇列。湖河按可見類型保留，流域可把指定主流與全部支流視作共同出口。
export function drainage(g:Grid,river?:Uint8Array){
  const {n,w,z,land,wet,frame,neighbours}=g
  const regional=land.includes(0)
  const max=16640,heads=new Int32Array(max+1).fill(-1),tails=new Int32Array(max+1)
  const next=g.queue,to=new Int32Array(n),fill=z.slice()
  function insert(i:number,key:number,height:number){
    fill[i]=height;to[i]=key;next[i]=-1
    if(heads[height]<0)heads[height]=i
    else next[tails[height]]=i
    tails[height]=i
  }
  for(let i=0;i<n;i++){
    if(river?.[i])insert(i,-1,0)
    else if(land[i]){
      if(river&&wet[i])insert(i,i+1,0)
      // 有海岸的世界只從實際海岸排水，碰到圖框的大陸可自然延伸。
      else if(!regional&&frame(i)||i>=w&&!land[i-w]||i<n-w&&!land[i+w]||
        i%w&&!land[i-1]||i%w!==w-1&&!land[i+1])insert(i,i+1,z[i])
    }
  }
  let level=0,root=0
  const add=(i:number)=>{if(land[i]&&!to[i])insert(i,root,Math.max(level,z[i]))}
  for(;level<=max;level++)while(heads[level]>=0){
    const i=heads[level]
    heads[level]=next[i];root=to[i]
    neighbours(i,add)
  }
  return {to,fill}
}
