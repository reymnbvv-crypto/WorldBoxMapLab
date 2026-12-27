import { useEffect, useRef, useMemo } from 'react'
import { ChevronDown, Dices, Sparkles, Undo2, X } from 'lucide-react'
import { useStudio } from '../../store'
import { selectedOf } from '../../engine'
import { codec } from '../../saves/codec'
import { activeLayer, composite, count, visible, type Sheet } from '../model'
import { visit } from '../constraints'
import { fields } from '../area'
import { Settings } from './Settings'
import { Preserve, Simple } from './Simple'
import { install, reasons, views, type View } from './display'
import { names, steps } from './types'
import type { Nature } from './useNature'
import { sketches, type Preview } from './recipe'
import css from './Nature.module.css'

function Attributes({value,change,id}:{value:number,change:(n:number)=>void,id:string}) {
  return <div className={css.fields}>
    {fields.map((f,i)=><label key={i}><input type="checkbox" id={id+'-'+i} checked={!!(value&(1<<i))}
      disabled={value===(1<<i)} onChange={()=>change(value^(1<<i))}/>{f}</label>)}
    <button onClick={()=>change(255)}>全選</button>
    <button onClick={()=>change(255^value||255)}>反選</button>
  </div>
}

// 候選縮圖共用差異範圍。世界很大時仍可看見一小段山稜或河道，主畫布不改視角。
function frame(sheet:Sheet,items:Preview[]){
  const {w,h}=sheet
  let x=w,y=h,b=-1,t=-1
  for(const item of items)visit(item.diff,w,i=>{
    const a=i%w,c=h-1-Math.floor(i/w)
    x=Math.min(a,x);y=Math.min(c,y);b=Math.max(b,a);t=Math.max(t,c)
  })
  if(b<0)return {x:0,y:0,w,h}
  const margin=Math.max(6,Math.ceil(Math.max(b-x,t-y)*.1))
  x=Math.max(0,x-margin);y=Math.max(0,y-margin)
  return {x,y,w:Math.min(w,b+1+margin)-x,h:Math.min(h,t+1+margin)-y}
}
function Candidate({p,sheet,index,n,rect}:{p:Preview,sheet:Sheet,index:number,n:Nature,rect:ReturnType<typeof frame>}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const world=useStudio(s=>s.current)
  useEffect(()=>{
    if(!world||!canvas.current)return
    const image=codec.palette.render(composite(install(sheet,p.layer),selectedOf(world).data))
    const ctx=canvas.current.getContext('2d')!
    const {x,y,w,h}=rect,k=Math.min(176/w,112/h)
    ctx.clearRect(0,0,176,112)
    ctx.imageSmoothingEnabled=false
    ctx.drawImage(image,x,y,w,h,(176-w*k)/2,(112-h*k)/2,w*k,h*k)
    image.width=0
  },[p,sheet,world,rect])
  return <button id={'nature-candidate-'+index} onClick={()=>n.pick(index)} disabled={n.busy||n.fixedHere&&index!==n.state?.index}
    aria-pressed={index===n.state?.index} title={n.fixedHere?'重抽其餘區域後可切換候選':count(p.diff).toLocaleString()+' 格變更'}>
    <canvas width="176" height="112" ref={canvas}/>候選 {index+1}
  </button>
}

