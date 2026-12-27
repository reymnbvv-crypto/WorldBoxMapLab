import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Box, Download, FolderOpen, Layers, LocateFixed, Maximize2, Minimize2 } from 'lucide-react'
import { engine } from '../engine'
import { Viewport, type ViewportProps } from '../viewport/Viewport'
import { codec, download, verify, type SaveDocument, type Measured, type Mode, type Report, type Source } from './codec'
import { Overview } from './Stats'
import css from './Saves.module.css'

interface Props {
  data: SaveDocument
  close: () => void
  open: () => void
  stats: (world: Measured) => void
  compare: (world: Measured) => void
  showReport: (report: Report) => void
  run: (message: string, action: () => Promise<void>) => void
}

function notice(source: Source, mode: Mode) {
  if (source.demo) return '此圖供練習平移、縮放和查詢。開啟本機存檔可檢查地形編碼。'
  if (source.version === 16) return '版本 16 可檢視與比對。請在遊戲中另存為版本 17 再匯出。'
  if (source.missing.length) return '請重新選取完整資料夾，缺少 ' + source.missing.join('、') + '。'
  if (!source.writable) return '無法保留原始索引或缺少摘要，本次僅供檢視。'
  if (mode === 'B') return '沙地 (3, 7)、低土 (25, 9)、山地 (8, 31) 各一格。'
  if (mode === 'blank') return '以目前範本建立全深海、無文明的世界。'
  if (source.template) return '空白範本已確認。原樣往返保留原始資料，可能含玩家資訊。也可選擇測試地圖。'
  return '重編地形並保留原始附檔及玩家資料。修改測試需要全深海空白範本。'
}

export function Viewer({ data: { source, preview }, close, open, stats, compare, showReport, run }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<Mode>('A')
  const [size, setSize] = useState(0)
  const [report, setReport] = useState<Report>()
  const [layer, setLayer] = useState(source.demo ? 'demo' : 'terrain')
  const [full, setFull] = useState(false)
  const [focusCell, focus] = useState<ViewportProps['focusCell']>()
  const [cursor, inspect] = useState({ x: null as number | null, y: null as number | null, detail: '' })
  const world = useMemo(() => mode === 'A' || source.demo ? source :
    codec.world.testWorld(source, mode, codec.world.sizes[size]), [mode, size, source])
  const terrain = useMemo(() => codec.palette.render(world), [world])
  const layers = [source.demo ? { id: 'demo', label: '範例地圖' } : { id: 'terrain', label: '遊戲地格' }]
  if (mode === 'A' && preview) layers.push({ id: 'original', label: '存檔原圖' })
  const marked = !world.demo && codec.world.markers.every(([x, y, name]) => world.map[world.tiles[y * world.w + x]] === name)
  const writable = !source.demo && source.writable
  const tile = cursor.x == null || cursor.y == null ? '' : world.map[world.tiles[cursor.y * world.w + cursor.x]]

  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  function change(kind: Mode, index: number) {
    setMode(kind)
    setSize(index)
    setLayer('terrain')
    setReport(undefined)
    focus(undefined)
  }
  function describe(x: number, y: number) {
    const i = y * world.w + x
    return engine.palette.info(world.map[world.tiles[i]]).label + (world.ice.has(i) ? ' ❄' : '')
  }
  function exportZip() {
    if (source.demo || !source.writable) return
    run('正在封裝、重讀並逐格比對…', async () => {
      const result = await verify(source, mode, codec.world.sizes[size], world)
      download(result)
      setReport(result)
      showReport(result)
    })
  }
  return <dialog ref={dialog} id="saveWorkspace" className={css.workspace} aria-label="存檔檢視"
    onKeyDown={e => {
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && !(e.target instanceof HTMLSelectElement)) {
        e.preventDefault()
        setFull(v => !v)
      }
    }}
    onCancel={e => { e.preventDefault(); if (full) setFull(false); else close() }}>
    <header>
      <button id="returnStudio" onClick={close} aria-label="返回目前地圖"><ArrowLeft/><span>返回目前地圖</span></button>
      <div><strong id="save-name" title={world.name}>{world.name}</strong>
        <span className={css.badge}>{source.demo ? '範例地圖' : mode === 'A' ? '版本 ' + source.version : '匯出預覽'}</span>
      </div>
      <button id="save-another" onClick={open} aria-label="開啟其他存檔"><FolderOpen/><span>開啟其他存檔</span></button>
      <button id="save-full" onClick={() => setFull(!full)} title="專注模式 (F)" aria-pressed={full}>
        {full ? <Minimize2/> : <Maximize2/>}
      </button>
    </header>
    <div className={css.body}>
      <div className={css.map}>
        <Viewport idPrefix="save-" source={layer === 'original' && preview ? preview : terrain}
          resetKey={size * 3 + ['A', 'B', 'blank'].indexOf(mode)} pan={false}
          layer={layer} layers={layers} onLayer={setLayer} focusCell={focusCell}
          legend={source.demo ? '示意資料 · 點選查詢地格' : '存檔內的 preview.png · 讀值仍依地格資料'} describe={describe}
          onInspect={(x, y, detail) => inspect({ x, y, detail })}/>
        <div className={css.status} title={tile}>
          <span>X　{cursor.x ?? '—'}</span><span>Y　{cursor.y ?? '—'}</span>
          <span id="save-tile">{cursor.detail || '點選鎖定地格'}</span>
          {tile && <code>{tile}</code>}
        </div>
      </div>
      <aside hidden={full}>
        <Overview world={world} more={() => stats(world)}/>
        <section>
          <div className={css.heading}><h2><Box/>存檔驗證</h2>
            <span id="save-ready" className={writable ? css.ready : ''}>{writable ? '可匯出' : '唯讀'}</span>
          </div>
          <p id="save-notice">{notice(source, mode)}</p>
          {writable && <>
            <label>輸出內容<select id="save-mode" value={mode} onChange={e => change(e.target.value as Mode, size)}>
              <option value="A">A · 原樣往返</option>
              <option value="B" disabled={!source.template}>B · 三格標記</option>
              <option value="blank" disabled={!source.template}>全深海空白世界</option>
            </select></label>
            {mode !== 'A' && <label>區塊尺寸<select id="save-size" value={size} onChange={e => change(mode, Number(e.target.value))}>
              {codec.world.sizes.map(([w, h], i) => <option key={i} value={i}>{w} × {h}　{w * 64} × {h * 64}</option>)}
            </select></label>}
          </>}
          {marked && <button id="save-locate" className="secondary" onClick={() =>
            focus({ x: 3, y: 7, frame: { x: 14, y: 18, width: 40, height: 45 } })}><LocateFixed/>定位三格</button>}
          {writable ? <button id="save-export" className="primary" onClick={exportZip}><Download/>驗證並下載 ZIP</button>
            : <button className="primary" onClick={open}><FolderOpen/>開啟存檔</button>}
          {report && <button id="save-report" className={css.link} onClick={() => showReport(report)}>檢視驗證報告</button>}
          {!source.demo && <button className="secondary" id="save-compareOther" onClick={() => compare(world)}><Layers/>與另一份存檔逐格比對</button>}
        </section>
      </aside>
    </div>
  </dialog>
}
