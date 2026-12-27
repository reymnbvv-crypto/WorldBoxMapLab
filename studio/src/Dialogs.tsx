import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Download, ExternalLink, X } from 'lucide-react'
import { engine, format, type ExportInfo, type GameMap, type Snapshot } from './engine'
import css from './Dialogs.module.css'

function download(file:Blob,filename:string) {
  const href=URL.createObjectURL(file)
  const a=document.createElement('a')
  a.href=href
  a.download=filename
  a.click()
  setTimeout(()=>URL.revokeObjectURL(href),30000)
}
export function saveSettings(snapshot:Snapshot,name:string) {
  download(new Blob([JSON.stringify(snapshot,null,2)+'\n'],{type:'application/json'}),name+'.json')
}

export function Dialog({title,children,close,wide=false,locked=false}: {
  title:string,children:ReactNode,close:()=>void,wide?:boolean,locked?:boolean
}) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog aria-label={title} ref={ref} className={css.dialog+' '+(wide?css.wide:'')}
    onCancel={e=>{e.preventDefault();if(!locked)close()}}>
    <header><h2>{title}</h2>
      <button id="closeDialog" aria-label="關閉" disabled={locked} onClick={close}><X size={18}/></button>
    </header>
    <div className={css.body}>{children}</div>
  </dialog>
}

export function ExportDialog({target,close}: {target:GameMap,close:()=>void}) {
  const [name,setName]=useState(target.name)
  const [slot,setSlot]=useState('')
  const [folder,setFolder]=useState(true)
  const [local,setLocal]=useState(false)
  const [files,setFiles]=useState<File[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [done,setDone]=useState<{zip:Blob,filename:string}>()
  let info:ExportInfo|undefined, warning=''
  try {
    if (folder&&!slot) warning='請輸入要使用的存檔槽號碼。'
    else info=engine.world.exportInfo(target,name,folder?slot:null)
  } catch(e) {warning=String((e as Error).message)}
  async function submit(options:ExportInfo) {
    setBusy(true)
    setError('')
    try {
      const source=local?await engine.world.load(await engine.archive.read(files)):null
      const template=await engine.blankV17(source)
      const {zip,filename}=await engine.world.build(template,'terrain',null,target,options)
      download(zip,filename)
      setDone({zip,filename})
    } catch(e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }
  return <Dialog title="匯出世界存檔" close={close} locked={busy}>
    {done ? <div className={css.form}>
      <h3><CheckCircle2 size={18}/> 五個檔案已核對並封裝</h3>
      <p id="mapHint">{format(target.tiles.length)} 格地形一致 · 凍結 {format(target.ice.size)} 格 · 植被 {format(target.plantCount??0)} 筆</p>
      <p>{done.filename}</p>
      <button className="primary" onClick={()=>download(done.zip,done.filename)}><Download size={16}/>再次下載</button>
    </div> : <form className={css.form} onSubmit={e=>{e.preventDefault();if(info&&!busy)void submit(info)}}>
      <p>WorldBox v17 · {target.w} × {target.h} 格 · {format(target.plantCount??0)} 筆植被</p>
      <label>世界名稱<input id="worldName" required maxLength={64} value={name} onChange={e=>setName(e.target.value)}/></label>
      <div className={css.pair}>
        <label>ZIP 內容<select id="saveLayout" value={folder?'folder':'flat'} onChange={e=>setFolder(e.target.value==='folder')}>
          <option value="folder">完整存檔資料夾</option><option value="flat">五個檔案平放</option></select></label>
        {folder&&<label>存檔槽號碼<input id="saveSlot" required autoFocus inputMode="numeric" placeholder="例如 52" value={slot} onChange={e=>setSlot(e.target.value)}/></label>}
      </div>
      <label>空白範本<select id="saveTemplate" value={local?'local':'builtin'} onChange={e=>setLocal(e.target.value==='local')}>
        <option value="builtin">內建 v17 空白範本</option><option value="local">自選空白範本</option></select></label>
      {local&&<label>選擇一個 ZIP 或完整五個檔案<input type="file" multiple onChange={e=>setFiles(Array.from(e.target.files??[]))}/></label>}
      <p>{warning || (info?.prefix || 'ZIP 根目錄')+' · '+info?.filename}<br/>請先備份同名資料夾，解壓縮後再安裝存檔。</p>
      {error&&<p role="alert">{error}</p>}
      <button className="primary" id="confirmExport" disabled={busy||!info||(local&&!files.length)}>
        <Download size={16}/>{busy?'正在封裝並逐格核對…':'下載世界 ZIP'}</button>
    </form>}
  </Dialog>
}

export function HelpDialog({close}:{close:()=>void}) {
  return <Dialog title={'WorldBox 地圖工坊　v'+__STUDIO_VERSION__} close={close}>
    <div className={css.form}>
      <h3>4.5A 試用版</h3>
      <p>可生成世界、比較方案、用圖片建立地形，或預覽和套用水深。資料只在這個分頁運算。離開前請儲存設定檔，之後可從「檔案」重建地圖。</p>
      <dl className={css.keys}>{[
        ['任意倍率平移','直接拖曳'],['以游標為中心縮放','滾輪'],['適合視窗','0'],['格線','G'],
        ['鎖定地格／解除','點按／Esc'],['查詢／平移工具','V／H'],['專注模式','F'],['工作區','1／2／3'],
        ['儲存／載入設定','Ctrl + S／O'],['復原／重做','Ctrl + Z／Shift + Z'],
      ].map(([name,key])=><div key={key}><dt>{name}</dt><dd>{key}</dd></div>)}</dl>
      <p>高度校準、分區、其他地圖調整和讀取遊戲存檔，請使用 v0.16.0。試用版需透過網站開啟。</p>
      <a className="secondary" target="_blank" rel="noopener" href="../">開啟 v0.16.0 正式版<ExternalLink size={15}/></a>
    </div>
  </Dialog>
}
