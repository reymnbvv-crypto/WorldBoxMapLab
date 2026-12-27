import { depthInk, isSea, catalog } from './catalog'
import { getMask, setMask, type Cell } from './area'
import { activeLayer, count, inks, type Sheet, type Tiles } from './model'
import type { Point } from '../viewport/camera'

export type Tool='rect'|'ellipse'|'lasso'|'polygon'|'brush'|'wand'|'move'|'smart'
export type Combine='replace'|'add'|'subtract'|'intersect'
export type Adjustment='grow'|'shrink'|'smooth'|'edge'|'holes'|'feather'
export type Wand='surface'|'land'|'water'|'ink'|'biome'|'height'|'depth'
export type Interval=[number,number]

// 選區與圖層使用相同的稀疏分頁。只在產生新強度時分配新頁。
const solid=new Uint8Array(4096).fill(255)
export function whole(s:Sheet) {
  const mask:Tiles={}
  for (let k=0;k<s.fill.length;k++) mask[k]=solid
  return mask
}
export function combine(a:Tiles|undefined,b:Tiles,mode:Combine) {
  if (mode==='replace') return b
  const result:Tiles={}
  for (const key of new Set([...Object.keys(a??{}),...Object.keys(b)])) {
    const k=+key, left=a?.[k], right=b[k]
    if (!left || !right) {
      if (mode==='add') result[k]=left??right
      if (mode==='subtract' && left) result[k]=left
      continue
    }
    const out=new Uint8Array(4096)
    let same=true, any=false
    for (let j=0;j<4096;j++) {
      const v=mode==='add'?Math.max(left[j],right[j]):mode==='intersect'?Math.min(left[j],right[j]):right[j]?0:left[j]
      if (v!==left[j]) same=false
      if (v) any=true
      out[j]=v
    }
    if (any) result[k]=same?left:out
  }
  return result
}
export function fromLayer(s:Sheet) {
  const active=activeLayer(s)
  const mask:Tiles={}
  for (const l of s.layers) {
    if (l!==active && active.id!==l.parent) continue
    for (const k in l.tiles) {
      const dest=mask[k]??(mask[k]=new Uint8Array(4096))
      for (let j=0;j<dest.length;j++) if(l.tiles[k][j]) dest[j]=255
    }
  }
  return mask
}

function row(tiles:Tiles,w:number,y:number,left:number,right:number) {
  // 含頭尾兩格。每個連續範圍最多分成每個區塊一段。
  for (let x=left;x<=right;) {
    const k=(y>>6)*(w>>6)+(x>>6), j=(y&63)*64+(x&63)
    const length=Math.min(64-(x&63),right-x+1)
    const page=tiles[k]??(tiles[k]=new Uint8Array(4096))
    page.fill(255,j,j+length)
    x+=length
  }
}
export function marquee(w:number,a:Point,b:Point,ellipse=false) {
  const mask:Tiles={}
  const x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x),y0=Math.min(a.y,b.y),y1=Math.max(a.y,b.y)
  for (let y=y0;y<=y1;y++) {
    const dy=(2*y-y0-y1)/(y1-y0+1)
    const reach=(x1-x0+1)*Math.sqrt(1-dy*dy)
    const trim=ellipse?Math.max(0,Math.ceil((x1-x0-reach)/2)):0
    row(mask,w,y,x0+trim,x1-trim)
  }
  return mask
}

// 套索和多邊形用奇偶規則填色。沿輪廓補格，狹窄處和最遠端的頂點都保留。
export function polygon(w:number,points:Point[]) {
  const mask:Tiles={}
  const spans=new Map<number,number[]>()
  let previous=points.at(-1)!
  for (const p of points) {
    const [lo,hi]=previous.y<p.y?[previous,p]:[p,previous]
    const dy=hi.y-lo.y,dx=hi.x-lo.x
    for(let y=lo.y;y<hi.y;y++) {
      let line=spans.get(y)
      if (!line) spans.set(y,line=[])
      line.push(lo.x+(y-lo.y)*dx/dy)
    }
    const n=Math.max(1,Math.abs(dx),dy)
    for (let t=0;t<=n;t++) {
      const i=(lo.y+Math.round(dy*t/n))*w+lo.x+Math.round(dx*t/n)
      setMask(mask,i,w)
    }
    previous=p
  }
  for(const [y,line] of spans) {
    line.sort((a,b)=>a-b)
    for(let i=1;i<line.length;i+=2) row(mask,w,y,Math.ceil(line[i-1]),Math.floor(line[i]))
  }
  return mask
}

