import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, PointerEvent as ReactPointerEvent } from 'react'
import { ChevronDown, ChevronsLeftRight, Grid3X3, Layers, Map as MapIcon, Minus, Plus, Scan } from 'lucide-react'
import { Camera, clamp, type Point } from './camera'
import { gridStep, paint, thumbnail, type Overlay } from './paint'
import { useBrush } from './useBrush'
import { SelectionOutline } from './SelectionOutline'
import type { BrushInput } from './brush'
import css from './Viewport.module.css'

export type { BrushInput } from './brush'
export type SavedView = { cx: number; cy: number; zoom: number; grid: boolean }

export interface ViewportProps {
  topTools?: ReactNode
  idPrefix?: string
  source: HTMLCanvasElement
  before?: HTMLCanvasElement
  comparisonLabels?: [string, string]
  layer: string
  layers: { id: string; label: string }[]
  onLayer: (id: string) => void
  legend?: string
  overlay?: Overlay
  describe: (x: number, y: number) => string
  beforeDescribe?: (x: number, y: number) => string
  onInspect: (x: number | null, y: number | null, detail: string) => void
  pan: boolean
  resetKey: number
  focusCell?: Point & { frame?: Point & { width: number, height: number } }
  onPlace?: (x: number, y: number) => void | boolean
  brush?: BrushInput
  savedView?: SavedView
  onView?: (view: SavedView) => void
}

function local(e: MouseEvent | ReactPointerEvent, element: Element): Point {
  const box = element.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top }
}

const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1],
}
type Drag = Point & { id: number; moved: boolean; canSelect: boolean }
type CompareMode = 'before' | 'split' | 'after'

export function Viewport(props: ViewportProps) {
  // 同尺寸切換圖層保留視野。換世界由上層明確指定重設。
  return <MapView key={props.resetKey + '/' + props.source.width + '/' + props.source.height} {...props} />
}

