import type { Settings } from '../settings/types'
import { arrange, connect, geo, grid, masses, shore } from './layoutCoast'

const {noise,seed,groups}=geo.core
type Mode='faithful'|'guided'|'free'
type Plan={land:Uint8Array,notes:string[],islands?:Uint8Array}

// 邊界「接壤」只要求主要大陸有一段連續接壤。從該側最近的主陸延伸，避免另造孤島。
function border(c:Settings,land:Uint8Array,held:Uint8Array,notes:string[]) {
  const w=c.width*64,h=c.height*64,s=Math.min(w,h),b={w,h},{edge,sides}=geo.atlas
  const g=groups(land,w,h),k=seed(c,'boundary')
  const span=Math.ceil(s*.065)
  const ends=sides.map((_,d)=>{
    const len=d%2?h:w,limit=d%2?w:h
    let depth=limit,mid=Math.floor(len/2)
    for(let j=span+2;j<len-span-2;j++)for(let u=0;u<depth;u++) {
      const id=g.labels[edge(b,d,j,u)]
      if(id&&g.sizes[id]>=.1*g.total){depth=u;mid=j;break}
    }
    return {d,depth,mid,len,limit}
  })
  const closest=ends.reduce((a,z)=>z.depth<a.depth?z:a)
  for(const e of ends){
    const {d,len,depth,mid,limit}=e
    const rule=c.boundary==='custom'?c.edges[d]:c.boundary==='ocean'?'sea':e===closest?'land':'free'
    if(rule==='land'||rule==='mixed'){
      if(depth<limit)for(let t=0;t<Math.min(limit,depth+span);t++){
        const f=t/(depth+span),bend=span*Math.sin(2*Math.PI*f)*noise(k+d,f*3,0)
        const r=span*(1+.3*noise(k+d,t/span,1)+.24*Math.cos(2*Math.PI*f))
        for(let j=Math.max(1,Math.round(mid+bend-r));j<Math.min(len-1,mid+bend+r);j++){
          const i=edge(b,d,j,t)
          if(!held[i])land[i]=1
        }
      }
    }
    if(rule==='mixed'||rule==='sea')for(let j=0;j<len;j++){
      const width=rule==='sea'?1+s*.022*(1+.64*noise(k+d,j*9/s,0)+.21*noise(k+d,j*25/s,0)):
        span*(1.24+.2*noise(k+d,j/span*3,0))-Math.abs(j-(mid<len/2?.8:.2)*len)
      for(let t=0;t<width;t++){
        const i=edge(b,d,j,t)
        if(!held[i])land[i]=0
      }
    }
    if(rule==='free')continue
    let dry=0,wet=0,maxDry=0,maxWet=0
    for(let j=0;j<len;j++){
      const i=edge(b,d,j)
      held[i]=1
      dry=land[i]?dry+1:0;wet=land[i]?0:wet+1
      maxDry=Math.max(dry,maxDry);maxWet=Math.max(wet,maxWet)
    }
    if(rule==='sea'?maxDry>0:maxDry<s*.095||rule==='mixed'&&maxWet<s*.095)notes.push(sides[d]+'側未達指定的邊界條件。')
  }
}

// 共圍內海的兩側沿原有腹地往外延伸，避開已經劃出的內海、河口與保護區。
function banks(c:Settings,b:ReturnType<typeof grid>,land:Uint8Array) {
  const basin=b.basinSea
  if(!basin?.shared)return
  const {w,h}=b,{x,y,scale}=basin
  const g=groups(land,w,h),inland=geo.core.coastDistance(land,w,h)
  for(const j of [c.focus-1,basin.other]){
    const r=b.regions[j],k=seed(c,'rim')+j
    let best=Infinity,a=0,d=0
    for(let i=0;i<land.length;i++)if(g.labels[i]===r.id){
      const dx=i%w-x,dy=Math.floor(i/w)-y
      const cost=Math.hypot(dx,dy)-1.3*Math.min(inland[i],scale*.55)
      if(cost<best){best=cost;a=dx;d=dy}
    }
    const span=Math.hypot(a,d)
    for(let t=1;t<=span;t++){
      const f=t/span,bend=Math.sin(f*Math.PI)*.08*noise(k,f*3,0)
      const X=x+a*f-bend*d,Y=y+d*f+bend*a,R=scale*(.59+.24*noise(k+1,4*f,1))
      for(let v=Math.max(0,Math.ceil(Y-R));v<=Math.min(h-1,Y+R);v++)
        for(let u=Math.max(0,Math.ceil(X-R));u<=Math.min(w-1,X+R);u++){
          const i=v*w+u
          if(!b.fixed[i]&&(v-Y)**2+(u-X)**2<R*R)land[i]=1
        }
    }
  }
}