function Compare({nature:n,sheet,warnings}:Props) {
  const p=n.preview,items=n.state?.previews
  const rect=useMemo(()=>frame(sheet,items??[]),[sheet,items])
  if(!p||!items)return null
  return <div className={css.results} id="nature-results">
    <div className={css.thumbs}>
      {items.map((v,i)=><Candidate key={i} rect={rect} p={v} sheet={sheet} index={i} n={n}/>)}
    </div>
    <div className={css.modes}>
      {(Object.keys(views) as View[]).filter(v=>n.advanced||['result','original','split','diff'].includes(v)).map(v=><button id={'nature-view-'+v} key={v}
        aria-pressed={n.mode===v} onClick={()=>n.view(v)}>{views[v]}</button>)}
    </div>
    {!n.advanced&&<Preserve nature={n}/>}
    {n.fixedHere&&<p>已固定這張候選的部分地形。重抽其餘區域後可切換候選。</p>}
    <div className={css.line}>
      <strong id="nature-changed" data-count={n.changed}>變更 {n.changed.toLocaleString()} 格</strong>
      <span>推估 {p.estimated.toLocaleString()} 格</span>
    </div>
    {!n.changed&&!!p.affected&&<p>本次結果與原圖相同。可以改變強度、調整作用範圍或重抽。</p>}
    {n.mode==='diff'&&<p>洋紅色標出差異，包含地格下方的高程與水系。</p>}
    {n.mode==='height'&&<p>高處偏黃，低地偏綠。移到地圖查看實際或推估高程。</p>}
    {n.mode==='blocked'&&<p>藍色為保留範圍，紅色為屬性衝突。指向地格查看原因。</p>}
    {p.reasons.some(Boolean)&&<details open={n.mode==='blocked'}>
      <summary>保護與限制 · {count(p.blocked).toLocaleString()} 格<ChevronDown size={14}/></summary>
      {!n.advanced&&<div className={css.line}><button id="nature-view-blocked" aria-pressed={n.mode==='blocked'}
        onClick={()=>n.view(n.mode==='blocked'?'result':'blocked')}>查看保護衝突</button></div>}
      {p.reasons.map((v,i)=>v?<div key={i} className={css.line}>{reasons[i]}<span>{v.toLocaleString()} 格</span></div>:null)}
    </details>}
    {p.messages.map(m=>warnings||!p.affected?<p key={m} className={css.alert}>{m}</p>:null)}
  </div>
}

