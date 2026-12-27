import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, CircleStop, Dices, Maximize2, Minimize2, Star, Trash2 } from 'lucide-react'
import { create } from 'zustand'
import { engine, percent, randomSeed, type Candidate, type Snapshot } from './engine'
import type { Settings } from './settings/types'
import { run } from './worker'
import { Dialog } from './Dialogs'
import css from './BatchDialog.module.css'

type Row = {candidate?:Candidate,keep?:boolean,error?:string}
interface Collection {
  base:string
  rows:Row[]
  count:number
}
const useCollection=create<Collection>(()=>({base:'',rows:[],count:3}))

function baseSettings(settings:Settings) {
  const base={...settings,seed:''}
  delete base.adjust
  delete base.workshop
  const adjust=settings.adjust
  if (adjust && (adjust.shelfSeed || adjust.riverSeed))
    base.adjust={...adjust,bridgeLine:0,islands:[]}
  return base
}
function Thumb({image}:{image:ImageData}) {
  const ref=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>ref.current?.getContext('2d')?.putImageData(image,0,0),[image])
  return <canvas ref={ref} width={image.width} height={image.height}/>
}

export function BatchDialog({settings,close,onSelect}:{
  settings:Settings,close:()=>void,onSelect:(s:Snapshot)=>void
}) {
  const base=baseSettings(settings)
  const id=JSON.stringify(base)
  const collection=useCollection()
  const {count}=collection
  const rows=collection.base===id ? collection.rows : []
  const [order,sort]=useState('index')
  const [layer,view]=useState('terrain')
  const [expanded,expand]=useState(-1)
  const [active,setActive]=useState(-1)
  const [message,report]=useState('')
  const controller=useRef<AbortController|null>(null)
  const kept=rows.filter(row=>row.keep).length
  const running=active!==-1
  const update=(rows:Row[])=>useCollection.setState({rows,base:id})
  useEffect(()=>()=>controller.current?.abort(),[])
  function stop() {
    controller.current?.abort()
    setActive(-1)
    report('已停止，可選用已完成的世界。')
  }
  async function start() {
    const queue=new AbortController()
    controller.current=queue
    const extra=rows.slice(count).filter(row=>row.keep)
    const slots=Array.from({length:count},(_,i)=>rows[i]?.keep ? rows[i] : extra.shift()??{})
    const used=new Set([settings.seed,...rows.map(row=>row.candidate?.snapshot.settings.seed)])
    update(slots.slice())
    expand(-1)
    const time=performance.now()
    for (let i=0;i<count;i++) {
      if (slots[i].keep) continue
      setActive(i)
      report('正在生成第 '+(i+1)+' 張，共 '+count+' 張。')
      try {
        let seed=randomSeed()
        while (used.has(seed)) seed=randomSeed()
        used.add(seed)
        const candidate=await run({kind:'candidate',settings:{...base,seed}},queue.signal)
        if (queue.signal.aborted) return
        slots[i]={candidate}
      } catch(e) {
        if (queue.signal.aborted) return
        slots[i]={error:e instanceof Error ? e.message : String(e)}
      }
      // 等待下一張期間，保留玩家剛勾選或取消的候選。
      const latest=useCollection.getState().rows
      update(slots.map((row,j)=>j!==i&&latest[j]?.candidate?latest[j]:row))
    }
    setActive(-1)
    report('完成 '+slots.filter(s=>s.candidate).length+' / '+count+' 張 · '+((performance.now()-time)/1000).toFixed(1)+' 秒')
  }
  const value=(v?:Candidate)=>!v ? -3 : v.reasons.length ? -2 : (order==='total'?v.total:v.scores[+order])??-1
  const cards=rows.map(({candidate,keep,error},i)=>({i,candidate,keep,error}))
  if (order!=='index') cards.sort((a,b)=>value(b.candidate)-value(a.candidate))
  return <Dialog title="批量生成" close={close} wide>
    <div className={css.bar}>
      <label>張數<select id="batchSize" disabled={running} value={count} onChange={e=>useCollection.setState({count:+e.target.value})}>
        {[2,3,4,5,6].map(n=><option key={n} disabled={n<kept}>{n}</option>)}
      </select></label>
      <label>圖層<select id="batchLayer" value={layer} onChange={e=>view(e.target.value)}>
        <option value="terrain">遊戲地格</option><option value="relief">地勢著色</option>
        {settings.environment&&<option value="biomes">群系分布</option>}
      </select></label>
      <label>排序<select id="batchSort" value={order} onChange={e=>sort(e.target.value)}>
        <option value="index">生成順序</option><option value="total">綜合分數</option>
        {engine.styles.axes.map((axis,i)=><option key={i} value={i}>{axis}</option>)}
      </select></label>
      <div>
        <button id="clearBatch" className="secondary" disabled={running||!rows.length}
          onClick={()=>{update([]);expand(-1);report('')}}><Trash2 size={15}/>清空</button>
        {running?<button id="stopBatch" className="secondary" onClick={stop}><CircleStop/>停止</button>:
          <button id="startBatch" className="primary" disabled={kept>=count} onClick={()=>void start()}>
            <Dices/>{kept?'重抽未保留':'開始生成'}</button>}
      </div>
    </div>
    <p className={css.message} role="status">{message||'沿用目前設定，逐張抽取新種子。已放置的島嶼、重塑與水深調整不會套用到新世界。'}</p>
    <div className={css.grid}>
      {cards.map(({i,candidate:v,keep,error})=>v?
        <article key={i} className={expanded===i?css.large:''} data-index={i} data-kept={!!keep}>
          <div className={css.row}>
            <strong>{i+1}　{v.snapshot.settings.seed}</strong>
            <button className={css.keep} aria-pressed={!!keep} disabled={!keep&&kept>=count}
              onClick={()=>update(rows.map((row,j)=>i===j?{...row,keep:!keep}:row))}>
              <Star size={14} fill={keep?'currentColor':'none'}/>{keep?'已保留':'保留'}</button>
          </div>
          <button className={css.picture} aria-label={(expanded===i?'縮小':'放大')+v.snapshot.settings.seed}
            onClick={()=>expand(expanded===i?-1:i)}>
            <Thumb image={v.images[layer]??v.images.terrain}/>{expanded===i?<Minimize2/>:<Maximize2/>}
          </button>
          <p>陸地 {percent(v.ratio)} · 大陸 {v.count} 塊 · 次要島嶼 {v.islands} 座</p>
          <p role={v.reasons.length?'alert':undefined}>{v.reasons.join('。')||
            '陸路 '+(v.scores[1]??'—')+'　水路 '+(v.scores[2]??'—')+'　自然 '+(v.scores[4]??'—')}</p>
          <div className={css.row}>
            <span>{engine.generate.names[v.snapshot.variant]} · {v.reasons.length?'未達條件':v.total==null?'未評分':v.total.toFixed(1)+' 分'}</span>
            <button className="secondary" onClick={()=>{stop();onSelect(v.snapshot)}}><Check/>選用</button>
          </div>
        </article>:
        <article key={i} className={css.wait} data-active={active===i}>
          {error??('第 '+(i+1)+' 張 · '+(active===i?'生成中…':running?'等待中':'未生成'))}
        </article>)}
    </div>
  </Dialog>
}
