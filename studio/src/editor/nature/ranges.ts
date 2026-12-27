import { estimatedZ, topZ } from '../brushTypes'
import { atHeight, clamp, coastDistance, keyOf, mainland, noise } from './landUtil'
import type { Spine } from './mountains'
import { distance, nearest, point, trail } from './trail'
import { HEIGHT, ICE, RANGE, type Context } from './types'

// 只有筆觸時，找兩側山腳等距的中軸。要求兩個最近的外點在相反方向，
// 避免圓頭每一列的局部高點都被當成一條需要保留的山脊。
export function medial(c:Context,s:Spine,hills:Uint8Array,ridge:number) {
  const {w,h,materials,source,z}=c
  const edge=nearest(c,hills.map(v=>1-v))
  function normal(i:number) {
    const x=i%w,y=Math.floor(i/w),j=edge[i]
    let dx=j<0?w:j%w-x,dy=j<0?h:Math.floor(j/w)-y
    const border=Math.min(x+1,y+1,w-x,h-y)
    if(border*border<dx*dx+dy*dy){
      dx=border===x+1?-border:border===w-x?border:0
      dy=dx?0:border===y+1?-border:border
    }
    return {dx,dy,r2:dx*dx+dy*dy}
  }
  for(let i=0;i<hills.length;i++)if(hills[i]){
    const a=normal(i),x=i%w
    let nx=a.dx,ny=a.dy,best=0
    for(const j of [i-w,i+w,x?i-1:-1,x<w-1?i+1:-1]){
      if(!hills[j])continue
      const b=normal(j)
      if(a.r2<b.r2||a.r2===b.r2&&i<j)continue
      const opposition=-(a.dx*b.dx+a.dy*b.dy)
      if(opposition>best){
        best=opposition
        nx=a.dx-b.dx
        ny=a.dy-b.dy
      }
    }
    if(best===0){
      if(a.r2>1)continue
      if(!hills[i-w]&&!hills[i+w]){nx=0;ny=1}
      else if((!x||!hills[i-1])&&(x===w-1||!hills[i+1])){nx=1;ny=0}
      else continue
    }
    // 細線及真的高程脊線可逐格保留。粗筆的等高平頂沒有唯一主脊，只提供走向。
    const summit=(x>0&&x<w-1&&z[i]>z[i-1]&&z[i]>z[i+1])||(z[i]>z[i-w]&&z[i]>z[i+w])
    if(a.r2<=4||summit)s.mask[i]|=ridge
    s.level[i]=Math.max(1,z[i]||estimatedZ[materials[source[i]].mountain])
    s.width[i]=Math.min(257,Math.round(2*Math.sqrt(a.r2)-1))
    s.bearing[i]=Math.round(Math.atan2(-nx,ny)*127/Math.PI)
  }
}

// 「僅參考位置與規模」為每塊相連山體另起新脊。用二階矩估計山群的中心、長寬，
// 沒有讀取原本的控制點或中軸。分開的小島與獨立山體各自取種，不互相連線。
export function reroute(c:Context,s:Spine) {
  const {w,h,materials,source,ink,o,radius,random}=c
  const drawn=source.some(k=>k&&!!materials[k].mountain)
  const hills=drawn?source.map(k=>Number(!!materials[k].mountain)):
    ink.map((k,i)=>Number(!!materials[k].mountain&&c.power(i,RANGE)>0))
  const queue=new Int32Array(hills.length),{axis}=trail(c)
  s.level.fill(0)
  s.width.fill(0)
  for(let root=0;root<hills.length;root++)if(hills[root]){
    let n=0,sx=0,sy=0,sxx=0,syy=0,sxy=0
    function add(i:number){if(hills[i]){hills[i]=0;queue[n++]=i}}
    add(root)
    for(let q=0;q<n;q++){
      const i=queue[q],x=i%w,y=Math.floor(i/w)
      sx+=x;sy+=y;sxx+=x*x;syy+=y*y;sxy+=x*y
      for(let v=Math.max(0,y-1);v<=Math.min(y+1,h-1);v++){
        for(let u=Math.max(0,x-1);u<=Math.min(w-1,x+1);u++)add(v*w+u)
      }
    }
    const cx=sx/n,cy=sy/n,xx=sxx/n-cx*cx,yy=syy/n-cy*cy,xy=sxy/n-cx*cy
    const spread=Math.hypot(xx-yy,2*xy),span=Math.sqrt(1.5*(xx+yy+spread))
    const width=Math.min(257,Math.max(1,Math.round(n/(2*span+1))))
    // 彎月形、環形的中心可能落在影響範圍外，改以最接近中心的手繪格為基點。
    let d=Infinity,anchor=root
    for(let j=0;j<n;j++){
      const i=queue[j],dist=(i%w-cx)**2+(Math.floor(i/w)-cy)**2
      if(dist<d){anchor=i;d=dist}
    }
    const {x,y}=point(anchor,w)
    const rand=(k:number)=>random(x,y,k)-.5
    const angle=.5*Math.atan2(2*xy,xx-yy)+rand(0)*Math.min(Math.PI,(width+radius)*1.2/(span+1))
    const length=span*(.68+.29*rand(1)),steps=Math.max(1,Math.ceil(length/6))
    const dx=Math.cos(angle),dy=Math.sin(angle),swing=Math.min(length*.6,radius*.85+width*.25)
    let last={x,y},drift=rand(2)
    for(let k=-steps;k<=steps;k++){
      drift=.44*drift+.56*rand(k+steps+3)
      const u=length*k/steps,v=swing*(drift+.45*Math.sin(Math.PI*k/steps+5*rand(2)))
      const p={x:x+dx*u-dy*v,y:y+dy*u+dx*v}
      if(k>-steps){
        const direction=Math.round(Math.atan2(p.y-last.y,p.x-last.x)*127/Math.PI)
        axis(last,p,i=>{
          s.level[i]=Math.max(1,o.ridgeHeight)
          s.width[i]=width
          s.bearing[i]=direction
        })
      }
      last=p
    }
  }
  return !drawn&&s.level.some(Boolean)
}

