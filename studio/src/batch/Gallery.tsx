import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownWideNarrow, Check, Columns2, Layers, Maximize2, Pencil, RotateCcw, Star, X } from 'lucide-react'
import { engine, percent } from '../engine'
import { ScoreDetails } from './ScorePanel'
import { evaluate, ratings, type Rating } from './score'
import { drawSurface } from './compare'
import { description } from './recipes'
import { choices } from './choices'
import type { Row, Thumb } from './catalog'
import type { Controller } from './useBatches'
import css from '../BatchDialog.module.css'

const layouts={large:'大圖',medium:'中圖',small:'小圖',table:'表格'}
const filters={all:'全部候選',eligible:'達成條件',keep:'收藏',diverse:'多樣代表',rejected:'已淘汰'}
const layers={terrain:'遊戲地格',relief:'地勢著色',biomes:'群系分布'}
const order={index:'生成順序',total:'綜合評分',coast:'保留海岸',retained:'保留地格',diversity:'差異程度'}
function Card({b,row,index,rating,layer}:{b:Controller,row:Row,index:number,rating?:Rating,layer:Thumb}){
  const {info,keep,id}=row
  if(!info||!rating)return <section className={css.pending}>
    <span>{row.name}</span><p className={row.error?css.alert:''}>{row.error||'等待生成'}</p>
  </section>
  const {summary:s}=info,checked=b.chosen.includes(id),score=rating.total
  const parents=row.parents.map(key=>b.book.rounds.find(r=>r.rows.some(x=>x.id===key))).map((r,i)=>
    r?r.name+' · '+r.rows.find(x=>x.id===row.parents[i])?.name:'已移除的來源')
  return <article className={css.card} data-index={index} data-kept={!!keep} data-chosen={checked}>
    <div className={css.cardTop}>
      <label><input type="checkbox" aria-label={'勾選'+row.name} checked={checked}
        onChange={()=>b.toggle(id)}/><strong title={row.seed}>{row.name}　{row.seed}</strong></label>
      <button aria-label="重新命名" title="重新命名" disabled={!!b.busy} onClick={()=>{
        const name=prompt('候選名稱',row.name)?.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,64)
        if(name)b.patch(id,{name})
      }}><Pencil/></button>
      <button aria-label={keep?'取消收藏':'收藏'} title={keep?'取消收藏':'保留完整成果'} aria-pressed={!!keep} disabled={!!b.busy}
        onClick={()=>b.favorite(row)}><Star fill={keep?'currentColor':'none'}/></button>
    </div>
    <button className={css.picture} disabled={!!b.busy} aria-label={'放大'+row.name} onClick={()=>b.show('compare',[id])}>
      <img src={info.images[layer]} alt={row.name+' · '+layers[layer]}/><Maximize2/>
    </button>
    <div className={css.content}>
      <div className={css.result}><b>{score===null?'未評分':score.toFixed(1)+' 分'}</b>
        <span>{s.coverage==='region'?'分區 · ':''}{s.w} × {s.h} · {info.variant}</span></div>
      <p>陸地 {percent(s.land/(s.area.w*s.area.h))}　{s.coverage==='basic'?'僅基礎統計':'大陸 '+s.continents+'　島嶼 '+s.islands}</p>
      <p>陸路 {s.scores[1]??'—'}　水路 {s.scores[2]??'—'}　自然 {s.scores[4]??'—'}</p>
      {row.recipe&&<small>{description(row.recipe)}</small>}
      {!!parents.length&&<small>來自 {parents.join(' ＋ ')}</small>}
      {row.detail&&<small>{row.detail}</small>}
      <div className={css.tags}>{rating.tags.map(tag=><span key={tag}>{tag}</span>)}</div>
      {rating.conditions>0&&<small>條件 {rating.matched} / {rating.conditions}
        {b.book.config.road?' · 陸路 '+(rating.road??'不通'):''}{b.book.config.ship?' · 航道 '+(rating.ship??'不通'):''}</small>}
      {!!rating.reasons.length&&<p className={css.alert}>{rating.reasons.join('。')}</p>}
      {info.notes.map((s,i)=><small key={i}>{s}</small>)}
      <ScoreDetails summary={s} config={b.book.config}/>
    </div>
    <footer>
      <button disabled={!!b.busy} title={row.rejected?'恢復顯示':'淘汰，之後可復原'}
        onClick={()=>{
          if(keep&&!row.rejected&&!confirm('淘汰後不再保留這個位置，確定繼續？'))return
          b.patch(id,{rejected:!row.rejected,keep:false})
          if(checked)b.toggle(id)
        }}>{row.rejected?<><RotateCcw/>復原</>:<><X/>淘汰</>}</button>
      <button className="secondary" disabled={!!b.busy} onClick={()=>b.adopt(id)}><Check/>選用</button>
    </footer>
  </article>
}

