import { useState } from 'react'
import { ChevronDown, Dices } from 'lucide-react'
import { inkInfo } from '../catalog'
import { soilPairs } from '../precision'
import { BIOME, ICE, PLANT, names, steps, type Options, type Step } from './types'
import { enable, guide, level, levels, limits, mountains, mountainGuides, priorities, routes, styles, terrains, type Amount } from './options'
import { Templates } from './Templates'
import css from './Settings.module.css'

type Flag={[K in keyof Options]:Options[K] extends boolean?K:never}[keyof Options]
type Change=(o:Options)=>void
type Reroll=(step:Step|'branches')=>void
type Edit={value:Options,onChange:Change,reroll:Reroll}
const biomeOptions=soilPairs.map(([ink],n)=><option key={ink} value={n}>{inkInfo[ink].label.split(' · ')[0]}</option>)

function Slider({field,label,o,change,unit='%',disabled=false}:{
  field:Amount,label:string,o:Options,change:Change,unit?:string,disabled?:boolean
}){
  const [draft,set]=useState<string>()
  const [low,high]=limits(field)
  const min=field==='maxHeight'?o.minHeight:low
  const max=field==='minHeight'?o.maxHeight:high
  const id='nature-'+field
  function update(n:number){
    if(!Number.isFinite(n))return
    const value=Math.max(min,Math.min(max,Math.round(n)))
    if(value!==o[field])change({...o,[field]:value,style:Object.hasOwn(levels.blend,field)?'custom':o.style})
  }
  return <div className={css.row} data-disabled={disabled}>
    <label htmlFor={id}>{label}</label>
    <input id={id+'-range'} type="range" min={min} max={max} aria-label={'調整'+label} value={o[field]} disabled={disabled}
      onChange={e=>update(e.target.valueAsNumber)}/>
    <input id={id} type="number" min={min} max={max} value={draft??o[field]} disabled={disabled}
      onChange={e=>{set(e.target.value);update(e.target.valueAsNumber)}}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={()=>set(undefined)}/>
    <span>{unit}</span>
  </div>
}

function Choice<T extends string>({field,label,value,items,change}:{
  field:keyof Options,label:string,value:T,items:Record<T,string>,change:(key:T)=>void
}){
  const id='nature-'+field
  return <>
    <label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={e=>change(e.target.value as T)}>
      {(Object.keys(items) as T[]).map(k=><option key={k} value={k}>{items[k]}</option>)}
    </select>
  </>
}