function MapView(props: ViewportProps) {
  const { source, before, overlay, describe, beforeDescribe, pan, onPlace, onInspect, focusCell, brush } = props
  const id = (name: string) => (props.idPrefix ?? '') + name
  const map = useRef<HTMLCanvasElement>(null)
  const mini = useRef<HTMLCanvasElement>(null)
  const drag = useRef<Drag | null>(null)
  const [camera, setCamera] = useState(() => {
    const c = new Camera(source.width, source.height)
    const view = props.savedView
    if (view && [view.cx, view.cy, view.zoom].every(Number.isFinite)) {
      c.center(view.cx, view.cy)
      c.magnify(view.zoom)
    }
    return c
  })
  const [cursor, setCursor] = useState<Point | null>(null)
  const [pin, setPin] = useState<Point | null>(null)
  const [grid, setGrid] = useState(props.savedView?.grid ?? false)
  const [overview, setOverview] = useState(true)
  const [comparison, setComparison] = useState<CompareMode>('split')
  const [divider, setDivider] = useState(.5)
  const [dragging, setDragging] = useState(false)
  const [space, setSpace] = useState(false)

  const move = useCallback((change: (c: Camera) => void) => {
    setCamera(previous => {
      const next = Object.assign(new Camera(previous.width, previous.height), previous)
      change(next)
      return next
    })
  }, [])
  const edit = useBrush(brush, camera, pan || space, cursor, setCursor, setDragging, move)
  const onView = useRef(props.onView)
  const activeBrush = useRef(brush)
  useLayoutEffect(() => { onView.current = props.onView; activeBrush.current = brush }, [props.onView, brush])
  const {cx, cy, zoom: magnification} = camera
  useLayoutEffect(() => {
    onView.current?.({cx, cy, zoom: magnification, grid})
  }, [cx, cy, magnification, grid, !!props.onView])
  useLayoutEffect(() => {
    if (brush) setPin(null)
    drag.current = null
    setDragging(false)
  }, [!!brush])
  function zoom(factor: number) {
    move(c => c.magnify(factor))
    setCursor(null)
  }
  function fit() {
    move(c => c.fit())
    setCursor(null)
    setPin(null)
  }
  const { width, height, scale, viewportWidth: sw, viewportHeight: sh } = camera
  useLayoutEffect(() => {
    if (before) { setComparison('split'); setDivider(.5) }
  }, [!!before])
  const mode = before ? comparison : 'after'
  const [leftLabel, rightLabel] = props.comparisonLabels ?? ['原始圖', '調整圖']
  // 畫面與讀值共用同一條整格分界線，即使左右圖層的地格名稱不同也不會錯一格。
  const split = scale ? Math.round((divider * sw - camera.left) / scale) : 0
  const boundary = mode === 'before' ? width : mode === 'after' ? 0 : clamp(split, 0, width)
  const dividerX = camera.left + split * scale
  const hover = cursor && camera.cellAt(cursor)
  const cell = pin ?? hover
  const x = cell?.x ?? null, y = cell?.y ?? null
  const detail = x == null || y == null ? '' : (x < boundary && beforeDescribe ? beforeDescribe : describe)(x, y)
  const label = props.layers.find(item => item.id === props.layer)?.label
  const showMini = overview && scale > 0 &&
    (camera.left < -.01 || camera.top < -.01 || camera.left + width * scale > sw + .01 || camera.top + height * scale > sh + .01)

  // 游標回報只在地格或內容改變時送出，避免上層狀態更新造成回呼循環。
  const inspect = useRef(onInspect)
  useLayoutEffect(() => { inspect.current = onInspect }, [onInspect])
  useLayoutEffect(() => { inspect.current(x, y, detail) }, [x, y, detail])

  useLayoutEffect(() => {
    const canvas = map.current!
    const resize = () => {
      const { width: w, height: h } = canvas.getBoundingClientRect()
      if (!w || !h) return
      move(c => { c.viewportWidth = w; c.viewportHeight = h })
      setCursor(null)
    }
    function wheel(e: WheelEvent) {
      if (!e.deltaY) return
      e.preventDefault()
      const point = local(e, canvas)
      const pen = activeBrush.current
      if (e.shiftKey && pen?.interaction?.resize) {
        pen.interaction.resize(e.deltaY<0?1:-1)
        return
      }
      if (pen && !pen.interaction && e.shiftKey) {
        pen.onSize(clamp(pen.size + (e.deltaY < 0 ? 1 : -1), 1, 257))
        return
      }
      move(c => c.magnify(e.deltaY < 0 ? 1.2 : 1 / 1.2, point))
      setCursor(point)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    // 同時處理拖至不同像素比的螢幕，畫布的 CSS 尺寸可能沒有變化。
    window.addEventListener('resize', resize)
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('wheel', wheel)
    }
  }, [move])

  // 各工作區只在發出定位指令時建立新物件。相同座標也能在平移後重新定位。
  useLayoutEffect(() => {
    if (!focusCell) return
    const { x: focusX, y: focusY, frame } = focusCell
    setPin({ x: focusX, y: focusY })
    move(c => {
      if (frame && c.scale) {
        c.zoom = Math.min(c.viewportWidth / frame.width, c.viewportHeight / frame.height) / (c.scale / c.zoom)
        c.center(frame.x + .5, c.height - frame.y - .5)
      } else {
        c.zoom = Math.max(c.zoom, 5)
        c.center(focusX + .5, c.height - focusY - .5)
      }
    })
    map.current?.focus({ preventScroll: true })
  }, [focusCell, move])

  useLayoutEffect(() => {
    paint(map.current!, camera, { source, before, boundary, overlay, grid, pin })
    if (mini.current) thumbnail(mini.current, camera, mode === 'before' && before ? before : source)
  }, [camera, source, before, boundary, overlay, grid, pin, mode, showMini])

  function select(point: Point | null) {
    if (onPlace && point && onPlace(point.x, point.y) !== false) {
      setPin(null)
      return
    }
    setPin(point && pin?.x === point.x && pin.y === point.y ? null : point)
  }

  function start(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (drag.current || (e.button !== 0 && e.button !== 1)) return
    const canvas = e.currentTarget
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, canSelect: !pan && !space && !e.button }
  }
  function travel(e: ReactPointerEvent<HTMLCanvasElement>) {
    const d = drag.current
    if (d) {
      if (d.id !== e.pointerId) return
      const dx = e.clientX - d.x, dy = e.clientY - d.y
      if (d.moved || Math.abs(dx) + Math.abs(dy) > 4) {
        setDragging(true)
        // 依相鄰事件位移拖曳，超出邊界後反向移動應立即生效。
        move(c => c.pan(dx, dy))
        d.moved = true
        d.x = e.clientX
        d.y = e.clientY
      }
    }
    setCursor(local(e, e.currentTarget))
  }
  function stop(e: ReactPointerEvent<HTMLCanvasElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (e.type === 'pointerup' && !d.moved && d.canSelect) select(camera.cellAt(local(e, e.currentTarget)))
    drag.current = null
    setDragging(false)
  }

  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const canvas = map.current
      if (e.target !== canvas && (e.target !== document.body || document.querySelector('dialog[open]'))) return
      const delta = arrows[e.key]
      if (brush?.interaction && (delta || e.key==='Enter' || e.key==='Escape')) return
      if (delta && e.target === canvas) {
        const next = {
          x: clamp((x ?? Math.floor(camera.cx)) + delta[0], 0, width - 1),
          y: clamp((y ?? height - 1 - Math.floor(camera.cy)) + delta[1], 0, height - 1),
        }
        setPin(next)
        move(c => c.center(next.x + .5, height - next.y - .5))
      } else if (e.key === 'Escape' && pin) {
        setPin(null)
      } else if (e.key === 'Enter' && pin && (onPlace || brush)) {
        if (brush) {
          const index = pin.y * width + pin.x
          if (brush.tool === 'sample') brush.onSample(index)
          else if (brush.enabled) brush.onStroke(new Uint32Array([index]))
          else brush.onBlocked()
        } else onPlace?.(pin.x, pin.y)
        setPin(null)
      } else if (e.key === '0') fit()
      else if (e.key === '+' || e.key === '=') zoom(1.4)
      else if (e.key === '-') zoom(1 / 1.4)
      else if (e.key.toLowerCase() === 'g' && !e.repeat) setGrid(v => !v)
      else if (e.key === ' ') setSpace(true)
      else return
      e.preventDefault()
    }
    const release = () => setSpace(false)
    const keyup = (e: KeyboardEvent) => { if (e.key === ' ') release() }
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', keyup)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', keyup)
      window.removeEventListener('blur', release)
    }
  })

  function navigate(e: ReactPointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const fx = (e.clientX - box.left) / box.width, fy = (e.clientY - box.top) / box.height
    move(c => c.center(fx * width, fy * height))
  }
  function slide(e: ReactPointerEvent) {
    const px = local(e, map.current!).x
    setDivider(clamp(px / sw, 0, 1))
  }

  const focus = pin && camera.position(pin)
  const showTip = focus && focus.x >= 0 && focus.x <= sw && focus.y >= 0 && focus.y <= sh
  const ruler = scale ? Math.max(1, 2 ** Math.floor(Math.log2(Math.min(110, sw / 4) / scale))) : 1
  const step = gridStep(scale)
  const gridHint = '顯示格線 (G) ・ 每 ' + step + ' 格，放大至每格 7 像素可看單格'
  return <section className={css.stage} aria-label="地圖預覽">
    <div className={css.bar}>
      <div className={css.controls}>
        <label className={css.layer}><Layers size={16} />{label}<ChevronDown size={14} />
          <select id={id('view')} aria-label="地圖圖層" value={props.layer} onChange={e => props.onLayer(e.target.value)}>
            {props.layers.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button type="button" id={id('grid')} title={gridHint} aria-label="格線" aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid3X3 /></button>
        <button type="button" className={css.miniButton} title="縮放或平移時顯示小地圖" aria-label="小地圖" aria-pressed={overview} onClick={() => setOverview(!overview)}><MapIcon /></button>
      </div>
      {props.topTools}
      {before && <div className={css.compare} role="group" aria-label="切換比對顯示">
        <button type="button" aria-pressed={mode === 'before'} onClick={() => setComparison('before')}>{leftLabel}</button>
        <button type="button" aria-pressed={mode === 'split'} onClick={() => { setComparison('split'); setDivider(.5) }}>左右比對</button>
        <button type="button" aria-pressed={mode === 'after'} onClick={() => setComparison('after')}>{rightLabel}</button>
      </div>}
      <div className={css.controls}>
        <button type="button" id={id('minus')} title="縮小 (-)" aria-label="縮小" onClick={() => zoom(1 / 1.4)}><Minus /></button>
        <button type="button" className={css.zoom} id={id('scale')} title="還原取景 (0)" onClick={fit}>{Math.round(camera.zoom * 100)}%</button>
        <button type="button" id={id('plus')} title="放大 (+)" aria-label="放大" onClick={() => zoom(1.4)}><Plus /></button>
        <span className={css.rule} />
        <button type="button" id={id('fit')} title="適合視窗 (0)" aria-label="適合視窗" onClick={fit}><Scan /></button>
      </div>
    </div>
    <div className={css.surface}>
      <canvas id={id('map')} ref={map} tabIndex={0} aria-label={brush?.interaction
        ? '自由編輯地圖，左鍵操作、右鍵拖曳、滾輪縮放'
        : brush
        ? '自由編輯地圖，左鍵繪製、右鍵拖曳、滾輪縮放、Shift 加滾輪調整筆刷，方向鍵定位後按 Enter 修改單格'
        : '世界地圖，可拖曳平移、捲動縮放、點選鎖定地格、方向鍵逐格定位'}
        style={{cursor: dragging ? 'grabbing' : space || pan ? 'grab' : brush?.interaction ? brush.interaction.cursor??'crosshair' :
          brush && !brush.enabled && brush.tool !== 'sample' ? 'not-allowed' : 'crosshair'}}
        onContextMenu={brush ? e => e.preventDefault() : undefined}
        onPointerDown={brush ? e => {setPin(null); edit.start(e)} : start}
        onPointerMove={brush ? edit.travel : travel} onPointerUp={brush ? edit.stop : stop}
        onPointerCancel={brush ? edit.stop : stop} onLostPointerCapture={brush ? edit.stop : stop}
        onPointerLeave={() => setCursor(null)} />
      {brush && <canvas ref={edit.preview} aria-hidden="true" className={css.brush} />}
      {brush?.selection && <SelectionOutline id={id('selectionOutline')} mask={brush.selection} camera={camera}/>}
      {mode === 'split' && <>
        {dividerX > 118 && <span className={css.tagLeft}>{leftLabel}</span>}
        {sw - dividerX > 118 && <span className={css.tagRight}>{rightLabel}</span>}
        <div className={css.divider} style={{left: clamp(dividerX, 2, sw - 2)}} tabIndex={0} role="slider" aria-label="拖曳分隔線比對地圖"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(divider * 100)}
          onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); slide(e) }}
          onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) slide(e) }}
          onKeyDown={e => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              setDivider(clamp(divider + (e.key === 'ArrowLeft' ? -.02 : .02), 0, 1))
            }
          }}><span><ChevronsLeftRight /></span></div>
      </>}
      {showMini && <canvas ref={mini} className={css.mini} aria-label="小地圖，點按或拖曳定位"
        style={{aspectRatio: width / height}} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); navigate(e) }}
        onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) navigate(e) }} />}
      {showTip && <output id={id('pointerTip')} className={css.tip}
        style={{left: clamp(focus.x + scale / 2 + 10, 5, sw - Math.min(208, sw - 5)), top: clamp(focus.y - 47, 5, sh - 45)}}>
        {x}, {y}　{detail}
      </output>}
    </div>
    <div className={css.legend}>
      <Legend layer={props.layer} text={props.legend} />
      {grid && <span>每 {step} 格</span>}
      <span className={css.ruler}><b style={{width: Math.min(ruler * scale, sw / 3)}}/>{ruler} 格</span>
    </div>
  </section>
}

function Legend({layer, text}: {layer: string; text?: string}) {
  if (layer === 'terrain') {
    return <span className={css.swatches}>{[
      ['深海', '#3370cc'], ['近海', '#4084e2'], ['淺水', '#55aef0'],
      ['沙地', '#f7e898'], ['草原', '#7eaf46'], ['山地', '#414545'],
    ].map(([name, color]) => <span key={name}><i style={{background: color}}/>{name}</span>)}</span>
  }
  const plain = text?.replace(/<br\s*\/?>/gi, '　').replace(/<[^>]*>/g, '')
  return <span className={css.hint} title={plain}>{plain}</span>
}
