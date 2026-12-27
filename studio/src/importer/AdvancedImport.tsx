import { useLayoutEffect, useRef } from 'react'
import { MessageSquareText, X } from 'lucide-react'
import { engine } from '../engine'
import type { Settings } from '../settings/types'
import { original } from './original'
import '../generated/importer.js'
import template from '../generated/importer.html?raw'
import '../generated/importer.css'
import './importer.css'

export type ImportRequest = {
  kind: 'open' | 'reopen' | 'prompts'
  recipe?: unknown
  files?: File[]
}

interface ImportProps {
  initial: Settings
  request?: ImportRequest
  onGenerate: (settings: Settings) => Promise<boolean>
  notify: (msg: string, error?: boolean) => void
}

interface Importer {
  open: () => void
  dispose: () => void
  reopen: (recipe: unknown) => Promise<void> | void
  drop: (files: File[]) => Promise<void>
}

interface ImportModules {
  imageUI: (options: {
    cache: typeof original
    size: () => Pick<Settings, 'width' | 'height'>
    accept: ImportProps['onGenerate']
    notify: ImportProps['notify']
  }) => Importer
  promptUI: (dialog: HTMLDialogElement) => () => void
}
const api = engine as unknown as ImportModules

export function AdvancedImport(props: ImportProps) {
  const {request} = props
  const host = useRef<HTMLDivElement>(null)
  const prompts = useRef<HTMLDialogElement>(null)
  const commands = useRef<{images: Importer, prompt: () => void} | null>(null)
  const live = useRef(props)
  useLayoutEffect(() => { live.current = props }, [props])

  // 表單保持掛載，原圖與文字草稿留在本頁。關閉圖片視窗會釋放解碼影像及 Worker。
  useLayoutEffect(() => {
    const root = host.current!
    const dialog = prompts.current!
    // 唯一來源是建置時從專案內取出的固定表單，沒有使用者輸入或匯入資料。
    root.innerHTML = template
    const images = api.imageUI({
      cache: original,
      size: () => live.current.initial,
      accept: settings => live.current.onGenerate(settings),
      notify: (message, error) => live.current.notify(message, error),
    })
    commands.current = {images, prompt: api.promptUI(dialog)}
    const image = root.querySelector<HTMLDialogElement>('#imageDialog')!
    const receive = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      e.stopPropagation()
      image.classList.toggle('dragging', e.type === 'dragover')
      if (e.type === 'drop') void images.drop(Array.from(e.dataTransfer.files))
    }
    image.ondragover = image.ondragleave = image.ondrop = receive
    return () => {
      commands.current = null
      root.querySelector<HTMLDialogElement>('#legendPicker')?.close()
      images.dispose()
      dialog.close()
      dialog.querySelector('#promptContent')?.replaceChildren()
      root.replaceChildren()
    }
  }, [])

  useLayoutEffect(() => {
    if (!request || !commands.current) return
    const {images, prompt} = commands.current
    if (request.kind === 'prompts') prompt()
    else if (request.kind === 'reopen') {
      if (request.recipe) void images.reopen(request.recipe)
      else live.current.notify('目前的世界沒有可供微調的圖片匯入設定。', true)
    } else if (request.files?.length) void images.drop(request.files)
    else images.open()
  }, [request])

  return <div id="studioImporter" onKeyDown={e => e.stopPropagation()}>
    <div ref={host}/>
    <dialog id="promptDialog" ref={prompts} aria-labelledby="promptTitle">
      <div className="row">
        <h2 id="promptTitle"><MessageSquareText size={19}/>AI 圖片提示詞</h2>
        <button type="button" className="icon" id="closePrompts" aria-label="關閉提示詞"
          onClick={() => prompts.current?.close()}><X size={18}/></button>
      </div>
      <div id="promptContent"/>
    </dialog>
  </div>
}
