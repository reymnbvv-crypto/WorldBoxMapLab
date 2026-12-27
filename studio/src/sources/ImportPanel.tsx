import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, FileImage, ImageUp, Pipette, Replace, ScanSearch, X } from 'lucide-react'
import type { Settings } from '../settings/types'
import { original } from '../importer/original'
import { api, imageWorld, type Build } from './sourceEngine'
import {
  hex, initialSampling, previewMask, previewSource, scanParams,
  type Decoded, type Grid, type Processor, type Sampling, type Scan,
} from './recognition'
import { Panel } from './Fields'
import { Section, Select, Slider, Check } from '../settings/Fields'
import shared from '../settings/Settings.module.css'
import s from './Sources.module.css'

interface ImportPreview {
  source: HTMLCanvasElement
  before?: HTMLCanvasElement
  describe?: (x: number, y: number) => string
  label: string
  onPlace?: (x: number, y: number) => void
}

interface ImportProps {
  initial: Settings
  onPreview: (preview: ImportPreview | null) => void
  onGenerate: (settings: Settings) => Promise<boolean>
}

interface Upload {
  name: string
  image: Decoded
  processor: Processor
}

interface Result {
  sampling: Sampling
  scan: Scan
  grid: Grid
  count: number
  source: HTMLCanvasElement
  mask: HTMLCanvasElement
  confidence: HTMLCanvasElement
}

const message = (error: unknown) => error instanceof Error ? error.message : '無法處理這張圖片。'
const countText = (n: number) => n.toLocaleString('en-US')

function Thumbnail({image}: {image: Decoded}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const {bitmap} = image
  const size = Math.min(132 / bitmap.width, 88 / bitmap.height)
  useLayoutEffect(() => {
    const c = canvas.current
    c?.getContext('2d')?.drawImage(bitmap, 0, 0, c.width, c.height)
  }, [bitmap])
  return <canvas ref={canvas} width={Math.max(1, Math.round(bitmap.width * size))}
    height={Math.max(1, Math.round(bitmap.height * size))} />
}

function Statistics({grid, count}: Result) {
  const total = grid.w * grid.h
  const share = count * 100 / total
  const changes = [
    [grid.added, '保留小島', '格'], [grid.removed, '簡化', '格'], [grid.cleaned, '去雜點', 'px'],
    [grid.repaired, '修補', 'px'], [grid.filled, '填補', 'px'],
  ] as const
  return <div className={s.stats} id="imageMetrics" aria-live="polite">
    <div className={s.bar}><span style={{width: share + '%'}}/></div>
    <div><i/>陸地<b>{countText(count)} 格</b><b>{share.toFixed(1)}%</b></div>
    <div><i/>水域<b>{countText(total - count)} 格</b><b>{(100 - share).toFixed(1)}%</b></div>
    {(count === 0 || count === total) &&
      <p className={s.warning}>{count === 0 ? '全海' : '全陸'}，請確認辨識設定。</p>}
    {changes.some(([n]) => n > 0) && <p className={s.note}>
      {changes.filter(([n]) => n > 0).map(([n, label, unit]) => label + ' ' + countText(n) + ' ' + unit).join(' · ')}
    </p>}
  </div>
}

