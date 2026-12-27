import { Dices, Plus, X, Play, Pause, Square, RotateCw } from 'lucide-react'
import { fields as attributes } from '../editor/area'
import { count } from '../editor/model'
import { ExtendOptions } from '../geo/ExtendOptions'
import { labels, modes as rebuildModes } from '../rebuild/plan'
import { choices } from './choices'
import { combinations, fields, levels, subjects, maxBatch, modes, newRules, targets, type Options, type Rule } from './recipes'
import { type Controller } from './useBatches'
import css from '../BatchDialog.module.css'

function Rules({b}:{b:Controller}) {
  const {rules,mode,randomize}=b.options
  const set=(i:number,r:Rule)=>b.update({rules:rules.map((x,j)=>j===i?r:x)})
  const unused=Object.keys(fields).find(k=>!rules.some(r=>r.key===k))
  const make=(key:string):Rule=>{
    const f=fields[key],min=f.min??0,max=f.max??100
    return {key,kind:f.options||mode==='cross'?'list':'range',
      values:f.options?Object.keys(f.options).slice(0,2).join(','):[min,max].join(',')}
  }
  return <>
    <p>{mode==='cross'?'每列用逗號分隔，依次組合。未列入的設定與世界種子保持相同。':'區間請填最小、最大值。清單會隨機取一項。'}</p>
    {rules.map((r,i)=>{
      const f=fields[r.key]
      return <div key={i} className={css.rule}>
        <select aria-label={'參數 '+(i+1)} id={'batchKey'+i} value={r.key} onChange={e=>set(i,make(e.target.value))}>
          {Object.entries(fields).map(([key,v])=><option key={key} value={key}
            disabled={rules.some((x,j)=>j!==i&&key===x.key)}>{v.label}</option>)}</select>
        <select aria-label="變動方式" id={'batchKind'+i} value={r.kind} onChange={e=>set(i,{...r,kind:e.target.value as Rule['kind']})}>
          {!f.options&&mode!=='cross'&&<option value="range">區間</option>}<option value="list">清單</option><option value="fixed">固定</option>
        </select>
        <button aria-label="刪除參數" onClick={()=>b.update({rules:rules.filter((_,j)=>j!==i)})}><X/></button>
        <input id={'batchValues'+i} aria-label={f.label+'數值'} maxLength={800} value={r.values} onChange={e=>set(i,{...r,values:e.target.value})}/>
        <small>{f.options?Object.entries(f.options).map(([k,v])=>k+' '+v).join('、'):f.min+'～'+f.max}</small>
      </div>
    })}
    {unused&&<button className="secondary" id="batchPlus" onClick={()=>b.update({rules:[...rules,make(unused)]})}><Plus/>新增參數</button>}
    {mode==='range'&&<label className={css.check}><input type="checkbox" checked={randomize}
      onChange={e=>b.update({randomize:e.target.checked})}/>同時更換世界種子</label>}
  </>
}

