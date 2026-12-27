import type { ReactNode } from 'react'
import { RotateCcw, type LucideIcon } from 'lucide-react'
import shared from '../settings/Settings.module.css'
import s from './Sources.module.css'

export function Panel({title, Icon, onReset, actions, children}: {
  title: string; Icon: LucideIcon; onReset?: () => void; actions: ReactNode; children: ReactNode
}) {
  return <section className={shared.panel + ' ' + s.panel} aria-label={title}>
    <div className={s.heading}>
      <Icon size={20} />{title}
      {onReset && <button type="button" onClick={onReset}><RotateCcw size={14} />重設</button>}
    </div>
    <div className={s.scroll}>{children}</div>
    {actions && <div className={s.actions}>{actions}</div>}
  </section>
}
