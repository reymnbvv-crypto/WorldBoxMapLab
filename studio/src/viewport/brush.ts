import { clamp, type Camera, type Point } from './camera'
import { context } from './paint'
import type { Tiles } from '../editor/model'
import type { Precision } from '../editor/brushTypes'
import { getMask } from '../editor/area'

// 由畫布統一接管拖曳、縮放和指標取消，各工具只處理左下角起算的整格座標。
export interface Interaction {
  key: string
  start: (cell: Point, keys: {shift: boolean; alt: boolean}) => void
  move?: (cell: Point) => void
  end: (cell: Point) => void
  cancel: () => void
  draw?: (ctx: CanvasRenderingContext2D, camera: Camera, hover: Point | null) => void
  resize?: (delta: number) => void
  cursor?: string
}

export interface BrushInput {
  size: number
  shape: 'circle' | 'square' | 'diamond' | 'ellipse'
  precision?: Precision
  color: string
  tool: 'paint' | 'erase' | 'release' | 'sample'
  layerId?: string
  enabled: boolean
  penOnly: boolean
  onStroke: (indices: Uint32Array, stroke?: Stroke) => void
  paintPreview?: (ctx:CanvasRenderingContext2D,camera:Camera,stroke:Stroke) => void
  onSample: (index: number) => void
  onSize: (size: number) => void
  onBlocked: () => void
  onDrawing?: (drawing: boolean) => void
  interaction?: Interaction
  selection?: Tiles
  conflict?: (index: number) => boolean
  overlay?: (ctx: CanvasRenderingContext2D, camera: Camera) => void
}

type Span = { left: number; right: number }
type Row = Span & { y: number, weights?:Uint8Array }

// 畫筆與游標共用同一組整格範圍。偶數尺寸以游標格和右上鄰格中間為中心。
type Tip=Pick<BrushInput,'tool'|'shape'|'size'|'precision'>
type Restrictions=Pick<BrushInput,'selection'|'conflict'>
function footprint(brush:Tip,n=brush.size):Row[] {
  const p=brush.precision
  n=brush.tool==='sample'?1:clamp(Math.round(n),1,257)
  const a=(p?.angle??0)*Math.PI/180, cs=Math.cos(a),sn=Math.sin(a)
  const radius=n/2, center=n%2?0:.5
  const squash=brush.shape==='ellipse'?Math.max(1/n,(p?.aspect??55)/100):1
  const r=Math.ceil((brush.shape==='square'&&a?Math.SQRT2:1)*radius)
  const hard=Math.min(p?.edge==='rough'?.85:1,(p?.hardness??100)/100)
  const out:Row[]=[]
  for(let y=-r;y<=r;y++) {
    const weights=hard<1?new Uint8Array(2*r+1):undefined
    let left=Infinity,right=-Infinity
    for(let x=-r;x<=r;x++) {
      const dx=x-center,dy=y-center
      const u=Math.abs(dx*cs+dy*sn),v=Math.abs(dy*cs-dx*sn)/squash
      const d=brush.shape==='diamond'?u+v:brush.shape==='square'?Math.max(u,v):Math.sqrt(u*u+v*v)
      if((d>radius+1e-8 || (brush.shape==='square'&&d>=radius-1e-8)) && (x||y))continue
      left=Math.min(left,x);right=x+1
      if(weights)weights[x+r]=Math.max(1,Math.round(255*Math.min(1,(1-d/radius)/(1-hard))))
    }
    if(left<right)out.push({y,left,right,weights:weights?.subarray(left+r,right+r)})
  }
  return out
}

// 游標、按住時預覽與實際落筆共用筆尖。游標移動時重用最近的筆尖，同一筆內再依筆壓快取尺寸。
let lastTip:{brush:Tip,rows:Row[]}|undefined
function tipRows(b:Tip) {
  const prev=lastTip?.brush
  if(prev?.tool===b.tool&&prev.shape===b.shape&&prev.size===b.size&&prev.precision===b.precision)
    return lastTip!.rows
  const rows=footprint(b)
  lastTip={brush:b,rows}
  return rows
}

// 同一筆只留每列不重疊的 [left, right) 區間，放開時才展開為一次編輯。
function merge(row: Span[], left: number, right: number) {
  let start = 0
  while (start < row.length && row[start].right < left) start++
  if (start < row.length && row[start].left <= left && row[start].right >= right) return
  let end = start
  while (end < row.length && row[end].left <= right) {
    left = Math.min(left, row[end].left)
    right = Math.max(right, row[end++].right)
  }
  row.splice(start, end - start, { left, right })
}

