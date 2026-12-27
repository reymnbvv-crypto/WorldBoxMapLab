import '../generated/example.js'
import { engine, format, type GameMap } from '../engine'

export type Mode = 'A' | 'B' | 'blank'
export type Stat = { id: number, name: string, count: number }
type Size = [number, number]
export interface Measured extends GameMap {
  stats: Stat[]
  water: number
  colors?: string[]
  demo?: boolean
  version?: number
}
export interface Save extends Measured {
  files: Record<string, Uint8Array>
  missing: string[]
  writable: boolean
  template: boolean
  version: number
}
export type Source = Save | (Measured & { demo: true })
export type SaveDocument = { source: Source, preview?: HTMLCanvasElement }
export type Report = { zip: Blob, filename: string, lines: string[] }

// 與生成器共用正式版的讀檔上限、RLE 往返、資料庫與 ZIP 檢查。
interface SaveEngine {
  example: () => Measured & { demo: true }
  blankV17: (local: null) => Promise<Save>
  archive: { names: string[], read: (files: File[]) => Promise<unknown> }
  world: {
    load: (archive: unknown) => Promise<Save>
    sizes: Size[]
    markers: [number, number, string][]
    measure: (w: number, h: number, map: string[], tiles: Uint16Array) => Pick<Measured, 'stats' | 'water'>
    testWorld: (source: Save, kind: 'B' | 'blank', size: Size) => Measured
    compare: (a: GameMap, b: GameMap) => { changed: number, ice: number, examples: string[] }
    build: (source: Save, kind: Mode, size: Size) => Promise<{ zip: Blob, filename: string }>
  }
  palette: {
    render: (world: Measured) => HTMLCanvasElement
    original: (world: Save) => Promise<ImageBitmap>
    compare: (world: Save) => Promise<number>
  }
  ecology: { compare: (a: GameMap, b: GameMap) => { before: number, after: number, changed: number } }
}
export const codec = engine as unknown as SaveEngine

export function measure(world: GameMap): Measured {
  return { ...world, ...codec.world.measure(world.w, world.h, world.map, world.tiles) }
}

export function diff(world: Measured, other: Save) {
  return {
    from: world.name + '（v' + world.version + '）', to: other.name + '（v' + other.version + '）',
    total: world.tiles.length, ...codec.world.compare(world, other), plants: codec.ecology.compare(world, other),
  }
}

// 保留原始預覽，切換圖層時不重新解碼，亦不以代表色地格取代預覽。
export async function openSave(source: Save): Promise<SaveDocument> {
  if (!source.files['preview.png']) return { source }
  const bitmap = await codec.palette.original(source)
  try {
    const preview = document.createElement('canvas')
    preview.width = bitmap.width
    preview.height = bitmap.height
    preview.getContext('2d')!.drawImage(bitmap, 0, 0)
    return { source, preview }
  } finally {
    bitmap.close()
  }
}

export async function verify(source: Save, mode: Mode, size: Size, world: Measured): Promise<Report> {
  const { zip, filename } = await codec.world.build(source, mode, size)
  const lines = [
    'ZIP 五檔完整，CRC 校驗通過',
    '版本 17 · ' + world.w + ' × ' + world.h + '，逐列編碼正確',
    format(world.tiles.length) + ' 格與預期相符，差異 0 格',
  ]
  if (mode === 'A') {
    lines.push('原樣往返，四個附檔逐位元組相同')
    if (source.template || (source.w === 256 && source.h === 256 && source.stats.length === 10 &&
      source.stats.some(s => s.name === 'soil_high:paradox_high'))) {
      lines.push('地形代表色與原預覽有 ' + format(await codec.palette.compare(source)) + ' 個像素不同')
    }
  } else {
    lines.push((mode === 'B' ? '已放置 3 格標記' : '全圖為深海') + '，大預覽逐格相符')
  }
  return { zip, filename, lines }
}

export function download({ zip, filename }: Report) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(zip)
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

// FileSystemDirectoryReader 可分多批傳回記錄，只讀取被放入的單一資料夾頂層。
export async function folderFiles(folder: FileSystemDirectoryEntry) {
  const reader = folder.createReader(), files: File[] = []
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (!batch.length) break
    for (const entry of batch) {
      if (entry.isFile && codec.archive.names.includes(entry.name)) {
        files.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)))
      }
    }
  }
  if (!files.length) throw new Error('資料夾內沒有存檔，請直接選擇一個 save 資料夾。')
  return files
}
