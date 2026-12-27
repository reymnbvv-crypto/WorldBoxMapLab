import { useState } from 'react'
import { ChevronDown, ShieldCheck } from 'lucide-react'
import { engine, format, selectedOf, type World } from '../engine'
import { fields } from '../editor/area'
import { count, type Sheet } from '../editor/model'
import { Check, Integer, Select, Slider } from '../settings/Fields'
import type { Settings } from '../settings/types'
import { composition, delta, initialPlan, labels, modes, mountain, origin, shift, sources, type Plan, type Trial } from './plan'
import shared from '../settings/Settings.module.css'
import css from './WorldOptions.module.css'

export function usePlan(world:World|null,sheet:Sheet|null) {
  const [local,set]=useState<{world:World|null,sheet:Sheet|null,plan:Plan}>()
  const initial=initialPlan(world?.snapshot.settings??engine.generate.defaults,sheet)
  const plan=local&&local.world===world&&local.sheet===sheet?local.plan:initial
  const patch=(next:Partial<Plan>)=>set({world,sheet,plan:{...plan,...next}})
  return {plan,patch,reset:()=>set(undefined),initial}
}
type Options=ReturnType<typeof usePlan>
interface Props extends Options {
  sheet:Sheet|null
  world:World
  baseline:Settings
  draft:Settings
  onFresh:(fresh:boolean)=>void
  geology:boolean
}
const instructions={
  guided:'保留原圖的主要構圖，依修改項目重算。',
  faithful:'先固定原海陸、高度與水深，仍可逐項解除。',
  free:'重新配置未保護的地形，保留鎖定區與指定項目。',
}
export function WorldOptions({sheet,world,baseline,draft,onFresh,plan:p,patch,initial,geology}:Props) {
  const c=world.snapshot.settings,source=origin(c,sheet)
  const selection=sheet?.selection&&count(sheet.selection)
  const changes=delta(baseline,draft)
  const coast=changes.some(k=>composition.includes(k)||k==='strict'||k==='mode')
  const height=changes.some(k=>mountain.includes(k))
  const blocked=p.keep&((coast?7:0)|(height?2:0)|(p.ocean!=='current'?4:0))
  const release=fields.filter((_,k)=>blocked&1<<k).join('、')
  const w=draft.width*64,h=draft.height*64,W=baseline.width*64,H=baseline.height*64
  const resized=w!==W||h!==H
  const [dx,dy]=shift(p,W,H,w,h)
  const held=fields.filter((_,k)=>p.keep&1<<k).join('、')
  return <div className={shared.panel+' '+css.top}>
    <div className={shared.segments} role="group" aria-label="生成目標">
      <button id="targetCurrent" aria-pressed={!p.fresh} onClick={()=>onFresh(false)}>調整目前世界</button>
      <button id="targetNew" aria-pressed={p.fresh} onClick={()=>onFresh(true)}>建立全新世界</button>
    </div>
    {p.fresh?<p className={shared.warning}>將以隨機構圖另建世界，套用後可復原。</p>:<>
      <div className={css.line}><b>{sources[source]}</b><span>{W} × {H} 格</span>
        {selection?<button className={css.tag} aria-pressed={p.selection} id="scopeSelect"
          onClick={()=>patch({selection:!p.selection,target:p.selection?'base':'layer'})}>{p.selection?'僅選區':'全圖'} · 切換</button>:null}
      </div>
      <div className={shared.segments} role="group" aria-label="生成模式">
        {(Object.keys(modes) as Plan['mode'][]).map(mode=><button key={mode} id={'mode-'+mode} aria-pressed={p.mode===mode}
          onClick={()=>patch({mode,keep:mode==='free'?0:mode==='faithful'?7:source==='image'?1:0})}>{modes[mode]}</button>)}
      </div>
      <details className={css.options} id="worldPreserve">
        <summary><ShieldCheck size={14}/><span>{held?'保留'+held:'依保護區與圖層鎖定'} · {p.target==='layer'&&!resized?'新增圖層':'更新底圖'}</span><ChevronDown size={14}/></summary>
        <div className={css.stack}>
          <p className={shared.hint}>{instructions[p.mode]}明確的保護與鎖定永遠優先。</p>
          <div className={css.keep}>{fields.map((f,i)=><Check key={f} id={'keepField'+i} value={!!(p.keep&1<<i)}
            label={f} ariaLabel={'保留'+f} onChange={()=>patch({keep:p.keep^(1<<i)})}/>)}</div>
          <Select id="handPolicy" label="手繪與既有圖層" value={p.policy} options={labels} onChange={policy=>patch({policy})}/>
          {p.policy==='rebuild'&&<p className={shared.warning}>允許替換範圍內未鎖定且可見的手繪內容。套用前請查看差異。</p>}
          <Select id="worldResult" label="結果保存" value={resized?'base':p.target} onChange={target=>patch({target})}
            disabled={resized} options={{base:'更新底圖',layer:'另建生成圖層'}}/>
          <p className={shared.hint}>可在預覽時另存變更前的世界版本。{p.target==='layer'&&!resized?'圖層保存變更地格，底圖與分析資料維持原狀。':''}</p>
        </div>
      </details>
      {!!blocked&&<p className={shared.warning}>保留{release}會限制這次調整。可逐項修改，或
        <button className={css.link} id="releaseFields" onClick={()=>patch({keep:p.keep&~blocked})}>解除{release}保留</button></p>}
      {resized&&<div className={css.stack}>
        <Select id="resizeMode" label="尺寸調整" value={p.method} onChange={method=>patch({method,dx:0,dy:0})}
          options={{scale:'重新取樣整張地圖',frame:'固定格距 · 擴充或裁切'}}/>
        {p.method==='frame'&&<>
          <div className={shared.row}>{w!==W&&<label>{w<W?'裁掉西側':'向西增加'}
            <Integer label="西側格數" max={Math.abs(w-W)} value={Math.abs(dx)} onChange={n=>patch({dx:n*Math.sign(w-W)})} unit="格"/></label>}
            {h!==H&&<label>{h<H?'裁掉南側':'向南增加'}
            <Integer label="南側格數" max={Math.abs(h-H)} value={Math.abs(dy)} onChange={n=>patch({dy:n*Math.sign(h-H)})} unit="格"/></label>}</div>
          <p className={shared.hint}>剩餘格數自東側與北側增減，新增範圍填入深海。</p>
        </>}
        <p className={shared.warning}>將同步調整底圖、手繪、路徑與保護範圍。{w*H!==h*W&&p.method==='scale'?'長寬比例已改變。':''}</p>
      </div>}
      {geology&&<details className={css.options}>
        <summary><span>河湖與水深</span><ChevronDown size={14}/></summary>
        <div className={css.stack}>
          <Check id="worldWater" value={p.water} label="允許生成河湖" onChange={water=>patch({water})}/>
          <Slider id="worldLakes" label="湖泊" value={p.lakes} disabled={!p.water} onChange={lakes=>patch({lakes})}/>
          <Select id="worldOcean" label="海洋水深" value={p.ocean} onChange={ocean=>patch({ocean})}
            options={{current:'沿用目前設定',natural:'自然海底',legacy:'距岸漸深'}}/>
          <p className={shared.hint}>詳細海底設定在「地圖調整 → 水深」。</p>
        </div>
      </details>}
      {source==='drawing'&&p.policy===initial.policy&&<p className={shared.hint}>要讓筆畫交給生成器，展開保留設定並選「允許重建未鎖定的手繪」。</p>}
    </>}
  </div>
}

