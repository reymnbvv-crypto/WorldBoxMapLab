import { noise } from '../editor/nature/landUtil'
import { mountainGrade } from '../editor/catalog'
import { distance } from '../editor/nature/trail'
import type { SeamInput } from './seams'
import type { Trace } from './seamsGraph'

// 同一分析區共用工作陣列，只重設實際走過的格子。
export function connector(c:SeamInput,scope:Uint8Array,water:boolean,key:number,budget:{left:number}){
  const {w,h,z,wet,ink,land}=c,n=w*h
  const directions=[0,-1,1,-w,w],strength=c.strength/100
  const carve=water&&c.water==='carve'&&c.priority==='river'
  let visited:Int8Array,cost:Float32Array
  const touched:number[]=[]
  return ({a,b,path}:Trace,side=0)=>{
    visited??=new Int8Array(n)
    cost??=new Float32Array(n)
    for(const i of touched)visited[i]=0
    touched.length=0
    const start=a.i,end=b.i,length=distance(start,end,w)
    if(!length)return
    const x0=start%w,y0=Math.floor(start/w),x1=end%w,y1=Math.floor(end/w)
    const ex=(x1-x0)/length,ey=(y1-y0)/length
    const width=(a.width+b.width)/2
    const span=Math.max(3,Math.min(26,length*.16))
    const offset=side?side*Math.min(length*.28,Math.max(4,width*.8+Math.sqrt(length))):0
    const limit=Math.min(220000,Math.round(4096+(length+path.length+width)*Math.max(14,length)*1.4))
    const heap:number[]=[],scores:number[]=[]
    function push(i:number,s:number){
      let k=heap.length
      while(k){
        const parent=(k-1)>>1
        if(scores[parent]<=s)break
        heap[k]=heap[parent];scores[k]=scores[parent];k=parent
      }
      heap[k]=i;scores[k]=s
    }
    function pop(){
      const first=heap[0],i=heap.pop()!,s=scores.pop()!,m=heap.length
      if(m){
        let k=0
        while(2*k+1<m) {
          let child=2*k+1
          if(child+1<m&&scores[child+1]<scores[child])child++
          if(scores[child]>=s)break
          heap[k]=heap[child];scores[k]=scores[child];k=child
        }
        heap[k]=i;scores[k]=s
      }
      return first
    }
    cost[start]=0;visited[start]=5;touched.push(start);push(start,0)
    while(heap.length){
      const i=pop()
      if(visited[i]<0)continue
      if(i===end){
        const line=[end]
        for(let j=end;j!==start;) {
          j-=directions[Math.abs(visited[j])]
          line.push(j)
        }
        return line.reverse()
      }
      if(--budget.left<0||touched.length>limit)return
      visited[i]*=-1
      for(let d=1;d<=4;d++){
        const j=i+directions[d]
        if(j<0||j>=n||d===1&&i%w===0||d===2&&i%w===w-1||visited[j]<0)continue
        if(j!==end&&(!scope[j]||!land[j]||wet[j]===2))continue
        const ridge=mountainGrade(ink[j])
        if(water?ridge&&!carve:wet[j])continue
        const x=j%w,y=Math.floor(j/w),u=(x-x0)*ex+(y-y0)*ey,v=(y-y0)*ex-(x-x0)*ey
        const t=Math.max(0,Math.min(1,u/length)),level=Math.round(z[start]+(z[end]-z[start])*t)
        // 鎖定的舊河床或舊山脊可以通過，不能用新地形蓋住其餘鎖定格。
        if(j!==end&&(water?!wet[j]:!ridge)){
          const target=water?{ink:3,z:level,wet:1,ice:false,plant:false}:
            {ink:8,z:Math.max(7200,level),wet:0,ice:false,plant:false}
          if(!c.allows(j,target))continue
        }
        // 界面切線在兩側提供方向引導，到中段才展開分支或蛇行。
        const shore=Math.min(.5,5/length),tail=t>0.5?b:a
        const near=Math.min(t,1-t),scale=Math.sin(Math.PI*t)
        const tangent=(tail.dy*ex-tail.dx*ey)*near*length*Math.max(0,1-near/shore)
        const wave=noise(key,start*.2+u/span,end*.1)
        const center=tangent+scale*(offset+span*strength*wave*(water?1.3:.76))
        const drift=Math.abs(v-center)*(side ? .48 : water&&carve ? .17 : .064)
        const bend=d!==-visited[i] ? .16 : 0
        const rock=water?(Math.max(0,z[j]-z[i])/(carve?4800:400)+Math.max(0,z[j]-level)/(carve?6800:1200)):
          Math.max(0,9600-z[j])/(side?14000:6500)
        const follow=water&&wet[j]?(carve ? .09 : .28):0
        const next=cost[i]+1+drift+bend+rock-follow
        if(visited[j]&&cost[j]<=next)continue
        if(!visited[j])touched.push(j)
        cost[j]=next;visited[j]=d
        push(j,next+.70*(Math.abs(x-x1)+Math.abs(y-y1)))
      }
    }
  }
}
