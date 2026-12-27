import runtime from '../generated/engine.js'
import type { Settings } from '../settings/types'

interface Masses {labels:Int32Array,sizes:number[],counts:number[],total:number}
interface Region {x:number,y:number,area:number,a:number,b:number,angle:number,cos:number,sin:number,id:number}
interface Grid {
  w:number,h:number,s:number,main:number,regions:Region[],owner:Uint8Array,plans:{coast:number}[],
  budget:number,stages:{composition:number,islands:number,drainage:number},fixed:Uint8Array,excluded:Uint8Array,
  inner:boolean,basinSea?:{shared:boolean,other:number,x:number,y:number,scale:number},big?:unknown[]
}
interface Reference {land:Uint8Array,q:Float32Array,z:Float32Array}

// 與 v0.6.11 共用四向陸塊、距岸、內海、海峽及島群規則。傳入的骨架來自本次實際海陸。
export const geo=runtime as {
  core:{
    seed:(c:Settings,key:string)=>number
    noise:(key:number,x:number,y:number)=>number
    clamp:(x:number,lo?:number,hi?:number)=>number
    coastDistance:(a:Uint8Array,w:number,h:number)=>Float32Array
    groups:(a:Uint8Array,w:number,h:number)=>Masses
  }
  styles:{lead:(s:Settings['style'])=>number,regions:(c:Settings,areas:Pick<Region,'a'|'b'>[])=>{coast:number}[]}
  atlas:{edge:(b:{w:number,h:number},d:number,k:number,depth?:number)=>number,sides:string[]}
  straits:{
    sea:(c:Settings,b:Grid,draft:Uint8Array,lateral:boolean)=>void
    prepare:(c:Settings,b:Grid,shore:Uint8Array)=>void
    variant:(c:Settings,b:Grid,shore:Uint8Array,id:string,reference?:Reference)=>{land:Uint8Array,protect:Uint8Array}
  }
  insular:{place:(c:Settings,b:Grid,land:Uint8Array)=>void}
  archipelago:{place:(c:Settings,b:Grid,land:Uint8Array,shelfSeed:number)=>void}
}
const {clamp,seed,noise,coastDistance,groups}=geo.core

export function masses(land:Uint8Array,w:number,h:number) {
  const g=groups(land,w,h)
  const ids:number[]=[]
  for(let k=1;k<g.sizes.length;k++)if(g.sizes[k]>=.1*g.total)ids.push(k)
  ids.sort((a,b)=>g.sizes[b]-g.sizes[a])
  // 碎島世界也可按最大島設定水域。
  if(!ids.length&&g.total)ids.push(g.sizes.reduce((k,n,i)=>n>g.sizes[k]?i:k,0))
  const regions=ids.map(id=>{
    const area=g.sizes[id]
    let sx=0,sy=0,xx=0,xy=0,yy=0
    for(let i=0;i<land.length;i++)if(g.labels[i]===id){
      const x=i%w,y=Math.floor(i/w)
      sx+=x;sy+=y;xx+=x*x;xy+=x*y;yy+=y*y
    }
    const x=sx/area,y=sy/area
    xx=xx/area-x*x;yy=yy/area-y*y;xy=2*(xy/area-x*y)
    const angle=.5*Math.atan2(xy,xx-yy),gap=Math.hypot(xx-yy,xy)
    const a=Math.sqrt(Math.max(16,2*(xx+yy+gap))),b=Math.sqrt(Math.max(16,2*(xx+yy-gap)))
    return {x,y,area,a,b,angle,cos:Math.cos(angle),sin:Math.sin(angle),id}
  })
  return {regions,...g}
}

export function grid(c:Settings,land:Uint8Array,held:Uint8Array):Grid {
  const w=c.width*64,h=c.height*64,s=Math.min(w,h)
  const {regions,labels,total}=masses(land,w,h)
  const owner=new Uint8Array(land.length)
  if(regions.length>1)for(let i=0;i<land.length;i++) {
    const x=i%w,y=Math.floor(i/w)
    let best=Infinity
    for(let j=0;j<regions.length;j++){
      const r=regions[j],d=(x-r.x)**2+(y-r.y)**2
      if(labels[i]===r.id){owner[i]=j;break}
      if(d<best){owner[i]=j;best=d}
    }
  }
  const fixed=held.map((t,i)=>t?2-land[i]:0)
  return {w,h,s,main:geo.styles.lead(c.style),regions,owner,plans:geo.styles.regions(c,regions),
    stages:{composition:1,islands:3,drainage:4},inner:false,budget:total,fixed,excluded:fixed.map(t=>t===2?2:0)}
}

