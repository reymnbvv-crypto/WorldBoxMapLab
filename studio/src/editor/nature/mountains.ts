import { estimatedZ, topZ } from '../brushTypes'
import { topology } from '../path'
import { atHeight, clamp, coastDistance, keyOf, mainland, noise } from './landUtil'
import { distance, nearest, point, trail } from './trail'
import { medial, rebuild, reroute } from './ranges'
import { HEIGHT, ICE, RANGE, WATER, type Context } from './types'

const ridge=1,pass=2,pathArea=4,extension=8
export type Spine={mask:Uint8Array,level:Uint16Array,width:Uint16Array,bearing:Int8Array}

// 保留 5C 的實際脊寬與左右坡，山口則穿過新生山麓，避免豁口兩端被支脈封住。
function paths(c:Context,s:Spine) {
  const {axis,band}=trail(c),{mask,level,width,bearing}=s
  const {o}=c
  for(const p of c.paths)if(p.kind==='mountain') {
    const radius=(w:number)=>(Math.min(p.ridge,w)+Math.max(0,w-p.ridge)*Math.max(p.left,p.right)/100)/2
    for(const seg of topology(p).segments) {
      const {a,b,index,start,end}=seg,B=p.nodes[index],A=p.nodes[B.parent]
      const mix=(t:number)=>start+(end-start)*t
      const size=(t:number)=>Math.round(A.width+(B.width-A.width)*mix(t))
      band(a,b,radius(Math.max(size(0),size(1))),(i,d,t,left)=>{
        const w=size(t),r=Math.min(p.ridge,w)/2,rim=r+(w/2-r)*(left?p.left:p.right)/100
        if(d<rim||d===rim&&!left)mask[i]|=pathArea
        if(d<r||d===r&&!left)mask[i]|=ridge
      })
      const direction=Math.round(Math.atan2(b.y-a.y,b.x-a.x)*127/Math.PI)
      axis(a,b,(i,t)=>{
        mask[i]|=ridge|pathArea
        const z=Math.round(estimatedZ[A.ink]+(estimatedZ[B.ink]-estimatedZ[A.ink])*mix(t))
        if(z<level[i])return
        level[i]=z
        width[i]=size(t)
        bearing[i]=direction
      })
    }
    p.nodes.forEach((n,k)=>{
      if(!n.pass)return
      const before=p.nodes[n.parent]??n,after=p.nodes.find(v=>v.parent===k)??n
      const dx=after.x-before.x,dy=after.y-before.y,len=Math.hypot(dx,dy)||1
      function corridor(r:number,flag:number){
        const mark=(i:number)=>{mask[i]=o.keepPass?mask[i]|flag:mask[i]&~ridge}
        const a={x:n.x+dy*r/len,y:n.y-dx*r/len},b={x:n.x-dy*r/len,y:n.y+dx*r/len}
        band(a,b,n.pass/2,(i,d,_,left)=>{
          if(d<n.pass/2||!left)mark(i)
        })
        axis(a,b,mark)
      }
      // 延長後取整的線可能偏一格，故原山口和延伸部分分開標記。
      corridor(radius(n.width)+1,pass)
      const reach=c.revision>=2?c.radius+n.width/2:c.radius
      if(o.keepPass&&reach>radius(n.width))corridor(reach+1,extension)
    })
  }
}

// 無路徑的地格以離山腳的距離找中軸。等高平頂只取中央脊線，讓肩部仍可修飾。
function infer(c:Context,s:Spine) {
  const {source,w,h,z,ink,materials}=c,{mask,level,width,bearing}=s
  const drawn=level.some(Boolean)||source.some(k=>k&&!!materials[k].mountain)
  const hills=ink.map((k,i)=>Number(!(mask[i]&pathArea)&&!!materials[drawn?source[i]:k]?.mountain))
  if(!hills.includes(1))return
  if(c.revision>=2&&drawn){
    medial(c,s,hills,ridge)
    return
  }
  const d=coastDistance(hills,w,h)
  for(let i=0;i<hills.length;i++)if(hills[i]){
    const x=i%w,y=Math.floor(i/w)
    d[i]=Math.min(d[i],x+1,y+1,w-x,h-y)
  }
  for(let i=0;i<hills.length;i++)if(hills[i]){
    const x=i%w,left=x?d[i-1]:0,right=x<w-1?d[i+1]:0
    const across=d[i]>left&&d[i]>=right,along=d[i]>(d[i-w]||0)&&d[i]>=(d[i+w]||0)
    if(!across&&!along&&!(z[i]>z[i-1]&&z[i]>z[i+1]&&z[i]>z[i-w]&&z[i]>z[i+w]))continue
    mask[i]|=ridge
    level[i]=Math.max(1,z[i]||estimatedZ[materials[drawn?source[i]:ink[i]].mountain])
    width[i]=Math.min(257,Math.round(2*d[i]-1))
    bearing[i]=across?64:0
  }
}

