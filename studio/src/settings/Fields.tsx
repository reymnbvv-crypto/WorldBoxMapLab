import { ChevronDown, Dices } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import css from './Settings.module.css'

interface Control<T> {
  id?: string
  label: string
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}

export function Section({ id, title, children, collapsed = false }: {
  id?: string
  title: string
  children: ReactNode
  collapsed?: boolean
}) {
  return <details id={id} className={css.section} open={!collapsed}>
    <summary>{title}<ChevronDown size={15} /></summary>
    <div className={css.stack}>{children}</div>
  </details>
}

export function Select<T extends string | number>({ id, label, value, options, onChange, disabled }: Control<T> & {
  options: Record<T, string>
}) {
  return <label className={css.field}>
    <span>{label}</span>
    <span className={css.select}>
      <select id={id} value={value} disabled={disabled} aria-label={label}
        onChange={e => onChange((typeof value === 'number' ? Number(e.target.value) : e.target.value) as T)}>
        {Object.keys(options).map(key => <option key={key} value={key}>{options[key as T]}</option>)}
      </select>
      <ChevronDown size={15} />
    </span>
  </label>
}

export function Slider({ id: externalId, label, value, min = 0, max = 100, unit = '%', disabled, onChange }: Control<number> & {
  min?: number
  max?: number
  unit?: string
}) {
  const generated = useId()
  const id = externalId ?? generated
  const fill = max > min ? (value - min) * 100 / (max - min) : 0
  return <div className={css.slider}>
    <label htmlFor={id}>{label}</label>
    <output htmlFor={id}>{value}{unit}</output>
    <input type="range" id={id} min={min} max={max} value={value} disabled={disabled}
      style={{ backgroundSize: fill + '% 4px, 100% 4px' }}
      onChange={e => onChange(e.target.valueAsNumber)} />
  </div>
}

export function Check({ id, label, ariaLabel, value, disabled, onChange }: Control<boolean> & {ariaLabel?:string}) {
  return <label className={css.check}>
    <input id={id} type="checkbox" aria-label={ariaLabel} checked={value} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    {label}
  </label>
}

export function Integer({ id, label, disabled, value, min = 0, max, unit, onChange }: Control<number> & {
  min?: number
  max: number
  unit?: string
}) {
  // 允許先清空輸入框再輸入新數字，離開欄位時還原最後一個有效值。
  const [draft, setDraft] = useState<string | null>(null)
  return <span className={css.number}>
    <input id={id} type="number" inputMode="numeric" aria-label={label} title={label + ' · ' + min + '～' + max} disabled={disabled} min={min} max={max}
      value={draft ?? value} required onBlur={() => setDraft(null)} onChange={e => {
        const input = e.target
        setDraft(input.value)
        if (input.validity.valid) onChange(input.valueAsNumber)
      }} />
    {unit}
  </span>
}

const subSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] % 10000000

export function Seed({ label, value, onChange }: Pick<Control<number>, 'label' | 'value' | 'onChange'>) {
  return <div className={css.row}>
    <span>{label}種子</span>
    <Integer label={label + '種子'} value={value} max={9999999} onChange={onChange} />
    <DiceButton label={'重抽' + label} onClick={() => onChange(subSeed())} />
  </div>
}

export function DiceButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className={css.dice} title={label} aria-label={label} onClick={onClick}>
    <Dices size={18} />
  </button>
}