// 依連續權值挑選目標面積，固定格不參加排序。即使同分、全海或滿陸也有確定的格數。
function choose(land:Uint8Array,held:Uint8Array,score:Float32Array,goal:number) {
  const pool=new Float32Array(land.length)
  let n=0
  for(let i=0;i<land.length;i++) {
    if(held[i])goal-=land[i]
    else pool[n++]=score[i]
  }
  if(goal<=0||goal>=n){
    for(let i=0;i<land.length;i++)if(!held[i])land[i]=+(goal>0)
    return
  }
  const cut=pool.subarray(0,n).sort()[n-goal]
  for(let i=0;i<land.length;i++)if(!held[i]){
    land[i]=+(score[i]>cut);goal-=land[i]
  }
  for(let i=0;i<land.length&&goal;i++)if(!held[i]&&score[i]===cut){land[i]=1;goal--}
}

function field(mask:Uint8Array,w:number,h:number) {
  const z=coastDistance(mask,w,h),sea=coastDistance(mask.map(a=>1-a),w,h)
  for(let i=0;i<mask.length;i++)z[i]+=mask[i]?-.5:.5-sea[i]
  return z
}

// 保留現有陸塊中心，調整時沿有號岸距伸縮，半島、灣岸與細節分別由不同尺度控制。
export function shore(c:Settings,land:Uint8Array,held:Uint8Array,reference:Uint8Array,goal:number,amount:number) {
  const w=c.width*64,h=c.height*64,s=Math.min(w,h),k=seed(c,'coast')
  const uniform=!land.includes(1)||!land.includes(0)
  const z=field(uniform?reference:land,w,h)
  const bias=amount&&!uniform?field(reference,w,h):undefined
  const scale=amount*s*geo.styles.regions(c,[{a:w,b:h}])[0].coast
  for(let i=0;i<land.length;i++)if(!held[i]){
    const x=i%w/s,y=Math.floor(i/w)/s
    // 絕對值較大時仍保留自然起伏，避免增減陸地率後形成等寬岸線。
    const t=noise(k,x*6,y*6)+.47*noise(k+1,x*16,y*16)+.22*noise(k+2,x*39,y*39)
    z[i]+=t*Math.min(.025*s,.27*Math.abs(z[i]))
    if(bias) {
      const broad=clamp(bias[i]/(.12*s),-1,1)+noise(k+3,x*3,y*3)
      const arms=noise(k+4,x*9+.65*t,y*9)+.48*noise(k+5,x*23,y*23)
      z[i]+=scale*(.00067*c.shape*broad+.00049*c.arms*arms+.00038*c.detail*t)
    }
  }
  choose(land,held,z,goal)
}

// 從原本陸塊的長軸找分割點。按面積分位數切割，不用等距方格分區。
function divide(c:Settings,land:Uint8Array,held:Uint8Array,g:ReturnType<typeof masses>,fraction:number) {
  const w=c.width*64,r=g.regions[0],k=seed(c,'strait')+r.area
  const score=new Float32Array(land.length),values=new Float32Array(r.area)
  // 首選軸線遇到保護區時，沿長軸移動候選，再嘗試次大陸。
  for(const part of g.regions){
    if(part.area<g.total*.2)break
    let n=0
    const scale=Math.min(part.b,part.a*.6),half=Math.max(c.channel*.5,part.b*.045)
    const size=w+c.height*64,forbidden=new Uint8Array(2*size)
    for(let i=0;i<land.length;i++)if(g.labels[i]===part.id) {
      const x=i%w-part.x,y=Math.floor(i/w)-part.y,u=x*part.cos+y*part.sin,v=y*part.cos-x*part.sin
      values[n++]=score[i]=u+scale*(.27*noise(k,0,v/scale*2.2)+.079*noise(k+1,u/scale*3,v/scale*5)+.026*noise(k+2,1,v/scale*13))
      if(held[i])forbidden[Math.round(score[i])+size]=1
    }
    values.subarray(0,n).sort()
    let cut:number|undefined
    for(const ratio of [fraction,.5,.4,.6,.32,.68,.25,.75]){
      const v=values[Math.floor(n*ratio)],mid=Math.round(v)+size,margin=Math.ceil(half*1.65+1)
      if(!forbidden.subarray(mid-margin,mid+margin+1).includes(1)){cut=v;break}
    }
    if(cut===undefined)continue
    const crosses=(j:number)=>g.labels[j]===part.id&&score[j]>cut
    for(let i=0;i<land.length;i++)if(g.labels[i]===part.id&&!held[i]){
      const width=half*(1+.64*noise(k+3,i%w/part.b*5,Math.floor(i/w)/part.b*5))
      if(Math.abs(score[i]-cut)<=width||score[i]<=cut&&(
        crosses(i-w)||crosses(i+w)||i%w&&crosses(i-1)||(i+1)%w&&crosses(i+1))){
        land[i]=0;held[i]=1
      }
    }
    return
  }
}

