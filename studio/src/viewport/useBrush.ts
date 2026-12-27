import { useCallback, useLayoutEffect, useRef, type PointerEvent } from 'react'
import { drawBrush, Stroke, type BrushInput, type Interaction } from './brush'
import { clamp, type Camera, type Point } from './camera'

type Event = PointerEvent<HTMLCanvasElement>
type Pointer = Point & { type: string }

// 滑鼠及手指沒有可用的筆壓。抬筆時壓力為零，保留最後一次接觸的取樣。
function pressure(e:{pointerType:string,pressure:number}) {
  return e.pointerType==='pen'&&e.pressure>0?e.pressure:1
}

function local(e: Event): Pointer {
  const box = e.currentTarget.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top, type: e.pointerType }
}

// 拖過世界邊界時，仍能選到最外一格。
function bounded(c: Camera, p: Point) {
  return {
    x: clamp(Math.floor((p.x-c.left)/c.scale),0,c.width-1),
    y: clamp(c.height-1-Math.floor((p.y-c.top)/c.scale),0,c.height-1),
  }
}

export function useBrush(
  brush: BrushInput | undefined, camera: Camera, pan: boolean, cursor: Point | null,
  setCursor: (point: Point | null) => void, setDragging: (value: boolean) => void,
  move: (change: (c: Camera) => void) => void,
) {
  const preview = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<Stroke | null>(null)
  const gesture = useRef<Interaction | null>(null)
  const sampling = useRef(false)
  const anchor = useRef<Point | null>(null)
  const pointers = useRef(new Map<number, Pointer>()).current
  const cancel = useCallback(() => {
    const active = stroke.current
    gesture.current?.cancel()
    gesture.current=null
    stroke.current = null
    sampling.current = false
    active?.brush.onDrawing?.(false)
  }, [])
  const reset = useCallback(() => {
    pointers.clear()
    cancel()
    setCursor(null)
    setDragging(false)
  }, [pointers, cancel, setCursor, setDragging])

  useLayoutEffect(() => {
    anchor.current = null
    return () => { if (pointers.size) reset() }
  }, [brush?.interaction?.key, brush?.tool, brush?.color, brush?.size, brush?.shape, brush?.precision, brush?.penOnly, brush?.enabled, brush?.layerId, pointers, reset])
  useLayoutEffect(() => {
    if (pan && (stroke.current||gesture.current)) reset()
  }, [pan, reset])

  useLayoutEffect(() => {
    if (!brush) return
    function escape(e: KeyboardEvent) {
      if ((!stroke.current&&!gesture.current) || e.key !== 'Escape') return
      e.preventDefault()
      reset()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', reset)
    }
  }, [!!brush, reset])

  useLayoutEffect(() => {
    if (preview.current && brush) {
      const hover = !pan && cursor && (!pointers.size || stroke.current || gesture.current) ? camera.cellAt(cursor) : null
      drawBrush(preview.current, camera, brush, stroke.current, hover)
    }
  }, [brush, camera, pan, cursor, pointers])

  function start(e: Event) {
    if (!brush || e.button < 0 || e.button > 2) return
    const previous = pointers.values().next().value
    if (previous && (previous.type !== 'touch' || e.pointerType !== 'touch')) {
      if (e.pointerType !== 'pen') return
      reset()
    }
    const canvas = e.currentTarget
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    const point = local(e)
    pointers.set(e.pointerId, point)
    // 第一指離開前不提交。第二指按下時整筆丟棄，餘下手指僅平移。
    if (pointers.size > 1 || pan || e.button !== 0 || (brush.penOnly && e.pointerType === 'touch')) {
      cancel()
      setDragging(true)
      setCursor(null)
      return
    }
    const cell = camera.cellAt(point)
    if (!cell) { setDragging(true); setCursor(null); return }
    if (brush.interaction) {
      gesture.current=brush.interaction
      brush.interaction.start(cell,{shift:e.shiftKey,alt:e.altKey})
      setCursor(point)
      return
    }
    if (brush.tool === 'sample' || e.altKey) {
      // 先等手指離開再吸色，否則雙指縮放的第一指會把第二指切到畫筆。
      sampling.current = true
      setCursor(point)
      return
    }
    if (!brush.enabled) { brush.onBlocked(); return }
    const next = new Stroke(brush, camera.width, camera.height)
    if (e.shiftKey && anchor.current) next.add(anchor.current,pressure(e))
    next.add(cell,pressure(e))
    stroke.current = next
    brush.onDrawing?.(true)
    setCursor(point)
  }

  function travel(e: Event) {
    const previous = pointers.get(e.pointerId)
    const point = local(e)
    if (!previous) {
      if (!pointers.size && e.pointerType !== 'touch') setCursor(point)
      return
    }
    pointers.set(e.pointerId, point)
    if (sampling.current) { setCursor(point); return }
    if ((stroke.current||gesture.current) && (e.buttons & 6)) { cancel(); setDragging(true) }
    if (gesture.current) {
      gesture.current.move?.(bounded(camera, point))
      setCursor(point)
      return
    }
    if (stroke.current) {
      for (const sample of e.nativeEvent.getCoalescedEvents?.() ?? []) {
        stroke.current.extend(camera, { x: point.x + sample.clientX - e.clientX, y: point.y + sample.clientY - e.clientY }, pressure(sample))
      }
      stroke.current.extend(camera, point, pressure(e))
      setCursor(point)
      return
    }
    const dx = point.x - previous.x, dy = point.y - previous.y
    const other = [...pointers.values()].find(p => p !== point)
    if (!other) move(c => c.pan(dx, dy))
    else if (pointers.size === 2) {
      const distance = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y))
      const center = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 }
      move(c => {
        c.magnify(distance(point) / distance(previous), center)
        c.pan(dx / 2, dy / 2)
      })
    }
    setCursor(null)
  }

  function stop(e: Event) {
    if (!pointers.delete(e.pointerId)) return
    const point = local(e)
    const active = stroke.current
    const sample = sampling.current && camera.cellAt(point)
    if (gesture.current && e.type==='pointerup') {
      const action=gesture.current
      gesture.current=null
      action.end(bounded(camera, point))
    }
    cancel()
    if (!pointers.size) setDragging(false)
    setCursor(e.pointerType === 'touch' || e.type !== 'pointerup' ? null : point)
    if (sample && e.type === 'pointerup') brush?.onSample(sample.y * camera.width + sample.x)
    if (active && e.type === 'pointerup') {
      anchor.current = active.extend(camera, point)
      active.brush.onStroke(active.indices(),active)
    }
  }

  return { start, travel, stop, preview }
}
