import { getMask } from './area'
import { heightInk } from './brushTypes'
import { visible } from './model'
import { topology } from './path'
import { drainage, type Grid } from './smartGrid'
import type { Kind } from './smartTypes'

// 優先採用最上層可見山脈的折線、曲線與支脈。地格經其他圖層覆蓋時只保留實際山地。
function pathRidge(g:Grid,body:Uint8Array,spur:boolean){
  const {w,h,n,at,sheet}=g
  const found=sheet.layers.find(l=>visible(sheet,l)&&getMask(l.tiles,at,w))
  if(found?.path?.kind!=='mountain')return
  const {segments,main}=topology(found.path)
  const area=new Uint8Array(n)
  let budget=4_000_000
  for(const {a,b,index} of segments){
    if(main.has(index)===spur)continue
    const steps=Math.max(1,Math.ceil(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))))
    budget-=steps
    if(budget<0)return
    for(let k=0;k<=steps;k++){
      const x=Math.round(a.x+(b.x-a.x)*k/steps),y=Math.round(a.y+(b.y-a.y)*k/steps),i=y*w+x
      if(x>=0&&x<w&&y>=0&&y<h&&body[i]&&getMask(found.tiles,i,w))area[i]=1
    }
  }
  if(area.some(Boolean))return area
}

// 沒有控制點時，先找相隔最遠的山地兩端，再沿著中央高地回溯。
// 同長度的路徑優先取較高且離山腳較遠者。
function spine(g:Grid,body:Uint8Array,start:number) {
  const {n,queue,neighbours,z}=g
  const depth=g.distance(body,true),parent=new Int32Array(n),order=new Uint32Array(n)
  const rank=(i:number)=>depth[i]*500+z[i]
  function end(p:number) {
    let tail=1,current=0
    queue[0]=p;order.fill(0);order[p]=1
    const visit=(j:number)=>{
      if(!body[j])return
      if(!order[j]){order[j]=order[current]+1;queue[tail++]=j;parent[j]=current}
      else if(order[j]===order[current]+1&&rank(current)>rank(parent[j]))parent[j]=current
    }
    for(let k=0;k<tail;k++){current=queue[k];neighbours(current,visit,true)}
    return queue[tail-1]
  }
  const a=end(start),b=end(a),ridge=new Uint8Array(n)
  for(let i=b;;i=parent[i]){
    ridge[i]=1
    if(i===a)break
  }
  return ridge
}

function mountains(g:Grid,kind:Kind){
  const {w,n,at,size,land,wet,high,z,nearest,flood,bit,distance}=g
  const radius=1+Math.round(size*8),seed=high[at]?at:nearest(at,i=>!!high[i],radius)
  if(seed<0)throw Error('附近沒有山地。請點選山峰、山脈或丘陵。')
  const gap=Math.round(size*3)
  // 允許穿過小缺口以識別被河流切分的山系。輸出不會包含缺口中的低地。
  const near=distance(bit(i=>!high[i]))
  const body=flood(seed,i=>!!land[i]&&near[i]<=gap,true)
  const rock=bit(i=>!!body[i]&&!!high[i])
  if(kind==='range')return {area:rock,detail:gap?'推估 · 串連相隔約 '+gap*2+' 格以下的山地':'已知 · 相連的山地地格'}
  if(kind==='foot'){
    const d=distance(bit(i=>!rock[i]))
    return {area:bit(i=>!!land[i]&&!wet[i]&&!high[i]&&d[i]<=radius),detail:'推估 · 山系周邊 '+radius+' 格的低地'}
  }
  if(kind==='peak'){
    let tip=seed
    const ascent=(i:number)=>{if(rock[i]&&z[i]>z[tip])tip=i}
    for(let k=0;k<radius*2;k++){
      const before=tip
      g.neighbours(tip,ascent,true)
      if(before===tip)break
    }
    const x=tip%w,y=Math.floor(tip/w),limit=z[tip]*(.95-.45*size)
    return {area:flood(tip,i=>!!rock[i]&&z[i]>=limit&&
      (i%w-x)**2+(Math.floor(i/w)-y)**2<=(radius*1.7)**2,true),detail:'推估 · 局部高點與周圍坡面'}
  }
  const path=pathRidge(g,rock,kind==='spur')
  if(path)return {area:path,detail:'已知 · 山脈路徑與可見山地'}
  const ridge=spine(g,body,seed)
  const width=Math.floor(size*3)
  const d=distance(bit(i=>!ridge[i]))
  if(kind==='ridge')return {area:bit(i=>!!rock[i]&&d[i]<=width),detail:'推估 · 依山系走向和高程辨識主脊'}
  const other=(i:number)=>!!rock[i]&&d[i]>width
  const branch=nearest(at,other)
  const spur=branch<0?new Uint8Array(n):flood(branch,other,true)
  return {area:spur,detail:'推估 · 最靠近點選處的側向山地'}
}

export function relief(g:Grid,kind:Kind){
  if(['peak','range','ridge','spur','foot'].includes(kind))return mountains(g,kind)
  const {size,w,h,z,wet,land,high,choose}=g
  if(kind==='basin'){
    const {fill}=drainage(g)
    return {area:choose(i=>!!land[i]&&fill[i]>z[i]+Math.round((1-size)*120),1),
      detail:'推估 · 高程低於周圍溢流水位的窪地'}
  }
  if(kind==='plateau'||kind==='plain'){
    const plateau=kind==='plateau'
    const flat=(i:number)=>!!land[i]&&!wet[i]&&!high[i]&&(heightInk(z[i])>=6)===plateau
    const slope=300+size*3000
    const area=choose(i=>{
      if(!flat(i))return false
      let steep=0
      g.neighbours(i,j=>{if(land[j]&&Math.abs(z[i]-z[j])>slope)steep++})
      return steep<=1
    })
    return {area,detail:'推估 · 依海拔與相鄰坡度辨識平坦地勢'}
  }
  // 山口須有一對高側和一對較低的進出口；谷地只需兩側高。
  const span=2+Math.round(size*6),rise=100+(1-size)*750
  const area=choose(i=>{
    if(!land[i])return false
    const x=i%w,y=Math.floor(i/w)
    const hi=z[i]+rise,lo=z[i]-rise*.3
    for(let r=1;r<=span&&x>=r&&x+r<w&&y>=r&&y+r<h;r++){
      const a=i-r,b=i+r,c=i-r*w,d=i+r*w
      function cross(l:number,t:number,u:number,v:number){
        return z[l]>=hi&&z[t]>=hi&&(kind==='valley'||land[u]&&land[v]&&z[u]<=lo&&z[v]<=lo)
      }
      if(cross(a,b,c,d)||cross(c,d,a,b)||cross(a-r*w,b+r*w,a+r*w,b-r*w)||cross(a+r*w,b-r*w,a-r*w,b+r*w))
        return true
    }
    return false
  },span,true)
  return {area,detail:'推估 · 比較相對兩側的高程變化'}
}
