import { clamp, type Camera, type Point } from './camera'
import { context } from './paint'
import type { Tiles } from '../editor/model'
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
  shape: 'circle' | 'square' | 'diamond'
  color: string
  tool: 'paint' | 'erase' | 'release' | 'sample'
  layerId?: string
  enabled: boolean
  penOnly: boolean
  onStroke: (indices: Uint32Array) => void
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
type Row = Span & { y: number }

// 畫筆與游標共用同一組整格範圍。偶數尺寸以游標格和右上鄰格中間為中心。
type Tip=Pick<BrushInput,'tool'|'shape'|'size'>
type Restrictions=Pick<BrushInput,'selection'|'conflict'>
function footprint(brush: Tip): Row[] {
  const n = brush.tool === 'sample' ? 1 : clamp(Math.round(brush.size), 1, 129)
  const middle = (n - 1) / 2, origin = Math.floor(middle)
  return Array.from({ length: n }, (_, row) => {
    const dy = Math.abs(row - middle)
    const reach = brush.shape === 'circle' ? Math.sqrt(n * n / 4 - dy * dy)
      : brush.shape === 'diamond' ? n / 2 - dy : n / 2
    const inset = Math.max(0, Math.ceil(middle - reach))
    return { y: row - origin, left: inset - origin, right: n - inset - origin }
  })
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
  private readonly tip: Row[]
  private last: Point | null = null
  constructor(readonly brush: B, readonly width: number, readonly height: number) {
    this.tip = footprint(brush)
  }

  private stamp(x: number, y: number) {
    for (const { y: dy, left, right } of this.tip) {
      const j = y + dy
      if (j < 0 || j >= this.height) continue
      let row = this.rows.get(j)
      if (!row) { row = []; this.rows.set(j, row) }
      merge(row, Math.max(0, x + left), Math.min(this.width, x + right))
    }
  }

  // 逐格補齊相鄰事件間的空隙。離開地圖後再進入時，不穿越整張圖連線。
  add(cell: Point | null) {
    const from = this.last
    this.last = cell
    if (!cell) return
    if (!from) { this.stamp(cell.x, cell.y); return }
    const dx = cell.x - from.x, dy = cell.y - from.y
    const steps = Math.max(Math.abs(dx), Math.abs(dy))
    for (let i = 1; i <= steps; i++) {
      this.stamp(from.x + Math.round(i * dx / steps), from.y + Math.round(i * dy / steps))
    }
  }

  // 一次快速移出畫布也要畫到邊界。離開後清掉上一點，不沿邊拖出多餘的筆跡。
  extend(camera: Camera, point: Point) {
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
      })
    }
    this.add(cell)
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
  stroke?.draw(ctx, camera, brush)
  if (hover) drawTip(ctx,camera,brush,hover)
}

export function drawTip(ctx:CanvasRenderingContext2D,camera:Camera,
  brush:Tip&Pick<BrushInput,'enabled'|'selection'|'conflict'>,hover:Point) {
  const { width, height, scale }=camera
  const tip = footprint(brush)
  const sample = brush.tool === 'sample'
  ctx.beginPath()
  for (const side of ['left', 'right'] as const) {
    if (side === 'right') tip.reverse()
    for (const row of tip) {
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