function crossings(c:Settings,land:Uint8Array,held:Uint8Array,changes:string[],notes:string[]) {
  const b=grid(c,land,held)
  if(!b.regions.length)return
  const focus=Math.min(c.focus,b.regions.length)
  if(focus!==c.focus)notes.push('目前主要陸塊不足，改以核心 '+focus+' 為準。')
  c={...c,focus}
  const inner=b.inner=c.bay==='inner'||c.style.sea||b.main===3
  const bridge=c.lock==='land'||c.lock==='free'&&(changes.includes('bridge')||c.mode==='land')
  const channel=c.lock==='water'||c.lock==='split'||c.lock==='free'&&(changes.includes('channel')||c.mode==='water')
  if(bridge&&!inner&&b.regions.length>1)connect(c,land,held,masses(land,b.w,b.h),b.regions[focus-1].id)
  if(inner) {
    geo.straits.sea(c,b,land,c.seaLayout!=='single')
    if(c.seaLayout==='shared'&&!b.basinSea?.shared)notes.push('主要陸塊不足，無法形成多塊大陸共圍的內海。')
    banks(c,b,land)
    for(let i=0;i<land.length;i++)if(!held[i]&&b.fixed[i])land[i]=2-b.fixed[i]
  }
  geo.straits.prepare(c,b,land)
  // 此時尚未生成河流，使用零流量參考，讓陸橋優先選擇較少涉水的路線。
  const ref=bridge?{land,q:new Float32Array(land.length),z:new Float32Array(land.length)}:undefined
  const v=geo.straits.variant(c,b,land,bridge?'bridge':channel?'channel':'natural',ref)
  let blocked=false
  for(let i=0;i<land.length;i++){
    if(held[i]) {
      if(land[i]!==v.land[i]||b.fixed[i]&&b.fixed[i]!==2-land[i])blocked=true
    }else{
      if(land[i]!==v.land[i]||v.protect[i]||b.fixed[i])held[i]=1
      land[i]=v.land[i]
    }
  }
  if(blocked)notes.push('海灣或通道遇到固定區域，已保留原格。')
}

function islands(c:Settings,land:Uint8Array,held:Uint8Array,big:boolean,small:boolean,notes:string[]){
  const b=grid(c,land,held)
  if(b.regions.length) {
    const focus=Math.min(c.focus,b.regions.length)
    c={...c,focus}
    geo.straits.prepare(c,b,land)
    if(big&&c.islandCount!==0)geo.insular.place(c,b,land)
    if(small&&c.islands)geo.archipelago.place(c,b,land,1)
  }
  const count=b.big?.length??0
  if(big&&c.islandCount>count)notes.push('符合離岸條件的空間不足，新增大型島嶼 '+count+'／'+c.islandCount+' 座。')
}

// 海陸轉換只以編輯前的可見世界為來源，預覽、套用和取消不共用可寫記憶體。
export function layout(c:Settings,source:Uint8Array,fixed:Uint8Array,random:Uint8Array,changes:string[],mode:Mode):Plan {
  const w=c.width*64,h=c.height*64,n=w*h
  if(source.length!==n||fixed.length!==n||random.length!==n)throw Error('海陸與保護範圍的尺寸不符。')
  if(!fixed.includes(0))return {land:source.slice(),notes:['海陸均已固定。請檢查高度、水深、選區及保護設定。']}
  const has=(...keys:string[])=>keys.some(key=>changes.includes(key))
  const notes:string[]=[],held=fixed.slice()
  const old=source.reduce((a,b)=>a+b,0),fresh=mode==='free'||!old
  const land=fresh?random.map((a,i)=>held[i]?source[i]:a):source.slice()
  const target=has('land')||fresh?Math.round(c.land*n/100):old
  const count=has('count','distribution','strict')||c.strict
  const reshape=has('seed','coastSeed','shape','arms','detail','style')
  const strength=mode==='faithful'?.3:has('shape','arms','detail','style')?1:.55
  if(!fresh&&(reshape||target!==old))shore(c,land,held,random,target,reshape?strength:0)
  if(!fresh&&count)arrange(c,land,held,Math.max(1,c.count-+(c.lock==='split'&&!c.style.sea&&c.bay!=='inner')))
  if(!fresh&&(has('lock','mode','bridge','channel','bay','depth','focus','seaLayout')||
       has('style')&&(geo.styles.lead(c.style)===3||c.style.sea)))crossings(c,land,held,changes,notes)
  if(!fresh&&c.boundary!=='auto')border(c,land,held,notes)
  const big=has('islandCount','islandScale','islandRange'),small=has('islands')
  if(!fresh&&(big||small))islands(c,land,held,big,small,notes)
  for(let i=0;i<n;i++)if(fixed[i])land[i]=source[i]
  let result=groups(land,w,h)
  if(has('land')&&Math.abs(target-result.total)>n*.005) {
    // 補償新地峽、島群或海灣的面積，同時避免磨掉新切出的窄通道。
    for(let i=0;i<n;i++)if(land[i]&&result.sizes[result.labels[i]]<.1*result.total)held[i]=1
    shore(c,land,held,random,target,0)
    result=groups(land,w,h)
  }
  if(has('land')&&Math.abs(target-result.total)>n*.005)
    notes.push('保護或邊界限制使陸地率為 '+(100*result.total/n).toFixed(1)+'%，未達 '+c.land+'%。')
  if(count&&result.counts[1]!==c.count)
    notes.push('目前有 '+result.counts[1]+' 塊主要大陸，未達指定的 '+c.count+' 塊。')
  const added=land.map((t,i)=>+(!!t&&!source[i]&&result.sizes[result.labels[i]]<.1*result.total))
  return {land,notes,islands:added}
}
