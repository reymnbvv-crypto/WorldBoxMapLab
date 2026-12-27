import type { ComponentProps } from 'react'
import type { Settings } from '../settings/types'
import type { Overlay } from '../viewport/paint'
import type { Point } from '../viewport/camera'
import type { Model } from './model'
import { useStudio } from '../store'
import shared from '../settings/Settings.module.css'
import css from './Workshop.module.css'

export type Apply = (input: () => Settings, label: string, layer?: string) => void
export type Notify = (message: string, error?: boolean) => void
export const show = (layer: string) => useStudio.setState({layer})

export function Action({primary, ...props}: ComponentProps<'button'> & { primary?: boolean }) {
  return <button type="button" {...props} className={primary ? css.primary : shared.action} />
}

export function Numeric({id, label, value, onChange, min = 0, max = 0xffffffff}: {
  id: string; label: string; value: number; onChange: (n: number) => void; min?: number; max?: number
}) {
  return <label className={shared.field}>{label}
    <span className={shared.number}>
      <input id={id} type="number" min={min} max={max} value={Number.isNaN(value) ? '' : value} required
        onChange={e => onChange(e.target.valueAsNumber)} />
    </span>
  </label>
}

export function islandOverlay(m: Model, center: Point, valid: boolean, radius: number | undefined,
  outlines: {body: number[]; main?: boolean}[], removed: number[] = []): Overlay {
  return (ctx, left, top, scale) => {
    const {w,h} = m.r.b
    const x = left + scale * (center.x + .5), y = top + scale * (h - .5 - center.y)
    const color = valid ? '#72ffca' : '#ff8e6d'
    const fill = (list: number[], paint: string) => {
      ctx.fillStyle = paint
      for (const i of list) ctx.fillRect(left + (i%w)*scale, top + (h - 1 - Math.floor(i/w))*scale, scale, scale)
    }
    ctx.save()
    ctx.globalAlpha = .76
    fill(removed, '#ff8960')
    for (const f of outlines) fill(f.body, valid && f.main === false ? '#ffdd8d' : color)
    ctx.globalAlpha = 1
    ctx.lineWidth = 2
    ctx.setLineDash([3,3])
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.arc(x, y, radius ? radius * scale : 10, 0, Math.PI*2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = '#101c29'
    ctx.strokeStyle = 'white'
    ctx.beginPath()
    ctx.arc(x, y, 3, 0, Math.PI*2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
}
