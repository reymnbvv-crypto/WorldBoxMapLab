import {HEIGHT,type Context} from './types'
import {atHeight,clamp,coastDistance,keyOf,mainland,noise} from './landUtil'

// 連續陸段各自滑動平均。選區外保留為邊界條件，海峽兩岸不互相拉高。
function soften(c:Context,land:Uint8Array,r:number) {
  const {w,h,z}=c
  const a=new Float32Array(z.length),b=new Float32Array(z.length)
  function sweep(src:Int32Array|Float32Array,dst:Float32Array,rows:number,cols:number,step:number,stride:number) {
    for(let row=0;row<rows;row++){
      const base=stride*row
      let x=0
      while(x<cols){
        if(!land[base+x*step]){x++;continue}
        const first=x
        while(x<cols&&land[base+x*step])x++
        let total=0,left=first,right=first
        for(let j=first;j<x;j++){
          while(right<x&&right<=j+r)total+=src[base+right++*step]
          if(left<j-r)total-=src[base+left++*step]
          dst[base+j*step]=total/(right-left)
        }
      }
    }
  }
  sweep(z,a,h,w,1,w)
  sweep(a,b,w,h,w,1)
  return b
}

// 有引導圖層時沿著貼入地形的輪廓融合。單用選區則沿選區，未選取時找地形斷差。
function seam(c:Context,land:Uint8Array,mean:Float32Array) {
  const {w,h,source,z}=c
  const mask=source.some(Boolean)?source:land.map((v,i)=>Number(v&&c.power(i,HEIGHT)>0))
  const edge=new Uint8Array(land.length).fill(1)
  for(let i=0;i<land.length;i++)if(land[i]){
    const other=(j:number)=>land[j]&&!!mask[i]!==!!mask[j]
    if(i%w&&other(i-1)||(i+1)%w&&other(i+1)||other(i-w)||other(i+w))edge[i]=0
  }
  if(!edge.includes(0)){
    for(let i=0;i<land.length;i++)if(land[i]&&Math.abs(z[i]-mean[i])>900)edge[i]=0
  }
  return coastDistance(edge,w,h)
}

// 依可調餘量分攤誤差，逐格扣除取整後的實際值。即使有大量飽和的高低點，
// 也能在不超出每格上下限的前提下精確守住選區內總高程。
function balance(z:Int32Array,next:Int32Array,lo:Uint16Array,hi:Uint16Array) {
  let delta=0
  for(let i=0;i<next.length;i++)if(next[i]>=0)delta+=z[i]-next[i]
  if(!delta)return true
  const limit=delta>0?hi:lo
  let room=0
  for(let i=0;i<next.length;i++)if(next[i]>=0)room+=limit[i]-next[i]
  if(Math.abs(room)<Math.abs(delta))return false
  for(let i=0;i<next.length&&delta;i++)if(next[i]>=0){
    const span=limit[i]-next[i]
    const shift=Math.round(span*delta/room)
    room-=span
    next[i]+=shift
    delta-=shift
  }
  return true
}

export function relief(c:Context) {
  const {o,z,w,h,ink,materials,wet}=c
  if(!o.maxChange)return
  const land=mainland(c),s=Math.min(w,h),key=keyOf(c)
  const smooth=o.smooth/100,amp=o.variation/100
  const span=clamp(s*.075,7,74),width=Math.min(c.radius,Math.max(1,Math.round(1+span*.58*smooth)))
  const mean=soften(c,land,width)
  const edge=o.terrain==='seam'?seam(c,land,mean):null
  const shore=coastDistance(land,w,h)
  const next=new Int32Array(z.length).fill(-1)
  const lo=new Uint16Array(z.length),hi=new Uint16Array(z.length)
  let unreachable=0
  for(let i=0;i<z.length;i++){
    if(!land[i]||wet[i]||materials[ink[i]].special)continue
    const taper=edge?clamp(1-edge[i]/c.radius):1
    if(!taper)continue
    const p=taper*c.power(i,HEIGHT),distance=Math.floor(o.maxChange*p)
    if(!distance)continue
    const height=z[i]
    lo[i]=Math.max(o.minHeight,height-distance)
    hi[i]=Math.min(o.maxHeight,height+distance)
    if(lo[i]>hi[i]){unreachable++;continue}

    // 4G 的沿岸抬升和多尺度山麓起伏，改用合成後地勢作基準，無需重跑骨架造山。
    const u=i%w/span,v=Math.floor(i/w)/span
    const x=u+.16*noise(key,u*1.6,v*1.6),y=v+.16*noise(key+1,u*1.6,v*1.6)
    const large=noise(key+2,x,y),mid=noise(key+3,2.6*x,2.6*y)
    const detail=noise(key+4,7.6*x,7.6*y)
    const folds=(.95-Math.abs(mid))*(.62+.48*detail)
    const rough=amp*(2260*large+940*mid+470*detail)
    const rise=1-Math.exp(-(shore[i]-1)/(1.6+.24*span))
    const base=height+smooth*(mean[i]-height)
    let to=base
    switch(o.terrain){
      case 'seam':to=mean[i]+rough*.06;break
      case 'smooth':break
      case 'plain':to=750+rise*(690+rough*.19)+.12*(base-1440);break
      case 'plateau':to=1340+rise*(4190+rough*.27)+.16*(base-5530);break
      case 'basin':{
        const rim=1-clamp((large+.4)*1.1)
        to=630+rise*(480+rim*rim*2400+rough*.18)+.15*(base-1400)
        break
      }
      case 'hills':to=1210+rise*(2410+folds*3160+rough*.55)+.15*(base-4660);break
      case 'erode':{
        // 高於山麓的凸部優先削低，凹谷只接收少量沉積。
        const drop=height-mean[i]
        to=height-(drop>0?.84:.19)*drop*(.5+.5*smooth)
          -amp*rise*Math.max(0,height-850)*(.1+.17*Math.abs(mid))
        break
      }
      case 'natural':{
        const floor=530+rise*(1590+amp*folds*1660)
        // 在手繪的等高平地上也能跨過高低土級距，避免只改隱藏數值。
        // 內陸起伏下限隨距岸抬升，低谷不會長出大片沙岸。
        to=Math.max(530*rise,base+(floor-base)*.26+rough*(.22+4.1*rise)-2160*amp*rise)
        break
      }
    }
    next[i]=clamp(Math.round(height+(to-height)*p),lo[i],hi[i])
  }
  if(unreachable)c.warn('有 '+unreachable+' 格無法同時滿足高度範圍與最大變化，已保留原值。')

  // 高度改級也可能動到保護中的山脈、群系、冰雪或植被。先試算再寫，遭拒者
  // 留在原高程，不用其他格去補償實際沒有發生的高度變化。
  if(o.keepMean)for(let pass=0;pass<8;pass++){
    if(!balance(z,next,lo,hi)){
      c.warn('指定的高度範圍無法保留原平均高度，本次優先遵守高度上下限。')
      break
    }
    let blocked=false
    for(let i=0;i<next.length;i++)if(next[i]>=0&&next[i]!==z[i]&&!c.allows(i,atHeight(c,c.get(i),next[i]))){
      next[i]=-1
      blocked=true
    }
    if(!blocked)break
    if(pass===7){
      c.warn('保護條件使平均高度無法穩定，這次未調整地勢。')
      return
    }
  }
  for(let i=0;i<next.length;i++)if(next[i]>=0){
    const old=c.get(i)
    if(next[i]!==z[i]||old.z===null)c.put(i,atHeight(c,old,next[i]))
  }
}