const riverHints={
  exact:'保留已畫河道，修飾河岸及周圍地形。',
  points:'沿路徑控制點逐段尋路，河寬優先沿用路徑。',
  auto:'依起點、終點和匯流點尋路，可略過中間轉折。',
}
function Fields({step,value:o,onChange,reroll}:Edit&{step:Step}){
  function slider(field:Amount,label:string,unit?:string,disabled=false){
    return <Slider field={field} label={label} o={o} change={onChange} unit={unit} disabled={disabled}/>
  }
  function flag(key:Flag,label:string){
    return <label><input type="checkbox" id={'nature-'+key} checked={o[key]} disabled={key==='keepRidge'&&o.mountainGuide==='area'}
      onChange={e=>onChange({...o,[key]:e.target.checked})}/>{label}</label>
  }
  switch(step){
    case 'coast':return <>
      {slider('coastFidelity','貼合原岸')}
      {slider('offset','最大偏移','格')}
      {slider('roughness','海岸曲折')}
      {slider('scale','灣岬尺度')}
      {slider('islets','伴島密度')}
      <div className={css.flags}>
        {flag('keepArea','保持面積')}{flag('keepChannels','保留窄通道')}
        {flag('keepIslands','保留島嶼')}{flag('beaches','生成沙岸')}
      </div>
    </>
    case 'relief':return <>
      <div className={css.row}>
        <Choice field="terrain" label="地貌" items={terrains} value={o.terrain} change={terrain=>onChange({...o,terrain})}/>
      </div>
      {slider('variation','地勢起伏','%',o.terrain==='smooth')}
      {slider('smooth','平滑程度')}
      {slider('minHeight','最低高程','')}
      {slider('maxHeight','最高高程','')}
      {slider('maxChange','單格變化上限','')}
      <div className={css.flags}>{flag('keepMean','保持平均高程')}</div>
      {o.keepMean&&['plateau','plain','hills','basin','seam'].includes(o.terrain)&&
        <p>若要整區抬升或降低，請取消「保持平均高程」。</p>}
    </>
    case 'mountain':return <>
      <div className={css.row}>
        <Choice field="mountainStyle" label="山系風格" items={mountains} value={o.mountainStyle}
          change={mountainStyle=>onChange({...o,mountainStyle})}/>
      </div>
      <div className={css.row}>
        <Choice field="mountainGuide" label="山形保留" items={mountainGuides} value={o.mountainGuide}
          change={v=>onChange(guide(o,v))}/>
      </div>
      {slider('fidelity',o.mountainGuide==='area'?'貼合新脊':'貼合主脊')}
      {slider('ridgeHeight','峰頂高程','')}
      {slider('mountainWidth','山系寬度','格')}
      {slider('peaks','山峰密度')}
      {slider('branches','支脈密度')}
      {slider('erosion','侵蝕程度')}
      {slider('slopes','坡面寬度')}
      <div className={css.flags}>
        {flag('keepRidge','保留主脊')}{flag('keepPass','保留山口')}
        {flag('keepWater','保留水系')}{flag('snow','高山積雪')}
      </div>
      <button id="nature-reroll-branches" disabled={!o.enabled.mountain||!o.branches} onClick={()=>reroll('branches')}>
        <Dices size={15}/>重抽支脈
      </button>
    </>
    case 'river':return <>
      <div className={css.row}>
        <Choice field="riverMode" label="河道" items={routes} value={o.riverMode} change={riverMode=>onChange({...o,riverMode})}/>
      </div>
      <p>{riverHints[o.riverMode]}</p>
      <div className={css.row}>
        <Choice field="riverPriority" label="優先方式" items={priorities} value={o.riverPriority}
          change={riverPriority=>onChange({...o,riverPriority})}/>
      </div>
      {slider('bends','蜿蜒程度')}
      {slider('riverWidth','河道寬度','格')}
      {slider('streams','支流密度')}
      {slider('valley','河谷侵蝕')}
      <div className={css.flags}>
        {flag('banks','河岸')}{flag('delta','河口')}{flag('lakes','湖泊')}
      </div>
    </>
    case 'ocean':return <>
      {slider('shelf','大陸棚寬度')}
      {slider('seaVariation','海底起伏')}
      {slider('trenches','遠洋地貌密度')}
      {slider('oceanLink','地勢跨岸連動')}
    </>
    case 'ecology':return <>
      <div className={css.flags}>
        {([[BIOME,'群系'],[PLANT,'植被'],[ICE,'冰雪']] as const).map(([bit,name])=>
          <label key={bit}><input type="checkbox" id={'nature-ecologyFields-'+bit}
            checked={!!(o.ecologyFields&bit)} disabled={o.ecologyFields===bit}
            onChange={()=>onChange({...o,ecologyFields:o.ecologyFields^bit})}/>{name}</label>)}
      </div>
      <div className={css.row}>
        <label htmlFor="nature-biome">群系來源</label>
        <select id="nature-biome" disabled={!(o.ecologyFields&BIOME)} value={o.biome} onChange={e=>{
          const v=e.target.value
          onChange({...o,biome:v==='auto'||v==='existing'?v:+v})
        }}>
          <option value="auto">依地形與氣候</option><option value="existing">沿用現有群系</option>
          <optgroup label="指定群系">{biomeOptions}</optgroup>
        </select>
      </div>
      {slider('moisture','濕度')}
      {slider('temperature','溫度')}
      {slider('vegetation','植被密度','%',!(o.ecologyFields&PLANT))}
      {slider('frost','冰雪覆蓋','%',!(o.ecologyFields&ICE))}
      {slider('blend','交界融合','%',!(o.ecologyFields&BIOME)||o.biome!=='auto')}
    </>
  }
}

function Module({step,only,...edit}:Edit&{step:Step,only:boolean}){
  const [open,toggle]=useState(false)
  const {value:o,onChange,reroll}=edit
  const active=o.enabled[step],name=names[step]
  return <div className={css.module} data-active={active}>
    <div className={css.bar}>
      <label title={only?'至少選一項，勾選其他項目後即可取消':undefined}>
        <input id={'nature-enabled-'+step} type="checkbox" checked={active} disabled={only}
          onChange={e=>onChange({...o,enabled:{...o.enabled,[step]:e.target.checked}})}/>{name}
      </label>
      <button id={'nature-toggle-'+step} className={css.toggle} aria-label={name+'參數'} title={name+'參數'}
        aria-expanded={open} onClick={()=>toggle(!open)}><ChevronDown size={16}/></button>
      <button id={'nature-only-'+step} aria-label={'只做'+name} disabled={only}
        onClick={()=>onChange({...o,enabled:enable(step)})}>只做此項</button>
      <button id={'nature-reroll-'+step} aria-label={'重抽'+name} disabled={!active} onClick={()=>reroll(step)}>
        <Dices size={14}/>重抽
      </button>
    </div>
    {open&&<div className={css.fields}>
      {!active&&<p>尚未勾選，預覽會略過{name}。</p>}
      <Fields step={step} {...edit}/>
    </div>}
  </div>
}

export function Settings(props:Edit){
  const {value:o,onChange}=props
  const total=steps.filter(s=>o.enabled[s]).length
  return <div id="nature-settings" className={css.settings}>
    <div className={css.row}>
      <Choice field="style" label="程度" items={styles} value={o.style}
        change={style=>onChange(level(o,style))}/>
      <Templates value={o} apply={onChange}/>
    </div>
    <Slider field="strength" label="整體強度" o={o} change={onChange}/>
    <div className={css.heading}>
      <strong>自然化項目</strong><span>已選 {total} / {steps.length}</span>
      <button id="nature-all" aria-pressed={total===steps.length}
        onClick={()=>onChange({...o,enabled:enable(...steps)})}>綜合全選</button>
    </div>
    {steps.map(step=><Module key={step} step={step} only={total===1&&o.enabled[step]} {...props}/>)}
  </div>
}
