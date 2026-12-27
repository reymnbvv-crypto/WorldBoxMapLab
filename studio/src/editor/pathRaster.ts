import type { Variant } from '../engine'
import { clamp, type Point } from '../viewport/camera'
import { block, getMask, limits, pack, readLayer, setCell, setMask, slot, type Cell } from './area'
import { estimatedZ, heightInk } from './brushTypes'
import { baseInk, isSea, mountainGrade } from './catalog'
import { visit } from './constraints'
import { reader, visible, type Layer, type Sheet, type Tiles } from './model'
import { type TerrainPath, type Topology } from './path'
import { conflicts } from './protection'

type Mark=(i:number,rank:number,value:number)=>void
type Sweep=(i:number,dist:number,t:number,left:boolean)=>void
const tooLarge='此路徑計算量過大，請減少控制點、縮小寬度或分段建立。'

// 只走訪線段和筆尖可能覆蓋的細長區帶，每格取最近投影點。寬度為偶數時只計入一側邊界。
function raster(s:Sheet,path:TerrainPath,graph:Topology) {
  let budget=24000000
  const pages:Record<number,Uint32Array>={}
  const mark:Mark=(i,rank,value)=>{
    const k=block(i,s.w),pos=slot(i,s.w)
    const page=pages[k]??(pages[k]=new Uint32Array(4096))
    if((page[pos]>>>16)<=rank)page[pos]=rank*65536+value
  }
  function sweep(a:Point,b:Point,r:number,paint:Sweep) {
    const steep=Math.abs(b.y-a.y)>Math.abs(b.x-a.x)
    const X=steep?'y':'x',Y=steep?'x':'y'
    const start=Math.max(0,Math.ceil(Math.min(a[X],b[X])-r))
    const end=Math.min((steep?s.h:s.w)-1,Math.floor(Math.max(a[X],b[X])+r))
    const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy||1
    for(let u=start;u<=end;u++) {
      if(--budget<0)throw Error(tooLarge)
      const v=a[Y]+clamp((u-a[X])/(b[X]-a[X]||1),0,1)*(b[Y]-a[Y])
      const first=Math.max(0,Math.ceil(v-r*Math.SQRT2)),last=Math.min((steep?s.w:s.h)-1,Math.floor(v+r*Math.SQRT2))
      for(let j=first;j<=last;j++) {
        if(--budget<0)throw Error(tooLarge)
        const x=steep?j:u,y=steep?u:j
        const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/den,0,1)
        const d2=(x-a.x-dx*t)**2+(y-a.y-dy*t)**2
        if(d2>r*r)continue
        paint(y*s.w+x,Math.sqrt(d2),t,(y-a.y)*dx>=(x-a.x)*dy)
      }
    }
  }
  // 軸線每次只跨一條格邊，斜線也可讓 1 格寬的河道和山口保持四向連通。
  function center(a:Point,b:Point,fn:(i:number,t:number)=>void) {
    let x=Math.round(a.x),y=Math.round(a.y)
    const dx=Math.round(b.x)-x,dy=Math.round(b.y)-y
    const size=Math.abs(dx)+Math.abs(dy)
    budget-=size+1
    if(budget<0)throw Error(tooLarge)
    let u=0,v=0
    for(let n=0;n<=size;n++) {
      if(x>=0&&y>=0&&x<s.w&&y<s.h)fn(y*s.w+x,n/(size||1))
      const d=(u+.5)*Math.abs(dy)-(v+.5)*Math.abs(dx)
      if(d<0||(!d&&dx>0)){x+=Math.sign(dx);u++}
      else {y+=Math.sign(dy);v++}
    }
  }
  const river=path.kind==='river',{nodes}=path
  const border=path.bank?path.bankWidth:0
  const valley=path.carve?Math.max(3,border+2):0
  const radius=(width:number)=>river?width/2+Math.max(valley,border):
    (Math.min(width,path.ridge)+Math.max(0,width-path.ridge)*Math.max(path.left,path.right)/100)/2
  for(const seg of graph.segments) {
    const {a,b,index,start,end}=seg,A=nodes[nodes[index].parent],B=nodes[index]
    const lerp=(t:number)=>start+t*(end-start)
    const z0=estimatedZ[A.ink],z1=estimatedZ[B.ink]
    const width=(t:number)=>Math.round(A.width+t*(B.width-A.width))
    const level=(t:number)=>Math.round(river?A.ink+t*(B.ink-A.ink):z0+t*(z1-z0))
    const maxRadius=radius(Math.max(width(start),width(end)))
    sweep(a,b,maxRadius,(i,d,t,left)=>{
      const f=lerp(t),w=width(f),inside=(r:number)=>d<r||(!left&&d===r)
      // 以軸線為優先，其次是主脊、山坡和河岸。相鄰段重疊時取離中心最近的值。
      const near=Math.max(0,5000-Math.round(d*16))
      if(river) {
        if(inside(w/2))mark(i,30000+near,level(f))
        else if(border&&inside(w/2+border))mark(i,20000+near,path.bank)
        else if(valley&&inside(w/2+valley))mark(i,10000+near,6)
      } else {
        const ridge=Math.min(path.ridge,w)/2
        const side=(w/2-ridge)*(left?path.left:path.right)/100
        const summit=level(f)
        if(inside(ridge))mark(i,30000+near,summit)
        else if(side>0&&inside(ridge+side)) {
          const z=Math.round(summit-Math.max(0,summit-estimatedZ[path.outer])*((d-ridge)/side))
          mark(i,10000+near,z)
        }
      }
    })
    center(a,b,(i,t)=>mark(i,40000,level(lerp(t))))
  }
  if(!river) {
    for(let idx=0;idx<nodes.length;idx++) {
      const n=nodes[idx]
      if(!n.pass)continue
      const before=nodes[n.parent]??n,after=nodes.find(p=>p.parent===idx)??n
      const dx=after.x-before.x,dy=after.y-before.y,length=Math.hypot(dx,dy)||1
      const r=radius(n.width)+1
      const a={x:n.x+dy*r/length,y:n.y-dx*r/length},b={x:n.x-dy*r/length,y:n.y+dx*r/length}
      sweep(a,b,n.pass/2,(i,d,_,left)=>{
        if(d<n.pass/2||!left)mark(i,50000,estimatedZ[5])
      })
      center(a,b,i=>mark(i,50000,estimatedZ[5]))
    }
  } else if(path.outlet!=='channel') {
    const n=nodes[graph.outlet]
    sweep(n,n,Math.max(0,n.width/2),(i,d)=>{
      if(d<n.width/2)mark(i,50000,n.ink+10)
    })
  }
  return pages
}