export function OptionsPanel({b}:{b:Controller}) {
  const {options:o,base,update,round,incomplete}=b
  const {plan:p,target}=o
  const custom=target==='world'||target==='selection'
  const cross=custom&&o.mode==='cross'
  const [n,error]=(()=>{try{return [combinations(o).count,''] as const}catch(e){return [0,(e as Error).message] as const}})()
  const choice=[2,3,4,5,6,10,20]
  const redraw=round?.rows.some(r=>r.recipe)&&round.sources.length===1
  const change=(v:Partial<typeof p>)=>update({plan:{...p,...v}})
  const pickMode=(mode:Options['mode'])=>update({mode,rules:newRules(mode)})
  return <>
    <fieldset disabled={!!b.busy} className={css.plan}>
      <label>生成範圍<select id="batchTarget" value={target}
        onChange={e=>update({target:e.target.value as Options['target'],mode:['local','nature','expand'].includes(e.target.value)?'quick':o.mode})}>{choices(targets)}</select></label>
      {target==='expand'?<>
        <ExtendOptions batch sheet={base.sheet} value={o.extension} onChange={extension=>update({extension})}/>
        <p>每案會取用新的延伸種子。預設只新增外圍，原圖逐格保留。</p>
      </>:<>
        {target==='nature'?<>
          <label>修飾項目<select id="batchSubject" value={o.nature.subject}
            onChange={e=>update({nature:{...o.nature,subject:e.target.value as keyof typeof subjects}})}>{choices(subjects)}</select></label>
          <label>修飾程度<select id="batchLevel" value={o.nature.level}
            onChange={e=>update({nature:{...o.nature,level:e.target.value as keyof typeof levels}})}>{choices(levels)}</select></label>
          <p>以各來源的作用中圖層引導，選區優先。成果另建生成圖層，其他手繪與鎖定內容維持原樣。修飾海岸時可取消固定海陸。</p>
        </>:custom?<label>產生方式<select id="batchMode" value={o.mode} onChange={e=>pickMode(e.target.value as Options['mode'])}>{choices(modes)}</select></label>:
          <p>依 5F 連動地形、河流和生態，每案使用不同種子，僅在選區內修改。大型工程含參考區最多 299 區塊。</p>}
        {target!=='world'&&<small>目前工程選取 {base.sheet.selection?count(base.sheet.selection).toLocaleString():0} 格 · 派生時沿用父案選區</small>}
        {custom&&<label>生成模式<select id="batchPlan" value={p.mode} onChange={e=>{
          const mode=e.target.value as typeof p.mode
          change({mode,keep:mode==='faithful'?7:mode==='guided'&&b.image?1:0})
        }}>{choices(rebuildModes)}</select></label>}
        <details className={css.locks} open={!!p.keep}>
          <summary>固定成果 · {attributes.filter((_,i)=>p.keep&(1<<i)).join('、')||'依圖層及保護區'}</summary>
          <div>{attributes.map((f,i)=><label key={i} className={css.check}>
            <input id={'batchKeep'+i} type="checkbox" checked={!!(p.keep&(1<<i))} onChange={()=>change({keep:p.keep^(1<<i)})}/>{f}</label>)}</div>
        </details>
        {target!=='nature'&&<label>手繪與路徑<select id="batchHand" value={p.policy} onChange={e=>change({policy:e.target.value as typeof p.policy})}>{choices(labels)}</select></label>}
        {target!=='nature'&&p.policy==='rebuild'&&<p className={css.alert}>允許改動尚未鎖定的手繪內容。原始工程在選用前維持不變。</p>}
        {custom&&o.mode!=='quick'&&<Rules b={b}/>}
      </>}
      {!cross&&<label>每個來源的候選數<select id="batchSize" value={choice.includes(o.count)?o.count:'other'}
        onChange={e=>update({count:e.target.value==='other'?12:+e.target.value})}>
        {choice.map(v=><option key={v} value={v}>{v} 張</option>)}<option value="other">自訂數量</option>
      </select></label>}
      {!cross&&<label className={css.custom}>自訂張數<input type="number" id="batchCount" value={o.count||''}
        min={1} max={maxBatch} onChange={e=>update({count:Number(e.target.value)})}/></label>}
      {error||n>maxBatch||n<1?<p className={css.alert}>{error||'每批 1～100 案。'}</p>:<p>每個來源 {n} 案{cross?' · 固定其他參數':''} · 本機逐張生成</p>}
    </fieldset>
    <div className={css.launch}>
      {b.busy==='generate'?<>
        <button id="pauseBatch" className="secondary" onClick={()=>b.stop(true)}><Pause/>暫停</button>
        <button id="stopBatch" className="primary" onClick={()=>b.stop()}><Square/>停止</button>
      </>:<>
        {!!incomplete.length&&<button id="resumeBatch" className="primary" disabled={!!b.busy} onClick={()=>b.start('continue')}><Play/>繼續 {incomplete.length} 案</button>}
        {round?.rows.some(r=>r.error)&&<button id="retryBatch" className="secondary" disabled={!!b.busy} onClick={()=>b.start('retry')}><RotateCw/>重試未完成案</button>}
        <button className="primary" id="startBatch" disabled={!!b.busy||!!error||n<1||n>maxBatch}
          onClick={()=>b.start('draw')}><Dices/>{redraw?'重抽未保留':'開始生成'} · {n}</button>
        {redraw&&<button id="newBatch" className="secondary" disabled={!!b.busy} onClick={()=>b.start('new')}><Plus/>從目前世界另開一批</button>}
        {!!b.picks.length&&<button className="secondary" disabled={!!b.busy} id="deriveBatch"
          onClick={()=>b.start('derive')}>從勾選的 {b.picks.length} 案派生 {b.picks.length*n} 案</button>}
      </>}
    </div>
  </>
}