// 同時從主要陸塊向外搜尋最短水隙。陸橋沿兩岸間的弧線展開，兩端進入原有陸格。
export function connect(c:Settings,land:Uint8Array,held:Uint8Array,g:ReturnType<typeof masses>,focus?:number) {
  const w=c.width*64,h=c.height*64,root=new Int32Array(land.length).fill(-1),queue=new Int32Array(land.length)
  const allowed=g.sizes.map(n=>n>=.1*g.total)
  let n=0
  for(let i=0;i<land.length;i++)if(land[i]&&allowed[g.labels[i]]){
    root[i]=i
    if(!land[i-w]||!land[i+w]||!land[i-1]||!land[i+1])queue[n++]=i
  }
  for(let j=0;j<n;j++){
    const i=queue[j],a=root[i],id=g.labels[a]
    for(const p of [i-w,i+w,i-1,i+1]){
      if(p<0||p>=land.length||Math.abs(p%w-i%w)>1)continue
      const b=root[p]
      if(b<0) {
        if(!held[p]){root[p]=a;queue[n++]=p}
      }else if(id!==g.labels[b]&&(!focus||focus===id||focus===g.labels[b])){
        const x=a%w,y=Math.floor(a/w),dx=b%w-x,dy=Math.floor(b/w)-y,d=Math.hypot(dx,dy)
        const k=seed(c,'bridge')
        for(let t=0;t<=Math.ceil(d)*2;t++) {
          const f=t/(Math.ceil(d)*2),bend=Math.sin(f*Math.PI)*(.08+.12*noise(k,4*f,2)+.025*noise(k+1,f*11,2))
          const cx=Math.round(x+dx*f-dy*bend),cy=Math.round(y+dy*f+dx*bend)
          const taper=Math.min(.25*d,.095*Math.min(w,h))*(2*f-1)**2
          const size=Math.ceil(c.bridge+taper*(1+.55*noise(k+2,f*9,2))),half=Math.floor(size/2)
          for(let v=cy-half;v<cy-half+size;v++)for(let u=cx-half;u<cx-half+size;u++){
            const q=v*w+u
            if(u>=0&&v>=0&&u<w&&v<h&&!held[q])land[q]=held[q]=1
          }
        }
        return
      }
    }
  }
}

export function arrange(c:Settings,land:Uint8Array,held:Uint8Array,target:number) {
  const w=c.width*64,h=c.height*64
  let g=masses(land,w,h)
  for(let j=0;j<10&&g.total&&g.counts[1]!==target;j++){
    const count=g.counts[1]
    if(count>target)connect(c,land,held,g)
    else divide(c,land,held,g,c.distribution==='even'?.5:.36)
    g=masses(land,w,h)
    if(g.counts[1]===count)break
  }
  if(g.regions.length<2||g.counts[1]!==target)return
  // 按原陸塊歸屬調整岸線，維持已開闢的海峽及陸橋。
  const areas=g.regions.reduce((sum,r)=>sum+r.area,0),scores=field(land,w,h),k=seed(c,'distribution')
  const bias=c.distribution==='even'?0:1
  const nearest=new Float32Array(land.length).fill(Infinity),owner=new Uint8Array(land.length)
  const other=new Uint8Array(land.length)
  g.regions.forEach((r,j)=>{
    for(let i=0;i<land.length;i++)other[i]=+(g.labels[i]!==r.id)
    const d=coastDistance(other,w,h)
    for(let i=0;i<land.length;i++)if(d[i]<nearest[i]){nearest[i]=d[i];owner[i]=j}
  })
  const offsets=g.regions.map((r,j)=>{
    const desired=areas*(j?1:1+bias)/(g.regions.length+bias)
    const max=Math.min(w,h)*.065
    return clamp((Math.sqrt(desired/Math.PI)-Math.sqrt(r.area/Math.PI))*.95,-max,max)
  })
  for(let i=0;i<land.length;i++) {
    const delta=offsets[owner[i]]
    scores[i]+=delta*(1+.4*noise(k,i%w*9/h,Math.floor(i/w)*9/h))
    if(!land[i]&&(i>=w&&owner[i]!==owner[i-w]||i%w&&owner[i]!==owner[i-1]))held[i]=1
  }
  choose(land,held,scores,g.total)
}
