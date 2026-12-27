import { groups } from '../editor/nature/landUtil'
import { distance } from '../editor/nature/trail'
import { mountainGrade } from '../editor/catalog'
import type { Region, SeamInput } from './seams'

// 從入海口、湖泊及邊界逆向走訪可見河網，以出水口為基準檢查河床高差。
// 排水模型可以斜向流動，遊戲顯示的水路仍須四向相連。
export function riverDistance({w,wet,land}:Pick<SeamInput,'w'|'wet'|'land'>) {
  const n=wet.length,dist=new Int32Array(n),queue=new Int32Array(n)
  let tail=0
  for(let i=0;i<n;i++)if(wet[i]===1&&(!land[i-1]||!land[i+1]||!land[i-w]||!land[i+w]||i%w===0||(i+1)%w===0||
    wet[i-1]===2||wet[i+1]===2||wet[i-w]===2||wet[i+w]===2)){
    dist[i]=1
    queue[tail++]=i
  }
  for(let k=0;k<tail;k++){
    const i=queue[k]
    for(const j of [i-w,i+w,i-1,i+1])if(wet[j]===1&&!dist[j]&&Math.abs(i%w-j%w)<2){
      dist[j]=dist[i]+1
      queue[tail++]=j
    }
  }
  return dist
}

export interface Port {
  i:number
  dx:number
  dy:number
  width:number
  mouth:boolean
  flow?:number // 正值流出、負值流入的交界水格數
}
export interface Trace {
  a:Port
  b:Port
  path:number[] // 舊河心／主脊。兩端不相連時留空
  widths:Float32Array
}
type Draw=(t:Trace)=>void

function normalize(i:number,dx:number,dy:number,width:number,mouth=false):Port {
  const length=Math.hypot(dx,dy)||1
  return {i,dx:dx/length,dy:dy/length,width,mouth}
}

// 邊界之外可能有一段手繪的河道完全進不了選區。由端面反向取樣，量出原寬及中線切向。
// 過寬的連片區域只走既有山體銜接，不將一整片高原或湖泊當作很多條待接線段。
function tips({w,h,feature,scope,waterway,limited,land,wet}:Region){
  const candidates:Port[]=[]
  const dirs=[-1,1,-w,w],limit=waterway?11:26
  for(let i=0;i<feature.length;i++){
    if(!feature[i])continue
    const x=i%w,y=Math.floor(i/w)
    // 已入海、入湖的河口沒有待補的缺段。
    if(waterway&&dirs.some(d=>!land[i+d]||wet[i+d]===2))continue
    for(const d of dirs){
      const j=i+d
      if(!scope[j]||feature[j]||!land[j]||wet[j]||Math.abs(x-j%w)>1)continue
      const left=Math.abs(d)===1?w:1
      const inRow=(k:number,p:number)=>feature[k]&&Math.abs(k%w-p%w)<=1
      let a=0,b=0
      while(a<=limit&&inRow(i-(a+1)*left,i-a*left))a++
      while(b<=limit&&inRow(i+(b+1)*left,i+b*left))b++
      if(a>limit||b>limit||a>b||b>a+1)continue
      // 由端面向後追蹤同一截面，允許斜向或彎曲的河道。
      const vx=Math.abs(d)===1?d:0,vy=vx?0:d/w
      let cx=x,cy=y
      const count=Math.max(3,Math.min(9,3+a))
      for(let n=1;n<=count;n++){
        const u=vx?x-vx*n:cx,v=vx?cy:y-vy*n
        if(u<0||u>=w||v<0||v>=h)break
        const k=v*w+u
        if(!feature[k])break
        let lo=0,hi=0
        while(lo<=a+1&&inRow(k-(lo+1)*left,k-lo*left))lo++
        while(hi<=b+1&&inRow(k+(hi+1)*left,k+hi*left))hi++
        const shift=hi-lo>b-a?1:hi-lo<b-a?-1:0
        cx=u+(vx?0:shift);cy=v+(vx?shift:0)
      }
      if(Math.abs(cx-x)+Math.abs(cy-y)<2)continue
      if(candidates.length>=1200){limited();return candidates}
      candidates.push(normalize(i,x-cx,y-cy,a+b+1))
    }
  }
  return candidates
}