// 沒有任何山形可參照時，單項造山或自由重塑才在可編輯陸地的腹地起脊。
function inland(c:Context,s:Spine) {
  const {w,h,z,o}=c
  if(o.style!=='reshape'&&Object.values(o.enabled).filter(Boolean).length>1)return
  const land=mainland(c).map((v,i)=>Number(v&&!c.wet[i]&&c.power(i,RANGE)>0))
  const d=coastDistance(land,w,h)
  let root=-1,best=0
  for(let i=0;i<d.length;i++)if(land[i]){
    const x=i%w,y=Math.floor(i/w)
    d[i]=Math.min(d[i],x+1,y+1,w-x,h-y)
    const score=d[i]*(1+z[i]/6400)
    if(score>best){best=score;root=i}
  }
  if(root<0)return
  const {x,y}=point(root,w),span=Math.min(d[root]*.76,c.radius*1.6)
  const angle=(h>w?Math.PI/2:0)+(c.random(x,y)-.5)*.95
  const heading=Math.round(angle*127/Math.PI)
  const {axis}=trail(c)
  let last={x,y}
  for(let k=-6;k<=6;k++){
    const u=k*span/6,v=span*.34*(c.random(x,y,k+7)-.5)
    const p={x:x+u*Math.cos(angle)-v*Math.sin(angle),y:y+u*Math.sin(angle)+v*Math.cos(angle)}
    if(k>-6)axis(last,p,i=>{
      s.level[i]=Math.max(1,o.ridgeHeight)
      s.width[i]=o.mountainWidth
      s.bearing[i]=heading
    })
    last=p
  }
}

// 支脈只讀原始中軸，另用獨立種子和高度場。重抽時支脈不會反過來改寫主脊。
function branches(c:Context,s:Spine) {
  const {o,w,radius,branchRandom:rand}=c
  if(!o.branches||radius<2)return
  const {level,width,bearing,mask}=s,{axis}=trail(c)
  const sprouts=new Uint16Array(level.length)
  const rate=o.branches/100
  for(let i=0;i<level.length;i++)if(level[i]&&!(mask[i]&(pass|extension))) {
    const {x,y}=point(i,w)
    if(rand(x,y)>.23*rate)continue
    const heading=bearing[i]*Math.PI/127+(rand(x,y,1)<.5?-1:1)*(.65+rand(x,y,2)*.86)
    const length=Math.min(radius,(.55+rand(x,y,3))*o.mountainWidth)
    const steps=Math.max(2,Math.round(length/3))
    let a={x,y}
    for(let k=1;k<=steps;k++){
      const t=k/steps,curve=Math.sin(Math.PI*t)*length*(rand(x,y,k+4)-.5)*.32
      const b={x:x+Math.cos(heading)*length*t-Math.sin(heading)*curve,
        y:y+Math.sin(heading)*length*t+Math.cos(heading)*curve}
      axis(a,b,(j,f)=>{
        const u=(k-1+f)/steps
        if(level[j]||mask[j]&(pass|extension))return
        const z=Math.round(level[i]*(.96-.43*u))
        if(sprouts[j]>=z)return
        sprouts[j]=z
        width[j]=Math.max(1,Math.round(o.mountainWidth*(.7-.46*u)))
      })
      a=b
    }
  }
  if(sprouts.some(Boolean))return {level:sprouts,near:nearest(c,sprouts)}
}

function spine(c:Context) {
  const n=c.ink.length
  const s:Spine={mask:new Uint8Array(n),level:new Uint16Array(n),width:new Uint16Array(n),bearing:new Int8Array(n)}
  paths(c,s)
  if(c.o.mountainGuide!=='area')infer(c,s)
  return s
}

// 綜合自然化時先從原圖辨認主脊和山口，避免先行的地勢、高程變更改變引導。
const prepared=new WeakMap<Context,Spine>()
export function protectedSlopes(c:Context) {
  const s=spine(c)
  prepared.set(c,s)
  // 原山口逐格保留。延伸的通道只防止山脈或河湖重新封口，仍可融入周圍群系。
  return s.mask.map(value=>value&pass||c.o.keepRidge&&c.o.mountainGuide!=='area'&&value&ridge?255:value&extension?RANGE|WATER:0)
}

