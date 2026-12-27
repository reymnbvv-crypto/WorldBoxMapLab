import type { Camera, Point } from '../viewport/camera'
import { getMask, type Cell } from './area'
import { inkInfo } from './catalog'
import type { TerrainPath, Topology } from './path'
import type { PathResult } from './pathRaster'

// 僅配置修改過的區塊。拖動或平移時，控制點與地形分開重繪。
export function pathPreview(result:PathResult,width:number){
  const {layer,locked,removed,covered,below}=result
  const keys=new Set([...Object.keys(layer.tiles),...Object.keys(locked),...Object.keys(removed)])
  const colors=inkInfo.map(c=>parseInt(c.color.slice(1),16))
  const color=(c:Cell)=>c.ice&&(c.ink===8||c.ink===9)?0xfcfdfd:colors[c.ink]
  const pages=[...keys].map(k=>{
    const cols=width/64,x=(+k%cols)*64,y=Math.floor(+k/cols)*64
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=64
    const ctx=canvas.getContext('2d')!,im=ctx.createImageData(64,64)
    for(let j=0;j<4096;j++){
      const i=(y+(j>>6))*width+x+(j&63)
      const ink=layer.tiles[+k]?.[j],blocked=locked[+k]?.[j]
      if(!ink&&!blocked&&!getMask(removed,i,width))continue
      if(covered(i)&&!blocked)continue
      const rgb=blocked?0xff5656:ink?colors[ink]:color(below(i))
      const offset=(4096-64-(j&~63)+(j&63))*4
      im.data[offset]=rgb>>16
      im.data[offset+1]=(rgb>>8)&255
      im.data[offset+2]=rgb&255
      im.data[offset+3]=255
    }
    ctx.putImageData(im,0,0)
    return {canvas,x,y}
  })
  return (ctx:CanvasRenderingContext2D,c:Camera)=>{
    ctx.imageSmoothingEnabled=false
    for(const p of pages){
      const x=c.left+p.x*c.scale,y=c.top+(c.height-64-p.y)*c.scale,w=64*c.scale
      if(x+w>=0&&y+w>=0&&x<c.viewportWidth&&y<c.viewportHeight)ctx.drawImage(p.canvas,x,y,w,w)
    }
  }
}

export function drawPath(ctx:CanvasRenderingContext2D,c:Camera,path:TerrainPath,graph:Topology,
                         selected:number,hover:Point|null){
  const points=path.nodes.map(n=>c.position(n))
  const river=path.kind==='river',color=river?'#b5ecff':'#ffe4a5',dark='#101923'
  function stroke(width:number,ink:string){
    ctx.lineWidth=width;ctx.strokeStyle=ink;ctx.stroke()
  }
  ctx.lineJoin='round';ctx.lineCap='round'
  ctx.beginPath()
  for(const seg of graph.segments) {
    const a=c.position(seg.a),b=c.position(seg.b)
    ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)
  }
  stroke(3,dark)
  ctx.setLineDash([4,4]);stroke(1.3,color);ctx.setLineDash([])
  if(river) {
    ctx.beginPath()
    for(const seg of graph.segments) {
      if(seg.start>.5||seg.end<=.5)continue
      const dx=seg.b.x-seg.a.x,dy=seg.a.y-seg.b.y,len=Math.hypot(dx,dy)
      if(!len||len*c.scale/(seg.end-seg.start)<24)continue
      const a=c.position(seg.a)
      const t=c.scale*(.5-seg.start)/(seg.end-seg.start)
      const x=a.x+t*dx,y=a.y+t*dy
      const u=dx/len*(seg.downstream?1:-1),v=dy/len*(seg.downstream?1:-1)
      ctx.moveTo(x-4*u+4*v,y-4*v-4*u);ctx.lineTo(x+3*u,y+3*v);ctx.lineTo(x-4*u-4*v,y-4*v+4*u)
    }
    stroke(4,dark);stroke(2,color)
  }
  for(let i=0;i<points.length;i++) {
    const {x,y}=points[i],active=selected===i
    ctx.beginPath()
    ctx.arc(x,y,active?5.5:4,0,2*Math.PI)
    ctx.fillStyle=active?'#6df5ce':path.nodes[i].pass?'#ffbb70':color
    ctx.fill()
    stroke(1.8,dark)
    if(active){ctx.beginPath();ctx.arc(x,y,8.5,0,2*Math.PI);stroke(1.4,'white')}
    const tag=river?(graph.source===i?'源':graph.outlet===i?'口':''):path.nodes[i].pass?'口':''
    if(active||tag) {
      const label=tag||String(i+1)
      ctx.font='bold 12px system-ui'
      ctx.lineWidth=3;ctx.strokeStyle=dark;ctx.strokeText(label,x+9,y-8)
      ctx.fillStyle='white';ctx.fillText(label,x+9,y-8)
    }
  }
  if(hover){
    const {x,y}=c.position(hover)
    ctx.beginPath();ctx.arc(x,y,3,0,2*Math.PI);stroke(2.5,dark);stroke(1.2,'white')
  }
}
