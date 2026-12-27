import {COAST,HEIGHT,type Context} from './types'
import {clamp,coastDistance,groups,keyOf,mainland,noise,patch} from './landUtil'

// 4D 的拓撲檢查。八鄰環中的海、陸各只有一段，並且都要有正交鄰格。
// 每格翻轉前以最新遮罩重查，兩岸同時退縮也不會切斷原有的四向連通。
function simple(a:Uint8Array,i:number,w:number) {
  const sum=a[i-1]+a[i+1]+a[i-w]+a[i+w]
  if(!sum||sum===4)return false
  let turns=0
  if(a[i-w]!==a[i-w+1])turns++
  if(a[i-w+1]!==a[i+1])turns++
  if(a[i+1]!==a[i+w+1])turns++
  if(a[i+w+1]!==a[i+w])turns++
  if(a[i+w]!==a[i+w-1])turns++
  if(a[i+w-1]!==a[i-1])turns++
  if(a[i-1]!==a[i-1-w])turns++
  if(a[i-1-w]!==a[i-w])turns++
  return turns===2
}

function crossing(a:Uint8Array,i:number,d:number,step:number,span=1) {
  const v=a[i]
  if(a[i-d]===v)return 0
  let width=0,left=false,right=false
  while(width<3&&a[i+width*d]===v){
    const j=i+width*d
    left||=a[j-step]===v&&a[j-step*span]===v
    right||=a[j+step]===v&&a[j+step*span]===v
    width++
  }
  return left&&right&&a[i+width*d]!==v?width:0
}

function locks(c:Context,land:Uint8Array,water:Uint8Array) {
  const {o,w,h,ink,wet,materials}=c
  const sea=groups(water,w,h),open=new Uint8Array(sea.sizes.length)
  for(let x=0;x<w;x++)open[sea.labels[x]]=open[sea.labels[land.length-1-x]]=1
  for(let y=0;y<h;y++)open[sea.labels[y*w]]=open[sea.labels[y*w+w-1]]=1
  const dry=o.keepIslands&&groups(land,w,h)
  const fixed=new Uint8Array(land.length)
  for(let i=0;i<land.length;i++){
    const x=i%w
    if(x<3||x>=w-3||i<3*w||i>=land.length-3*w)fixed[i]=1
    // 鎖定內湖、既有小島與外圈一格，避免在不可動的格子旁另長出岬角。
    if(wet[i]||materials[ink[i]].special||
      (land[i]?dry&&dry.sizes[dry.labels[i]]<Math.max(32,dry.total*.1):!open[sea.labels[i]])){
      fixed[i]=1
      if(x)fixed[i-1]=1
      if(x<w-1)fixed[i+1]=1
      if(i>=w)fixed[i-w]=1
      if(i<land.length-w)fixed[i+w]=1
    }
  }
  function reserve(i:number,d:number,step:number) {
    const width=crossing(land,i,d,step,2)
    if(width)for(let j=-1;j<=width;j++)fixed[i+d*j]=1
  }
  if(o.keepChannels)for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
    const i=y*w+x
    if(x<w-3)reserve(i,1,w)
    if(y<h-3)reserve(i,w,1)
  }
  return fixed
}

function shoreCell(dry:boolean,sand:boolean){
  return {ink:dry?sand?4:5:3,z:dry?sand?240:1050:0,wet:0,ice:false,plant:false}
}