// 採四向連通，斜角相接的島嶼分開處理。也用於從邊緣找出填孔時應保留的外部。
function flood(w:number,h:number,origin:number|null,match:(i:number)=>boolean) {
  const length=w*h, visited=new Uint8Array(length)
  const queue=new Uint32Array(length)
  let head=0,tail=0
  function add(i:number) {
    if (visited[i]) return
    visited[i]=1
    if (!match(i)) return
    visited[i]=2
    queue[tail++]=i
  }
  if (origin!==null) add(origin)
  else {
    for(let x=0;x<w;x++) {add(x);add(length-w+x)}
    for(let i=w;i<length-w;i+=w) {add(i);add(i+w-1)}
  }
  while(head<tail) {
    const i=queue[head++]
    if (i>=w) add(i-w)
    if (i+w<length) add(i+w)
    if (i%w) add(i-1)
    if ((i+1)%w) add(i+1)
  }
  return {visited,indices:queue.subarray(0,tail)}
}
export function byIndex(w:number,indices:Uint32Array) {
  const mask:Tiles={}
  for(const i of indices) setMask(mask,i,w)
  return mask
}
export const biome=inks.map((s,i)=>catalog[i].standardBiome?s.split(':')[1]?.replace(/_(high|low)$/,''):undefined)
const isLand=(c:Cell)=>!isSea(c.ink)&&!c.wet
export function connected(s:Sheet,p:Point,read:(i:number)=>Cell,kind:Wand,range:Interval) {
  const start=p.y*s.w+p.x, seed=read(start)
  const [lo,hi]=range
  if (kind==='height' && seed.z==null) throw Error('這一格沒有生成高程，請改選陸地或相同地格。')
  if (kind==='biome' && !biome[seed.ink]) throw Error('請點選有群系的高土或低土。')
  function match(i:number) {
    const cell=read(i)
    switch(kind) {
      case 'ink': return cell.ink===seed.ink
      case 'biome': return biome[cell.ink]===biome[seed.ink]
      case 'land': return isLand(cell)
      case 'water': return !isLand(cell)
      case 'surface': return isLand(cell)===isLand(seed)
      case 'height': return isLand(cell)&&cell.z!=null&&cell.z>=lo&&cell.z<=hi
      case 'depth': return isSea(cell.ink)&&4-depthInk(cell.ink)>=lo&&4-depthInk(cell.ink)<=hi
    }
  }
  if (!match(start)) throw Error('目前地格不符合條件，請調整範圍或點選符合條件的地格。')
  return byIndex(s.w,flood(s.w,s.h,start,match).indices)
}

export function bounds(mask:Tiles,w:number) {
  let x0=Infinity,y0=Infinity,x1=-1,y1=-1
  for(const k in mask) {
    const a=mask[k], left=(+k%(w/64))*64,bottom=Math.floor(+k/(w/64))*64
    for(let j=0;j<a.length;j++) if (a[j]) {
      const x=left+(j&63),y=bottom+(j>>6)
      x0=Math.min(x0,x);x1=Math.max(x1,x)
      y0=Math.min(y0,y);y1=Math.max(y1,y)
    }
  }
  return {x0,x1,y0,y1}
}
export function displace(s:Sheet,dx:number,dy:number) {
  const mask:Tiles={}
  for(const k in s.selection) {
    const a=s.selection[+k], x=(+k%(s.w/64))*64+dx, y=Math.floor(+k/(s.w/64))*64+dy
    for(let j=0;j<a.length;j++) if (a[j]) setMask(mask,(y+(j>>6))*s.w+x+(j&63),s.w,a[j])
  }
  return mask
}

