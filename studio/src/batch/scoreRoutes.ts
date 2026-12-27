import runtime from '../generated/engine.js'
import type { Probe, Summary } from './scoreTypes'

const {routes}=runtime as {routes:{
  path:(mask:Uint8Array,w:number,a:number,b:number)=>{steps:number}|null
  width:(mask:Uint8Array,w:number,a:number,b:number)=>number
}}

// 只存四向通行狀態。每格兩位元，若連段更短則每段以一位元組表示 1～64 格。
// 原始陸地、港口、外海的判定來自 5F 合成地圖，改變測點不必重建候選。
export function encode(v:Uint8Array){
  let bytes=''
  for(let i=0;i<v.length;i+=8192)bytes+=String.fromCharCode(...v.subarray(i,i+8192))
  return btoa(bytes)
}
export function decode(s:string) {
  const value=atob(s)
  const out=new Uint8Array(value.length)
  for(let i=0;i<value.length;i++)out[i]=value.charCodeAt(i)
  return out
}
export function network(points:Uint8Array){
  const dense=new Uint8Array(Math.ceil(points.length/4))
  const runs=new Uint8Array(dense.length)
  let count=0
  for(let i=0;i<points.length;i++){
    const state=points[i]===3?1:points[i]
    dense[i>>2]|=state<<(2*(i&3))
    if(count>=runs.length)continue
    if(count&&(runs[count-1]&3)===state&&runs[count-1]<252)runs[count-1]+=4
    else runs[count++]=state
  }
  return count<dense.length?'r'+encode(runs.subarray(0,count)):'b'+encode(dense)
}
export function validNetwork(s:string,n:number) {
  if(typeof s!=='string'||s.length>1+4*Math.ceil(n/12)||!/^([rb])[A-Za-z0-9+/]+={0,2}$/.test(s))return false
  try {
    const v=decode(s.slice(1))
    if(s[0]==='b')return v.length===Math.ceil(n/4)&&v.every(t=>!(t&(t>>1)&85))
    return v.every(t=>(t&3)!==3)&&v.reduce((sum,t)=>sum+1+(t>>2),0)===n
  }catch{return false}
}
function read(s:string,n:number,kind:number) {
  const v=decode(s.slice(1)),mask=new Uint8Array(n)
  if(s[0]==='b'){
    for(let i=0;i<n;i++)mask[i]=Number(((v[i>>2]>>(2*(i&3)))&3)===kind)
  }else{
    let i=0
    for(const t of v){
      const end=i+1+(t>>2)
      if((t&3)===kind)mask.fill(1,i,end)
      i=end
    }
  }
  return mask
}

type Result={steps:number|null,width:number|null,reason:string}
type Kind='road'|'ship'
const cache=new WeakMap<Summary,Partial<Record<Kind,{key:string,result:Result}>>>()

// 所有候選先只求通行距離。展開單案、檢查航道或匯出時才算可滑動的最大正方形。
// 快取只留步數和寬度，不持有完整的搜尋陣列。
function sailing(s:Summary,start:number,end:number,steps:number):Result {
  let width:number|undefined
  return {steps,reason:'',get width(){
    const {w,h}=s.area
    return width??=routes.width(read(s.navigation,w*h,2),w,start,end)
  }}
}
export function probe(summary:Summary,kind:Kind,p:Probe|null):Result {
  const empty=(reason='')=>({steps:null,width:null,reason})
  if(!p)return empty()
  const key=p.join(','),record=cache.get(summary)??{}
  if(record[kind]?.key===key)return record[kind].result
  const {area:{x,y,w,h},navigation}=summary
  const name=kind==='road'?'陸路 A–B':'航道 C–D'
  function route([x1,y1,x2,y2]:Probe){
    if(!navigation)return empty(name+' 未分析')
    if(x1===x2&&y1===y2)return empty(name+' 起點和終點重疊')
    if([x1,x2].some(v=>v<x||v>=x+w)||[y1,y2].some(v=>v<y||v>=y+h))return empty(name+' 測點超出分析範圍')
    const mask=read(navigation,w*h,kind==='road'?1:2)
    const start=x1-x+(y1-y)*w,end=x2-x+(y2-y)*w
    if(!mask[start]||!mask[end])return empty(name+(kind==='road'?' 測點無法步行':' 測點不在通航水域'))
    const path=routes.path(mask,w,start,end)
    if(!path)return empty(name+' 無法通行')
    return kind==='ship'?sailing(summary,start,end,path.steps):{steps:path.steps,width:null,reason:''}
  }
  const result=route(p)
  record[kind]={key,result}
  cache.set(summary,record)
  return result
}
