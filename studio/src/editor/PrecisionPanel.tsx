import { useState } from 'react'
import { ChevronDown, Funnel, PaintBucket, Plus, SlidersHorizontal, X } from 'lucide-react'
import { useStudio } from '../store'
import { catalog, categories, inkInfo } from './catalog'
import { precisionModes, topZ, type Precision } from './brushTypes'
import { isRamp, sampling, soilPairs } from './precision'
import type { PrecisionTools } from './usePrecision'
import css from './Precision.module.css'

const surfaces={all:'不限',land:'僅陸地',sea:'僅海洋',water:'水域含河湖',soil:'僅高低土',peak:'丘陵與山脈'}
const altitude={set:'指定高度',raise:'抬升',lower:'降低',flatten:'平坦化',smooth:'平滑',ramp:'坡道',sample:'取樣高度'}
const water={set:'指定水深',deeper:'加深一級',shallower:'變淺一級',gradient:'漸變水深',river:'繪製河流',lake:'繪製湖泊'}
const levels={1:'淺水',2:'近海',3:'深海'}
const tileOptions=categories.map(name=><optgroup key={name} label={name}>
  {catalog.slice(1).filter(c=>c.group===name).map(c=><option key={c.ink} value={c.ink}>{c.label}</option>)}
</optgroup>)
const biomeOptions=soilPairs.map(([i],n)=><option key={i} value={n}>{inkInfo[i].label.split(' · ')[0]}</option>)

