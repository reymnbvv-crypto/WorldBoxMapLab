import { engine } from '../engine'
import type { Settings } from '../settings/types'
import { seedFor, type Decoded, type Grid, type ImageApi, type Sampling } from './recognition'

export interface Sea {
  version: 1
  mode: 'auto' | 'natural' | 'mixed' | 'faithful' | 'legacy'
  shallow: number
  shelf: number
  variation: number
  relief: number
  link: number
  complexity: number
  offshore: number
  seed: number
}

interface Workshop {
  version: 1 | 2
  groups: unknown[]
  coasts: unknown[]
  rolls: unknown[]
  reshapes?: unknown[]
  guards?: unknown[]
  sea?: Sea | null
  chain?: boolean
}

interface SourceEngine {
  image: ImageApi
  core: { checkSize: (width: number, height: number) => void }
  generate: { defaults: Settings }
  terrain: { pack: (grid: Pick<Grid, 'land' | 'confidence' | 'w' | 'h'> & {locked?: Uint8Array}) => unknown }
  contour: { start: (base: Settings) => Settings }
  ocean: { defaults: () => Sea; validate: (o: unknown) => Sea }
  workshop: { defaults: () => Workshop }
}

export const api = engine as unknown as SourceEngine

export type Build = 'contour' | 'faithful'

export function imageWorld(
  {source}: Decoded, {w, h, land, confidence}: Grid, sampling: Sampling,
  build: Build, lock: boolean, quality: boolean,
): Settings {
  const terrain = api.terrain.pack({w, h, land, confidence, ...(lock ? {locked: land} : {})})
  const ocean = api.ocean.defaults()
  // 維持舊版 imageRecipe v1。沒有圖例的來源不需要高度草稿。
  const imageImport = {
    ...sampling, version: 1, source, build, lock, ocean, dx: 0, dy: 0,
    preview: quality ? 'confidence' : 'land', selection: null, graySea: 8, unknown: 'review', drafts: {},
  }
  const base = {
    ...api.generate.defaults, seed: seedFor(land), width: w / 64, height: h / 64,
    terrain, divisions: [], imageImport, ocean,
  }
  return build === 'contour' ? api.contour.start(base) : base
}

export function savedSea(settings: Settings) {
  return (settings.workshop as Workshop | undefined)?.sea
}

export function currentSea(settings: Settings): Sea {
  return api.ocean.validate(savedSea(settings) ?? settings.ocean ?? api.ocean.defaults())
}

// 保留舊有的島群、重塑、保護區、原始設定與局部重算紀錄。恢復水深只去掉 sea。
export function withSea(settings: Settings, sea: Sea | null): Settings {
  const {workshop, ...base} = settings
  const {guards = [], reshapes = [], chain = false, sea: previous, ...work} =
    (workshop as Workshop | undefined) ?? api.workshop.defaults()
  if (sea || guards.length || reshapes.length) {
    return {...base, workshop: {...work, version: 2, chain, reshapes, guards, sea}}
  }
  if (work.groups.length || work.coasts.length || work.rolls.length) {
    return {...base, workshop: {...work, version: 1}}
  }
  return base
}