// 沿軸前後各看一段。只有一側仍延續時往末端收束，獨立小峰保留峰頂。
function ends(c:Context,s:Spine,near:Int32Array,width:(j:number)=>number) {
  const {w,h}=c,fade=new Uint8Array(near.length)
  for(let j=0;j<near.length;j++)if(s.level[j]){
    const {x,y}=point(j,w),theta=s.bearing[j]*Math.PI/127
    const dx=Math.cos(theta),dy=Math.sin(theta),span=Math.max(4,width(j)*.86)
    function reach(sign:number) {
      const u=Math.round(clamp(x+sign*span*dx,0,w-1))
      const v=Math.round(clamp(y+sign*span*dy,0,h-1))
      const k=near[u+v*w]
      return clamp(sign*((k%w-x)*dx+(Math.floor(k/w)-y)*dy)/span)
    }
    const a=reach(1),b=reach(-1)
    fade[j]=Math.round(255*(1-Math.min(a,b))*Math.max(a,b))
  }
  return fade
}

// 支脈獨立取種。從山腰斜出，沿途變向、降低並收窄，避免在兩端放射狀分叉。
function foothills(c:Context,s:Spine,fade:Uint8Array,width:(j:number)=>number,blocked:number) {
  const {o,w,branchRandom:rand}=c
  if(!o.branches||c.radius<2)return
  const level=new Uint16Array(s.level.length),{axis}=trail(c)
  for(let j=0;j<level.length;j++)if(s.level[j]&&fade[j]<184&&!(s.mask[j]&blocked)){
    const {x,y}=point(j,w),size=width(j)
    if(rand(x,y)>o.branches*.0025*Math.min(1,24/size))continue
    const direction=s.bearing[j]*Math.PI/127+(rand(x,y,1)<.5?-1:1)*(.48+rand(x,y,2)*1.9)
    const length=Math.min(c.radius+s.width[j]/2,(.55+.65*rand(x,y,3))*size)
    const steps=Math.max(2,Math.ceil(length/4))
    let a={x,y},angle=direction
    for(let k=1;k<=steps;k++){
      angle=direction*.38+angle*.62+(rand(x,y,k+3)-.5)*1.13
      const b={x:a.x+Math.cos(angle)*length/steps,y:a.y+Math.sin(angle)*length/steps}
      axis(a,b,(i,t)=>{
        if(s.level[i]||s.mask[i]&blocked)return
        const f=(k-1+t)/steps,height=Math.round(1000*(1-.67*f**1.7))
        if(level[i]>=height)return
        level[i]=height
        s.width[i]=Math.max(1,Math.round(size*(.73-.43*f)))
      })
      a=b
    }
  }
  if(level.some(Boolean))return {level,near:nearest(c,level)}
}

