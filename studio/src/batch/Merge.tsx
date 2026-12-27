import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Hand, PanelRight, ScanSearch } from 'lucide-react'
import { fields } from '../editor/area'
import { count, reader, type Sheet } from '../editor/model'
import { whole } from '../editor/selection'
import { useSelection } from '../editor/useSelection'
import { frame } from './compare'
import { Placement, SelectionTools } from './MergeControls'
import { MergeMap } from './MergeMap'
import { complete, material, mergePlan, type MergeJob, type MergePlan, type Message, type Review } from './mergeSpec'
import type { Surface } from './surface'
import css from './Merge.module.css'

type Props={
  target:Surface
  donor:Surface
  onSave:(sheet:Sheet,name:string,detail:string)=>Promise<void>
  onCancel:()=>void
}
const clean=(value:string)=>value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,64)
const format=(n:number)=>n.toLocaleString()

export function Merge(props:Props){
  return <Dialog key={props.target.id+'|'+props.donor.id} {...props}/>
}
function Dialog({target,donor,onSave,onCancel}:Props){
  const initial=useMemo(()=>({...donor.sheet,selection:donor.sheet.selection??whole(donor.sheet)}),[donor.sheet])
  const [source,select]=useState<Sheet>(initial)
  const [choosing,choose]=useState(true)
  const [pan,move]=useState(false)
  const [hidden,hide]=useState(false)
  const [plan,setPlan]=useState(()=>mergePlan(target.settings.seed))
  const [result,preview]=useState<Review>()
  const [message,report]=useState('')
  const [name,rename]=useState(()=>clean('組合 · '+target.name.slice(0,26)+' ＋ '+donor.name))
  const [guard,protect]=useState(0)
  const [accepted,accept]=useState(false)
  const [saving,save]=useState(false)
  const [busy,progress]=useState('')
  const running=useRef<Worker|null>(null)
  const notice=useRef<HTMLParagraphElement>(null)
  const read=useMemo(()=>reader(donor.sheet,donor.base),[donor])
  const q=useSelection(source,read,s=>{select(s);report('');return true},report,donor.base,choosing)
  const {offsets:[a,b]}=frame([target.sheet,donor.sheet])
  const origin={x:(q.box?.x0??0)+b.x-a.x,y:(q.box?.y0??0)+b.y-a.y}
  const changed=useMemo(()=>result?count(result.changed):0,[result])
  const blocked=useMemo(()=>result?count(result.blocked):0,[result])
  const consent=!!(result?.outside||result?.clipped)
  const stage=choosing?0:result?2:1
  const [title,headline]=[
    ['來源 · '+donor.name,'從來源選取地形'],
    ['底圖 · '+target.name,'對齊位置與屬性'],
    ['組合預覽','檢查變更'],
  ][stage]
  useEffect(()=>()=>running.current?.terminate(),[])
  useEffect(()=>{if(message)notice.current?.scrollIntoView({block:'nearest'})},[message])
  function change(delta:Partial<MergePlan>){
    setPlan(p=>({...p,...delta}))
    report('')
  }
  function back(){
    report('')
    accept(false)
    move(false)
    if(choosing){onCancel();return}
    if(result)preview(undefined)
    else choose(true)
  }
  function position(){
    if(!q.box||q.vertices||q.smart.busy)return
    change({transform:{...plan.transform,...origin}})
    choose(false)
    move(false)
  }
  function stop(){
    running.current?.terminate()
    running.current=null
    progress('')
  }
  function run(){
    if(running.current)return
    report('')
    accept(false)
    progress('準備來源與底圖')
    try{
      const worker=new Worker(new URL('./merge.worker.ts',import.meta.url),{type:'module'})
      running.current=worker
      worker.onmessage=({data}:MessageEvent<Message>)=>{
        if(running.current!==worker)return
        if('progress' in data){progress(data.progress);return}
        stop()
        if('error' in data)report(data.error)
        else {preview(data.review);move(false)}
      }
      worker.onerror=()=>{
        if(running.current===worker){stop();report('組合預覽未完成，請縮小選區後重試。')}
      }
      const job:MergeJob={target:material(target),donor:material({...donor,sheet:source},true),plan}
      worker.postMessage(job)
    }catch(e){stop();report((e as Error).message)}
  }
  const ready=!!changed&&!!clean(name)&&(!consent||accepted)&&!saving
  async function create(){
    if(!ready||!result)return
    report('')
    save(true)
    try{
      const label=clean(name)
      const sheet=complete(target.sheet,result,label,guard)
      await onSave(sheet,label,result.detail.slice(0,1000))
    }catch(e){report((e as Error).message)}
    finally{save(false)}
  }
  return <div id="mergePanel" className={css.shell} data-hidden={hidden}>
    <div className={css.main}>
      <div className={css.title}>
        <strong>{title}</strong>
        {!result&&<button onClick={()=>move(!pan)} aria-pressed={pan} title="切換平移工具"><Hand/>平移</button>}
        <button onClick={()=>hide(!hidden)} aria-pressed={!hidden} title="顯示或隱藏設定"><PanelRight/>{hidden?'設定':'收合'}</button>
      </div>
      <MergeMap target={target} donor={donor} source={source} q={q} choosing={choosing}
        result={result} plan={plan} pan={pan||!!busy} change={change}/>
    </div>
    <section className={css.side} hidden={hidden}>
      <div className={css.heading}>
        <b>{stage+1}／3</b><strong>{headline}</strong>
        <span>{format(result?changed:q.total)} 格</span>
      </div>
      <div className={css.scroll} key={stage}>
        {choosing?<SelectionTools q={q} restore={()=>{q.escape();select(initial);report('')}}/>:result?<div className={css.review}>
          <div className={css.summary}>
            <b id="mergeChanged">{format(changed)} 格變更</b>
            <span>{format(blocked)} 格保留或受阻</span>
            <span>區外連動 {format(result.outside)} 格</span>
            <span>超出底圖 {format(result.clipped)} 格</span>
          </div>
          {consent&&<label className={css.check+' '+css.warning}><input id="mergeConsent" type="checkbox" checked={accepted}
            onChange={e=>accept(e.target.checked)}/>
            確認{[result.outside?'連動區外 '+format(result.outside)+' 格':'',result.clipped?'略過超出底圖的 '+format(result.clipped)+' 格':''].filter(Boolean).join('，')}
          </label>}
          <p>拖曳分隔線查看遊戲地格，切換「變更與保護」查看寫入位置。</p>
          {!changed&&<p className={css.warning}>沒有可寫入的差異。請檢查選區、保留手繪及保護設定，或改用其他來源。</p>}
          {!!result.incompatible&&<p className={css.warning}>{format(result.incompatible)} 格屬性不相容，請檢查是否需一併取用海陸、高度、水系或重新生成生態。</p>}
          {!!result.missing&&<p>來源中 {format(result.missing)} 格缺少高程或水系資料。重建時會依現有地格推估。</p>}
          {result.notes.map((line,i)=><p key={i}>{line}</p>)}
          <details><summary>組合紀錄</summary><p>{result.detail}</p></details>
          <label>新候選名稱<input id="mergeName" maxLength={64} value={name} onChange={e=>rename(e.target.value)}/></label>
          <label className={css.check}><input id="mergeLock" type="checkbox" checked={!!guard} onChange={e=>protect(e.target.checked?255:0)}/>把變更格設為生成保護區</label>
          {!!guard&&<div className={css.bits}>{fields.map((f,i)=>
            <label className={css.check} key={i}><input type="checkbox" checked={!!(guard&1<<i)} onChange={()=>protect(guard^1<<i)}/>{f}</label>)}</div>}
          <p>差異會加入獨立圖層。底圖與來源候選都會保留。</p>
        </div>:<fieldset disabled={!!busy}>
          <Placement box={q.box!} origin={origin} plan={plan} s={target.sheet} change={change}/>
        </fieldset>}
        {message&&<p ref={notice} role="alert" className={css.warning}>{message}</p>}
      </div>
      {busy?<div className={css.actions}><span role="status">{busy}…</span><button className="secondary" onClick={stop}>取消運算</button></div>:
        <div className={css.actions}>
          <button id="mergeBack" className="secondary" disabled={saving} onClick={back}><ArrowLeft/>{choosing?'返回':'上一步'}</button>
          {choosing?<button className="primary" id="mergeNext" disabled={!q.total||q.smart.busy||!!q.vertices} onClick={position}>對齊底圖<ArrowRight/></button>:
            result?<button className="primary" id="mergeSave" disabled={!ready} onClick={()=>void create()}><Check/>{saving?'建立中…':'建立新候選'}</button>:
            <button className="primary" id="mergePreview" onClick={run}><ScanSearch/>預覽組合</button>}
        </div>}
    </section>
  </div>
}
