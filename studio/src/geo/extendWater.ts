import { visible, type Sheet } from '../editor/model'
import { topology } from '../editor/path'
import { topZ } from '../editor/brushTypes'
import { clamp, noise } from '../editor/nature/landUtil'
import type { Settings } from '../settings/types'
import type { Grid } from './extend'

// 一個連續水面只接一條河，寬度從交界量起。沿流向寫入單調河床，轉彎補一格以維持四向連通。
function crossings(g:Grid,s:Sheet,horizontal:boolean,high:boolean) {
  const {w,h,z,wet,key,origin,left,right,bottom,top}=g
  const step=horizontal?1:w,out=(horizontal?w:1)*(high?1:-1)
  const limit=horizontal?(high?h-top-1:bottom):(high?w-right-1:left)
  if(!limit)return 0
  const last=horizontal?right-left:top-bottom
  const start=horizontal?(high?top:bottom)*w+left:bottom*w+(high?right:left)
  const at=(t:number,d:number)=>start+t*step+d*out
  const paths=s.layers.filter(l=>l.path?.kind==='river'&&visible(s,l)).map(l=>{
    const p=l.path!,{source,outlet}=topology(p)
    return [p.nodes[source],p.nodes[outlet]]
  })
  let count=0
  for(let t=0;t<=last;){
    const type=wet[at(t,0)]
    if(!type){t++;continue}
    const first=t
    while(t<=last&&wet[at(t,0)]===type)t++
    const width=t-first,mid=first+Math.floor(width/2),gate=at(mid,0)
    const x=gate%w,y=Math.floor(gate/w),u=x-origin.x,v=y-origin.y
    let bed=z[gate],drift=0,upstream=false
    // 沿原圖往內追蹤河道方向和落差。平坦手繪河道有路徑時，優先採用其源、口設定。
    seek:for(let d=8;d>=1;d--)for(let k=0;k<=2*d;k++){
      const q=mid+(k%2?1:-1)*Math.ceil(k/2)
      if(q<0||q>last||wet[at(q,-d)]!==type)continue
      drift=(mid-q)/d
      upstream=z[at(q,-d)]<bed
      break seek
    }
    for(const [source,outlet] of paths){
      if(Math.hypot(source.x-x,source.y-y)<=width/2+1){upstream=true;break}
      if(Math.hypot(outlet.x-x,outlet.y-y)<=width/2+1){upstream=false;break}
    }
    let center=mid,previous=mid
    const lake=type===2
    const length=lake?clamp(width*.7,4,28):upstream?Math.min(limit,Math.round(g.span*.76)):limit
    for(let d=1;d<=length;d++){
      const sway=noise(key+21,u/27+d/9,v/27)
      if(d>1){
        // 對比兩側斜坡。往上游尋找高處，往下游讓河道順著谷底，避免筆直切開山脊。
        const a=z[at(Math.max(0,previous-1),d)],b=z[at(Math.min(last,previous+1),d)]
        const terrain=lake?0:clamp((b-a)/850,-.73,.73)*(upstream?1:-1)
        center=clamp(center+clamp(drift*Math.exp(-d/11)+.8*sway+terrain,-1,1),0,last)
      }
      const m=Math.round(center),i=at(m,d)
      if(!z[i]||wet[i])break
      if(!lake&&d>1)bed=upstream?Math.min(topZ,Math.max(bed+14,Math.min(z[i],bed+98))):
        Math.max(1,Math.min(z[i],bed-12))
      const taper=lake?Math.sqrt(1-((d-1)/length)**2):upstream?1-.8*(d-1)/length:1
      const size=Math.max(1,Math.round(width*taper))
      const low=m-Math.floor(size/2),high=low+size-1
      for(let q=Math.max(0,Math.min(low,previous));q<=Math.min(last,Math.max(high,previous));q++){
        const j=at(q,d)
        if(z[j]&&!wet[j]){z[j]=bed;wet[j]=type}
      }
      previous=m
      if(d===1&&!lake)count++
    }
  }
  return count
}

// 在遠離舊邊界的新山地尋找往海岸或既有河道的短水路。只留下有出口且順坡的完整路徑。
function tributaries(g:Grid,settings:Settings){
  if(!settings.density)return
  const {w,h,z,wet,origin,inside}=g
  const interval=Math.round(78-.44*settings.density)
  const start=(offset:number)=>((offset%interval)+interval)%interval
  const steps=[1,-1,w,-w]
  for(let y=start(origin.y);y<h;y+=interval)for(let x=start(origin.x);x<w;x+=interval){
    let source=-1
    for(let a=y;a<Math.min(h,y+interval);a+=4)for(let b=x;b<Math.min(w,x+interval);b+=4){
      const i=a*w+b
      if(z[i]>(z[source]??3000)&&!wet[i]&&!inside(b,a))source=i
    }
    if(source<0)continue
    const path=[source]
    for(let k=0;k<160;k++){
      const pos=path[k]
      let next=-1,best=z[pos]
      for(const step of steps){
        const i=pos+step
        if(i<0||i>=w*h||Math.abs(i%w-pos%w)>1||inside(i%w,Math.floor(i/w)))continue
        if(z[i]<best){next=i;best=z[i]}
      }
      if(next<0)break
      if(!z[next]||wet[next]){
        if(path.length>7)for(const i of path)wet[i]=1
        break
      }
      path.push(next)
    }
  }
}

export function water(g:Grid,s:Sheet,settings:Settings) {
  let count=0
  for(const horizontal of [true,false])for(const high of [true,false])count+=crossings(g,s,horizontal,high)
  tributaries(g,settings)
  return count
}