// 新筆畫以朝向、寬度及峰高作為引導。從地格反查變形後最近的主脊、支脈，
// 反向取樣不會留下前向移動地格時的孔洞，筆畫外緣也不再是高度下限。
export function rebuild(c:Context,s:Spine,pass:number,pinned:number,pathArea:number,fromBase:boolean) {
  const {o,w,h,materials,wet,ink,z}=c,faith=o.fidelity/100,wear=o.erosion/100
  const key=keyOf(c,510),near=nearest(c,s.level)
  const width=(j:number)=>o.mountainWidth+(s.width[j]-o.mountainWidth)*(.37+.22*faith)
  const fade=ends(c,s,near,width),side=foothills(c,s,fade,width,pass)
  const coast=o.mountainStyle==='coastal'?coastDistance(mainland(c),w,h):null
  const span=clamp(o.mountainWidth*.82,6,45)
  const warp=Math.min(span,c.radius)*.68*(1-faith**5)*(pinned ? .82 : 1)
  for(let i=0;i<ink.length;i++){
    if(s.mask[i]&(pass|pinned)||materials[ink[i]].special||materials[ink[i]].sea&&(!wet[i]||o.keepWater))continue
    const power=c.power(i,HEIGHT|RANGE)
    if(!power)continue
    const drawn=materials[c.source[i]]
    const baseRange=fromBase&&!!materials[ink[i]].mountain
    const painted=baseRange||!!drawn.mountain||!!(s.mask[i]&pathArea)&&drawn.soil
    // 影響半徑從筆畫邊緣算起。寬筆也能在原範圍內重塑，接近上限時逐漸收坡。
    const limit=c.radius+s.width[near[i]]/2
    const reach=clamp((limit-distance(i,near[i],w))/Math.max(1,c.radius*.45))
    if(!reach&&!painted)continue
    const x=i%w,y=Math.floor(i/w),u=(.82*x-.35*y)/span,v=(.35*x+.82*y)/span
    const X=clamp(x+warp*(noise(key+10,u,v)+.24*noise(key+11,2.35*u,2.35*v)),0,w-1)
    const Y=clamp(y+warp*(noise(key+12,u,v)+.24*noise(key+13,2.35*u,2.35*v)),0,h-1)
    const j=Math.round(Y)*w+Math.round(X),k=near[j]
    const end=fade[k]/255
    const broad=noise(key,x/span,y/span),detail=noise(key+1,x/3,y/3)
    const fold=noise(key+2,(x+.38*y)/6,(y-.38*x)/6)
    const shoulder=noise(key+3,(x-.7*y)/span,(y+.7*x)/span)
    const radius=width(k)*(.29+.66*o.slopes/100)*(1-.64*end)
    const rim=Math.max(.6,radius*(1+.49*shoulder+.28*fold+.15*detail))
    let f=Math.hypot(X-k%w,Y-Math.floor(k/w))/rim
    if(side){
      const t=side.near[j],r=s.width[t]*(.37+.37*o.slopes/100)
      const flank=1-Math.hypot(X-t%w,Y-Math.floor(t/w))/r
      f=Math.min(f,1-clamp(flank)*side.level[t]/1000)
    }
    f=clamp(f)
    const peaks=clamp(.42+.63*broad+.43*fold+.26*detail+.29*shoulder)
    let crest=(.545+.43*peaks+.35*o.peaks/100)*(1-.27*end)
    let slope=1-f
    switch(o.mountainStyle) {
      case 'fold':slope=(1-f**1.68)*(1+.11*detail);break
      case 'old':crest*=.82;slope=1-f*f*(3-2*f);break
      case 'plateau':crest=.77+.33*(crest-.77);slope=1-f**3.6;break
      case 'coastal':{
        const shore=clamp((coast![i]-1)/Math.max(2,radius*.75))
        slope=slope**(1.75-shore)
        crest*=.86+.22*shore
        break
      }
      case 'volcano':{
        const cone=Math.hypot(f,shoulder*.92)
        slope=clamp((1-cone)*1.25)*(.63+.37*clamp(cone*6))
        crest*=1.13
        break
      }
    }
    const gullies=Math.max(0,1-3.5*Math.abs(fold+.21*detail))
    const cut=wear*(.05+.71*Math.max(0,-fold)+1.58*gullies)*(.32+f)
    const relief=reach*clamp(slope*(1-cut))
    if(!painted&&!relief)continue
    // 直接重塑底圖時沒有手繪下層可恢復。以高土為山腳，新脊之間才有空間形成山谷。
    const old=c.get(i),under=baseRange?atHeight(c,old,estimatedZ[6]):painted?c.beneath(i):old
    const floor=materials[under.ink],soil=floor.soil||under.ink===4
    const base=painted&&soil?under:old
    const grade=floor.mountain||(under.ink===4?4:floor.high?6:5)
    const ground=painted?(under.z??estimatedZ[grade]):z[i]
    const inherited=(s.level[k]-8600)*(.12+.14*faith)
    const peak=clamp(o.ridgeHeight*crest+inherited,0,o.ridgeHeight)
    const target=ground+Math.max(0,peak-ground)*relief
    // 草稿的保留程度約束脊線，不能直接把整片實心筆觸當成鎖高的山台。
    const full=c.power(i,0),keep=1-power/full
    const blend=(1-(1-full)**3)*(1-(c.sketched(i)?keep**6:keep))
    const outline=o.mountainGuide==='outline'&&materials[ink[i]].mountain
    const next=clamp(Math.round(z[i]+(target-z[i])*blend),outline?4651:0,topZ)
    if(wet[i]&&next<=4650)continue
    // 範圍外的舊山體退回下層原格，連同海水、地表和缺值狀態復原。
    // 低強度、部分保留和選區羽化處仍按混合後的高度轉格。
    if(!outline&&painted&&blend>=.85&&(!relief||(!soil&&!floor.mountain&&next<=4650))){
      c.put(i,under)
      continue
    }
    const cell=atHeight(c,base,next)
    if(old.ice&&cell.ink>=8&&cell.ink<=9)cell.ice=true
    if(wet[i])cell.wet=0
    if(o.snow&&cell.ink>=8&&cell.ink<=9&&c.power(i,ICE)>0){
      const snowLine=12010-1700*Math.abs(2*y/h-1)+detail*250-fold*220
      if(next>snowLine)cell.ice=true
    }
    if(next!==z[i]||old.ice!==cell.ice||old.ink!==cell.ink)c.put(i,cell)
  }
}