export function PreviewInfo({trial:t,view,show,version,rename}:{trial:Trial,view:string,show:(id:string)=>void,version:string,rename:(name:string)=>void}){
  const v=selectedOf(t.world)
  const score=v.report??v
  return <div id="worldPreview" className={shared.panel+' '+css.preview}>
    <div className={css.line}><b>{t.plan.fresh?'建立全新世界':modes[t.plan.mode]}</b><span>{v.data.w} × {v.data.h} 格</span></div>
    <strong>變更 {format(t.changed)} 格</strong>
    <div className={css.line}><span>生成陸地率 {(100*v.t.landTotal/v.land.length).toFixed(1)}%</span><span>主要大陸 {v.t.counts[1]} 塊</span></div>
    <div className={shared.segments}>
      {[['terrain','遊戲地格'],['worldDiff','差異'],['worldLocks','保護衝突']].map(([key,name])=>
        <button key={key} id={'show-'+key} aria-pressed={view===key} onClick={()=>show(key)}>{name}</button>)}
    </div>
    <p className={shared.hint}>受保護 {format(t.blocked)} 格　手繪衝突 {format(t.conflicts)} 格</p>
    {!!t.conflicts&&<p className={shared.warning}>手繪所在的海陸已改變。本次採「{labels[t.plan.policy]}」。可返回修改保留設定，或在自由編輯選取後移動地形。</p>}
    {t.notes.map((note,i)=><p key={i} className={shared.warning}>{note}</p>)}
    {score.reasons.map(s=><p key={s} className={shared.warning}>{s}。未達必要條件的底圖無法匯出。</p>)}
    <div className={css.line}><b>{t.plan.target==='layer'?'另建生成圖層':'更新底圖'}</b><span>生成底圖評分 {score.score??'—'}</span></div>
    <p className={shared.hint}>可切換上方圖層檢查降雨、水系和高度。分析以生成底圖為準，遊戲地格含手繪與保護。</p>
    <label className={shared.field}>套用前另存世界版本（選填）
      <input className={shared.text} id="versionName" value={version} maxLength={60} placeholder="輸入名稱以建立本機備份" onChange={e=>rename(e.target.value)}/>
    </label>
  </div>
}