// 先沿列，然後沿行計算精確歐氏距離平方。以拋物線下包絡取最小值，耗時不隨半徑成長。
function distances(values:Uint8Array,w:number,h:number,outer:boolean) {
  const d=new Uint32Array(w*h)
  const infinity=2**29
  for(let y=0;y<h;y++) {
    let current=infinity
    for(let x=0;x<w;x++) {
      const i=y*w+x
      current=(!!values[i]===outer)?0:current+1
      d[i]=current>=w?infinity:current*current
    }
    current=infinity
    for(let x=w-1;x>=0;x--) {
      const i=y*w+x
      current=d[i]===0?0:current+1
      if(current<w) d[i]=Math.min(d[i],current*current)
    }
  }
  const anchors=new Int32Array(h),breaks=new Float64Array(h),column=new Uint32Array(h)
  for(let x=0;x<w;x++) {
    let k=0
    anchors[0]=0;breaks[0]=-Infinity
    for(let y=0;y<h;y++) column[y]=d[y*w+x]
    for(let y=1;y<h;y++) {
      let cross:number
      for (;;) {
        const a=anchors[k]
        cross=(column[y]+y*y-column[a]-a*a)/(2*(y-a))
        if (cross>breaks[k]) break
        k--
      }
      anchors[++k]=y
      breaks[k]=cross
    }
    const last=k
    k=0
    for(let y=0;y<h;y++) {
      while(k<last&&y>breaks[k+1]) k++
      const a=anchors[k]
      const dist=column[a]+(y-a)**2
      // 收縮和內側羽化時，世界外視為未選取。
      d[y*w+x]=outer?dist:Math.min(dist,(Math.min(y+1,x+1,w-x,h-y))**2)
    }
  }
  return d
}
function smooth(values:Uint8Array,w:number,h:number,r:number) {
  // 積分圖統計每一格周圍的覆蓋率，多數決清除孤格和鋸齒。
  const stride=w+1
  const sums=new Uint32Array(stride*(h+1))
  for(let y=0;y<h;y++) {
    let n=0
    for(let x=0;x<w;x++) {
      n+=Number(!!values[y*w+x])
      sums[(y+1)*stride+x+1]=sums[y*stride+x+1]+n
    }
  }
  for(let y=0;y<h;y++) {
    const a=Math.max(0,y-r),b=Math.min(h,y+r+1)
    for(let x=0;x<w;x++) {
      const l=Math.max(0,x-r),t=Math.min(w,x+r+1)
      const n=sums[b*stride+t]-sums[a*stride+t]-sums[b*stride+l]+sums[a*stride+l]
      values[y*w+x]=2*n>=(b-a)*(t-l)?255:0
    }
  }
}
export function adjustSelection(s:Sheet,mode:Adjustment,r:number) {
  const {w,h,selection}=s
  if(!selection || !count(selection))return
  const data=new Uint8Array(w*h)
  for(let i=0;i<data.length;i++) data[i]=getMask(selection,i,w)
  if(mode==='holes') {
    const {visited}=flood(w,h,null,i=>!data[i])
    for(let i=0;i<data.length;i++) if(!visited[i]&&!data[i]) data[i]=255
  } else if(mode==='smooth') smooth(data,w,h,r)
  else {
    const outside=mode==='grow'||mode==='edge'?distances(data,w,h,true):undefined
    const inside=mode==='grow'?undefined:distances(data,w,h,false)
    for(let i=0;i<data.length;i++) {
      if(data[i]) {
        if (mode==='feather') data[i]=Math.max(1,Math.round(255*Math.min(1,Math.sqrt(inside![i])/(r+1))))
        else if(mode==='shrink' && inside![i]<=r*r || mode==='edge' && inside![i]>r*r) data[i]=0
      } else if(outside && outside[i]<=r*r) data[i]=255
    }
  }
  const output:Tiles={}
  for(let i=0;i<data.length;i++) if(data[i]) setMask(output,i,w,data[i])
  return output
}
