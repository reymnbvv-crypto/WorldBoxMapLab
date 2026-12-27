import { Paintbrush, Eraser, Undo2, Dices } from 'lucide-react'
import { count, type Sheet } from '../model'
import { enable, guide, level, mountainGuides, styles } from './options'
import type { Recipe } from './recipe'
import { steps, names, type Options, type Step } from './types'
import type { Nature } from './useNature'
import css from './Nature.module.css'

export function Simple({nature:n,sheet:s}:{nature:Nature,sheet:Sheet}) {
  const r=n.recipe!,o=r.options
  const targets=steps.filter(k=>o.enabled[k])
  const source=r.sources.length===1?s.layers.find(l=>l.id===r.sources[0])?.name:
    r.sources.length?r.sources.length+' 個圖層':'底圖'
  const area=s.selection??r.area
  const range=s.selection&&r.area&&s.selection!==r.area?'選區與原範圍交集':s.selection?'目前選區':r.area?'原範圍':'整張地圖'
  const change=(options:Options)=>n.patch({options})
  const mixed=targets.length>1
  const combo=mixed?targets:steps.filter(k=>n.suggested?.[k])
  const around=!!r.sources.length||!!r.sketch
  function target(value:string){
    const next={...o,enabled:value==='multi'?enable(...combo):enable(value as Step)}
    const preset=!o.enabled.mountain&&next.enabled.mountain&&(o.style==='detail'||o.style==='reshape')
    change(preset?level(next,o.style):next)
  }
  return <div id="nature-simple-settings" className={css.simple}>
    <label className={css.line}>處理對象
      <select id="nature-target" value={mixed?'multi':targets[0]} onChange={e=>target(e.target.value)}>
        {combo.length>1&&<option value="multi">{combo.map(k=>names[k]).join('、')}</option>}
        {steps.map(k=><option key={k} value={k}>{names[k]}</option>)}
      </select>
    </label>
    {mixed&&<p>包含多種地形。可改選單一項目，或在進階中組合。</p>}
    <label className={css.line}>作用範圍
      <select id="nature-scope" value={r.scope}
        onChange={e=>n.patch({scope:e.target.value as Recipe['scope']})}>
        {(around||r.scope==='around')&&<option value="around">來源周圍 {r.radius} 格{area?'（限'+range+'）':''}</option>}
        <option value="all">{range}</option>
        {r.scope==='paint'&&<option value="paint">只處理塗抹區</option>}
      </select>
    </label>
    <div className={css.sourceInfo} title={source}>來源 · {source}{area?'　範圍上限 '+count(area).toLocaleString()+' 格':''}</div>
    <div className={css.line} role="group" aria-label="自然化程度">
      {(['detail','blend','reshape'] as const).map(k=>
        <button key={k} id={'nature-level-'+k} aria-pressed={o.style===k} onClick={()=>change(level(o,k))}>
          {styles[k]}
        </button>)}
    </div>
    <label className={css.line}>變化強度
      <input id="nature-strength" type="range" min={0} max={100} value={o.strength}
        onChange={e=>change({...o,style:'custom',strength:+e.target.value})}/>
      <output>{o.strength}%</output>
    </label>
    {o.enabled.mountain&&<>
      <label className={css.line}>山形保留
        <select id="nature-mountainGuide" value={o.mountainGuide}
          onChange={e=>change(guide(o,e.target.value as Options['mountainGuide']))}>
          {Object.entries(mountainGuides).map(([k,text])=><option key={k} value={k}>{text}</option>)}
        </select>
      </label>
      <div className={css.checks}>
        <label><input id="nature-keepWater" type="checkbox" checked={o.keepWater}
          onChange={e=>change({...o,keepWater:e.target.checked})}/>保留河流與湖泊</label>
        <label><input id="nature-keepPass" type="checkbox" checked={o.keepPass}
          onChange={e=>change({...o,keepPass:e.target.checked})}/>保留山口</label>
      </div>
    </>}
    {o.enabled.river&&<label className={css.line}>河道
      <select id="nature-riverMode" value={o.riverMode}
        onChange={e=>change({...o,riverMode:e.target.value as Options['riverMode']})}>
        <option value="exact">保留河道，修整河岸</option>
        <option value="points">沿控制點尋路</option>
        <option value="auto">自動尋路</option>
      </select>
    </label>}
    {o.enabled.coast&&<div className={css.checks}>
      <label><input id="nature-keepArea" type="checkbox" checked={o.keepArea}
        onChange={e=>change({...o,keepArea:e.target.checked})}/>保持面積</label>
      <label><input id="nature-keepIslands" type="checkbox" checked={o.keepIslands}
        onChange={e=>change({...o,keepIslands:e.target.checked})}/>保留島嶼</label>
    </div>}
    {!n.preview&&!n.busy&&!area&&!around&&!n.editing&&<p>目前未指定圖層或選區。預覽會處理整張底圖。</p>}
  </div>
}

// 固定與解除共用進階版遮罩，簡易模式一筆同時處理全八個屬性。
export function Preserve({nature:n}:{nature:Nature}) {
  return <fieldset className={css.controls} disabled={n.busy}>
    <div className={css.line}>
      <button id="nature-keep" aria-pressed={n.marking&&n.brush==='keep'}
        onClick={()=>n.marking&&n.brush==='keep'?n.view('result'):n.select('keep')}>
        <Paintbrush size={14}/>保留這裡
      </button>
      <button id="nature-erase" aria-pressed={n.marking&&n.brush==='erase'}
        onClick={()=>n.marking&&n.brush==='erase'?n.view('result'):n.select('erase')}>
        <Eraser size={14}/>解除
      </button>
      <button id="nature-reroll" disabled={n.locked} onClick={()=>n.run('all')}>
        <Dices size={14}/>{n.hasMask?'重抽其餘':'重抽'}
      </button>
    </div>
    {n.marking&&<>
      <label className={css.line}>直徑
        <input type="range" min={1} max={257} value={n.size} onChange={e=>n.resize(+e.target.value)}/>
        <input id="nature-size" type="number" min={1} max={257} value={n.size}
          onChange={e=>n.resize(Math.min(257,Math.max(1,Math.round(+e.target.value))))}/>格
      </label>
      <div className={css.line}>
        <p>左鍵塗抹，右鍵平移。<br/>重抽時保留紅色範圍。</p>
        <button id="nature-undo" onClick={n.undo} disabled={!n.canUndo}><Undo2 size={14}/>上一筆</button>
      </div>
    </>}
  </fieldset>
}
