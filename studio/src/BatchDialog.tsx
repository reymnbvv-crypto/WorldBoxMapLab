import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ChevronLeft, Download, GalleryHorizontalEnd, Import, LoaderCircle, PanelLeft, Star, Trash2, X } from 'lucide-react'
import { download } from './Dialogs'
import type { Plan } from './rebuild/plan'
import { useBatches, type Controller } from './batch/useBatches'
import { bytes, estimated } from './batch/catalog'
import { formats, type Format } from './batch/exports'
import { asMap } from './batch/runtime'
import { Compare } from './batch/ComparePanel'
import { Merge } from './batch/Merge'
import { ScorePanel } from './batch/ScorePanel'
import { OptionsPanel } from './batch/OptionsPanel'
import { Gallery } from './batch/Gallery'
import { choices } from './batch/choices'
import css from './BatchDialog.module.css'

type Tab='plan'|'score'|'files'
function Output({b,save}:{b:Controller,save:(signal:AbortSignal)=>Promise<void>}) {
  const [format,set]=useState<Format>('project')
  const [t,scope]=useState('picked')
  const input=useRef<HTMLInputElement>(null)
  const rows=b.round?.rows??[]
  const items=t==='round'?rows.filter(r=>!r.rejected&&r.info):t==='kept'?b.kept:b.picks
  const size=estimated(b.book)
  return <section className={css.files}>
    <h3>跨工程取用</h3>
    <button className="secondary" id="batchAddCurrent" disabled={!!b.busy} onClick={()=>b.include()}>加入目前地圖</button>
    <button className="secondary" disabled={!!b.busy} onClick={()=>input.current?.click()}><Import/>從工程加入一張</button>
    <input type="file" id="batchImport" ref={input} hidden accept=".wblab,.json" onChange={e=>{
      const f=e.target.files?.[0];e.target.value='';if(f)b.include(f)
    }}/>
    <p>匯入工程的目前地圖，勾選後切換批次即可跨工程比較與組合。</p>
    <h3>保存進度</h3>
    <p>候選資料約 {bytes(size)}，另計當前世界與編輯歷史。整份工程解壓後上限 192 MiB。</p>
    {size>128*1024*1024&&<p className={css.alert}>候選資料較大，建議分批匯出工程後再移除已保存的批次。</p>}
    <button className="secondary" id="saveBatchProject" disabled={!!b.busy} onClick={()=>b.storeProject(save)}><Archive/>儲存含全部候選的工程</button>
    <h3>分批匯出</h3>
    <label>範圍<select value={t} id="batchOutputScope" onChange={e=>scope(e.target.value)}>
      <option value="picked">已勾選 · {b.picks.length} 案</option><option value="round">本批未淘汰</option><option value="kept">本批收藏</option>
    </select></label>
    <label>檔案<select id="batchFormat" value={format} onChange={e=>set(e.target.value as Format)}>{choices(formats)}</select></label>
    <p>{format==='report'?'包含生成設定及比較報告。完整圖層與手繪請另存候選工程。':
      format==='game'?'每案使用內建空白範本，先驗證五檔再打包。請解開外層 ZIP，分別安裝並備份舊存檔。':
      format==='png'?'依遊戲地格輸出原始尺寸。':'每案獨立保存地格、路徑和圖層，不附其他候選。'}</p>
    <button className="primary" id="batchExport" disabled={!items.length||!!b.busy} onClick={()=>b.output(format,items)}>
      <Download/>準備 {items.length} 案</button>
    {b.outputs.map((f,i)=><button className={css.link} key={i} onClick={()=>download(f.file,f.name)}>
      <Download/>{f.name} · {bytes(f.file.size)}</button>)}
    {!!b.outputs.length&&!b.busy&&<button onClick={()=>b.files([])}>清除下載清單</button>}
    {b.round&&<button id="clearBatch" disabled={!!b.busy} className={css.delete} onClick={b.remove}><Trash2/>刪除這一批</button>}
  </section>
}
export default function BatchDialog({plan,close,save}:{plan:Plan,close:()=>void,save:(signal:AbortSignal)=>Promise<void>}) {
  const ref=useRef<HTMLDialogElement>(null)
  const b=useBatches(plan,close)
  const {stage,book,round,busy}=b
  const [tab,select]=useState<Tab>('plan')
  const [panel,toggle]=useState(true)
  const mobile=()=>window.innerWidth<=800
  useEffect(()=>{
    const modal=ref.current!
    modal.showModal()
    return ()=>modal.close()
  },[])
  useEffect(()=>{if(!busy&&round&&mobile()&&tab==='plan')toggle(false)},[busy,round?.id])
  const maps=useMemo(()=>stage?.items.map(({row,value})=>asMap(value,row.id,row.name)),[stage])
  const scoring={config:book.config,onChange:(config:typeof book.config)=>b.save({...book,config})}
  return <dialog ref={ref} className={css.dialog} aria-label="批量生成" onCancel={e=>{e.preventDefault();b.leave()}}>
    <header className={css.heading}>
      {!stage&&<button id="batchPanel" title="顯示或收合設定" aria-label="設定" onClick={()=>toggle(!panel)}><PanelLeft/></button>}
      <h2><GalleryHorizontalEnd/>候選世界</h2>
      {round&&!stage&&<select id="batchRound" aria-label="切換批次" value={round.id} disabled={!!busy}
        onChange={e=>b.save({...book,active:e.target.value})}>
        {book.rounds.map(r=><option key={r.id} value={r.id}>{r.name} · {r.rows.filter(c=>c.info).length}/{r.rows.length}</option>)}</select>}
      {!stage&&<span className={css.source}>{b.base.sheet.name} · {b.base.sheet.w} × {b.base.sheet.h} 格</span>}
      <span className={css.gap}/>
      {!stage&&<button className={css.archive} disabled={!!busy} onClick={()=>{select('files');toggle(true)}}><Archive/><span>保存與匯出</span></button>}
      <button id="closeDialog" aria-label={stage?'返回':'關閉'} disabled={!!busy&&busy!=='generate'} onClick={()=>{
        if(!stage&&busy==='generate'){b.stop();close()}else b.leave()
      }}>{stage?<ChevronLeft/>:<X/>}</button>
    </header>
    {stage&&maps?(stage.type==='merge'?<Merge target={maps[0]} donor={maps[1]} onSave={b.merge} onCancel={()=>b.display(undefined)}/>:
      <Compare maps={maps} onClose={()=>b.display(undefined)} onSelect={b.adopt} {...scoring}
        summaries={Object.fromEntries(stage.items.map(i=>[i.row.id,i.row.info!.summary]))}
        onMerge={(a,c)=>b.display({type:'merge',items:[a,c].map(id=>stage.items.find(item=>item.row.id===id)!)})}/>)
    :<div className={css.workspace} data-panel={panel}>
      <aside className={css.side} hidden={!panel}>
        <nav>{([['plan','批量生成'],['score','評分篩選'],['files','保存匯出']] as const).map(([id,name])=>
          <button id={'batch-'+id} key={id} aria-pressed={tab===id} onClick={()=>select(id)}>{name}</button>)}</nav>
        <div className={css.settings} key={tab}>
          {tab==='plan'?<>
            {round&&<p>重抽沿用本批來源。新批次可從目前世界或勾選案開始。</p>}
            <OptionsPanel b={b}/>
          </>:tab==='score'?<ScorePanel {...scoring}/>:<Output b={b} save={save}/>}
        </div>
        <button className={css.mobileBack} onClick={()=>toggle(false)}>查看候選</button>
      </aside>
      <Gallery b={b}/>
    </div>}
    {(!stage||busy||b.error)&&<footer className={css.status} role="status">
      {busy?<LoaderCircle className={css.spin}/>:<Star/>}
      <span className={b.error?css.alert:''}>{b.error||b.message||'點圖檢視完整地格，勾選 2～4 張比較。星號會保留完整成果。'}</span>
      {busy&&<button onClick={()=>b.stop()}>取消</button>}
      {!stage&&!!b.kept.length&&<button onClick={()=>b.mark(b.kept.map(c=>c.id))}>勾選本批收藏 · {b.kept.length}</button>}
    </footer>}
  </dialog>
}
