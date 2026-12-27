import { clamp, type Camera, type Point } from './camera'

export type Overlay = (ctx: CanvasRenderingContext2D, left: number, top: number, scale: number) => void

export function context(canvas: HTMLCanvasElement, width: number, height: number) {
  const w = Math.round(width * window.devicePixelRatio)
  const h = Math.round(height * window.devicePixelRatio)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.imageSmoothingEnabled = false
  return ctx
}

// 沿用 G59 的自適應網格，避免縮小後網格線遮蔽地格。
export function gridStep(scale: number) {
  return scale >= 7 ? 1 : scale >= 1 ? 8 : 64
}

function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera) {
  const { scale, left, top, width, height, viewportWidth, viewportHeight } = camera
  const step = gridStep(scale) * scale
  const right = Math.min(viewportWidth, left + width * scale)
  const bottom = Math.min(viewportHeight, top + height * scale)
  ctx.beginPath()
  for (let x = left + Math.max(0, Math.ceil(-left / step)) * step; x < right; x += step) {
    ctx.moveTo(x, Math.max(0, top))
    ctx.lineTo(x, bottom)
  }
  for (let y = top + Math.max(0, Math.ceil(-top / step)) * step; y < bottom; y += step) {
    ctx.moveTo(Math.max(0, left), y)
    ctx.lineTo(right, y)
  }
  ctx.strokeStyle = step >= 5 ? '#effbff58' : '#0b162942'
  ctx.lineWidth = Math.min(1, step / 4)
  ctx.stroke()
}

interface Scene {
  source: HTMLCanvasElement
  before?: HTMLCanvasElement
  boundary: number
  overlay?: Overlay
  grid: boolean
  pin: Point | null
}

export function paint(canvas: HTMLCanvasElement, camera: Camera, scene: Scene) {
  const { viewportWidth: w, viewportHeight: h, left, top, width, height, scale } = camera
  if (!scale) return
  const { source, before, boundary, overlay, grid, pin } = scene
  const ctx = context(canvas, w, h)
  const W = width * scale, H = height * scale
  if (before && boundary > 0) ctx.drawImage(before, left, top, W, H)
  if (!before || boundary < width) {
    ctx.save()
    if (before && boundary > 0) {
      ctx.beginPath()
      ctx.rect(left + boundary * scale, top, (width - boundary) * scale, H)
      ctx.clip()
    }
    ctx.drawImage(source, left, top, W, H)
    overlay?.(ctx, left, top, scale)
    ctx.restore()
  }
  if (grid) drawGrid(ctx, camera)
  if (pin) {
    const { x, y } = camera.position(pin)
    const size = Math.max(scale, 7)
    ctx.beginPath()
    ctx.rect(x - size / 2, y - size / 2, size, size)
    ctx.lineWidth = 4
    ctx.strokeStyle = '#142437'
    ctx.stroke()
    ctx.lineWidth = 1.7
    ctx.strokeStyle = 'white'
    ctx.stroke()
  }
}

export function thumbnail(canvas: HTMLCanvasElement, camera: Camera, source: HTMLCanvasElement) {
  const { width, height } = canvas.getBoundingClientRect()
  if (!width || !height) return
  const ctx = context(canvas, width, height)
  ctx.drawImage(source, 0, 0, width, height)
  const sx = width / (camera.scale * camera.width)
  const sy = height / (camera.scale * camera.height)
  const x = clamp(-camera.left * sx, 0, width)
  const y = clamp(-camera.top * sy, 0, height)
  const w = Math.min(width, (camera.viewportWidth - camera.left) * sx) - x
  const h = Math.min(height, (camera.viewportHeight - camera.top) * sy) - y
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.rect(0, 0, width, height)
  ctx.fillStyle = '#0d172366'
  ctx.fill('evenodd')
}
