import { clamp, type Point } from '../viewport/camera'

export type PathKind='mountain'|'river'
export type PathMode='line'|'curve'|'free'
export interface PathNode extends Point {
  // 指向先建立的點。預設第一個子節點延續主線，其餘為分支。
  parent:number
  width:number
  ink:number
  pass:number
}
export interface TerrainPath {
  kind:PathKind
  mode:PathMode
  nodes:PathNode[]
  ridge:number
  outer:number
  left:number
  right:number
  bank:number
  bankWidth:number
  carve:boolean
  reverse:boolean
  snap:boolean
  outlet:'channel'|'lake'|'ocean'
}
export const maxNodes=4096
export const initialPath=(kind:PathKind):TerrainPath=>({
  kind,mode:'line',nodes:[],ridge:5,outer:7,left:100,right:100,bank:0,bankWidth:1,
  carve:false,reverse:false,snap:true,outlet:'channel'
})

// 裁切和擴圖保留區外控制點，重新編輯時才依當前世界範圍裁掉多餘地格。
export function shiftPath(path:TerrainPath,dx:number,dy:number):TerrainPath {
  return {...path,nodes:path.nodes.map(n=>({...n,x:n.x+dx,y:n.y+dy}))}
}
export function parsePath(raw:unknown):TerrainPath {
  const p=raw as TerrainPath
  function check(ok:unknown):asserts ok {
    if(!ok)throw Error('路徑控制點或地形設定無效。')
  }
  const num=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
  check(p&&(p.kind==='river'||p.kind==='mountain')&&['line','curve','free'].includes(p.mode))
  check(Array.isArray(p.nodes)&&num(p.nodes.length,2,maxNodes))
  check(num(p.ridge,1,257)&&num(p.outer,5,8)&&num(p.left,0,200)&&num(p.right,0,200))
  check([0,4,5].includes(p.bank)&&num(p.bankWidth,1,64)&&typeof p.carve==='boolean'&&
    typeof p.snap==='boolean'&&typeof p.reverse==='boolean'&&['channel','lake','ocean'].includes(p.outlet))
  const nodes=p.nodes.map((n,i)=>{
    check(n&&num(n.x,-1048576,1048576)&&num(n.y,-1048576,1048576)&&num(n.parent,i?0:-1,i-1))
    check(num(n.width,1,257)&&num(n.pass,0,257)&&
      (p.kind==='river'?num(n.ink,1,3):num(n.ink,6,9)))
    return {x:n.x,y:n.y,parent:n.parent,width:n.width,ink:n.ink,pass:n.pass}
  })
  return {kind:p.kind,mode:p.mode,nodes,ridge:p.ridge,outer:p.outer,left:p.left,right:p.right,
    bank:p.bank,bankWidth:p.bankWidth,carve:p.carve,snap:p.snap,reverse:p.reverse,outlet:p.outlet}
}

export function pointChange(path:TerrainPath,index:number,delta:Partial<PathNode>):TerrainPath {
  return {...path,nodes:path.nodes.map((n,i)=>i===index?{...n,...delta}:n)}
}
export function remove(path:TerrainPath,index:number):TerrainPath {
  if(!path.nodes[index])return path
  const nodes=path.nodes.filter((_,i)=>i!==index).map((n,i)=>{
    if(!i)return {...n,parent:-1}
    const parent=n.parent===index?Math.max(0,path.nodes[index].parent):n.parent
    return {...n,parent:parent>index?parent-1:parent}
  })
  return {...path,nodes}
}
export function insert(path:TerrainPath,idx:number,p:Point):TerrainPath {
  const {nodes}=path,b=nodes[idx],a=nodes[b.parent]
  const size=Math.hypot(b.x-a.x,b.y-a.y)
  const t=size?Math.min(1,Math.hypot(p.x-a.x,p.y-a.y)/size):.5
  const next=nodes.map((n,i)=>i===idx?{...n,parent:idx}:n.parent>=idx?{...n,parent:n.parent+1}:n)
  next.splice(idx,0,{...p,parent:b.parent,width:Math.round(a.width+(b.width-a.width)*t),
    ink:Math.round(a.ink+(b.ink-a.ink)*t),pass:0})
  return {...path,nodes:next}
}

export interface Segment {
  a:Point
  b:Point
  start:number
  end:number
  index:number
  downstream:boolean
}
function distance2(p:Point,a:Point,b:Point) {
  const x=b.x-a.x,y=b.y-a.y
  const t=clamp(((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1),0,1)
  return (p.x-a.x-t*x)**2+(p.y-a.y-t*y)**2
}
export function hitEdge(segments:Segment[],p:Point,r:number) {
  let winner=-1,dist=r*r
  for(const seg of segments) {
    const d=distance2(p,seg.a,seg.b)
    if(d<=dist) {winner=seg.index;dist=d}
  }
  return winner
}

// 手繪保留轉角，合併與線段距離不超過 1.5 格的多餘點。
export function simplify(points:Point[]) {
  if(points.length<3)return points
  const keep=new Set([0,points.length-1])
  const stack=[[0,points.length-1]]
  while(stack.length&&keep.size<=maxNodes){
    const [lo,hi]=stack.pop()!
    let far=-1,limit=2.25
    for(let j=lo+1;j<hi;j++){
      const d=distance2(points[j],points[lo],points[hi])
      if(d>limit){limit=d;far=j}
    }
    if(far>lo){keep.add(far);stack.push([lo,far],[far,hi])}
  }
  return points.filter((_,i)=>keep.has(i))
}

// 以同一條折線近似平滑曲線，讓顯示、插點命中與實際落格共用相同座標。
export function topology(path:TerrainPath) {
  const {nodes}=path,segments:Segment[]=[]
  const first=nodes.map(()=>-1),main=new Set<number>()
  for(let i=1;i<nodes.length;i++){
    const j=nodes[i].parent
    if(first[j]<0)first[j]=i
  }
  let tip=0
  if(nodes.length){
    main.add(0)
    while(first[tip]>=0){tip=first[tip];main.add(tip)}
  }
  for(let i=1;i<nodes.length;i++) {
    const b=nodes[i],j=b.parent,a=nodes[j]
    const downstream=main.has(i)&&!path.reverse
    const distance=Math.hypot(b.x-a.x,b.y-a.y)
    if(!distance)continue
    const curved=path.mode==='curve'&&nodes.length>2
    const before=(first[j]===i&&nodes[a.parent])||a,after=nodes[first[i]]||b
    // 相鄰長短段差異很大時限制切線長度，避免曲線繞到遠處。
    const tangent=(u:Point,v:Point)=>{
      const x=(v.x-u.x)*.5,y=(v.y-u.y)*.5
      const factor=Math.min(1,distance/(Math.hypot(x,y)||1))
      return {x:x*factor,y:y*factor}
    }
    const m=tangent(before,b),n=tangent(a,after)
    const steps=curved?clamp(Math.ceil(Math.sqrt(distance)*1.6),3,128):1
    let last:Point=a
    for(let k=1;k<=steps;k++) {
      const t=k/steps,f=t*t*(3-2*t),g=t*(1-t)**2,h=t*t*(t-1)
      const p=k===steps?b:{x:a.x+(b.x-a.x)*f+m.x*g+n.x*h,y:a.y+(b.y-a.y)*f+m.y*g+n.y*h}
      segments.push({a:last,b:p,index:i,start:(k-1)/steps,end:t,downstream})
      last=p
    }
  }
  return {segments,outlet:path.reverse?0:tip,source:path.reverse?tip:0,main}
}
export type Topology=ReturnType<typeof topology>