// 兩個斷面必須朝向對方且屬於不同的連通區。平行支流、髮夾彎和已匯流的河道不會再接一次。
export function findGaps(c:Region,draw:Draw) {
  const {feature,scope,w,h,z,wet,q,down,widths,fixed}=c
  const ends=tips(c)
  if(ends.length<2)return
  const {labels}=groups(feature,w,h)
  const pairs:{a:Port,b:Port,cost:number}[]=[]
  for(let k=0;k<ends.length;k++){
    const a=ends[k],i=a.i
    let best:Port|undefined,least=Infinity
    for(let t=k+1;t<ends.length;t++){
      const b=ends[t],j=b.i
      if(labels[i]===labels[j])continue
      const len=distance(i,j,w)
      const reach=scope[i]||scope[j]?Math.min(48,7+3*(a.width+b.width)):Math.min(320,w+h)
      if(len<1.5||len>Math.max(80,reach))continue
      const x=(j%w-i%w)/len,y=(Math.floor(j/w)-Math.floor(i/w))/len
      const fit=Math.min(x*a.dx+y*a.dy,-x*b.dx-y*b.dy)
      if(fit<(len<6 ? .62 : len<10 ? .78 : .89))continue
      if(len>reach){
        // 寬山體可能完整蓋掉一段窄河。只有兩端對齊、且沿線實際有山地時才加長搜尋。
        if(!c.waterway||fit<.92)continue
        let rock=0
        for(let k=1;k<8;k++){
          const p=Math.round(i%w+x*len*k/8)+Math.round(Math.floor(i/w)+y*len*k/8)*w
          if(mountainGrade(c.ink[p]))rock++
        }
        if(rock<4)continue
      }
      if(Math.max(a.width,b.width)>Math.min(a.width,b.width)*3+2)continue
      const cost=len*(2-fit)+Math.abs(a.width-b.width)
      if(cost<least){best=b;least=cost}
    }
    if(best)pairs.push({a,b:best,cost:least})
  }
  pairs.sort((a,b)=>a.cost-b.cost)
  const used=new Set<number>()
  for(let {a,b} of pairs){
    const i=a.i,j=b.i
    if(used.has(labels[i])&&used.has(labels[j])||fixed[i]||fixed[j])continue
    const mouth=(k:number)=>down[k]<0||wet[down[k]]===2
    if(z[i]<z[j]||z[i]===z[j]&&(mouth(i)&&!mouth(j)||q[i]>q[j]))[a,b]=[b,a]
    fixed[i]=fixed[j]=1
    used.add(labels[i]);used.add(labels[j])
    draw({a,b,path:[],widths})
  }
}

// 同一條寬河穿過邊界時只有一個進／出口。取截面最深處，並保留與區外相接的所有水格。
function port(c:Region,points:number[],dirs:number[]) {
  const {w,feature,scope,widths,waterway,q,z,wet,land,down}=c
  let cx=0,cy=0,dx=0,dy=0,mouth=false,flow=0
  for(const i of points){
    const x=i%w,y=Math.floor(i/w)
    cx+=x;cy+=y
    for(const d of dirs){
      const j=i+d
      if(j<0||j>=land.length||Math.abs(x-j%w)>1)continue
      if(!scope[j]&&feature[j]){
        dx+=x-j%w;dy+=y-Math.floor(j/w)
        if(waterway)flow+=Number(down[i]===j)-Number(down[j]===i)
      }
      if(waterway&&(!land[j]||wet[j]===2))mouth=true
    }
  }
  cx/=points.length;cy/=points.length
  let best=-Infinity,id=points[0]
  for(const i of points){
    const bias=waterway?Math.log1p(q[i])*.3+(feature[down[i]]?1:0):z[i]/1800
    const score=widths[i]*2+bias-Math.hypot(i%w-cx,Math.floor(i/w)-cy)
    if(score>best){best=score;id=i}
  }
  const width=Math.min(points.length,Math.max(1,Math.round(2*widths[id])))
  return {...normalize(id,dx,dy,width,mouth),flow}
}