export function ImportPanel({initial, onPreview, onGenerate}: ImportProps) {
  const input = useRef<HTMLInputElement>(null)
  const ticket = useRef(0)
  const send = useRef(onPreview)
  useLayoutEffect(() => { send.current = onPreview }, [onPreview])
  const [upload, setUpload] = useState<Upload | null>(null)
  const [sampling, setSampling] = useState<Sampling | null>(null)
  const [last, setLast] = useState<Result | null>(null)
  const result = last?.sampling === sampling ? last : null
  const [build, setBuild] = useState<Build>('faithful')
  const [lock, setLock] = useState(true)
  const [quality, setQuality] = useState(false)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [dragging, setDragging] = useState(false)

  function reset(image: Decoded) {
    setSampling(initialSampling(api.image, image, initial.width, initial.height))
    setLast(null)
    setBuild('faithful')
    setLock(true)
    setQuality(false)
    setPicking(false)
    setError('')
  }

  async function choose(file: File) {
    const id = ++ticket.current
    setUpload(null)
    setSampling(null)
    setLast(null)
    setReading(true)
    setPicking(false)
    setError('')
    try {
      const image = await api.image.decode(file)
      if (id !== ticket.current) {
        image.bitmap.close()
        return
      }
      reset(image)
      setUpload({image, processor: api.image.engine(image.pixels), name: file.name})
    } catch (err) {
      if (id === ticket.current) setError(message(err))
    } finally {
      if (id === ticket.current) setReading(false)
    }
  }

  useEffect(() => () => {
    ticket.current++
    send.current(null)
  }, [])

  useEffect(() => () => {
    upload?.processor.close()
    upload?.image.bitmap.close()
  }, [upload])

  // 套用只接受目前這次辨識。較早的解碼或 Worker 回覆不能覆蓋新的預覽。
  useEffect(() => {
    if (!upload || !sampling) return
    setError('')
    let live = true
    let scan: Scan
    try {
      api.core.checkSize(sampling.width, sampling.height)
      scan = scanParams(api.image, upload.image, sampling)
    } catch (err) {
      setError(message(err))
      return
    }
    const timer = window.setTimeout(() => {
      upload.processor.run(scan, response => {
        if (!live) return
        if ('error' in response) {
          setError(response.error)
          return
        }
        const {grid} = response
        try {
          setLast({
            grid, scan, sampling,
            count: grid.land.reduce((sum, cell) => sum + cell, 0),
            source: previewSource(api.image, upload.image, scan),
            mask: previewMask(grid, false),
            confidence: previewMask(grid, true),
          })
        } catch (err) {
          setError(message(err))
        }
      })
    }, 80)
    return () => { live = false; window.clearTimeout(timer) }
  }, [sampling, upload])

  const change = (delta: Partial<Sampling>) => {
    setPicking(false)
    setError('')
    setSampling(current => current && {...current, ...delta})
  }

  useEffect(() => {
    if (!result || !upload) {
      // 拖曳容差時維持視野，避免每次重算都短暫切回上一張世界地圖。
      send.current(upload && last && !error ? {source: last.source, label: '辨識中'} : null)
      return
    }
    const {source, grid, mask, confidence, scan} = result
    const describe = (x: number, y: number) => {
      const i = x + y * grid.w
      return (grid.land[i] ? '陸地' : '水域') + ' · 可信度 ' + grid.confidence[i] + '%'
    }
    if (!picking) {
      send.current({source: quality ? confidence : mask, before: source, describe, label: quality ? '可信度' : '海陸辨識'})
      return
    }
    const {pixels} = upload.image
    const {frame} = scan
    const onPlace = (x: number, y: number) => {
      const px = Math.floor((x + .5 - frame.x) * pixels.width / frame.width)
      const py = Math.floor((grid.h - .5 - y - frame.y) * pixels.height / frame.height)
      const i = 4 * (px + py * pixels.width)
      if (px < 0 || px >= pixels.width || py < 0 || py >= pixels.height || !pixels.data[i + 3]) {
        setError('請點選原圖內不透明的像素。')
        return
      }
      change({color: hex(pixels.data.subarray(i, i + 3))})
    }
    send.current({source, describe: () => '點選原圖取色', label: '原圖取色', onPlace})
    const stop = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPicking(false)
        setError('')
      }
    }
    window.addEventListener('keydown', stop)
    return () => window.removeEventListener('keydown', stop)
  }, [result, upload, picking, quality, last, error])

  const generate = async () => {
    if (!result || !upload || !sampling || generating || picking) return
    setGenerating(true)
    setError('')
    try {
      if (await onGenerate(imageWorld(upload.image, result.grid, sampling, build, lock, quality))) {
        const {blob, source} = upload.image
        original.current = {blob, source}
      }
    } catch (err) {
      setError(message(err))
    } finally {
      setGenerating(false)
    }
  }

  const actions = upload && <>
    <button onClick={() => { setUpload(null); setLast(null); setPicking(false); setError('') }} disabled={generating}>取消</button>
    <button id="applyImage" className={s.primary} disabled={!result || generating || picking}
      onClick={() => void generate()}><ArrowRight size={17}/>{generating ? '正在生成…' : '套用並生成'}</button>
  </>
  const sampled = sampling && sampling.mode !== 'alpha' && ['sea', 'land'].includes(sampling.target)
  const selectFile = () => input.current?.click()
  return <Panel title={upload ? '海陸辨識' : '匯入圖片'} Icon={upload ? ScanSearch : ImageUp} actions={actions}
    onReset={upload && !generating ? () => reset(upload.image) : undefined}>
    <fieldset className={s.fields} disabled={generating} onDragOver={e => {
      e.preventDefault()
      setDragging(true)
    }} onDragLeave={() => setDragging(false)} onDrop={e => {
      e.preventDefault()
      setDragging(false)
      const file = e.dataTransfer.files[0]
      if (file && !generating) void choose(file)
    }}>
      <input id="imageFile" ref={input} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden
        onChange={e => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) void choose(file)
        }}/>
      <div className={s.padding} id="sourceImage">
        {upload ? <button className={s.thumb} onClick={selectFile} title="更換圖片">
          <Thumbnail image={upload.image}/>
          <span><strong>{upload.name}</strong><small>{upload.image.source.w} × {upload.image.source.h} px</small></span>
          <Replace size={17}/>
        </button> : <>
          <button id="chooseImage" className={s.drop} data-dragging={dragging} onClick={selectFile}>
            <FileImage size={32}/><strong>{reading ? '正在讀取…' : '選擇圖片或拖曳至此'}</strong>
            <span>PNG、JPEG · 最大 24 MiB</span>
          </button>
          <p className={s.note}>圖片只在瀏覽器內處理。每邊最多 8,192 像素，總計最多 16,777,216 像素。</p>
          <p className={s.note}>可依海岸輪廓建立地形，或保留原始海陸。套用前可比對原圖與辨識結果。</p>
        </>}
        {error && <p id="imageError" className={s.error} role="alert">{error}</p>}
      </div>
      {upload && sampling && <>
        <Section title="地圖範圍" id="imageFraming">
          <div className={shared.grid}>
            {(['width', 'height'] as const).map(key => <label key={key} className={shared.field}>
              {key === 'width' ? '寬度' : '高度'} · 區塊
              <input className={shared.text} type="number" inputMode="numeric" id={key === 'width' ? 'imageWidth' : 'imageHeight'}
                min="2" max="23" required value={sampling[key] || ''}
                onChange={e => change({[key]: Number(e.currentTarget.value)})}/>
            </label>)}
          </div>
          <p className={s.note} id="imageResolution">{sampling.width * 64} × {sampling.height * 64} 格 · 每邊 2～23 區塊，最多 299 區塊。</p>
          <div className={shared.grid}>
            <Select id="imageFit" label="適配方式" value={sampling.fit}
              options={{fit: '等比例擴圖', crop: '等比例裁切', stretch: '拉伸填滿'}}
              onChange={fit => change({fit})}/>
            <Select id="imagePad" label="空白區域" value={sampling.pad}
              options={{sea: '填入海洋', extend: '延伸邊緣'}} onChange={pad => change({pad})}/>
          </div>
          <Slider id="imageZoom" label="原圖縮放" min={25} max={400} value={sampling.zoom} onChange={zoom => change({zoom})}/>
        </Section>
        <Section title="辨識方式" id="imageRecognition">
          <div className={shared.grid}>
            <Select id="imageMode" label="辨識模式" value={sampling.mode}
              options={{color: '色彩', alpha: '透明度', line: '線稿'}}
              onChange={mode => change({mode, holes: mode === 'line' ? 'all' : 'keep',
                target: mode === 'line' ? 'dark' : sampling.target})}/>
            {sampling.mode !== 'alpha' && <Select id="imageTarget" label="判斷依據" value={sampling.target}
              options={{dark: '深色為陸', light: '淺色為陸', sea: '指定海色', land: '指定陸色'}}
              onChange={target => change({target})}/>}
          </div>
          {sampled ? <>
            <div className={shared.grid}>
              <label className={s.color}>
                <input type="color" aria-label="指定取樣顏色" id="imageColor" value={sampling.color}
                  onChange={e => change({color: e.currentTarget.value})}/>{sampling.color.toUpperCase()}
              </label>
              <button className={shared.action} id="pickColor" disabled={!result} aria-pressed={picking}
                onClick={() => { setPicking(!picking); setError('') }}>
                {picking ? <X size={16}/> : <Pipette size={16}/>}{picking ? '取消取色' : '取色'}
              </button>
            </div>
            {picking && <p className={s.callout} role="status">在原圖點選{sampling.target === 'sea' ? '海洋' : '陸地'}顏色。按 Esc 取消。</p>}
            <Slider id="imageTolerance" label="色彩容差" unit="" value={sampling.tolerance}
              max={255} onChange={tolerance => change({tolerance})}/>
          </> : <Slider id="imageThreshold" label={sampling.mode === 'alpha' ? '透明度門檻' : '亮度門檻'}
            value={sampling.threshold} max={255} unit="" onChange={threshold => change({threshold})}/>}
        </Section>
        <Section title="邊界處理" collapsed>
          <div className={shared.grid}>
            <Select id="imageDenoise" label="清除雜點" value={sampling.denoise}
              options={{0: '關閉', 1: '弱 · 1 px', 2: '中 · 4 px', 3: '強 · 9 px'}}
              onChange={denoise => change({denoise})}/>
            <Select id="imageGap" label="缺口修補" value={sampling.gap}
              options={{0: '關閉', 1: '弱 · 2 px', 2: '中 · 4 px', 3: '強 · 6 px', 6: '大 · 12 px'}}
              onChange={gap => change({gap})}/>
          </div>
          <div className={shared.grid}>
            <Select id="imageHoles" label="封閉水域" value={sampling.holes}
              options={{keep: '全部保留', small: '填補小洞', all: '全部填滿'}}
              onChange={holes => change({holes})}/>
            <Select id="imageIslands" label="小島處理" value={sampling.islands}
              options={{faithful: '忠實比例', preserve: '保留小島', simplify: '簡化輪廓'}}
              onChange={islands => change({islands})}/>
          </div>
          {sampling.holes === 'small' && <Slider label="小洞上限" id="imageArea" min={1}
            value={sampling.area} unit=" 格" onChange={area => change({area})}/>}
          <p className={s.note}>修補缺口可能封住海峽，填滿封閉水域也會移除內湖。</p>
        </Section>
        <Section title="辨識結果">
          <div className={shared.segments}>
            <button aria-pressed={!quality} disabled={picking} onClick={() => setQuality(false)}>海陸</button>
            <button aria-pressed={quality} disabled={picking} onClick={() => setQuality(true)}>可信度</button>
          </div>
          {quality && <p className={s.note}>橙色代表低可信度，青綠色代表高可信度。請優先核對橙色區域。</p>}
          {result ? <Statistics {...result}/> : <p className={s.note} role="status">{error || '正在辨識海陸…'}</p>}
        </Section>
        <Section title="生成設定" id="imageGeneration">
          <Select id="imageBuild" label="生成方式" value={build}
            options={{faithful: '忠實還原 · 距岸坡度', contour: '依輪廓生成 · 山川與生態'}}
            onChange={next => { setBuild(next); setLock(next === 'faithful') }}/>
          <Check id="imageLock" label="保留全部陸格，不新增河湖" value={lock} onChange={setLock}/>
          <p className={s.note}>套用會以辨識結果建立新世界，取代目前地圖及調整內容。</p>
        </Section>
      </>}
    </fieldset>
  </Panel>
}
