import { clamp, type Point } from '../../viewport/camera'
import type { Context } from './types'

export const point=(i:number,w:number)=>({x:i%w,y:Math.floor(i/w)})
export const distance=(i:number,j:number,w:number)=>Math.hypot(i%w-j%w,Math.floor(i/w)-Math.floor(j/w))

// 和 5C 轉格使用相同的四向軸線、投影和偶數寬度規則。只讀取幾何，
// 不引入 pathRaster 的介面和圖層相依項。裁切後可有很遠的區外控制點。
export function trail({w,h}:Context) {
  let budget=24000000
  function spend(n:number) {
    budget-=n
    if(budget<0)throw Error('引導路徑過長或過寬，請分批選擇來源圖層。')
  }
  function axis(a:Point,b:Point,visit:(i:number,t:number)=>void) {
    const x=Math.round(a.x),y=Math.round(a.y)
    const dx=Math.round(b.x)-x,dy=Math.round(b.y)-y
    const length=Math.abs(dx)+Math.abs(dy)
    spend(length+1)
    if(!length) {
      if(x>=0&&y>=0&&x<w&&y<h)visit(y*w+x,0)
      return
    }
    for(let k=0;k<=length;k++){
      // 每步只改變一個座標。恰好通過格角時，反向走訪也會經過同一格。
      const u=Math.floor((2*k*Math.abs(dx)+length-(dx>0?0:1))/(2*length))
      const xx=x+Math.sign(dx)*u,yy=y+Math.sign(dy)*(k-u)
      if(xx>=0&&yy>=0&&xx<w&&yy<h)visit(yy*w+xx,k/length)
    }
  }
  function band(a:Point,b:Point,r:number,visit:(i:number,d:number,t:number,left:boolean)=>void) {
    const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy||1
    const steep=Math.abs(dy)>Math.abs(dx),X=steep?'y':'x',Y=steep?'x':'y'
    const first=Math.max(0,Math.ceil(Math.min(a[X],b[X])-r))
    const last=Math.min((steep?h:w)-1,Math.floor(Math.max(a[X],b[X])+r))
    for(let u=first;u<=last;u++) {
      const v=a[Y]+clamp((u-a[X])/(b[X]-a[X]||1),0,1)*(b[Y]-a[Y])
      const lo=Math.max(0,Math.ceil(v-r*Math.SQRT2))
      const hi=Math.min((steep?w:h)-1,Math.floor(v+r*Math.SQRT2))
      spend(Math.max(1,hi-lo+2))
      for(let j=lo;j<=hi;j++) {
        const x=steep?j:u,y=steep?u:j,ax=x-a.x,ay=y-a.y
        const t=clamp((ax*dx+ay*dy)/den,0,1)
        const d2=(ax-dx*t)**2+(ay-dy*t)**2
        if(d2<=r*r)visit(y*w+x,Math.sqrt(d2),t,ay*dx>=ax*dy)
      }
    }
  }
  return {axis,band}
}

// 回傳各格最近的軸線格，可直接查該點的脊高、河寬或水深。先找同列
// 最近點，再取每欄距離平方拋物線的下包絡。即使筆寬 257 也只需 O(w*h)。
export function nearest({w,h}:Context,seeds:Uint8Array|Uint16Array) {
  const out=new Int32Array(w*h).fill(-1)
  for(let first=0;first<w*h;first+=w) {
    let left=-1,right=-1
    for(let i=first;i<first+w;i++){
      if(seeds[i])left=i
      out[i]=left
    }
    for(let i=first+w-1;i>=first;i--){
      if(seeds[i])right=i
      if(right>=0&&(out[i]<0||right-i<i-out[i]))out[i]=right
    }
  }
  const ids=new Int32Array(h),cuts=new Float64Array(h),base=new Int32Array(h)
  for(let x=0;x<w;x++){
    let end=-1
    for(let y=0;y<h;y++) {
      const j=out[y*w+x]
      if(j<0)continue
      const d=(x-j%w)**2+y*y
      let cut=-Infinity
      while(end>=0){
        cut=(d-base[end])/(2*(y-Math.floor(ids[end]/w)))
        if(cut>cuts[end])break
        end--
      }
      ids[++end]=j
      base[end]=d
      cuts[end]=end===0?-Infinity:cut
    }
    if(end<0)continue
    let k=0
    for(let y=0;y<h;y++){
      while(k<end&&y>cuts[k+1])k++
      out[y*w+x]=ids[k]
    }
  }
  return out
}
