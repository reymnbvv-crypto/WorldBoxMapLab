import { useState } from 'react'
import { ChartNoAxesCombined, CircleArrowRight, Earth, ScanSearch, Expand } from 'lucide-react'
import { engine, percent } from '../engine'
import { useStudio } from '../store'
import { Check, Select, Slider } from '../settings/Fields'
import { count, type Sheet } from '../editor/model'
import type { Editor } from '../editor/useEditor'
import { fields } from '../editor/area'
import { ExtendOptions } from './ExtendOptions'
import { available } from './GeoViewport'
import { defaults, issues, keys, localLimit, matters, scopes, type GeoOptions, type Issue, type Scope, type Stats, type View } from './types'
import type { Geo } from './useGeo'
import css from './GeoPanel.module.css'

const format=(n:number)=>n.toLocaleString('zh-TW')
const labels={ridge:'山脈',river:'河湖',shore:'海岸',plants:'生態',terrain:'地形'}
function Link({g,s}:{g:Geo,s:Sheet}) {
  const o=g.options,src=o.source==='world'?undefined:s[o.source]
  const update=(v:Partial<GeoOptions>)=>g.update({...o,...v})
  const world=useStudio(st=>st.current)!
  return <>
    <div className={css.row}>
      <strong>{s.lastKind?'最近修改 · '+labels[s.lastKind]:'局部重建'}</strong>
      <button id="geoAdvanced" aria-pressed={g.advanced} onClick={()=>g.more(!g.advanced)}>{g.advanced?'回簡易':'進階設定'}</button>
    </div>
    <label className={css.row}>起點<select id="geoSource" value={o.source}
      onChange={ev=>update({source:ev.target.value as GeoOptions['source']})}>
      {s.selection&&<option value="selection">目前選區</option>}
      {s.trace&&<option value="trace">累積修改</option>}
      <option value="world">全世界</option>
    </select></label>
    <p>{format(src?count(src):s.w*s.h)} 格 · {src?'可讀取周圍地形。':'可先到「選區」限定範圍。'}</p>
    {o.source==='trace'&&o.preserve&&<p>手繪格預設固定，預覽向外銜接可調整周圍。若要重做筆跡，請取消「保留手繪與路徑」。</p>}
    <Select id="geoScope" label="作用範圍" options={scopes} value={o.scope} onChange={scope=>update({scope})}/>
    {(o.scope==='blend'||g.advanced)&&<>
      <Check id="geoWiden" label="允許預覽向外銜接" value={o.widen} onChange={widen=>update({widen})}/>
      {g.advanced&&<Slider id="geoSeam" label="銜接寬度" unit={o.seam?' 格':'（自動）'} max={64} value={o.seam} onChange={seam=>update({seam})}/>}
    </>}
    {(['radius','trace'].includes(o.scope)||g.advanced)&&
      <Slider id="geoRadius" label="半徑" min={1} max={128} unit=" 格" value={o.radius} onChange={radius=>update({radius})}/>}
    <Slider id="geoStrength" label="連動強度" value={o.strength} onChange={strength=>update({strength})}/>
    <div className={css.row}><strong>連動項目</strong>
      <button onClick={()=>g.update(defaults(s,world.snapshot.settings.seed))}>恢復推薦</button></div>
    {keys.map(k=><div className={css.line} key={k}>
      <label><input type="checkbox" id={'geo-'+k} checked={o.enabled[k]}
        onChange={ev=>update({enabled:{...o.enabled,[k]:ev.target.checked}})}/>{matters[k]}</label>
      {g.advanced&&k!=='traffic'&&<select id={'geoScope-'+k} aria-label={matters[k]+'範圍'} disabled={!o.enabled[k]}
        value={o.overrides[k]??''} onChange={ev=>update({overrides:{...o.overrides,[k]:(ev.target.value||undefined) as Scope|undefined}})}>
        <option value="">跟隨設定</option>
        {(Object.keys(scopes) as Scope[]).map(v=><option key={v} value={v}>{scopes[v]}</option>)}</select>}
    </div>)}
    <p>氣候影響群系分布。交通與評分只分析，不會開路。{!o.enabled.life&&!o.enabled.river&&o.enabled.climate?'只分析時可直接使用診斷。':''}</p>
    {g.advanced&&<>
      <Select id="geoPriority" label="山河衝突" value={o.priority} options={{auto:'依修改與鎖定',mountain:'山脈優先',river:'河流優先'}} onChange={priority=>update({priority})}/>
      <Select id="geoMountain" label="山脈" disabled={!o.enabled.range} value={o.mountain}
        options={{join:'接續',split:'分裂',pass:'形成山口',end:'終止'}} onChange={mountain=>update({mountain})}/>
      <Select id="geoWater" label="河道" disabled={!o.enabled.river} value={o.water}
        options={{auto:'自動',keep:'原地保留',detour:'繞行',carve:'允許開谷'}} onChange={water=>update({water})}/>
      {o.water==='carve'&&<p>開谷需河流優先。遇到鎖定或逆坡時保留受阻段。</p>}
      <label className={css.row}>變化種子<input id="geoSeed" value={o.seed} maxLength={64} onChange={ev=>update({seed:ev.target.value})}/></label>
    </>}
  </>
}

