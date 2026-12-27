import { type ReactNode, useState } from 'react'
import { engine, format, percent } from '../engine'
import { issues, type Issue } from '../geo/types'
import { defaultConfig, evaluate, filters, preferences, requirements,
  type Probe, type ScoreConfig, type Summary } from './score'
import css from './ScorePanel.module.css'

type Props={config:ScoreConfig,onChange:(value:ScoreConfig)=>void}
type NumericProps={value:number,max:number,id:string,label:string,set:(value:number)=>void}
function Numeric({id,value,max,label,set}:NumericProps){
  const [draft,edit]=useState<string>()
  return <input type="number" id={id} aria-label={label} value={draft??value} min="0" max={max} inputMode="numeric"
    onFocus={e=>e.currentTarget.select()} onChange={e=>edit(e.target.value)}
    onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}}}
    onBlur={()=>{if(draft!==undefined){
      const next=Math.round(Math.min(max,Math.max(0,Number(draft)||0)))
      edit(undefined)
      if(next!==value)set(next)
    }}}/>
}

function FixedRoute({config:c,onChange,kind}:{kind:'road'|'ship'}&Props) {
  const points=c[kind],road=kind==='road',names=road?['A','B']:['C','D']
  const name=road?'陸路 A–B':'航道 C–D'
  return <>
    <label><input id={'batch-'+kind} type="checkbox" checked={!!points}
      onChange={ev=>onChange({...c,[kind]:ev.target.checked?[0,0,1,0]:null})}/>{name} 必須連通</label>
    {points&&<div className={css.routes}>{names.map((title,j)=><div className={css.line} key={title}>
      <b>{title}</b>{['X','Y'].map((axis,k)=>{
        const index=j*2+k
        return <label key={axis}>{axis}<Numeric id={'batchPoint'+title+axis} label={title+' '+axis} max={8191}
          value={points[index]} set={v=>{
            const next:Probe=[...points]
            next[index]=v
            onChange({...c,[kind]:next})
          }}/></label>
      })}
    </div>)}</div>}
  </>
}

export function ScorePanel({config:c,onChange}:Props) {
  const active=filters.filter(k=>c[k]>0).length+Number(c.inner)
  return <div className={css.controls}>
    <label className={css.line}>評分偏好<select id="batchPreset" value={c.preset} onChange={ev=>
      onChange({...c,preset:ev.target.value as ScoreConfig['preset']})}>
      {Object.entries(preferences).map(([k,name])=><option key={k} value={k}>{name}</option>)}
    </select></label>
    {c.preset==='custom'&&<>
      {engine.styles.axes.map((name,i)=><label key={name} className={css.line}>
        {name}<Numeric label={name+'權重'} value={c.weights[i]} id={'batchWeight'+i} max={100}
          set={n=>onChange({...c,weights:c.weights.map((v,j)=>i===j?n:v)})}/></label>)}
      <p>{c.weights.some(Boolean)?'權重為 0～100。略過無資料的項目，再依比例換算。':'目前權重皆為零，無法計算綜合分數。'}</p>
    </>}
    {c.preset==='faithful'&&<p>原海岸占 60%，原地格占 40%。沒有原海岸時，只比較地格。</p>}
    {c.preset==='civil'&&<p>連片土壤、可用土壤和陸路估計占一半，另一半採五軸加權。</p>}
    <details><summary id="batchRequirements">必要條件{active>0?' · '+active+' 項':''}</summary>
      <p>設定至少要達到的數值。填 0 可停用，未達標的候選仍可檢視。</p>
      {filters.map(k=>{
        const [name,unit,max]=requirements[k]
        return <label key={k} className={css.line}>
          {name}<Numeric id={'batchMin-'+k} label={name+'下限'} value={c[k]} max={max}
            set={v=>onChange({...c,[k]:v})}/><span>{unit}</span>
        </label>
      })}
      <label><input id="batchInner" type="checkbox" checked={c.inner}
        onChange={e=>onChange({...c,inner:e.target.checked})}/>須有通往外海的內海</label>
    </details>
    <details><summary id="batchRoutes">固定交通測點{c.road||c.ship?' · 已啟用':''}</summary>
      <p>以地圖左下為 (0, 0)，輸入比較圖上的地格座標。沿四向計算最短路，不移動測點。</p>
      <FixedRoute config={c} onChange={onChange} kind="road"/>
      <FixedRoute config={c} onChange={onChange} kind="ship"/>
    </details>
    <button type="button" id="batchScoreReset" onClick={()=>onChange(defaultConfig)}>還原評分與條件</button>
  </div>
}

