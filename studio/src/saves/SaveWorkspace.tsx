import { useEffect, useRef, useState } from 'react'
import { Dialog } from '../Dialogs'
import { format, type GameMap } from '../engine'
import { codec, diff, folderFiles, measure, openSave, type SaveDocument, type Measured, type Report } from './codec'
import { Comparison, Picker, Verification } from './Panels'
import { Distribution } from './Stats'
import { Viewer } from './Viewer'
import css from './Saves.module.css'

interface Props {
  request?: { kind: 'open' | 'compare' | 'stats' | 'example' }
  target: GameMap
  notify: (msg: string, error?: boolean) => void
}
type Panel =
  | { kind: 'picker', world?: Measured }
  | { kind: 'stats', world: Measured }
  | { kind: 'diff', result: ReturnType<typeof diff> }
  | { kind: 'report', report: Report }
  | { kind: 'busy' | 'error', message: string }

// 生成器保持掛載。只有檢視器持有讀入的五個檔案，返回後即可釋放。
export function SaveWorkspace({ request, target, notify }: Props) {
  const [data, setData] = useState<SaveDocument>()
  const [panel, setPanel] = useState<Panel>()
  const working = useRef(false)
  const revision = useRef(0)
  function view(doc: SaveDocument) {
    revision.current++
    setData(doc)
    setPanel(undefined)
  }
  function close() { setPanel(undefined) }
  useEffect(() => {
    if (!request || working.current) return
    switch (request.kind) {
      case 'open': setPanel({ kind: 'picker' }); break
      case 'compare': setPanel({ kind: 'picker', world: measure(target) }); break
      case 'stats': setPanel({ kind: 'stats', world: measure(target) }); break
      case 'example': view({ source: codec.example() }); break
    }
  }, [request])

  async function run(message: string, action: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setPanel({ kind: 'busy', message })
    try {
      await action()
    } catch (e) {
      setPanel({ kind: 'error', message: e instanceof Error ? e.message : '請檢查存檔是否完整。' })
    } finally {
      working.current = false
    }
  }
  function read(files: File[] | Promise<File[]> | null) {
    const world = panel?.kind === 'picker' && panel.world
    void run(world ? '正在比對地形與凍結狀態…' : '正在解碼與檢查地形…', async () => {
      const source = files ? await codec.world.load(await codec.archive.read(await files)) : await codec.blankV17(null)
      if (world) {
        setPanel({ kind: 'diff', result: diff(world, source) })
      } else {
        view(await openSave(source))
        notify('已讀取 ' + source.name + ' · ' + format(source.tiles.length) + ' 格')
      }
    })
  }

  useEffect(() => {
    // 在 drop 事件內取得 File 與目錄項目。圖片、生成設定與其他工具的對話框自行處理。
    function accepts(e: DragEvent) {
      return !working.current && !document.querySelector('#busy') &&
        (panel?.kind === 'picker' || (!panel && (data || !document.querySelector('dialog[open]')))) &&
        e.dataTransfer?.types.includes('Files')
    }
    function over(e: DragEvent) {
      if (accepts(e)) e.preventDefault()
    }
    function drop(e: DragEvent) {
      if (!accepts(e)) return
      const transfer = e.dataTransfer!
      const files = Array.from(transfer.files)
      const entry = transfer.items.length === 1 && transfer.items[0].webkitGetAsEntry?.()
      const folder = entry && entry.isDirectory ? entry as FileSystemDirectoryEntry : null
      if (!folder && panel?.kind !== 'picker' && !files.some(f => /\.(wbox|meta|s3db|zip)$/i.test(f.name))) return
      e.preventDefault()
      e.stopPropagation()
      read(folder ? folderFiles(folder) : files)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop, true)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop, true)
    }
  })

  return <>
    {data && <Viewer data={data} key={revision.current} close={() => setData(undefined)}
      open={() => setPanel({ kind: 'picker' })} stats={world => setPanel({ kind: 'stats', world })}
      compare={world => setPanel({ kind: 'picker', world })} showReport={report => setPanel({ kind: 'report', report })}
      run={run}/>}
    {panel?.kind === 'picker' && <Picker world={panel.world} read={read} close={close}/>}
    {panel?.kind === 'stats' && <Distribution world={panel.world} close={close}/>}
    {panel?.kind === 'diff' && <Comparison result={panel.result} close={close}/>}
    {panel?.kind === 'report' && <Verification report={panel.report} close={close}/>}
    {panel?.kind === 'busy' && <Dialog title="存檔驗證" locked close={close}><p role="status">{panel.message}</p></Dialog>}
    {panel?.kind === 'error' && <Dialog title="無法完成操作" close={close}>
      <div className={css.stack}><p id="save-error" role="alert">{panel.message}</p>
        <button className="secondary" onClick={close}>返回</button></div>
    </Dialog>}
  </>
}
