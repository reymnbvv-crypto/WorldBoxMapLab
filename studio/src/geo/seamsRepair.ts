import { plain } from '../editor/area'
import { heightInk } from '../editor/brushTypes'
import { mountainGrade } from '../editor/catalog'
import type { Region } from './seams'
import { riverDistance } from './seamsGraph'

// 降低下游凸起或抬高上游凹陷。只傳遞到恢復順坡的位置，超出授權或遇鎖定便放棄整個提案。
function slope(c:Region,focus:Uint8Array) {
  const {w,z,scope}=c,dist=riverDistance(c),dirs=[-1,1,w,-w]
  let budget=2400000
  function level(start:number,target:number,direction:number) {
    const edits=new Set([start])
    for(const i of edits){
      if(--budget<0||!scope[i]||!c.allows(i,{...c.read(i),z:target}))return
      for(const d of dirs){
        const j=i+d
        if(!dist[j]||dist[j]!==dist[i]+direction||Math.abs(i%w-j%w)>1)continue
        if((target-z[j])*direction>0)edits.add(j)
      }
    }
    return {edits,target}
  }
  for(let i=0;i<focus.length;i++)if(focus[i]&&dist[i]){
    for(const d of dirs){
      const j=i+d
      if(!dist[j]||dist[j]>=dist[i]||Math.abs(i%w-j%w)>1||z[j]<=z[i])continue
      const lower=level(j,z[i],-1),raise=level(i,z[j],1)
      const plan=raise&&(!lower||raise.edits.size<lower.edits.size)?raise:lower
      if(!plan)c.failed(i)
      else for(const k of plan.edits)c.put(k,{...c.read(k),z:plan.target})
      if(budget<=0)return c.limited()
    }
  }
}

// 單一或整類診斷只修補該次指出的格子，不能趁機重建旁邊的整條山脈或河流。
export function fix(c:Region,kind:string,focus:Uint8Array){
  if(kind==='rise'&&c.waterway)return slope(c,focus)
  if(kind!==(c.waterway?'gap':'ridge'))return
  const {w,land,z,ink,scope,feature,wet}=c
  for(let i=0;i<focus.length;i++)if(focus[i]&&scope[i]&&land[i]&&!wet[i]){
    for(const d of [1,w]){
      const a=i-d,b=i+d
      if(!feature[a]||!feature[b]||Math.abs(a%w-b%w)>2)continue
      const height=Math.round((z[a]+z[b])/2)
      const cell=c.waterway?{...plain(3),z:height,wet:1}:
        {...plain(heightInk(Math.max(7101,height))),z:Math.max(7101,height),wet:0}
      if(c.waterway&&mountainGrade(ink[i])&&(c.priority!=='river'||c.water!=='carve'))c.failed(i,'保留山脊')
      else if(!c.allows(i,cell))c.failed(i)
      else c.put(i,cell)
      break
    }
  }
}