function Stat({label,children}:{label:string,children:ReactNode}){
  return <div className={css.line}><span>{label}</span><b>{children}</b></div>
}
const ratio=(v:number|null)=>v===null?'—':v<1&&v>=.9995?'＞99.9%':percent(v)
export function ScoreDetails({summary:s,config:c}:{summary:Summary,config:ScoreConfig}) {
  const [open,setOpen]=useState(false)
  return <details className={css.metrics} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>評分與地理統計{s.coverage==='basic'?' · 僅地格':s.coverage==='region'?' · 分區':''}</summary>
    {open&&<Report summary={s} config={c}/>}
  </details>
}
function Report({summary:s,config:c}:{summary:Summary,config:ScoreConfig}){
  const r=evaluate(s,c),a=s.area,basic=s.coverage==='basic'
  const warning=Object.keys(s.issues) as Issue[]
  const length=(v:number|null)=>v===null?'無可用路線':format(v)+' 格'
  return <>
    {basic?<p>超過 299 區塊且無可分析的小選區，只統計全圖地格。可框選較小區域後再比較。</p>:<>
      {s.coverage==='region'&&<p>僅含 ({a.x}, {a.y}) 起的 {a.w} × {a.h} 格。分區邊界可能影響流域及通行判定。</p>}
      {s.scores.map((v,i)=><div key={i} className={css.axis}>
        {engine.styles.axes[i]}<meter min={0} max={100} value={v??0}/><b>{v??'—'}</b>
      </div>)}
      {c.preset!=='faithful'&&<Stat label="陸地率與大陸偏差扣分">{s.penalty.toFixed(1)}</Stat>}
      <Stat label={preferences[c.preset]}>{r.total?.toFixed(1)??'—'}</Stat>
      <h4>交通與文明腹地</h4>
      <Stat label="陸路連通／水路通航">{ratio(s.reach||null)} ／ {ratio(s.open||null)}</Stat>
      <Stat label="可設港口">{format(s.harbors)} 格</Stat>
      {c.road&&<Stat label="陸路 A–B">{length(r.road)}</Stat>}
      {c.ship&&<Stat label="航道 C–D">{length(r.ship)}</Stat>}
      {r.channel!==null&&<Stat label="可通行寬度">{r.channel===16?'至少 ':''}{r.channel} 格</Stat>}
      <Stat label="相連土壤前四區">{s.plains.map(format).join('、')||'—'}</Stat>
      <Stat label="山系／山口／窪地">{s.ranges} ／ {s.passes} ／ {s.basins}</Stat>
      {s.coverage==='world'&&<Stat label="通往外海的內海">{s.inner?'有':'未辨識'}</Stat>}
      <p>山口依兩側山壁與可通行缺口估計。通行及定居條件為地形推估。</p>
    </>}
    <h4>地格與來源</h4>
    <Stat label="土壤／山地">{format(s.soil)} ／ {format(s.mountains)}</Stat>
    <Stat label="河流／湖泊">{format(s.river)} ／ {format(s.lake)}</Stat>
    <Stat label="植被／冰雪">{format(s.trees)} ／ {format(s.ice)}</Stat>
    <Stat label="原海岸保留">{ratio(s.coast)}</Stat>
    <Stat label="原地格保留">{ratio(s.retained)}</Stat>
    <Stat label="變動／比對格數">{format(s.changed)} ／ {format(s.compared)}</Stat>
    <Stat label="已知高度平均差">{s.heightDelta?.toFixed(1)??'—'}</Stat>
    <p>依共同範圍逐格比對。原海岸依相鄰海陸交界計算。高程推估共 {format(s.estimated)} 格。</p>
    {!basic&&<>
      {!!s.land&&<><Stat label="相對雨量">{s.rain.toFixed(2)}</Stat>
        <Stat label="陸地均溫／濕度">{percent(s.temperature)} ／ {percent(s.humidity)}</Stat></>}
      <h4>地理診斷</h4>
      {warning.length?warning.map(k=><Stat key={k} label={issues[k]}>{format(s.issues[k]!)} 格</Stat>):<p>未發現異常。</p>}
      {!!s.biomes.length&&<><h4>群系分布</h4>{s.biomes.map(([name,n])=>
        <Stat key={name} label={name}>{format(n)} 格</Stat>)}</>}
    </>}
    {r.conditions>0&&<Stat label="自訂條件達標">{r.matched} ／ {r.conditions}</Stat>}
    {r.reasons.map(reason=><p className={css.warn} key={reason}>{reason}</p>)}
  </>
}