type Props={sheet:Sheet,nature:Nature,warnings:boolean}
const brushes={guide:'引導',keep:'固定',free:'自由',erase:'解除'} as const
export function NaturePanel(props:Props) {
  const {nature:n,sheet:s}=props
  const scroll=useRef<HTMLDivElement>(null)
  const first=n.state?.previews[0]
  useEffect(()=>{if(first&&scroll.current)scroll.current.scrollTop=0},[first])
  const r=n.recipe
  if(!r)return null
  const l=activeLayer(s)
  const {hasMask}=n
  function toggle(ids:string[]) {
    if(!r)return
    const on=ids.every(id=>r.sources.includes(id))
    const sources=on?r.sources.filter(id=>!ids.includes(id)):[...new Set([...r.sources,...ids])]
    n.patch({sources,scope:r.scope==='paint'?'paint':sources.length?'around':'all'})
  }
  const namesOf=steps.filter(step=>r.options.enabled[step]).map(k=>names[k]).join('、')
  return <section id="nature-panel" className={css.panel}>
    <header className={css.header}><Sparkles size={16}/><b>自然化</b>
      <span title={l.name}>{n.editing?'重調 · '+l.name:'新增生成圖層'}</span>
      <div className={css.switch} role="group" aria-label="自然化模式">
        <button id="nature-simple" aria-pressed={!n.advanced} onClick={()=>n.switchMode(false)}>簡易</button>
        <button id="nature-advanced" aria-pressed={n.advanced} onClick={()=>n.switchMode(true)}>進階</button>
      </div>
    </header>
    <div ref={scroll} className={css.scroll}>
      {n.locked&&<p className={css.alert}>請先顯示並解鎖圖層和群組，或另建生成圖層。</p>}
      {n.editing&&n.stale&&<p id="nature-stale" className={css.alert}>引導來源已變動。已保留上次地形，預覽後可更新。</p>}
      <Compare {...props}/>
      <fieldset disabled={n.busy} className={css.controls}>
        {!n.advanced?<Simple nature={n} sheet={s}/>:<>
        <details className={css.sources}>
          <summary>引導來源與範圍<span>{r.sources.length?'已選 '+r.sources.length+' 層':'可見底圖'}</span><ChevronDown size={14}/></summary>
          <p>地形來自可見合成圖。只改指定圖層與底圖，其他手繪、鎖定及生成保護區優先保留。</p>
          <div className={css.layers}>
            {s.layers.map(a=>{
              if(n.editing&&a===l)return null
              const group=a.kind==='group',ids=group?s.layers.filter(x=>x.parent===a.id&&visible(s,x)&&(!n.editing||x!==l)).map(x=>x.id):[a.id]
              return <label key={a.id} data-member={!!a.parent}><input type="checkbox" data-source={a.id}
                disabled={!visible(s,a)||!ids.length} checked={!!ids.length&&ids.every(id=>r.sources.includes(id))}
                onChange={()=>toggle(ids)}/><span>{a.name}</span>
                <small>{!visible(s,a)?'隱藏':a.locked?'鎖定':group?'群組':a.path?'路徑':a.recipe?'生成':'地格'}</small></label>
            })}
          </div>
          <div className={css.line}>
            <button onClick={()=>n.patch({sources:[],scope:'all'})}>僅底圖</button>
            <button onClick={()=>n.patch({sources:s.layers.filter(a=>a.kind==='layer'&&visible(s,a)&&(!n.editing||a!==l)).map(a=>a.id)})}>所有可見</button>
          </div>
          <label className={css.line}>作用範圍<select id="nature-scope" value={r.scope} onChange={e=>n.patch({scope:e.target.value as typeof r.scope})}>
            <option value="all">{s.selection?'目前選區':'整張地圖'}</option>
            <option value="around">引導來源周圍</option><option value="paint">只處理塗抹區</option>
          </select></label>
          <label className={css.line}>影響半徑<input type="range" min="1" max="256" value={r.radius} onChange={e=>n.patch({radius:+e.target.value})}/>
            <input id="nature-radius" type="number" min="1" max="256" value={r.radius} onChange={e=>n.patch({radius:Math.max(1,Math.min(256,Math.round(+e.target.value)))})}/> 格</label>
          {n.editing&&r.area&&<div className={css.line}>沿用原範圍 {count(r.area).toLocaleString()} 格
            <button onClick={()=>n.patch({area:s.selection})}>改用{!s.selection?'全圖':'目前選區'}</button></div>}
          <p>有選區時僅處理交集，羽化會降低邊緣變化。調整時保留範圍外的結果。</p>
          <b>允許修改的屬性</b>
          <Attributes value={r.fields} change={fields=>n.patch({fields})} id="nature-field"/>
          <label><input id="nature-special" type="checkbox" checked={r.special} onChange={()=>n.patch({special:!r.special})}/>允許改變特殊地格</label>
        </details>
        <details className={css.guides} open={n.mode==='guide'||undefined}>
          <summary>引導與保留筆刷<span>{brushes[n.brush]} · {n.size} 格</span><ChevronDown size={14}/></summary>
          <div className={css.modes}>
            {(Object.keys(brushes) as (keyof typeof brushes)[]).map(b=><button id={'nature-'+b} key={b}
              aria-pressed={n.brush===b} onClick={()=>n.select(b)}>{brushes[b]}</button>)}
          </div>
          {n.brush==='guide'&&<label className={css.line}>引導地貌
            <select id="nature-intent" value={n.intent} onChange={e=>n.setIntent(+e.target.value)}>
              {Object.entries(sketches).map(([k,name])=><option key={k} value={k}>{name}</option>)}
            </select></label>}
          {n.brush==='guide'&&!!n.intent&&<p>先草繪{sketches[n.intent]}，預覽時才長出地形。會開啟相關模組，仍遵守屬性與保護限制。</p>}
          <p>左鍵標記地格，右鍵移動視角。<br/>紅色固定、金色引導、綠色自由生成。解除可清除標記。</p>
          <label className={css.line}>直徑<input type="range" min="1" max="257" value={n.size} onChange={e=>n.resize(+e.target.value)}/>
            <input id="nature-size" min="1" max="257" type="number" value={n.size} onChange={e=>n.resize(Math.max(1,Math.min(257,Math.round(+e.target.value))))}/> 格</label>
          <label className={css.line}>保留程度<input id="nature-amount" type="range" min="1" max="99" value={n.amount}
            disabled={n.brush!=='guide'} onChange={e=>n.setAmount(+e.target.value)}/><strong>{n.keep<0?'解除':n.keep+'%'}</strong></label>
          <Attributes value={n.fields} change={n.setFields} id="nature-keep-field"/>
          <div className={css.line}><button id="nature-fill" disabled={!s.selection} onClick={()=>n.paint()}>標記選區</button>
            <button disabled={!n.canUndo} onClick={n.undo}><Undo2 size={13}/>上一筆</button>
            <button aria-pressed={n.mode==='guide'} onClick={()=>n.view(n.mode==='guide'?'result':'guide')}>遮罩</button></div>
          <p>先選候選，再固定滿意的區域並重抽。轉存會一併套用目前候選，使用固定標記，未固定時使用選區。</p>
          <div className={css.line}>
            <button id="nature-zone" disabled={!s.selection&&!hasMask} onClick={()=>n.apply('zone')}>轉長期保護區</button>
            <button id="nature-manual" disabled={!s.selection&&!hasMask} onClick={()=>n.apply('manual')}>另存手繪層</button>
          </div>
        </details>
        <Settings value={r.options} onChange={options=>n.patch({options})} reroll={key=>n.run(key)}/>
        <div className={css.seed}>
          <label className={css.line}>自然化種子<input id="nature-seed" maxLength={48} value={r.seed}
            onChange={e=>n.patch({seed:e.target.value.replace(/[\u0000-\u001F\u007F]/g,'')})}/></label>
          <p>{steps.filter(k=>r.options.enabled[k]).map(k=>names[k]+' '+r.turns[k]).join(' · ')}{r.options.enabled.mountain?' · 支脈 '+r.turns.branches:''}</p>
          <button onClick={()=>n.view(n.mode==='height'?'result':'height')} aria-pressed={n.mode==='height'}>檢視推估高度</button>
        </div>
        </>}
        {l.recipe&&<div className={css.line}>
          <button id="nature-new" disabled={n.pending} onClick={n.editing?n.fresh:n.cancel}>{n.editing?'另建生成圖層':'重調原圖層'}</button>
          <button id="nature-flatten" disabled={!n.editing||n.locked||n.pending} onClick={n.flatten}>轉為手繪圖層</button>
        </div>}
      </fieldset>
    </div>
    <footer className={css.actions}>
      <div className={css.line}><span title={namesOf} role="status">{n.busy?n.progress:n.preview?(n.advanced?'可固定滿意的部分再重抽':'套用後可復原'):namesOf}</span>
        <label>候選<select id="nature-count" disabled={n.busy} value={n.number} onChange={e=>n.setNumber(+e.target.value)}>
          {[1,2,3,4].map(i=><option value={i} key={i}>{i}</option>)}</select></label>
      </div>
      <div className={css.line}>
        <button id="nature-cancel" title="取消預覽與引導標記 (Esc)" onClick={n.cancel}><X size={14}/>取消</button>
        {(n.preview?n.advanced:n.editing)&&<button id="nature-reroll" disabled={n.busy||n.locked} onClick={()=>n.run('all')}><Dices size={15}/>{hasMask&&!n.advanced?'重抽其餘':'重抽'}</button>}
        {n.preview?<button className="primary" id="nature-apply" disabled={n.busy||n.locked||!n.preview.affected&&!n.changed}
          onClick={()=>n.apply()}>{n.editing?'更新圖層':'套用'}</button>:
          <button className="primary" id="nature-preview" disabled={n.busy||n.locked} onClick={()=>n.run()}><Sparkles size={15}/>{n.busy?'運算中':'預覽'}</button>}
      </div>
    </footer>
  </section>
}
