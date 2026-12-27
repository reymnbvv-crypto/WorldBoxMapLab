/** 畫布座標使用 CSS 像素。視野中心由左上角起算，地格索引由左下角起算。 */
export interface Point { x: number; y: number }

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(n, max))
}

export class Camera {
  readonly width: number
  readonly height: number
  viewportWidth = 0
  viewportHeight = 0
  cx: number
  cy: number
  zoom = 1

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.cx = width / 2
    this.cy = height / 2
  }

  get scale() {
    return this.zoom * Math.min(this.viewportWidth / this.width, this.viewportHeight / this.height)
  }

  get left() { return this.viewportWidth / 2 - this.cx * this.scale }
  get top() { return this.viewportHeight / 2 - this.cy * this.scale }

  fit() {
    this.zoom = 1
    this.cx = this.width / 2
    this.cy = this.height / 2
  }

  // 限制的是視野中心，因此不論縮放倍率，四個角落都能移到正中央。
  center(x: number, y: number) {
    this.cx = clamp(x, .5, this.width - .5)
    this.cy = clamp(y, .5, this.height - .5)
  }

  pan(dx: number, dy: number) {
    if (this.scale) this.center(this.cx - dx / this.scale, this.cy - dy / this.scale)
  }

  magnify(factor: number, anchor?: Point) {
    const prev = this.scale
    // 向南北擴充的狹長世界也要能放大到看清 1×1 地格。
    this.zoom = clamp(this.zoom * factor, .5, Math.max(32, this.width / 8, this.height / 8))
    if (!anchor || !prev) return
    // 保持游標下的地格位置。按鈕及鍵盤沒有傳入 anchor，保留原視野中心。
    const shift = 1 / prev - 1 / this.scale
    this.center(this.cx + (anchor.x - this.viewportWidth / 2) * shift,
      this.cy + (anchor.y - this.viewportHeight / 2) * shift)
  }

  cellAt(point: Point) {
    if (!this.scale) return null
    const x = Math.floor((point.x - this.left) / this.scale)
    const y = this.height - 1 - Math.floor((point.y - this.top) / this.scale)
    return x < 0 || y < 0 || x >= this.width || y >= this.height ? null : { x, y }
  }

  position(cell: Point): Point {
    return {
      x: this.left + (cell.x + .5) * this.scale,
      y: this.top + (this.height - cell.y - .5) * this.scale,
    }
  }
}