export interface PathResult {
  layer:Layer
  obscured:number
  skipped:number
  outside:number
  locked:Tiles
  count:number
  warning:string
  error:string
  removed:Tiles
  below:(i:number)=>Cell
  covered:(i:number)=>boolean
}
export function pathResult(s:Sheet,v:Variant,path:TerrainPath,graph:Topology,original:Layer|undefined,
                           position:number,ignore:boolean):PathResult {
  const layer:Layer={id:'draft',name:'',kind:'layer',visible:true,locked:false,parent:null,
    ...original,path,tiles:{},detail:undefined}
  const layers=s.layers.filter((l,i)=>l.kind==='group'||i>=position&&l!==original)
  const higher=s.layers.slice(0,position).filter(l=>l.kind==='layer'&&visible(s,l))
  const covered=(i:number)=>higher.some(l=>getMask(l.tiles,i,s.w))
  const below=reader({...s,layers},v),before=reader(s,v)
  const protect=ignore?{}:limits(s)
  const outside=(i:number)=>s.selection&&!getMask(s.selection,i,s.w)
  const res:PathResult={layer,locked:{},removed:{},below,covered,obscured:0,skipped:0,outside:0,count:0,error:'',warning:''}
  if(!graph.segments.length){res.error='請在地圖上指定至少兩個不同的位置。';return res}
  const river=path.kind==='river'
  const warnings:string[]=[]
  if(river) {
    const height=(p:Point)=>{
      if(p.x<0||p.y<0||p.x>=s.w||p.y>=s.h)return null
      const cell=below(p.y*s.w+p.x)
      return cell.z??estimatedZ[baseInk(cell.ink)]??null
    }
    const {nodes}=path
    if(nodes.some((p,i)=>{
      if(!i)return false
      const a=height(nodes[p.parent]),b=height(p)
      return a!==null&&b!==null&&(graph.main.has(i)&&!path.reverse?b>a:b<a)
    }))warnings.push('部分河段往高處流')
  }
  let sea=false,crossesRidge=false,blockedLine=false,protectedOrigin=false
  let pages:ReturnType<typeof raster>
  try {pages=raster(s,path,graph)}
  catch(err){res.error=(err as Error).message;return res}
  for(const key in pages) {
    const page=pages[key],cols=s.w/64,off=Math.floor(+key/cols)*64*s.w+(+key%cols)*64
    for(let j=0;j<4096;j++)if(page[j]){
      const i=off+(j>>6)*s.w+(j&63),value=page[j]&65535,axis=(page[j]>>>16)>=40000
      const old=original&&readLayer(original,i,s.w)
      const beyond=outside(i)
      if(beyond&&!old){res.outside++;if(axis)blockedLine=true;continue}
      const base=below(i)
      let cell:Cell
      if(!river) {
        cell={ink:heightInk(value),z:value,wet:0,plant:false,ice:false}
        if(axis&&isSea(base.ink)&&!base.wet)sea=true
      } else if(value===6) {
        // 河谷降低下層的山脊，保留穿過的水面和低地。
        if(!mountainGrade(base.ink))continue
        cell={ink:6,z:estimatedZ[6],wet:0,plant:false,ice:false}
      } else if(value===4||value===5) {
        if(isSea(base.ink))continue
        cell={ink:value,z:estimatedZ[value],wet:0,plant:false,ice:false}
      } else {
        const top=base.z??estimatedZ[baseInk(base.ink)]??0
        const wet=value<=3?1:path.outlet==='lake'?2:0
        cell={ink:value%10,wet,z:wet?(path.carve?Math.min(1200,top):top):null,plant:false,ice:false}
        if(axis&&!path.carve&&mountainGrade(base.ink))crossesRidge=true
      }
      // 選區外已有的路徑可以原樣保留。只要有一格會移走或改變，就拒絕整次修改。
      if(beyond&&old&&(old.ink!==cell.ink||pack(old)!==pack(cell))){res.outside++;continue}
      const fields=getMask(protect,i,s.w)
      if(fields&&conflicts(old??before(i),cell,fields)) {
        setMask(res.locked,i,s.w)
        res.skipped++
        if(axis)blockedLine=true
        if(old)protectedOrigin=true
        continue
      }
      if(covered(i))res.obscured++
      setCell(layer,i,s.w,cell)
      res.count++
    }
  }
  if(original) visit(original.tiles,s.w,i=>{
    if(readLayer(layer,i,s.w))return
    const old=readLayer(original,i,s.w)!
    const exposed=below(i)
    if(outside(i)||conflicts(old,exposed,getMask(protect,i,s.w)))protectedOrigin=true
    if(old.ink!==exposed.ink||pack(old)!==pack(exposed))setMask(res.removed,i,s.w)
  })
  if(sea)warnings.push('山脊延伸到海面')
  if(crossesRidge)warnings.push('河道穿越山脊，可啟用「開鑿河谷」')
  if(protectedOrigin)res.error='原路徑有地格受保護或位於選區外，無法完整移動。請先調整範圍。'
  else if(!res.count)res.error='沒有可繪製的地格，請檢查路徑位置、選區或保護區。'
  if(blockedLine)warnings.push('選區或保護讓路徑中斷')
  res.warning=warnings.join('。')
  return res
}
