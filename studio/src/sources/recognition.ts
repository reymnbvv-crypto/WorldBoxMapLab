/** 圖片工作只持有本機的解碼結果。設定檔只保存取樣參數、來源尺寸與校驗值。 */
export interface Decoded {
  blob: Blob
  bitmap: ImageBitmap
  pixels: ImageData
  source: { w: number; h: number; size: number; crc: number }
}

export interface Grid {
  w: number
  h: number
  land: Uint8Array
  confidence: Uint8Array
  added: number
  removed: number
  filled: number
  repaired: number
  cleaned: number
}

export interface Sampling {
  width: number
  height: number
  fit: 'fit' | 'crop' | 'stretch'
  pad: 'sea' | 'extend'
  zoom: number
  mode: 'color' | 'alpha' | 'line'
  target: 'dark' | 'light' | 'sea' | 'land'
  color: string
  threshold: number
  tolerance: number
  denoise: number
  gap: number
  holes: 'keep' | 'small' | 'all'
  area: number
  islands: 'faithful' | 'preserve' | 'simplify'
}

interface Frame { x: number; y: number; width: number; height: number; pad: string }
export interface Processor {
  run: (params: Scan, receive: (result: {grid: Grid} | {error: string}) => void) => void
  close: () => void
}
export interface ImageApi {
  decode: (file: File) => Promise<Decoded>
  suggest: (pixels: ImageData) => {mode: 'color' | 'alpha'; target: 'dark' | 'sea'; color?: number[]}
  frame: (pixels: ImageData, w: number, h: number, fit: string, pad: string, zoom: number, x: number, y: number) => Frame
  drawSource: (ctx: CanvasRenderingContext2D, source: Decoded, frame: Frame) => void
  engine: (pixels: ImageData) => Processor
}

export function hex(rgb: ArrayLike<number>) {
  return '#' + Array.from(rgb, v => v.toString(16).padStart(2, '0')).join('')
}

export function initialSampling(api: ImageApi, {pixels}: Decoded, width: number, height: number): Sampling {
  const hint = api.suggest(pixels)
  return {
    width, height, fit: 'fit', pad: 'sea', zoom: 100,
    mode: hint.mode, target: hint.target, color: hint.color ? hex(hint.color) : '#287bbe',
    threshold: 128, tolerance: 45, denoise: 0, gap: 0, holes: 'keep', area: 4, islands: 'faithful',
  }
}

export function scanParams(api: ImageApi, source: Decoded, s: Sampling) {
  const {pixels} = source
  const w = s.width * 64, h = s.height * 64
  const frame = api.frame(pixels, w, h, s.fit, s.pad, s.zoom / 100, 0, 0)
  const {mode, target, threshold, tolerance, denoise, gap} = s
  // 和 v0.16.0 一致，依取景比例將格數換回原圖像素，以免縮小後錯填湖泊。
  const ratio = pixels.width * pixels.height / (frame.width * frame.height)
  const cap = s.holes === 'small' ? Math.floor(s.area * ratio) : 1
  const color = [1, 3, 5].map(i => parseInt(s.color.slice(i, i + 2), 16))
  const options = {mode, target, color, threshold, tolerance, denoise, gap, holes: cap ? s.holes : 'keep', holeArea: cap || 1}
  return {w, h, frame, policy: s.islands, options}
}
export type Scan = ReturnType<typeof scanParams>

export function seedFor(land: Uint8Array) {
  let id = 0
  for (const bit of land) id = (Math.imul(id, 31) + bit) >>> 0
  return '圖片世界 ' + id.toString(36).toUpperCase()
}

function context(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('瀏覽器無法建立預覽畫布，請縮小圖片後再試。')
  return ctx
}

export function previewSource(api: ImageApi, source: Decoded, {w, h, frame}: Scan) {
  const ctx = context(w, h)
  api.drawSource(ctx, source, frame)
  return ctx.canvas
}

// 格網原點在左下，畫布原點在左上。海陸與可信度配色沿用 image-ui.js 的 paintMask。
export function previewMask({w, h, land, confidence}: Grid, quality: boolean) {
  const ctx = context(w, h)
  const pixels = ctx.createImageData(w, h)
  const ink = pixels.data
  let j = 0
  for (let y = h - 1; y >= 0; y--) {
    for (let i = y * w; i < (y + 1) * w; i++) {
      if (quality) {
        const t = confidence[i] / 100
        ink[j++] = 255 - 218 * t
        ink[j++] = 165 + 19 * t
        ink[j++] = 82 + 79 * t
      } else {
        ink[j++] = land[i] ? 114 : 29
        ink[j++] = land[i] ? 222 : 82
        ink[j++] = land[i] ? 169 : 137
      }
      ink[j++] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return ctx.canvas
}
