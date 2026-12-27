import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Download, X } from 'lucide-react'
import { engine, format, type ExportInfo, type GameMap, type Snapshot } from './engine'
import { specialTiles } from './editor/catalog'
import css from './Dialogs.module.css'
import guide from './generated/guide.json'

const install=<div className={css.install}><p>Windows 存檔目錄</p>
  <code>{String.raw`%USERPROFILE%\AppData\LocalLow\mkarpenko\WorldBox\saves`}</code>
  <p>先備份，解壓至空的存檔槽資料夾。確認 map.wbox 直接位於該資料夾，請勿合併或覆寫其他世界。</p>
</div>


export function download(file:Blob,filename:string) {
  const href=URL.createObjectURL(file)
  const a=document.createElement('a')
  a.href=href
  a.download=filename
  a.click()
  setTimeout(()=>URL.revokeObjectURL(href),30000)
}
export function saveSettings(snapshot:Snapshot,name:string) {
  const limit=snapshot.settings.terrain||snapshot.settings.workshop?engine.terrain.fileLimit:65536
  let file=new Blob([JSON.stringify(snapshot,null,2)+'\n'],{type:'application/json'})
  if (file.size>limit) file=new Blob([JSON.stringify(snapshot)],{type:'application/json'})
  if (file.size>limit) throw Error('設定超過讀取上限，請減少自訂分區或個別重算紀錄後再儲存。')
  download(file,name+'.json')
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

export function ExportDialog({target,close,edited}: {target:GameMap,close:()=>void,edited?:boolean}) {
  const [name,setName]=useState(target.name)
  const [slot,setSlot]=useState('')
  const [folder,setFolder]=useState(true)
  const [local,setLocal]=useState(false)
  const [files,setFiles]=useState<File[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [done,setDone]=useState<{zip:Blob,filename:string}>()
  const extras=useMemo(()=>specialTiles(target.map,target.tiles),[target])
  let info:ExportInfo|undefined, warning=''
  try {
    if ((target.plantCount??0)>180000) warning='植被超過 180,000 筆，請先移除部分植被或隱藏圖層。'
    else if (folder&&!slot) warning='請輸入要使用的存檔槽號碼。'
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
      {install}
      <button className="primary" onClick={()=>download(done.zip,done.filename)}><Download size={16}/>再次下載</button>
    </div> : <form className={css.form} onSubmit={e=>{e.preventDefault();if(info&&!busy)void submit(info)}}>
      {edited&&<p>匯出自由編輯的底圖與所有可見圖層。隱藏的圖層與操作歷史只保留在工程檔。</p>}
      <p>WorldBox v17 · {target.w} × {target.h} 格 · {format(target.plantCount??0)} 筆植被</p>
      {extras.length>0&&<details id="specialTiles" className={css.extras}>
        <summary>含 {extras.length} 種樣本地格，共 {format(extras.reduce((n,t)=>n+t.count,0))} 格 · 檢視明細</summary>
        <p>這些地格出現在 v17 存檔樣本中，遊戲載入後的效果仍待確認。只寫入地格，不會額外建立城市、農夫或建築。</p>
        {extras.map(t=><p key={t.code}>{t.label}（{t.code}）× {format(t.count)}</p>)}
      </details>}
      <label>世界名稱<input id="worldName" required maxLength={64} value={name} onChange={e=>setName(e.target.value)}/></label>
      <div className={css.pair}>
        <label>ZIP 內容<select id="saveLayout" value={folder?'folder':'flat'} onChange={e=>setFolder(e.target.value==='folder')}>
          <option value="folder">完整存檔資料夾</option><option value="flat">五個檔案平放</option></select></label>
        {folder&&<label>存檔槽號碼<input id="saveSlot" required autoFocus inputMode="numeric" placeholder="例如 52" value={slot} onChange={e=>setSlot(e.target.value)}/></label>}
      </div>
      <label>空白範本<select id="saveTemplate" value={local?'local':'builtin'} onChange={e=>setLocal(e.target.value==='local')}>
        <option value="builtin">內建 v17 空白範本</option><option value="local">自選空白範本</option></select></label>
      {local&&<>
        <label>選擇一個 ZIP 或完整五個檔案<input type="file" id="templateFiles" multiple onChange={e=>setFiles(Array.from(e.target.files??[]))}/></label>
        <label>或選擇完整存檔資料夾<input type="file" id="templateDirectory" multiple ref={el=>{el?.setAttribute('webkitdirectory','')}}
          onChange={e=>setFiles(Array.from(e.target.files??[]))}/></label>
        <p>請使用沒有生物、建築或文明的 v17 空白存檔。{files.length?'已選取 '+files.length+' 個檔案。':''}</p>
      </>}
      <p>{warning || (info?.prefix || 'ZIP 根目錄')+' · '+info?.filename}<br/>請先備份同名資料夾，解壓縮後再安裝存檔。</p>
      {error&&<p role="alert">{error}</p>}
      <button className="primary" id="confirmExport" disabled={busy||!info||(local&&!files.length)}>
        <Download size={16}/>{busy?'正在封裝並逐格核對…':'下載世界 ZIP'}</button>
    </form>}
  </Dialog>
}

export function HelpDialog({close,prompts}:{close:()=>void,prompts?:(()=>void)}) {
  return <Dialog title={'WorldBox 地圖工坊　v'+__STUDIO_VERSION__} close={close}>
    <div className={css.form}>
      <h3>5G · 網頁版</h3>
      <p>「批量」可從目前地圖或選區產生多案。固定海陸後，可用「組合實驗」交叉比較山脈種子與盛行風。按星號保存完整成果，勾選後可繼續派生。儲存含候選的工程可保留批次、評分及未完成的工作。</p>
      <p>點圖檢視地格，勾選二至四案同步比較。先勾底圖、再勾來源，按「組合」即可移植選區。從「保存與匯出」加入另一份工程，切回原批次即可跨圖組合。先預覽再存成新候選，選用後可復原。</p>
      <p>自由編輯時用左鍵繪製、右鍵移動視角。手繪疊在生成底圖上，最小 1 × 1 格。儲存工程會包含編輯歷史與可用的匯入原圖，分享前可改用「儲存設定檔」。本機備份可從「檔案 → 工程備份」還原。</p>
      <p>使用「選取」框選後，筆刷只影響範圍內的地格。Shift 增加、Alt 扣除、兩者並按取交集。保護區可分開限制手繪與生成。剪貼簿可以跨世界貼上或另存 .wbclip 素材。</p>
      <p>「選區 → 智慧」可依地貌選取，動態命名選區在你確認後才更新。「地理 → 連動」會預覽山河銜接、氣候與生態。「診斷」分析目前可見的圖層，可個別修復。「延伸」預設固定原世界。</p>
      <p>「筆刷」可選地格、設定高程、水深、群系、植被、冰雪與混合權重，支援 1 至 257 格。地格庫可搜尋遊戲代碼，筆刷預設可另存 .wbbrush。</p>
      <p>在「世界生成」直接調整匯入、空白或已編輯的世界。選保留項目後預覽，確認差異才套用。另建圖層只保存變更，重算底圖則會更新地理分析。</p>
      <p>畫好地形或選取後按「自然化」，挑候選並保留滿意區域、重抽其餘。切到進階可細調六個項目、管理範本、轉手繪層及長期保護。</p>
      <p>從左側選山脈或河流，在地圖上依序落點。拖動控制點調整路線，雙擊或按 Enter 套用。回到筆刷面板選取路徑圖層，即可再次編輯。可關閉地理合理性提示，保護設定仍有效。</p>
      <dl className={css.keys}>{[
        ['任意倍率平移','直接拖曳'],['以游標為中心縮放','滾輪'],['適合視窗','0'],['格線','G'],
        ['鎖定地格／解除','點按／Esc'],['查詢／平移工具','V／H'],['專注模式','F'],['工作區','1／2／3／4'],
        ['矩形／套索／多邊形／魔術棒','M／L／P／W'],['全選／解除／反選','Ctrl + A／D／Shift + I'],
        ['複製／剪下／貼上','Ctrl + C／X／V'],['複製至新層／移動變形','Ctrl + J／T'],
        ['微調／每次移動十格','方向鍵／Shift + 方向鍵'],['確認放置／取消','Enter／Esc'],
        ['快捷筆刷','Shift + 1～9'],['刪除控制點','Delete'],['筆刷／擦除／吸管','B／E／I'],['筆刷大小','[ ／ ] 或 Shift ＋ 滾輪'],['取消一筆','Esc'],['儲存／開啟','Ctrl + S／O'],['復原／重做','Ctrl + Z／Shift + Z'],
      ].map(([name,key])=><div key={key}><dt>{name}</dt><dd>{key}</dd></div>)}</dl>
      <p>在「檔案」讀取與比較存檔、查看統計或製作範例。「圖片匯入」的進階匯入支援高度和圖例。生成後在「地圖調整」選取分區、重算地形或保護已完成的區域。</p>
      {prompts&&<button className="secondary" id="guidePrompts" onClick={prompts}>開啟 AI 圖片提示詞</button>}
      <div className={css.guide}>
        {guide.map(({title,lines})=><details key={title}>
          <summary>{title}</summary>
          {lines.map((line,i)=><p key={i}>{line}</p>)}
          {title.includes('Windows')&&install}
        </details>)}
      </div>
    </div>
  </Dialog>
}
