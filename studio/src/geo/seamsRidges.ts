import { plain } from '../editor/area'
import { heightInk, topZ } from '../editor/brushTypes'
import { mountainGrade } from '../editor/catalog'
import { noise } from '../editor/nature/landUtil'
import { distance } from '../editor/nature/trail'
import type { Region } from './seams'
import type { Trace } from './seamsGraph'

// 山口橫切主脊。以切線上的距離決定埡口寬度，垂線上的距離只用來限制影響的山體。
function notch(c:Region,t:Trace,heights:Map<number,number>) {
  const {w,h,strength,widths}=c,{path}=t
  const m=path.length>>1,i=path[m],x=i%w,y=Math.floor(i/w)
  const a=path[Math.max(0,m-4)],b=path[Math.min(path.length-1,m+4)]
  const length=distance(a,b,w)
  if(!length)return
  const dx=(b%w-a%w)/length,dy=(Math.floor(b/w)-Math.floor(a/w))/length
  const r=Math.min(56,Math.max(t.a.width/2,t.b.width/2,widths[i])+4)
  const span=c.mountain==='end'?Math.max(2,path.length*(.085+strength*.0015)):1+strength*.021
  const reach=Math.ceil(r+span+4)
  for(let v=Math.max(-y,-reach);v<=Math.min(h-1-y,reach);v++){
    for(let u=Math.max(-x,-reach);u<=Math.min(w-1-x,reach);u++){
      const j=i+u+v*w
      if(!c.feature[j]||!c.scope[j]||Math.abs(dx*v-dy*u)>r)continue
      const cross=(dx*v-dy*u)/r
      const end=c.mountain==='end'
      const edge=noise(c.key,(x+u)/9,(y+v)/9)
      // 埡口中心在脊線上，往山麓逐漸轉彎並展寬，不挖出兩側平行的直槽。
      const turn=end?0:Math.min(5,r*.23)*Math.sin(cross*3.6)*(.7+.3*edge)
      const fork=end?.8+.35*cross*cross+.30*edge:.77+.85*cross*cross+.24*edge
      const taper=Math.max(0,Math.abs(dx*u+dy*v-turn)-span*fork)
      const bed=2150-720*Math.abs(cross)+(end?840:480)*edge
      const shoulder=end?Math.max(0,Math.abs(cross)-.76)*4:0
      if(taper<5){
        const target=Math.min(c.z[j],bed+taper*(end?1450:1850))
        heights.set(j,Math.round(target+(c.z[j]-target)*shoulder))
      }
    }
  }
}

// 將兩側的稜線截面沿中心線混合。只在最接近中線處落峰，外側收束成丘陵與山麓。
function ridge(c:Region,t:Trace,line:number[],side:number,heights:Map<number,number>) {
  const {w,h,z,scope,wet,land,key,strength,widths}=c,{a,b}=t
  const mix=strength/100
  for(let k=0;k<line.length;k++){
    const i=line[k],x=i%w,y=Math.floor(i/w),s=k/(line.length-1)
    const blend=Math.min(1,k/5,(line.length-1-k)/5)
    const width=.5*(a.width*(1-s)+b.width*s)
    const original=t.path.length?widths[t.path[Math.round(s*(t.path.length-1))]]:0
    const half=Math.min(24,Math.max(width,side?original*.65:widths[i]-.5))
    const radius=Math.max(1.5,half*(side?1:1.65)+1)*(1+.28*noise(key,x/9,y/9)*blend*mix)
    const height=z[a.i]*(1-s)+z[b.i]*s
    const lift=1350+2200*noise(key+7,x/8,y/8)+800*noise(key+2,x/3,y/3)
    const top=Math.max(5090,Math.min(topZ,height+blend*mix*lift))
    const r=Math.ceil(radius)
    for(let v=Math.max(-y,-r);v<=Math.min(h-1-y,r);v++)for(let u=Math.max(-x,-r);u<=Math.min(w-1-x,r);u++){
      const j=i+u+v*w
      if(!scope[j]||wet[j]||!land[j]||u*u+v*v>radius*radius)continue
      const d=Math.sqrt(u*u+v*v)/radius
      const falloff=1-d**1.28
      const peak=Math.round(2300+(top-2300)*falloff)
      if(peak>(heights.get(j)??z[j]))heights.set(j,peak)
    }
  }
}

export function mountainChain(c:Region,t:Trace){
  const {w,z,feature,fixed,widths,mountain}=c,{path,a,b}=t
  if(path.length&&path.length<4)return
  const heights=new Map<number,number>(),crest=new Set<number>()
  if(mountain==='pass'||mountain==='end'){
    notch(c,t,heights)
  }else{
    const split=mountain==='split'&&!c.repair
    if(path.length>3200||path.length*Math.max(a.width,b.width)>48000)return c.limited()
    if(split){
      const left=c.route(t,-1),right=c.route(t,1)
      if(!left||!right||distance(left[left.length>>1],right[right.length>>1],w)<3)return c.failed(a.i,'沒有可通行的分支')
      // 分叉時把舊的單脊降為谷底，再由兩條新支脈的坡面取高值。
      for(let k=1;k<path.length-1;k++){
        const i=path[k],r=Math.min(14,Math.ceil(widths[i])+1)
        const taper=Math.min(1,k/6,(path.length-1-k)/6)
        for(let v=-r;v<=r;v++)for(let u=-r;u<=r;u++){
          const j=i+u+v*w
          if(!feature[j]||Math.abs(i%w-j%w)>r||u*u+v*v>r*r)continue
          const d=Math.sqrt(u*u+v*v)/r
          const valley=taper*Math.max(0,Math.min(1,(1-d)*2))
          const height=Math.round(z[j]*(1-valley)+2600*valley)
          if(height<(heights.get(j)??z[j]))heights.set(j,height)
        }
      }
      for(const i of left)crest.add(i)
      for(const i of right)crest.add(i)
      ridge(c,t,left,-1,heights)
      ridge(c,t,right,1,heights)
    }else{
      const line=path.length?path:c.route(t)
      if(!line)return c.failed(a.i,'無法避開河道或保護區')
      for(const i of line)crest.add(i)
      ridge(c,t,line,0,heights)
    }
  }
  let affected=false
  for(const [i,target] of heights){
    if(!c.scope[i]||fixed[i]||c.wet[i])continue
    const fade=c.power?Math.min(1,c.power(i,false)*100/c.strength):1
    // 融合帶可以降低山峰，但新接上的主脊至少保留一格丘陵。
    const level=Math.max(crest.has(i)?4651:0,Math.round(z[i]+fade*(target-z[i])))
    if(level===z[i])continue
    const ink=heightInk(level),old=c.read(i)
    const cell=mountainGrade(old.ink)===ink?{...old,z:level}:{...plain(ink),z:level,wet:0}
    if(c.allows(i,cell))affected=c.put(i,cell)||affected
  }
  if(!affected&&heights.size)c.failed(path[path.length>>1]??a.i)
}
