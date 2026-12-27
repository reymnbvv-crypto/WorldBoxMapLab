import { useRef } from 'react'
import { CheckCircle2, Download, Files, FolderOpen, Waves } from 'lucide-react'
import { Dialog } from '../Dialogs'
import { format } from '../engine'
import { diff, download, type Measured, type Report } from './codec'
import css from './Saves.module.css'

type Close = { close: () => void }
export function Picker({ world, read, close }: Close & { world?: Measured, read: (files: File[] | null) => void }) {
  const files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null)
  function select(input: HTMLInputElement) {
    const list = Array.from(input.files ?? [])
    input.value = ''
    if (list.length) read(list)
  }
  return <Dialog title={world ? '與另一份存檔逐格比對' : '開啟 WorldBox 存檔'} close={close}>
    <div className={css.stack} id="save-picker">
      {world && <p>目前為「{world.name}」，請選擇同樣是 {world.w} × {world.h} 格的存檔，核對地格、凍結狀態與已知植被。</p>}
      <div className={css.drop}>
        <p>拖入一個存檔資料夾、ZIP 或 map.wbox</p>
        <div><button id="save-pickFolder" className="primary" onClick={() => folder.current?.click()}><FolderOpen/>選擇資料夾</button>
          <button id="save-pickFiles" className="secondary" onClick={() => files.current?.click()}><Files/>選擇檔案</button></div>
        <input id="save-files" hidden type="file" multiple ref={files} accept=".zip,.wbox,.meta,.s3db,.png"
          onChange={event => select(event.target)}/>
        <input id="save-directory" hidden type="file" multiple ref={folder} {...{ webkitdirectory: '' }}
          onChange={event => select(event.target)}/>
      </div>
      <p>支援版本 16、17。單獨開啟 map.wbox 可檢視與比對。要原樣匯出版本 17，請一併選取 map.meta、map_stats.s3db、preview.png 和 preview_small.png。</p>
      {!world && <button id="save-blank" className="secondary" onClick={() => read(null)}>
        <Waves/>使用內建空白範本</button>}
      <p>檔案只在此裝置處理。瀏覽器顯示「上傳」是本機資料夾的讀取確認。開啟後可返回目前地圖，生成器的匯出範本不受影響。</p>
    </div>
  </Dialog>
}

export function Comparison({ result: d, close }: Close & { result: ReturnType<typeof diff> }) {
  return <Dialog title="逐格比對結果" close={close}>
    <div className={css.stack} id="save-result">
      <p>{d.from} → {d.to}</p>
      <h3 className={d.ice || d.changed ? css.warning : ''}>{format(d.total)} 格中，地格差異 {format(d.changed)}，凍結差異 {format(d.ice)}</h3>
      {d.examples.length ? <pre>差異位置（最多列出 8 格）{'\n'}{d.examples.join('\n')}</pre> : <p>地格與凍結狀態完全一致。</p>}
      <p>已知植被 {format(d.plants.before)} → {format(d.plants.after)} 格，位置或種類差異 {format(d.plants.changed)} 格</p>
      <p>只核對本版生成器已知植被的種類與位置。編號、動畫幀、其他物件與遊戲時間不列入比對。</p>
    </div>
  </Dialog>
}

export function Verification({ report, close }: Close & { report: Report }) {
  return <Dialog title="瀏覽器驗證通過" close={close}>
    <div className={css.stack} id="save-verification">
      <code>{report.filename}</code>
      <div>{report.lines.map(line => <div key={line} className={css.check}><CheckCircle2/>{line}</div>)}</div>
      <h3>放入遊戲（Windows）</h3>
      <p>請先備份。ZIP 內含平放的五個檔案，在下列路徑建立一個未使用的存檔槽資料夾（如 save52），再把五檔直接放入。若同名資料夾已存在，請換一個空槽，勿合併或覆寫。</p>
      <code>%USERPROFILE%\AppData\LocalLow\mkarpenko\WorldBox\saves</code>
      <p>本次僅核對檔案內容，尚未在遊戲中測試。</p>
      <button id="save-again" className="primary" onClick={() => download(report)}><Download/>再次下載 ZIP</button>
    </div>
  </Dialog>
}