// 從最低且有出口的截面反向走訪原河網。各入口第一次相遇的格子固定為匯流點，
// 再將每段分開處理，支流與主河段使用同一個銜接高程。山系採相同方式辨識支脈。
export function reaches(c:Region,draw:Draw){
  const {feature,scope,fixed,widths,w,h,waterway,land,wet,down,z,q}=c
  const n=w*h,dirs=[-1,1,-w,w]
  const labels=new Uint8Array(n),queue=new Int32Array(n),steps=new Int32Array(n),next=new Int8Array(n)
  // 0 非作用區，1 尚未處理，2 本區的一般格，3 截面，4 截面已辨識，5 已處理
  for(let i=0;i<n;i++)if(scope[i]&&feature[i])labels[i]=1
  function flood(start:number,init:boolean) {
    let cursor=0,size=1,last=start
    queue[0]=start;steps[start]=1;labels[start]=2
    while(cursor<size){
      const i=queue[cursor++],x=i%w
      let cut=waterway&&!!fixed[i]||!x||x===w-1||i<w||i>=n-w
      for(const d of dirs){
        const j=i+d
        if(j<0||j>=n||Math.abs(x-j%w)>1)continue
        if(!scope[j]&&feature[j]||waterway&&(!land[j]||wet[j]===2))cut=true
        if(init?labels[j]===1:(labels[j]>=2&&labels[j]<5&&!steps[j])){
          queue[size++]=j
          labels[j]=2;steps[j]=steps[i]+1
        }
      }
      if(cut&&init)labels[i]=3
      if(steps[i]>steps[last]||steps[i]===steps[last]&&widths[i]>widths[last])last=i
    }
    return {last,size}
  }
  function edge(i:number){
    const ids=[i]
    labels[i]=4
    for(let k=0;k<ids.length;k++){
      const a=ids[k]
      for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
        const j=a+v*w+u
        if(labels[j]===3&&Math.abs(j%w-a%w)<=1){
          labels[j]=4;ids.push(j)
        }
      }
    }
    for(const j of ids)fixed[j]=1
    return port(c,ids,dirs)
  }
  const level=(p:Port)=>{
    const i=p.i
    return (p.mouth?-80000:-24000*Math.sign(p.flow??0))+z[i]-Math.log1p(q[i])*7-(feature[down[i]]&&!scope[down[i]]?8:0)
  }
  const end=(i:number)=>normalize(i,0,0,Math.max(1,Math.round(widths[i]*2-1)))
  for(let first=0;first<n;first++)if(labels[first]===1){
    const {size,last}=flood(first,true)
    const cells=queue.subarray(0,size)
    // 已評估的斷口兩側保留原段，避免緊接著又移動它們的支撐河床。
    if(size<3||waterway&&cells.some(i=>fixed[i])){for(const i of cells)labels[i]=5;continue}
    const nodes:Port[]=[]
    for(const i of cells){
      if(labels[i]===3)nodes.push(edge(i))
      steps[i]=0
    }
    if(!nodes.length)nodes.push(end(last))
    nodes.sort((a,b)=>level(a)-level(b))
    const root=nodes[0].i,beg=flood(root,false).last
    if(nodes.length===1)nodes.push(end(beg))
    if(nodes.length>128){c.limited();for(const i of cells)labels[i]=5;continue}
    // 追蹤有一格寬的內部支流，避免主流改道之後留下孤立水格。
    if(waterway&&nodes.length>1)for(const i of cells){
      if(nodes.length>=128)break
      if(labels[i]!==2||fixed[i]||steps[i]<4)continue
      const d=dirs.filter(d=>feature[i+d]&&Math.abs((i+d)%w-i%w)<=1)
      if(d.length===1&&!nodes.some(p=>p.i===i))nodes.push(end(i))
    }
    const points=new Map(nodes.map(p=>[p.i,p]))
    for(const a of nodes.slice(1)){
      let i=a.i
      while(i!==root&&!next[i]){
        let best=-Infinity,dir=0
        for(let k=0;k<4;k++){
          const j=i+dirs[k]
          if(labels[j]<2||labels[j]>=5||steps[j]!==steps[i]-1||Math.abs(j%w-i%w)>1)continue
          const rank=widths[j]+(waterway?Math.log1p(q[j])*.22+(down[i]===j?1:0):z[j]/3500)
          if(rank>best){dir=k+1;best=rank}
        }
        if(!dir)break
        next[i]=dir;i+=dirs[dir-1]
      }
      if(!points.has(i))points.set(i,end(i))
    }
    for(const i of points.keys())fixed[i]=1
    for(const a of points.values()){
      if(!next[a.i])continue
      const path=[a.i]
      let i=a.i
      do {i+=dirs[next[i]-1];path.push(i)}while(!points.has(i)&&next[i])
      const b=points.get(i)
      if(!b)continue
      draw({a,b,path,widths})
    }
    for(const i of cells)labels[i]=5
  }
}