function Scores({stats:t}:{stats:Stats}){
  return <details className={css.score}>
    <summary id="geoScore"><ChartNoAxesCombined size={15}/>合成地圖評分 <b>{t.score??'—'}</b> · 詳細統計</summary>
    {t.scores.map((n,i)=><div className={css.row} key={i}>{engine.styles.axes[i]}<meter value={n??0} max={100}/><b>{n??'—'}</b></div>)}
    {t.reasons.map((reason,i)=><p key={i}>{reason}</p>)}
    <p>陸地 {format(t.land)} 格 · 大陸 {t.continents} · 島嶼 {t.islands}<br/>
      陸路連通 {percent(t.reach)} · 航道 {percent(t.open)}<br/>
      可設港口 {format(t.harbors)} 格 · 最大連片土壤 {format(t.plain)} 格<br/>
      山地 {format(t.mountains)} · 河 {format(t.river)} · 湖 {format(t.lake)}<br/>
      植被 {format(t.trees)} · 冰雪 {format(t.ice)}<br/>
      陸地均溫 {percent(t.temperature)} · 濕度 {percent(t.humidity)} · 相對雨量 {t.rain.toFixed(2)}</p>
    {t.biomes.map(([label,n])=><div className={css.row} key={label}>{label}<b>{format(n)} 格</b></div>)}
  </details>
}

function Inspect({g,s}:{g:Geo,s:Sheet}){
  const [scope,mode]=useState<'one'|'selected'|'all'>('one')
  const m=g.cache?.metrics,choices=(Object.keys(issues) as Issue[]).filter(k=>g.remaining(k).length>0)
  const i=g.cells[g.at]
  return <>
    <strong>地理診斷</strong>
    <p>依可見圖層計算地形、排水、氣候、通行及評分。列出的地形也可能是刻意設計，可保留或忽略。</p>
    {!!m&&<>
      <div className={css.grid}>
        {choices.map(k=><button key={k} id={'issue-'+k} aria-pressed={g.kind===k} onClick={()=>g.select(k)}>
          {issues[k]} <b>{format(g.remaining(k).length)}</b></button>)}
      </div>
      {!choices.length?<p>目前沒有待檢查的地格。</p>:i===undefined?<p>已略過這一類，請選其他項目。</p>:<>
        <div className={css.row}>
          <button id="geoPrevious" onClick={()=>g.select(g.kind,(g.at+g.cells.length-1)%g.cells.length)}>上一格</button>
          <b>{g.at+1} / {format(g.cells.length)}</b>
          <button id="geoNext" onClick={()=>g.select(g.kind,(g.at+1)%g.cells.length)}>下一格</button>
        </div>
        <div className={css.row}>
          <button id="geoLocate" onClick={()=>g.select(g.kind,g.at)}>定位 ({i%s.w}, {Math.floor(i/s.w)})</button>
          <button id="geoSkip" onClick={g.skip}>本次忽略</button>
        </div>
        <Select id="geoFixScope" label="處理位置" options={{one:'目前這一格',selected:'選區內同類',all:'分析區內同類'}} value={scope} onChange={mode}/>
        <div className={css.actions}>
          <button id="geoSelectIssue" onClick={()=>g.perform('select',scope)}>選取</button>
          <button id="geoProtectIssue" onClick={()=>g.perform('hold',scope)}>保護</button>
          {g.kind!=='conflict'&&<button id="geoRepair" onClick={()=>g.perform('repair',scope)}>預覽修復</button>}
        </div>
        <p>{g.kind==='conflict'?'請至保護或圖層查看限制。':'只修復「'+issues[g.kind]+'」。必要的周圍改動會另列格數，不會解除鎖定。'}</p>
      </>}
    </>}
  </>
}