export class Stroke<B extends Tip=BrushInput> {
  private readonly rows = new Map<number, Span[]>()
  private readonly sizes=new Map<number,Row[]>()
  private readonly weights?:Map<number,Uint8Array>
  private last:Point|null=null
  private power=1
  private distance=0
  origin?:Point
  end?:Point
  constructor(readonly brush:B,readonly width:number,readonly height:number) {
    this.sizes.set(brush.size,tipRows(brush))
    const p=brush.precision
    if(p&&(p.hardness<100||p.edge==='rough'||p.pressure==='strength'))this.weights=new Map()
  }

  weight(i:number) {
    return this.weights?(this.weights.get(Math.floor(i/this.width))?.[i%this.width]??0)/255:1
  }
  private stamp(x:number,y:number,power:number) {
    const input=this.brush.precision?.pressure
    const diameter=input==='size'?Math.max(1,Math.round(this.brush.size*power)):this.brush.size
    const strength=input==='strength'?power:1
    let tip=this.sizes.get(diameter)
    if(!tip) {
      tip=footprint(this.brush,diameter)
      this.sizes.set(diameter,tip)
    }
    for(const part of tip) {
      const j=y+part.y
      if(j<0||j>=this.height)continue
      const left=Math.max(0,x+part.left),right=Math.min(this.width,x+part.right)
      if(left>=right)continue
      let row=this.rows.get(j)
      if(!row){row=[];this.rows.set(j,row)}
      merge(row,left,right)
      if(!this.weights)continue
      let w=this.weights.get(j)
      if(!w){w=new Uint8Array(this.width);this.weights.set(j,w)}
      for(let k=left;k<right;k++){
        const value=Math.round((part.weights?.[k-x-part.left]??255)*strength)
        if(w[k]<value)w[k]=value
      }
    }
  }

  // 逐格補齊相鄰事件間的空隙。離開地圖後再進入時，不穿越整張圖連線。
  add(cell: Point | null,pressure=this.power) {
    const from=this.last, old=this.power
    this.last=cell
    this.power=pressure
    if(!cell)return
    this.origin??=cell
    this.end=cell
    if(!from) {this.distance=0;this.stamp(cell.x,cell.y,pressure);return}
    const dx=cell.x-from.x,dy=cell.y-from.y
    const steps=Math.max(Math.abs(dx),Math.abs(dy)), spacing=this.brush.precision?.spacing??1
    if(!steps) {
      if(pressure>old&&this.brush.precision?.pressure!=='off')this.stamp(cell.x,cell.y,pressure)
      return
    }
    const stride=Math.hypot(dx,dy)/steps
    for(let i=1;i<=steps;i++){
      if(spacing>1) {
        this.distance+=stride
        if(this.distance<spacing)continue
        this.distance-=spacing
      }
      this.stamp(from.x+Math.round(i*dx/steps),from.y+Math.round(i*dy/steps),old+(pressure-old)*i/steps)
    }
  }

  // 一次快速移出畫布也要畫到邊界。離開後清掉上一點，不沿邊拖出多餘的筆跡。
  extend(camera: Camera, point: Point, pressure=this.power) {
    const cell = camera.cellAt(point)
    if (!cell && this.last && camera.scale) {
      const { x, y } = this.last
      const dx = (point.x - camera.left) / camera.scale - x - .5
      const dy = this.height - (point.y - camera.top) / camera.scale - y - .5
      const tx = dx ? ((dx > 0 ? this.width : 0) - x - .5) / dx : Infinity
      const ty = dy ? ((dy > 0 ? this.height : 0) - y - .5) / dy : Infinity
      const t = Math.min(tx, ty)
      this.add({
        x: clamp(Math.round(x + dx * t), 0, this.width - 1),
        y: clamp(Math.round(y + dy * t), 0, this.height - 1),
      },pressure)
    }
    this.add(cell,pressure)
    return cell
  }

  indices() {
    let length = 0
    for (const row of this.rows.values()) for (const span of row) length += span.right - span.left
    const indices = new Uint32Array(length)
    let i = 0
    for (const y of [...this.rows.keys()].sort((a,b) => a - b)) {
      for (const {left, right} of this.rows.get(y)!) {
        for (let x = left; x < right; x++) indices[i++] = y * this.width + x
      }
    }
    return indices
  }

