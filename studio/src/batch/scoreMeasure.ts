import { engine } from '../engine'
import { reader } from '../editor/model'
import { pack } from '../editor/area'
import { isSea, isSoil, mountainGrade } from '../editor/catalog'
import { groups } from '../editor/nature/landUtil'
import { grid, type Grid } from '../geo/grid'
import { analyse, runoff } from '../geo/analysis'
import { defaults, localLimit, type Request, type Stats, type Window } from '../geo/types'
import { innerSea } from '../rebuild/score'
import { masses } from '../rebuild/layoutCoast'
import { different, frame } from './compare'
import { encode, network } from './scoreRoutes'
import type { Surface } from './surface'
import { samples, type Summary } from './scoreTypes'

// 極大工程只在能涵蓋選區與周圍參考格時使用 5F，否則逐列讀出地格與保留率。
function region(r:Request) {
  const {sheet:s}=r
  if(s.w*s.h>localLimit&&!s.selection&&!s.trace)return
  try{return grid(r,[])}
  catch(e){
    if(s.w*s.h<=localLimit||!(e instanceof Error)||!/299 區塊|範圍內沒有地格/.test(e.message))throw e
  }
}

function basic():Stats {
  return {score:null,scores:[null,null,null,null,null],reasons:[],penalty:0,land:0,continents:0,islands:0,
    reach:0,open:0,harbors:0,plain:0,river:0,lake:0,mountains:0,trees:0,ice:0,estimated:0,
    rain:0,humidity:0,temperature:0,biomes:[]}
}

// 與差異圖共用座標和屬性判斷。自然延伸按原點偏移，只在共同範圍比對。
function changes(s:Surface,original:Surface,a:Window,g:Grid|undefined,stats:Stats) {
  const source=original.sheet,target=s.sheet
  const current=reader(target,s.base),prior=reader(source,original.base)
  const {offsets:[from,to]}=frame([source,target])
  const top=new Int8Array(a.w).fill(-1)
  let compared=0,changed=0,heights=0,error=0,edges=0,kept=0,soil=0
  for(let y=0,i=0;y<a.h;y++){
    let left=-1
    const Y=a.y+y,b=Y+to.y-from.y
    for(let x=0;x<a.w;x++,i++){
      const X=a.x+x,t=X+to.x-from.x
      const row=g?g.read(i):current(Y*target.w+X)
      const land=Number(!!row.wet||!isSea(row.ink))
      if(isSoil(row.ink))soil++
      if(!g){
        stats.land+=land
        if(row.wet===1)stats.river++
        if(row.wet===2)stats.lake++
        if(mountainGrade(row.ink))stats.mountains++
        if(row.plant)stats.trees++
        if(row.ice)stats.ice++
        if(land&&row.z===null)stats.estimated++
      }
      if(t<0||b<0||t>=source.w||b>=source.h){top[x]=left=-1;continue}
      const old=prior(b*source.w+t)
      compared++
      if(different(old,row,255))changed++
      if(row.z!==null&&old.z!==null){heights++;error+=Math.abs(old.z-row.z)}
      const was=Number(!!old.wet||!isSea(old.ink))
      // 每一條原來的四向海陸交界只算一次，兩側的海陸方向都要維持。
      if(left>=0&&(left&1)!==was){edges++;if(land===was&&(left>>1)===(left&1))kept++}
      const up=top[x]
      if(up>=0&&(up&1)!==was){edges++;if(land===was&&(up>>1)===(up&1))kept++}
      top[x]=left=(land<<1)|was
    }
  }
  return {soil,compared,changed,retained:compared?1-changed/compared:null,
    coast:edges?kept/edges:null,heightDelta:heights?error/heights:null}
}

// 多樣性以同一組歸一化測點估算。地格、高程分帶、河湖、植被和冰雪分開比對。
function profile(s:Surface,a:Window){
  const read=reader(s.sheet,s.base),out=new Uint8Array(samples*samples*2)
  for(let y=0,k=0;y<samples;y++)for(let x=0;x<samples;x++){
    const i=(a.y+Math.floor((y+.5)*a.h/samples))*s.sheet.w+a.x+Math.floor((x+.5)*a.w/samples)
    const c=read(i)
    out[k++]=c.ink
    out[k++]=(pack(c)&15)|((c.z===null?0:Math.min(15,1+Math.floor(c.z/700)))<<4)
  }
  return encode(out)
}

// 窄山口需能從橫向或縱向穿過，有兩側相對的山壁，相鄰通路合併為一處。
// 過濾兩座孤峰之間的缺口與僅能走一格的盲谷。
function passes(g:Grid,routes:Uint8Array) {
  const {w,h,n,ink}=g
  const marks=new Uint8Array(n)
  const walk=(i:number)=>routes[i]===1||routes[i]===3
  function ridge(i:number,step:number,span:number) {
    for(let k=1;k<=span;k++){
      const j=i+step*k
      if(mountainGrade(ink[j])>=8)return k<span&&mountainGrade(ink[j+step])>=8
      if(!walk(j))return false
    }
    return false
  }
  for(let y=2;y<h-2;y++)for(let x=2,i=y*w+2;x<w-2;x++,i++){
    if(!walk(i))continue
    if(walk(i-w)&&walk(i+w)&&walk(i-2*w)&&walk(i+2*w)&&ridge(i,-1,Math.min(x,5))&&ridge(i,1,Math.min(w-1-x,5))||
      walk(i-1)&&walk(i+1)&&walk(i-2)&&walk(i+2)&&ridge(i,-w,Math.min(y,5))&&ridge(i,w,Math.min(h-1-y,5)))marks[i]=1
  }
  return groups(marks,w,h).sizes.length-1
}

export function analyseCandidate(s:Surface,original:Surface):Summary {
  const {sheet,base}=s,{w,h}=sheet
  const settings={...engine.generate.defaults,...s.settings}
  const r:Request={sheet,base,settings,options:defaults(sheet,settings.seed),page:'inspect',plants:0,oldLocks:s.oldLocks}
  const g=region(r),flow=g&&runoff(g,r)
  const m=g&&analyse(g,r,flow)
  const area=m?.area??{x:0,y:0,w,h}
  const stats=m?.stats??basic()
  const summary:Summary={...changes(s,original,area,g,stats),...stats,w,h,area,
    coverage:!m?'basic':area.w===w&&area.h===h?'world':'region',
    sample:profile(s,area),issues:{},inner:false,plains:[],passes:0,ranges:0,basins:0,navigation:''}
  if(g&&m&&flow){
    const {ink,land,w:cols,h:rows}=g
    summary.issues=Object.fromEntries(Object.entries(m.issues).map(([k,v])=>[k,v.length]))
    summary.navigation=network(m.routes)
    summary.inner=!!innerSea({...settings,seaLayout:'auto'},{w:cols,h:rows,s:Math.min(cols,rows)},land,masses(land,cols,rows))
    summary.passes=passes(g,m.routes)
    const sizes=(mask:Uint8Array)=>groups(mask,cols,rows).sizes.slice(1)
    summary.ranges=sizes(ink.map(v=>Number(mountainGrade(v)>=8))).length
    summary.basins=sizes(land.map((v,i)=>+(v>0&&flow.filled[i]>g.z[i]+400))).filter(v=>v>=4).length
    summary.plains=sizes(ink.map(v=>+isSoil(v))).sort((a,b)=>b-a).slice(0,4)
  }
  return summary
}