function Compare({g}:{g:Geo}){
  const [save,hold]=useState(false)
  const [name,rename]=useState('保留 · '+g.preview!.layer!.name)
  const [bits,set]=useState(255)
  const p=g.preview!,total=count(p.changed)
  const allow=!!total&&(!p.outside||g.accepted)&&(!save||!!bits&&!!name.trim())&&!g.busy
  return <>
    <div className={css.scroll} id="geoResult">
      <h3>預覽 · {p.page==='expand'?'自然延伸':g.repairing?'修復'+issues[g.repairing.kind]:'地理連動'}</h3>
      <div className={css.summary}><strong id="geoChanged">{format(total)} 格變更</strong><span>{format(p.blocked)} 格保留或受阻</span></div>
      {!total&&<p>沒有可套用的變更。可檢查保護、手繪保留、作用範圍與連動項目。</p>}
      {p.page==='expand'&&<p>{p.expanded!.w} × {p.expanded!.h} 格 · 原世界{p.outside?'也有變更':'逐格保留'}</p>}
      <div className={css.actions}>
        {available(g).slice(0,3).map(({id,label})=><button key={id} id={'geoView-'+id} aria-pressed={g.view===id} onClick={()=>g.setView(id)}>{label}</button>)}
      </div>
      {g.view==='impact'&&<p>綠色為原範圍或新區域，黃色為銜接，橙色為範圍外連動，紅色為保護或受阻。灰藍區只供參考。</p>}
      {g.view==='terrain'&&<p>拖動地圖中央分隔線，比較兩側遊戲地格。</p>}
      {p.notes.map((msg,i)=><p key={i}>{msg}</p>)}
      {g.stats&&<>{!!g.stats.scores.length&&<Scores stats={g.stats}/>}
        <button id="geoProblems" onClick={()=>g.setView('problems')}>檢查接縫與診斷位置</button></>}
      <Check id="geoLock" label="同時建立命名生成保護區" value={save} onChange={hold}/>
      {save&&<>
        <input id="geoLockName" aria-label="保護區名稱" value={name} maxLength={72} onChange={ev=>rename(ev.target.value)}/>
        <div className={css.grid}>{fields.map((label,i)=><label key={i}>
          <input type="checkbox" checked={!!(bits&1<<i)} onChange={()=>set(bits^(1<<i))}/>{label}</label>)}</div>
        <p>只保護實際變更的地格，可至「保護」修改。</p>
      </>}
      {g.error&&<p role="alert">{g.error}</p>}
    </div>
    <div className={css.bar}>
      {!!p.outside&&<label className={css.warn}><input type="checkbox" id="geoAuthorize" checked={g.accepted} onChange={ev=>g.approve(ev.target.checked)}/>
        同意變更{p.page==='expand'?'原世界':'起點外'} {format(p.outside)} 格</label>}
      <div className={css.actions}>
        <button id="geoCancel" onClick={g.cancel}>取消</button>
        {!g.repairing&&g.page==='link'&&<button id="geoAgain" onClick={()=>{
          const next={...g.options,reroll:g.options.reroll+1}
          g.update(next);g.run(undefined,next)
        }}>再試一次</button>}
        <button className="primary" id="geoApply" disabled={!allow} onClick={()=>g.apply(save?name:undefined,bits)}>套用圖層</button>
      </div>
    </div>
  </>
}

export function GeoPanel({editor:e}:{editor:Editor}){
  const g=e.geo,s=e.sheet!,o=g.options
  if(g.busy)return <div className={css.scroll} role="status"><h3>{g.busy.label}</h3>
    <progress id="geoProgress" value={g.busy.value} max="1"/><button onClick={g.cancel} id="geoStop">取消計算</button></div>
  if(g.preview)return <Compare g={g}/>
  const options=Object.fromEntries(available(g).map(v=>[v.id,v.label])) as Record<View,string>
  return <>
    <div className={css.scroll} key={g.page}>
      <div className={css.actions}>{([['link','連動',Earth],['inspect','診斷',ScanSearch],['expand','延伸',Expand]] as const)
        .map(([page,label,Icon])=><button key={page} id={'geo-'+page} aria-pressed={g.page===page} onClick={()=>g.open(page)}><Icon size={15}/>{label}</button>)}</div>
      {s.w*s.h>localLimit&&g.page!=='expand'&&<p className={css.warn}>大型工程請先框選局部範圍，分析含周邊最多 299 區塊。</p>}
      {g.page==='link'?<Link g={g} s={s}/>:g.page==='expand'?<ExtendOptions value={g.extension} sheet={s} onChange={g.setExtension}/>:<>
        {g.stats&&<>
          <Select id="geoView" label="資料圖層" value={g.view} options={options} onChange={g.setView}/>
          <Scores stats={g.stats}/>
          <p id="geoEstimated">{g.stats.estimated?format(g.stats.estimated)+' 格缺少原始高程，採用推估值。':'陸地高程皆有紀錄。'}排水與氣候依目前地形計算。</p>
          {g.cache?.notes.map((msg,i)=><p key={i}>{msg}</p>)}
        </>}
        <Inspect g={g} s={s}/>
      </>}
      {g.page!=='expand'&&<Check id="geoPreserve" label="保留手繪與路徑" value={o.preserve} onChange={preserve=>g.update({...o,preserve})}/>}
      {(s.selection||s.named?.length)?<label className={css.row}>本次保留<select id="geoKeep" value={g.keep} onChange={ev=>g.setKeep(ev.target.value)}>
        <option value="">無額外保留</option>
        {s.selection&&<option value="selection">目前選區</option>}
        {s.named?.map((v,i)=><option value={'n'+i} key={i}>{v.name}</option>)}
      </select></label>:null}
      <p>鎖定圖層、群組、固定屬性與生成保護始終有效。套用會新增圖層，可整步復原。</p>
      <button onClick={()=>{e.go('select');e.selection.setTool('smart')}}>前往智慧選取 <CircleArrowRight size={14}/></button>
    </div>
    <div className={css.bar}>
      {g.error&&<p role="alert">{g.error}</p>}
      <div className={css.actions}><button onClick={()=>e.go('draw')}>返回筆刷</button>
      <button id="geoRun" className="primary" onClick={()=>g.run()}>{g.page==='inspect'?(g.cache?'重新分析':'分析目前地圖'):g.page==='expand'?'預覽自然延伸':'預覽地理連動'}</button></div>
    </div>
  </>
}