type Edit={p:Precision,update:PrecisionTools['update']}
interface Scalar {
  id:string
  label:string
  min:number
  max:number
  value:number
  change:(n:number)=>void
}
function NumberField({id,label,min,max,value,change}:Scalar) {
  const [draft,set]=useState<string>()
  return <input type="number" id={id} aria-label={label} value={draft??value} min={min} max={max}
    onBlur={()=>set(undefined)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
    onChange={e=>{
      const v=e.currentTarget.valueAsNumber
      set(e.currentTarget.value)
      if(Number.isFinite(v))change(Math.max(min,Math.min(max,Math.round(v))))
    }}/>
}
function Slider(field:Scalar) {
  return <div className={css.line}><label htmlFor={field.id}>{field.label}</label>
    <input type="range" aria-label={'調整'+field.label} value={field.value} min={field.min} max={field.max}
      onChange={e=>field.change(e.target.valueAsNumber)}/>
    <NumberField {...field}/>
  </div>
}

function Choice<T extends string>({id,value,label,options,change}:{
  id:string,value:T,label:string,options:Record<T,string>,change:(s:T)=>void,
}) {
  return <div className={css.line}><label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={e=>change(e.target.value as T)}>
      {Object.keys(options).map(id=><option key={id} value={id}>{options[id as T]}</option>)}
    </select>
  </div>
}
function Height({p,update}:Edit) {
  const delta=p.heightAction==='raise'||p.heightAction==='lower'
  const n=delta?p.increment:p.height
  const change=(v:number)=>update(delta?{increment:v}:{height:v})
  const title=delta?'變化量':p.heightAction==='ramp'?'終點高程':'目標高程'
  return <>
    <Choice id="heightAction" label="操作" value={p.heightAction} options={altitude} change={heightAction=>update({heightAction})}/>
    {p.heightAction==='sample'?<p>點選有高程資料的地格後，會自動切到平坦化。</p>:<>
      {p.heightAction!=='smooth'&&<>
        <Slider label={title+' %'} id="brushHeightPercent" min={delta?1:0} max={100}
          value={Math.round(n/topZ*100)} change={v=>change(Math.round(v*topZ/100))}/>
        <div className={css.line}><label htmlFor="brushHeight">{title}</label><span>0～{topZ}</span>
          <NumberField id="brushHeight" label={title} value={n} min={delta?1:0} max={topZ} change={change}/></div>
      </>}
      {p.heightAction==='ramp'&&<p>從起點拖曳至終點。起點沿用該格原有高度。</p>}
      {p.heightAction==='smooth'&&<p>採相鄰八格與本格的平均高度，依強度調整。</p>}
      {p.heightAction==='flatten'&&<p>先取樣高度或指定目標，降低強度可逐筆整平。</p>}
      <label><input type="checkbox" id="heightCoast" checked={p.coast} onChange={e=>update({coast:e.target.checked})}/>允許改變海陸</label>
      <p>無高程資料時依地格級別估算。{p.coast?'降至零會變淺海。':'保留現有海岸。'}</p>
    </>}
  </>
}

function ModeControls({p,update}:Edit) {
  switch(p.mode){
    case 'height':return <Height p={p} update={update}/>
    case 'depth':return <>
      <Choice id="waterAction" label="操作" value={p.waterAction} options={water} change={waterAction=>update({waterAction})}/>
      {!['deeper','shallower'].includes(p.waterAction)&&<div className={css.line}>
        <label htmlFor="brushDepth">{isRamp(p)?'終點水深':'水深'}</label>
        <select id="brushDepth" value={p.depth} onChange={e=>update({depth:+e.target.value})}>
          {Object.entries(levels).map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select></div>}
      <p>{isRamp(p)?'從現有水域拖曳到終點，沿線逐級變更原有水深。':
        p.waterAction==='river'||p.waterAction==='lake'?'河湖標記會保存在工程內，遊戲使用所選水深地格。':
        p.waterAction==='set'?'指定水深可改變海岸。':'只改變水域深淺，保留海陸及河湖位置。'}</p>
    </>
    case 'biome':return <>
      <div className={css.line}><label htmlFor="brushBiome">群系</label>
        <i style={{background:inkInfo[soilPairs[p.biome][0]].color}}/>
        <select id="brushBiome" value={p.biome} onChange={e=>update({biome:+e.target.value})}>{biomeOptions}</select>
      </div>
      <Choice id="brushSoil" label="土壤" value={p.soil} options={{same:'沿用高低土',low:'改用低土',high:'改用高土'}} change={soil=>update({soil})}/>
      <p>只替換土壤上的群系。河湖、山地及沙岸會保留。</p>
    </>
    case 'vegetation':return <>
      <Choice id="plantAction" label="操作" value={p.plant} options={{add:'增加植被',remove:'移除植被'}} change={plant=>update({plant})}/>
      {p.plant==='add'&&<Slider id="plantGap" label="間隔格數" min={0} max={16} value={p.gap} change={gap=>update({gap})}/>}
      <p>依各格已確認的物種放置。綠色預覽標出新增位置，遊戲地格只顯示地表。</p>
    </>
    case 'frost':return <>
      <Choice id="iceAction" label="操作" value={p.ice} options={{freeze:'增加冰雪',thaw:'解除冰雪'}} change={ice=>update({ice})}/>
      <p>山地、山峰使用凍結標記。其餘適用地格改用冰雪字串，消融後回到基底地格。</p>
    </>
    case 'mix':return <Mix p={p} update={update}/>
    default:return null
  }
}

function Mix({p,update}:Edit) {
  const sum=p.mix.reduce((n,a)=>n+a.weight,0)
  function set(index:number,delta:Partial<Precision['mix'][number]>) {
    update({mix:p.mix.map((a,n)=>index===n?{...a,...delta}:a)})
  }
  return <>
    <div className={css.bar}>{p.mix.map((a,n)=><i key={n} title={inkInfo[a.ink].label+' '+(100*a.weight/sum).toFixed(1)+'%'}
      style={{flex:a.weight,background:inkInfo[a.ink].color}}/>)}</div>
    {p.mix.map((a,n)=><div className={css.line} key={n}>
      <i style={{background:inkInfo[a.ink].color}}/>
      <select aria-label={'混合地格 '+(n+1)} id={'mixInk'+n} value={a.ink} onChange={e=>set(n,{ink:+e.target.value})}>{tileOptions}</select>
      <NumberField id={'mixWeight'+n} label={'權重 '+(n+1)} min={1} max={100} value={a.weight} change={weight=>set(n,{weight})}/>
      <button title="移除混合地格" aria-label={'移除地格 '+(n+1)} disabled={p.mix.length===1}
        onClick={()=>update({mix:p.mix.filter((_,j)=>j!==n)})}><X size={14}/></button>
    </div>)}
    <div className={css.line}>
      <button disabled={p.mix.length>=94} id="mixAdd" onClick={()=>update({mix:[...p.mix,{ink:5,weight:10}]})}><Plus size={14}/>增加地格</button>
      <span>總權重 {sum} · 依比例分布</span></div>
  </>
}

function Conditions({p,update}:Edit) {
  const [next,pick]=useState('5')
  const index=next.startsWith('b')?soilPairs[+next.slice(1)]:[+next]
  const enabled=p.surface!=='all'||p.allowed.length>0||p.minZ>0||p.maxZ<topZ
  return <details id="brushConditions">
    <summary><Funnel size={14}/>繪製條件{enabled&&<b>已限制</b>}<ChevronDown size={14}/></summary>
    <Choice id="brushSurface" label="限定範圍" value={p.surface} options={surfaces} change={surface=>update({surface})}/>
    <div className={css.line}><span>高程</span>
      <NumberField id="brushLow" label="最低高程" min={0} max={p.maxZ} value={p.minZ} change={minZ=>update({minZ})}/>
      〜<NumberField id="brushHigh" label="最高高程" min={p.minZ} max={topZ} value={p.maxZ} change={maxZ=>update({maxZ})}/>
    </div>
    <div className={css.line}>
      <select id="replaceSource" aria-label="限定來源地格" value={next} onChange={e=>pick(e.target.value)}>
        <optgroup label="群系含高低土">{soilPairs.map(([ink],i)=>
          <option key={ink} value={'b'+i}>{inkInfo[ink].label.split(' · ')[0]} · 高低土</option>)}</optgroup>
        {tileOptions}
      </select>
      <button id="addSource" onClick={()=>update({allowed:[...new Set([...p.allowed,...index])]})}>限定來源</button>
    </div>
    <div className={css.tags}>{p.allowed.map(i=><button key={i} title="移除限定地格"
      onClick={()=>update({allowed:p.allowed.filter(n=>n!==i)})}>{inkInfo[i].label}<X size={12}/></button>)}</div>
    <p>限定來源後只替換清單中的地格。縮小高程範圍會略過無高程資料的格子。</p>
    <button id="clearConditions" disabled={!enabled} onClick={()=>update({surface:'all',minZ:0,maxZ:topZ,allowed:[]})}>取消全部條件</button>
  </details>
}

function Advanced({p,update}:Edit) {
  return <details id="brushAdvanced">
    <summary><SlidersHorizontal size={14}/>筆尖與強度<ChevronDown size={14}/></summary>
    <Slider id="brushPower" label="強度 %" min={1} max={100} value={p.strength} change={strength=>update({strength})}/>
    <Slider id="brushDensity" label="密度 %" min={1} max={100} value={p.density} change={density=>update({density})}/>
    <Slider id="brushSpacing" label="間距格數" min={1} max={257} value={p.spacing} change={spacing=>update({spacing})}/>
    <Slider id="brushAngle" label="角度 °" min={-180} max={180} value={p.angle} change={angle=>update({angle})}/>
    <Choice id="brushEdge" label="邊緣" value={p.edge} options={{hard:'硬邊',soft:'柔邊',rough:'不規則'}}
      change={edge=>update({edge,hardness:edge==='hard'?100:edge==='soft'?50:70})}/>
    <Slider id="brushHardness" label="硬度 %" min={0} max={100} value={p.hardness}
      change={hardness=>update({hardness,edge:p.edge==='rough'?'rough':hardness===100?'hard':'soft'})}/>
    <Choice id="brushPressure" label="筆壓" value={p.pressure} options={{off:'關閉',size:'控制大小',strength:'控制強度'}}
      change={pressure=>update({pressure})}/>
    <label><input id="brushFeather" type="checkbox" checked={p.feather} onChange={e=>update({feather:e.target.checked})}/>套用選區羽化強度</label>
    <p>每筆以最高接觸強度為準。高程依強度漸變，離散地格按強度取樣。</p>
  </details>
}

export function PrecisionPanel({precision:e}:{precision:PrecisionTools}) {
  const {p,update,brush,selected}=e
  const base=useStudio(s=>s.layer==='editorBase')
  const canFill=!!selected&&e.unlocked&&!base&&!isRamp(p)&&!sampling(p)
  if(brush.tool!=='paint')return null
  const showSeed=p.mode==='mix'||p.density<100||p.hardness<100||p.feather||p.strength<100||p.edge==='rough'
  return <section id="precisionPanel" className={css.panel} aria-label="精確繪製">
    <div className={css.line}>
      <select aria-label="筆刷類型" id="precisionMode" value={p.mode} onChange={e=>update({mode:e.target.value as Precision['mode']})}>
        {Object.entries(precisionModes).map(([code,name])=><option key={code} value={code}>{name}筆刷</option>)}
      </select>
      <button id="fillRange" disabled={!canFill} onClick={e.fill}
        title={canFill?'依目前條件套用 '+selected+' 格':'請先選取範圍。取樣或漸變工具需直接在地圖操作。'}>
        <PaintBucket size={14}/>{p.allowed.length?'替換選區':'填充選區'}</button>
    </div>
    <ModeControls p={p} update={update}/>
    {brush.shape==='ellipse'&&<Slider id="brushAspect" label="短軸 %" min={1} max={100} value={p.aspect} change={aspect=>update({aspect})}/>}
    {showSeed&&<div className={css.line}><label htmlFor="brushSeed">種子</label>
      <input id="brushSeed" type="text" maxLength={48} value={p.seed} onChange={e=>update({seed:e.target.value})}/></div>}
    <Conditions p={p} update={update}/>
    <Advanced p={p} update={update}/>
  </section>
}
