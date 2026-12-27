import { useRef, useState } from 'react'
import { ChevronDown, ClipboardPaste, Download, FolderOpen, Library, Trash2 } from 'lucide-react'
import { download } from '../Dialogs'
import { count } from './model'
import type { Clipboard } from './useClipboard'
import { assetFile, clipFile, libraryBytes, listAssets, readFragment, removeAsset, storeAsset, type Asset } from './clipStorage'
import css from './Clip.module.css'

const filename=(name:string)=>name.replace(/[\\/:*?"<>|]/g,'_')+'.wbclip'
const mib=(n:number)=>(n/1048576).toFixed(2)+' MiB'

export function ClipLibrary({clip}:{clip:Clipboard}) {
  const [assets,setAssets]=useState<Asset[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [name,setName]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const {item,store,notify}=clip
  const used=assets.reduce((n,r)=>n+r.size,0)
  async function run(task:()=>Promise<void>) {
    if(busy)return
    setBusy(true)
    setError('')
    try {await task()}
    catch(e) {
      setError(e instanceof DOMException||e instanceof ReferenceError?
        '無法存取素材，請檢查檔案與瀏覽器儲存權限，或先下載片段。':
        e instanceof Error?e.message.replaceAll('工程檔','地形片段'):'無法處理地形片段。')
    } finally {setBusy(false)}
  }
  async function refresh() {setAssets(await listAssets())}
  async function load(blob:Blob) {
    const c=await readFragment(blob)
    store(c)
    notify('已載入「'+c.name+'」。按貼上預覽放置。')
  }
  function erase(a:Asset) {
    if(!confirm('刪除素材「'+a.name+'」？刪除後無法復原。'))return
    void run(async()=>{await removeAsset(a.id);await refresh()})
  }
  return <>
    <div className={css.summary}>
      <div className={css.heading}><strong id="clipName">{item?.name??'剪貼簿為空'}</strong>{item&&<span>{item.w} × {item.h} 格</span>}</div>
      {item?<p>{count(item.mask).toLocaleString()} 格 · {item.layers.filter(l=>l.kind==='layer').length} 圖層 · {item.zones.length} 個保護區</p>:
        <p>可跨世界貼上。關閉分頁前可保存素材或下載 .wbclip。</p>}
    </div>
    <input type="file" id="clipFile" accept=".wbclip" hidden ref={file} onChange={e=>{
      const f=e.target.files?.[0]
      e.target.value=''
      if(f)void run(()=>load(f))
    }}/>
    <div className={css.actions}>
      <button id="clipImport" disabled={busy} onClick={()=>file.current?.click()}><FolderOpen/>匯入片段</button>
      <button id="clipExport" disabled={busy||!item} onClick={()=>item&&run(async()=>download(await clipFile(item),filename(item.name)))}>
        <Download/>下載片段</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <details id="clipLibrary" onToggle={e=>{if(e.currentTarget.open)void run(refresh)}}>
      <summary><Library size={15}/>本機素材庫<span>{mib(used)}／{mib(libraryBytes)}</span><ChevronDown size={14}/></summary>
      <div className={css.library}>
        <form className={css.row} onSubmit={e=>{
          e.preventDefault()
          if(item&&name.trim())void run(async()=>{
            await storeAsset(item,name.trim())
            setName('')
            await refresh()
          })
        }}>
          <input id="assetName" aria-label="素材名稱" placeholder="素材名稱" value={name} maxLength={48} onChange={e=>setName(e.target.value)}/>
          <button type="submit" id="assetSave" disabled={busy||!item||!name.trim()}>保存片段</button>
        </form>
        {used>.75*libraryBytes&&<p className={css.warn}>素材庫剩餘 {mib(libraryBytes-used)}，請先下載重要片段。</p>}
        {assets.map(a=><div className={css.asset} key={a.id} data-asset={a.id}>
          <div><strong title={a.name}>{a.name}</strong><small>{a.w} × {a.h} 格 · {Math.ceil(a.size/1024)} KiB</small></div>
          <button disabled={busy} title="載入剪貼簿" aria-label="載入剪貼簿" onClick={()=>run(async()=>load(await assetFile(a.id)))}>
            <ClipboardPaste/></button>
          <button disabled={busy} title="下載素材" aria-label="下載素材" onClick={()=>run(async()=>download(await assetFile(a.id),filename(a.name)))}>
            <Download/></button>
          <button disabled={busy} title="刪除素材" aria-label="刪除素材" onClick={()=>erase(a)}><Trash2/></button>
        </div>)}
        <p>素材僅存在這個瀏覽器，清除網站資料也會清除素材。分享檔案前請檢查圖層與保護名稱。</p>
      </div>
    </details>
  </>
}
