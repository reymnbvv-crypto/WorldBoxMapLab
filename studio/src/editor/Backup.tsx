import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Archive, Clock3, Download, HardDrive, RotateCcw, Save, Trash2 } from 'lucide-react'
import { Dialog, download } from '../Dialogs'
import { addBackup, deleteBackup, listBackups, packProject, readBackup, unpackProject, type Version } from './storage'
import css from './Backup.module.css'

interface Props {
  revision: number
  create: ()=>unknown
  restore: (value:unknown)=>Promise<boolean>
  name: string
  notify: (s:string,error?:boolean)=>void
  visible: boolean
  onClose: ()=>void
  enabled: boolean
}

function bytes(n:number) {
  if (n < 1024) return n+' B'
  if (n < 1024**2) return (n/1024).toFixed(1)+' KiB'
  if (n < 1024**3) return (n/1024**2).toFixed(1)+' MiB'
  return (n/1024**3).toFixed(1)+' GiB'
}
function problem(e:unknown) {
  if (e instanceof DOMException && e.name==='QuotaExceededError')
    return '瀏覽器儲存空間不足。請先下載工程檔，再移除不需要的備份。'
  if (e instanceof Error && !(e instanceof DOMException) && !(e instanceof ReferenceError)) return e.message
  return '無法存取瀏覽器的本機儲存空間，請確認網站權限或直接下載工程檔。'
}
const filename = (v:Version)=>v.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,60)+'-'+v.id+'.wblab'

export function Backup({revision,create,restore,name,notify,visible,onClose,enabled}:Props) {
  const [recovery,setRecovery] = useState(0)
  const [versions,setVersions] = useState<Version[]>([])
  const [space,setSpace] = useState<StorageEstimate>()
  const [title,setTitle] = useState('')
  const [error,setError] = useState('')
  const [status,setStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const saved = useRef(0)
  const running = useRef(false)

  async function refresh() {
    const [rows,usage] = await Promise.all([listBackups(), navigator.storage?.estimate?.().catch(()=>undefined)])
    setVersions(rows)
    setSpace(usage)
  }
  async function run(task:()=>Promise<void>,automatic=false) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    setStatus('')
    try {
      await task()
    } catch (e) {
      const message = problem(e)
      setError(message)
      if (automatic) notify('自動備份失敗。'+message,true)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  function save(label?:string) {
    if (!enabled) return
    void run(async()=>{
      const blob = await packProject(await create())
      await addBackup(blob,name,label)
      saved.current = revision
      if (label) setTitle('')
      setStatus(label?'已保存「'+label+'」。':'已自動備份。')
      await refresh()
    },!label)
  }
  const automatic = useEffectEvent(()=>{
    if (enabled && saved.current !== revision) save()
  })
  useEffect(()=>{
    // 基底世界完成載入再提示，避免提示被啟動畫面遮住。
    if (name && recovery) {
      if (!visible) notify('本機有 '+recovery+' 份備份，可從「檔案 → 工程備份」還原。')
      setRecovery(0)
    }
  },[name,notify,recovery,visible])
  useEffect(()=>{
    let active = true
    // 啟動時只讀目錄，瀏覽器封鎖儲存時仍可正常編輯或另存檔案。
    void listBackups().then(rows=>{if (active) setRecovery(rows.length)}).catch(()=>{})
    const timer = window.setInterval(automatic,180000)
    return ()=>{active = false; window.clearInterval(timer)}
  },[])
  // 在對話框第一次顯示前標記讀取中，避免把尚未讀取的清單顯示成零份備份。
  useLayoutEffect(()=>{
    if (visible) void run(refresh)
  },[visible])

  if (!visible) return null
  const total = versions.reduce((sum,v)=>sum+v.size,0)
  const free = space?.quota ? Math.max(0,space.quota - (space.usage??0)) : null
  const low = free!==null && (free < 1024**2 || versions.some(v=>free<v.size))
  const stamp = (v:Version)=>new Date(v.time).toLocaleString('zh-TW',{hour12:false})
  const remove = (v:Version)=>{
    if (!confirm('刪除「'+v.title+'」的備份（'+stamp(v)+'）？刪除後無法復原。')) return
    void run(async()=>{
      await deleteBackup(v.id)
      await refresh()
      setStatus('已刪除這份備份。')
    })
  }
  const recover = (v:Version)=>{
    if (!confirm('還原「'+v.title+'」（'+stamp(v)+'）會取代目前工程，未儲存的修改將遺失。確定還原？')) return
    void run(async()=>{
      const data = await unpackProject(await readBackup(v.id))
      if (await restore(data)) onClose()
      else setError('未能還原備份，請檢查工程內容。')
    })
  }

  return <Dialog title="工程備份" close={onClose} locked={busy}>
    <section className={css.backups} aria-busy={busy}>
      <p>有修改時每 3 分鐘自動備份，所有工程共保留最近 5 份。手動命名的版本會另外保留。</p>
      <form onSubmit={e=>{e.preventDefault();if(title.trim()) save(title.trim())}}>
        <input type="text" id="backupTitle" aria-label="版本名稱" maxLength={60}
          placeholder="版本名稱，例如北岸定稿" value={title} onChange={e=>setTitle(e.target.value)}/>
        <button type="submit" id="saveBackup" className="primary" disabled={!enabled || busy || !title.trim()}>
          <Save size={16}/>保存版本
        </button>
      </form>
      {!enabled && !busy && <p>在「自由編輯」建立工程後即可保存版本。</p>}
      {error && <p role="alert">{error}</p>}
      {status && <span role="status">{status}</span>}
      <div className={css.summary}>
        <h3><HardDrive size={17}/>本機備份</h3>
        <span id="backupUsage">{busy && !versions.length ? '讀取中…' : versions.length+' 份 · '+bytes(total)}</span>
      </div>
      {versions.length ? <ul id="backupList">
        {versions.map(v=><li key={v.id} data-kind={v.kind}>
          <div className={css.caption}>
            <strong title={v.title}>{v.title}</strong>
            <small>{v.kind==='named' ? <Archive size={13}/> : <Clock3 size={13}/>}
              {v.kind==='named'?'手動':'自動'} · {stamp(v)} · {bytes(v.size)}</small>
            {v.kind==='named' && <small title={v.project}>{v.project}</small>}
          </div>
          <div className={css.actions}>
            <button className="secondary" disabled={busy} onClick={()=>recover(v)}><RotateCcw size={14}/>還原</button>
            <button title="下載工程檔" aria-label="下載工程檔" disabled={busy}
              onClick={()=>void run(async()=>download(await readBackup(v.id),filename(v)))}><Download size={17}/></button>
            <button title="刪除備份" aria-label="刪除備份" disabled={busy} onClick={()=>remove(v)}><Trash2 size={16}/></button>
          </div>
        </li>)}
      </ul> : <div className={css.empty}>{busy?'讀取中…':'目前沒有備份'}</div>}
      <footer>
        {free!==null && space?.quota && <p role={low?'alert':undefined}>
          網站儲存空間約剩 {bytes(free)}／{bytes(space.quota)}。{low && '空間不足，請先下載工程檔。'}
        </p>}
        <p>備份只保存在這個瀏覽器。清除網站資料或更換裝置前，請先下載工程檔。</p>
      </footer>
    </section>
  </Dialog>
}