  draw(ctx: CanvasRenderingContext2D, camera: Camera, rules?:Restrictions) {
    const { left, top, scale } = camera
    const bounded=rules && (rules.selection || rules.conflict)
    const first=Math.max(0,Math.floor(-left/scale)),last=Math.ceil((camera.viewportWidth-left)/scale)
    ctx.beginPath()
    for (const [y, row] of this.rows) {
      const py = top + (this.height - 1 - y) * scale
      if (py+scale<0 || py>=camera.viewportHeight) continue
      for (const span of row) {
        if (!bounded) {
          ctx.rect(left + span.left * scale, py, (span.right - span.left) * scale, scale)
          continue
        }
        // 預覽只顯示可落筆的地格，避免未放開時把選區外或已保護的內容蓋住。
        const end=Math.min(span.right,last)
        let start=Math.max(span.left,first)
        for(let x=start;x<end;x++) {
          const i=y*this.width+x
          if((!rules.selection||getMask(rules.selection,i,this.width))&&!rules.conflict?.(i)) continue
          if(x>start)ctx.rect(left+start*scale,py,(x-start)*scale,scale)
          start=x+1
        }
        if(end>start)ctx.rect(left+start*scale,py,(end-start)*scale,scale)
      }
    }
    ctx.globalAlpha = this.brush.tool === 'paint' ? 1 : .65
    ctx.fill()
    ctx.globalAlpha = 1
  }
}

// 獨立預覽畫布只負責尚未提交的這一筆及筆尖，避免滑動游標污染地格或匯出預覽。
export function drawBrush(canvas: HTMLCanvasElement, camera: Camera, brush: BrushInput, stroke: Stroke | null, hover: Point | null) {
  const { viewportWidth, viewportHeight, scale } = camera
  if (!scale) return
  const ctx = context(canvas, viewportWidth, viewportHeight)
  ctx.save()
  brush.overlay?.(ctx, camera)
  ctx.restore()
  if (brush.interaction) {
    ctx.save()
    brush.interaction.draw?.(ctx, camera, hover)
    ctx.restore()
    return
  }
  ctx.fillStyle = brush.tool === 'erase' ? '#ff8c82' : brush.tool === 'release' ? '#67efd4' : brush.color
  if (stroke&&brush.paintPreview) brush.paintPreview(ctx,camera,stroke)
  else stroke?.draw(ctx,camera,brush)
  if (hover) drawTip(ctx,camera,brush,hover)
}

export function drawTip(ctx:CanvasRenderingContext2D,camera:Camera,
  brush:Tip&Pick<BrushInput,'enabled'|'selection'|'conflict'>,hover:Point) {
  const { width, height, scale }=camera
  const tip = tipRows(brush)
  const sample = brush.tool === 'sample'
  ctx.beginPath()
  for (const side of ['left', 'right'] as const) {
    for (const row of side==='right'?[...tip].reverse():tip) {
      if (hover.y + row.y < 0 || hover.y + row.y >= height) continue
      const x = camera.left + clamp(hover.x + row[side], 0, width) * scale
      const y = camera.top + (height - 1 - hover.y - row.y) * scale
      ctx.lineTo(x, side === 'left' ? y + scale : y)
      ctx.lineTo(x, side === 'left' ? y : y + scale)
    }
  }
  ctx.closePath()
  if (!sample && brush.enabled) {
    ctx.globalAlpha = .22
    ctx.fill()
    ctx.globalAlpha = 1
    if (brush.conflict || brush.selection) {
      for (const row of tip) {
        const y=hover.y+row.y
        if (y<0 || y>=height) continue
        for (let x=Math.max(0,hover.x+row.left);x<Math.min(width,hover.x+row.right);x++) {
          const outside=brush.selection && !getMask(brush.selection,y*width+x,width)
          if (!outside && !brush.conflict?.(y*width+x)) continue
          ctx.fillStyle=outside?'#141a2555':'#ff3236ce'
          ctx.fillRect(camera.left+x*scale,camera.top+(height-1-y)*scale,scale,scale)
        }
      }
    }
  }
  ctx.lineWidth = 3
  ctx.strokeStyle = '#0e1a28c0'
  ctx.stroke()
  ctx.lineWidth = 1.25
  ctx.strokeStyle = brush.enabled || sample ? '#ffffff' : '#ff8983'
  ctx.stroke()
}