function CurrentMap({base,layer}:{base:Controller['base'],layer:Thumb}){
  const holder=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const canvas=drawSurface(base,layer)
    holder.current!.replaceChildren(canvas)
    return ()=>{canvas.width=0;canvas.remove()}
  },[base,layer])
  return <div ref={holder} className={css.current} aria-label="目前世界"/>
}

export function Gallery({b}:{b:Controller}){
  const {book,round,picks}=b
  const [filter,list]=useState('all')
  const [sort,arrange]=useState('index')
  const [layer,view]=useState<Thumb>('terrain')
  const [size,resize]=useState('medium')
  const scores=useMemo(()=>ratings((round?.rows??[]).filter(r=>r.info&&!r.rejected)
    .map(r=>({id:r.id,summary:r.info!.summary})),book.config),[round,book.config])
  const ids=picks.map(r=>r.id)
  const rows=(round?.rows??[]).map((row,i)=>{
    const s=row.info?.summary
    const r=scores[row.id]??(s?evaluate(s,book.config):undefined)
    const v=!s||!r?null:sort==='total'?r.total:sort==='diversity'?r.diversity:sort==='coast'?s.coast:sort==='retained'?s.retained:s.scores[+sort]
    return {row,i,r,v}
  }).filter(({row,r})=>filter==='rejected'?row.rejected:!row.rejected&&(filter==='all'||
    (filter==='keep'?row.keep:filter==='eligible'?r&&!r.reasons.length:r?.tags.includes('多樣代表'))))
  if(sort!=='index')rows.sort((a,b)=>Number(!!a.r?.reasons.length)-Number(!!b.r?.reasons.length)||(b.v??-1)-(a.v??-1))
  return <main className={css.gallery}>
    <div className={css.tools}>
      <select id="batchFilter" aria-label="篩選" value={filter} onChange={e=>list(e.target.value)}>{choices(filters)}</select>
      <select id="batchLayer" aria-label="圖層" value={layer} onChange={e=>view(e.target.value as Thumb)}>{choices(layers)}</select>
      <label><ArrowDownWideNarrow/><select aria-label="排序" id="batchSort" value={sort} onChange={e=>arrange(e.target.value)}>
        {choices(order)}{engine.styles.axes.map((s,i)=><option key={s} value={i}>{s}</option>)}</select></label>
      <select aria-label="顯示大小" id="batchLayout" value={size} onChange={e=>resize(e.target.value)}>{choices(layouts)}</select>
      <span className={css.gap}/>
      <button className="secondary" id="batchCompare" disabled={!ids.length||ids.length>4||!!b.busy}
        onClick={()=>b.show('compare',ids)}><Columns2/>比較 {ids.length||''}</button>
      <button className="secondary" id="batchMerge" disabled={ids.length!==2||!!b.busy}
        onClick={()=>b.show('merge',ids)}><Layers/>組合</button>
    </div>
    {!!ids.length&&<div className={css.selected}><span>已選 {ids.length} 案</span>
      {picks.slice(0,4).map((r,i)=><button key={r.id} onClick={()=>b.toggle(r.id)}>{ids.length===2?(i?'來源':'底圖')+' · ':''}{r.name}<X size={13}/></button>)}
      <button onClick={()=>b.mark([])}>清除勾選</button></div>}
    <div className={css.scroll}>
      {!round&&<div className={css.initial}>
        <CurrentMap base={b.base} layer={layer}/>
        <h2>從目前的世界開始</h2>
        <p>每張候選都從同一份工程生成。<br/>保留喜歡的地形，勾選兩張即可組合。</p>
        <button className="secondary" id="batchInclude" disabled={!!b.busy} onClick={()=>b.include()}>將目前地圖加入候選</button>
      </div>}
      {round&&!rows.length&&<p className={css.initial}>這個篩選條件下沒有候選。可切換至其他分類。</p>}
      <div className={css.grid} data-layout={size}>
        {rows.map(({row,i,r})=><Card key={row.id} b={b} row={row} index={i} rating={r} layer={layer}/>)}
      </div>
    </div>
  </main>
}