// 候選岸段以原始距岸分帶，同帶內優先移動形狀最明確的格子，不因掃描順序
// 把保持面積的代價集中在圖邊。海岸、伴島共用最大偏移和每格的保護檢查。
function draw(c:Context,original:Uint8Array,water:Uint8Array,fixed:Uint8Array,key:number) {
  const {w,h,o}=c
  const land=original.slice()
  const d=coastDistance(original,w,h),sea=coastDistance(water,w,h)
  const priority=new Float32Array(d.length)
  const add:number[]=[],remove:number[]=[]
  const sites:number[]=[]
  const scale=clamp(Math.min(w,h)*(.018+.138*o.scale/100),4,90)
  const rough=o.roughness/100,freedom=Math.sqrt(1-o.coastFidelity/100)
  const advance=shoreCell(true,o.beaches),retreat=shoreCell(false,false)
  for(let i=0;i<d.length;i++)d[i]=original[i]?d[i]-.5:.5-sea[i]
  const room=coastDistance(fixed.map(v=>1-v),w,h)
  for(let i=0;i<d.length;i++){
    const gap=Math.abs(d[i])
    if(fixed[i]||gap+.5>o.offset)continue
    const p=c.power(i,COAST)
    if(!p)continue
    const x=i%w,y=Math.floor(i/w)
    if(o.islets&&!original[i]&&sea[i]>=3&&c.random(x,y,19)<.06)sites.push(i)
    if(gap>Math.max(.5,p*o.offset))continue
    const u=x/scale,v=y/scale
    const a=u+.44*noise(key,u*.81,v*.81),b=v+.44*noise(key+1,u*.81,v*.81)
    const wave=.84*noise(key+2,a,b)+rough*(.72*noise(key+3,2*a,2*b)
      +.46*noise(key+4,4.6*a,4.6*b)+.19*noise(key+5,11*u,11*v))
    const blur=(d[i-1]+d[i+1]+d[i-w]+d[i+w]+d[i-2]+d[i+2]+d[i-2*w]+d[i+2*w]
      +d[i-w-1]+d[i-w+1]+d[i+w-1]+d[i+w+1])/12
    const warp=o.offset*p*freedom*clamp(wave,-1,1)
    const taper=clamp(room[i]/Math.max(1,o.offset*p*.62))
    const score=d[i]+taper*(Math.min(1,6*p,5*freedom)*(blur-d[i])+warp)
    if(original[i]===Number(score>0)||!c.allows(i,original[i]?retreat:advance))continue
    priority[i]=Math.floor(gap)-.99*Math.abs(score)/(Math.abs(score)+1)
    if(original[i])remove.push(i)
    else add.push(i)
  }

  const byRank=(a:number,b:number)=>priority[a]-priority[b]
  add.sort(byRank)
  remove.sort(byRank)
  function move(list:number[]) {
    let cursor=0
    return ()=>{
      while(cursor<list.length){
        const i=list[cursor++]
        if(fixed[i]||land[i]!==original[i]||!simple(land,i,w))continue
        if(o.keepChannels&&(crossing(land,i,1,w)||crossing(land,i,-1,w)
          ||crossing(land,i,w,1)||crossing(land,i,-w,1)))continue
        land[i]^=1
        return i
      }
      return -1
    }
  }
  const gain=move(add)
  let lose=move(remove)
  // 伴島只在可容納完整島體和兩格水道的位置長出。先從中心向外驗證，
  // 保持面積時必須有等量可退縮的岸格，否則整座撤回。
  if(sites.length){
    const rank=(i:number)=>c.random(i%w,Math.floor(i/w),20)
    sites.sort((a,b)=>rank(a)-rank(b))
    const strength=o.strength/100
    const quota=Math.ceil(o.islets/100*strength*freedom*Math.sqrt(w*h)/32)
    const total=original.reduce((n,v)=>n+v,0)
    let budget=Math.floor(Math.min(total,original.length-total)*.1)
    let count=0
    for(const center of sites.slice(0,quota*30)){
      if(count>=quota||budget<2)break
      if(fixed[center])continue
      const x=center%w,y=Math.floor(center/w)
      const r=clamp((o.offset-2)*.33,.95,5)*(.82+.52*c.random(x,y,21))
      const angle=c.random(x,y,22)*Math.PI,co=Math.cos(angle),si=Math.sin(angle)
      const reach=Math.ceil(1.7*r)
      if(Math.min(x,y,w-1-x,h-1-y)<reach+2)continue
      const body:number[]=[]
      let valid=true
      for(let a=-reach;a<=reach&&valid;a++)for(let b=-reach;b<=reach;b++){
        const u=(a*co+b*si)/(1.52*r),v=(b*co-a*si)/r
        if(u*u+v*v>1+.32*noise(key+10,(x+a)*.7,(y+b)*.7))continue
        const i=center+a+b*w
        // 整體強度已調整伴島數量，這裡只用局部保留與選區權重限制島體。
        if(fixed[i]||original[i]||sea[i]<3||sea[i]>o.offset
          ||sea[i]-.5>o.offset*c.power(i,COAST)/strength||!c.allows(i,advance)){valid=false;break}
        body.push(i)
      }
      if(!valid||body.length<2||body.length>budget)continue
      const distance=(i:number)=>(i%w-x)**2+(Math.floor(i/w)-y)**2
      body.sort((a,b)=>distance(a)-distance(b))
      let placed=0
      const lost:number[]=[]
      for(const i of body){
        if(placed&&!simple(land,i,w))break
        land[i]=1
        placed++
        if(o.keepArea){
          const gone=lose()
          if(gone<0)break
          lost.push(gone)
        }
      }
      if(placed!==body.length||o.keepArea&&lost.length!==placed){
        for(const i of body)land[i]=0
        for(const i of lost)land[i]=1
        // 狹小選區可能只夠配對幾格退岸，讓主岸仍可使用歸還的格子。
        if(lost.length){lose=move(remove);break}
        continue
      }
      for(const i of body)for(let t=-2;t<=2;t++)fixed.fill(1,i+t*w-2,i+t*w+3)
      budget-=body.length
      count++
    }
  }
  while(true){
    const i=gain()
    if(i<0&&o.keepArea)break
    const j=lose()
    if(j<0&&o.keepArea){land[i]=0;break}
    if(i<0&&j<0)break
  }
  let changed=false
  for(let i=0;i<land.length;i++)if(land[i]!==original[i]){
    c.put(i,land[i]?advance:retreat)
    changed=true
  }
  if(!changed&&o.keepArea&&(add.length||remove.length))
    c.warn('範圍內沒有可成對進退的岸格。可擴大範圍，或取消「保持面積」。')
  return land
}

export function coasts(c:Context) {
  const {o,w,h,ink,z,materials}=c
  const shore=mainland(c)
  if(!shore.includes(1)||!shore.includes(0))return
  const water=shore.map(v=>1-v)
  const fixed=locks(c,shore,water),key=keyOf(c)
  const land=o.offset&&o.coastFidelity<100?draw(c,shore,water,fixed,key):shore
  if(!o.beaches)return
  const depth=coastDistance(land,w,h)
  const span=clamp(Math.min(w,h)*.045,4,35)
  for(let i=0;i<land.length;i++){
    if(!land[i]||fixed[i]||depth[i]>o.offset+2)continue
    if(!materials[ink[i]].soil&&ink[i]!==4)continue
    const power=c.power(i,HEIGHT)
    if(!power)continue
    const x=i%w,y=Math.floor(i/w)
    const sand=depth[i]<=1.5&&z[i]<=1780&&patch(key+12,x,y,span)<power
    const inland=depth[i]>=2&&ink[i]===4&&patch(key+14,x,y,span*.64)<power
    if(sand&&ink[i]!==4)c.put(i,shoreCell(true,true))
    else if(inland)c.put(i,shoreCell(true,false))
  }
}
