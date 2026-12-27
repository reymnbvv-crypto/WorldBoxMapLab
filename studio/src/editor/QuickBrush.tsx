import { BookOpen, ChevronDown, Palette, Spline } from 'lucide-react'
import { useStudio } from '../store'
import { precisionModes } from './brushTypes'
import { inkInfo } from './catalog'
import type { Editor } from './useEditor'
import css from './QuickBrush.module.css'

export function QuickBrush({editor:e}:{editor:Editor}) {
  const {brush:b,busy}=useStudio()
  const lib=e.library,p=b.precision
  const n=e.nature
  if(n.active&&!n.advanced)return n.marking?<fieldset className={css.bar} disabled={n.busy||e.drawing} aria-label="快速引導">
    <button aria-pressed={n.brush==='keep'} onClick={()=>n.select('keep')}>保留這裡</button>
    <button aria-pressed={n.brush==='erase'} onClick={()=>n.select('erase')}>解除</button>
    <label>直徑<input type="number" aria-label="保留筆刷直徑" min={1} max={257} value={n.size}
      onChange={ev=>n.resize(Math.max(1,Math.min(257,Math.round(+ev.target.value))))}/></label>
    <button onClick={()=>n.view('result')}>完成標記</button>
  </fieldset>:null
  if(n.active&&n.mode!=='split')return <fieldset className={css.bar} disabled={n.busy||e.drawing} aria-label="快速引導">
    {([['guide','引導'],['keep','固定'],['free','自由'],['erase','解除']] as const).map(([key,name])=>
      <button key={key} aria-pressed={n.brush===key} onClick={()=>n.select(key)}>{name}</button>)}
    <label>直徑<input type="number" aria-label="引導筆刷直徑" min={1} max={257} value={n.size}
      onChange={ev=>n.resize(Math.max(1,Math.min(257,Math.round(+ev.target.value))))}/></label>
  </fieldset>
  if(e.section==='path')return <span className={css.path}><Spline size={15}/>
    {e.path.path.kind==='mountain'?'山脈':'河流'} · {e.path.path.nodes.length} 點
    {e.path.dirty&&<><button onClick={e.path.escape}>取消</button>
      <button onClick={e.path.apply} disabled={!e.path.result||!!e.path.error}>套用</button></>}
  </span>
  if(e.section!=='draw')return null
  return <fieldset disabled={e.drawing||e.saving||!!busy} className={css.bar} aria-label="快速筆刷">
    <button id="quickTile" title="開啟地格庫" onClick={()=>lib.show('catalog')}>
      <Palette size={15}/>{b.tool==='paint'&&p.mode==='tile'&&<i style={{backgroundColor:inkInfo[b.ink].color}}/>}
      <span>{b.tool==='paint'?p.mode==='tile'?inkInfo[b.ink].label:precisionModes[p.mode]:
        b.tool==='sample'?'取樣':b.tool==='erase'?'擦除':'交回'}</span>
    </button>
    <label title="筆刷直徑"><input id="quickSize" aria-label="快速大小" type="number" min={1} max={257}
      key={b.size} defaultValue={b.size} onBlur={ev=>{
        const n=ev.target.valueAsNumber
        if(!Number.isFinite(n))ev.target.value=String(b.size)
        else {const size=Math.min(257,Math.max(1,Math.round(n)));ev.target.value=String(size);e.setBrush({size})}
      }} onKeyDown={ev=>{if(ev.key==='Enter')ev.currentTarget.blur()}}/>格</label>
    <label className={css.strength} title="筆刷強度">強度
      <input id="quickStrength" aria-label="快速強度" type="range" min={1} max={100} value={p.strength}
        onChange={ev=>e.setBrush({precision:{...p,strength:+ev.target.value}})}/>{p.strength}%
    </label>
    <button title="管理筆刷預設" onClick={()=>lib.show('presets')}><BookOpen size={15}/>預設</button>
    <label className={css.slots} title="套用快捷筆刷"><ChevronDown size={15}/>
      <select aria-label="套用快捷筆刷" value="" onChange={ev=>lib.usePreset(ev.target.value)}>
        <option value="" disabled>快捷筆刷</option>
        {lib.book.slots.map((id,i)=><option key={i} value={id} disabled={!id}>
          {i+1} · {lib.entries.find(item=>item.id===id)?.name??'未指定'}
        </option>)}
      </select>
    </label>
  </fieldset>
}