export function mountains(c:Context) {
  const {o,w,h,z,ink,materials,wet}=c,n=ink.length
  const s=prepared.get(c)??spine(c)
  prepared.delete(c)
  const free=o.mountainGuide==='area'
  const fromBase=free&&reroute(c,s)
  if(!s.level.some(Boolean))inland(c,s)
  if(!s.level.some(Boolean)){c.warn('沒有可供造山的山脈或陸地，請在範圍內畫出山脊。');return}
  if(c.revision>=2&&(fromBase||c.source.some(k=>k&&!!materials[k].mountain))){
    rebuild(c,s,pass|extension,o.keepRidge&&!free?ridge:0,pathArea,fromBase)
    return
  }
  // 第一版生成圖層、沒有手繪山體的底圖和自動造山，保持舊有計算路徑。
  const near=nearest(c,s.level),side=branches(c,s)
  const coast=o.mountainStyle==='coastal'?coastDistance(mainland(c),w,h):null
  const key=keyOf(c,510),faith=o.fidelity/100,wear=o.erosion/100
  const scale=clamp(o.mountainWidth*.52,4,29)
  for(let i=0;i<n;i++){
    if((s.mask[i]&(pass|extension))||(o.keepRidge&&s.mask[i]&ridge))continue
    if(materials[ink[i]].special||materials[ink[i]].sea&&(!wet[i]||o.keepWater))continue
    const main=near[i],d=distance(i,main,w)
    if(d>c.radius)continue
    const power=c.power(i,HEIGHT|RANGE)
    if(!power)continue
    const x=i%w,y=Math.floor(i/w)
    const broad=noise(key,x/scale,y/scale),detail=noise(key+1,x/3,y/3)
    const lower=noise(key+2,x/(2*scale),y/(2*scale))
    const declared=s.width[main]
    const width=o.mountainWidth+(declared-o.mountainWidth)*.5*faith
    const jitter=(broad+.35*detail)*(.42-.27*faith)
    const radius=clamp(width*(.18+.53*o.slopes/100)*(1+jitter),.5,c.radius+.5)
    // 主脊兩側群峰由連續噪聲控制，侵蝕沿小尺度凹谷增強。
    const peaks=clamp(.55+broad*.72+detail*.31)
    let crest=.67+(peaks*.43+.07)*o.peaks/65
    let f=d/radius
    if(side){
      const k=side.near[i],t=distance(i,k,w)/Math.max(.5,s.width[k]*.5)
      if(t<1&&d>0){
        const gain=clamp(side.level[k]/s.level[main])
        f=Math.min(f,1-(1-t)*gain)
      }
    }
    if(f>=1)continue
    let flank=1-f
    switch(o.mountainStyle){
      case 'fold':flank=flank**.78*(1+.14*detail);break
      case 'old':crest*=.82;flank=1-f*f*(3-2*f);break
      case 'plateau':crest=.78+.28*(crest-.78);flank=1-f**3.6;break
      case 'coastal':{
        const shore=clamp((coast![i]-1)/Math.max(2,radius*.75))
        flank=flank**(1.75-shore)
        crest*=.86+.22*shore
        break
      }
      case 'volcano':{
        // 間斷錐體與低於環壁的火口。
        const cone=Math.hypot(f,lower*.92)
        flank=clamp((1-cone)*1.25)*(.63+.37*clamp(cone*6))
        crest*=1.13
        break
      }
    }
    const inherited=(s.level[main]-8600)*faith*.17
    const eroded=wear*(.05+.21*Math.abs(detail)+.25*Math.max(0,-lower))
    const peak=clamp(o.ridgeHeight*crest+inherited,0,o.ridgeHeight)
    const floor=Math.min(z[i],3200)
    const target=floor+(peak-floor)*clamp(flank*(1-eroded))
    const taper=clamp(3*(1-f))
    const next=clamp(Math.round(z[i]+(target-z[i])*power*taper),0,topZ)
    const old=c.get(i),cell=atHeight(c,old,next)
    if(wet[i]) {
      if(next<=4650)continue
      cell.wet=0
    }
    if(o.snow&&cell.ink>=8&&cell.ink<=9&&c.power(i,ICE)>0) {
      const snowLine=11000-1600*Math.abs(2*y/h-1)+detail*530
      if(next>snowLine)cell.ice=true
    }
    if(next!==z[i]||old.ice!==cell.ice)c.put(i,cell)
  }
}
