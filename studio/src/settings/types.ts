// 對應地形演算法 v0.6.11 的 JSON 格式，地格座標由左下角起算。
export interface BiomeZone {
  x: number
  y: number
  r: number
  id: number
}

export interface Environment {
  wind: 'W' | 'E' | 'N' | 'S'
  shadow: number
  rainfall: number
  heat: number
  transition: number
  vegetation: number
  snow: number
  mode: 'natural' | 'ratio' | 'custom'
  weights: number[]
  zones: BiomeZone[]
  climateSeed: number
  biomeSeed: number
  plantSeed: number
}

export type StyleId = 'A' | 'B' | 'C' | 'D' | 'E'
export interface WorldStyle {
  mix: number[]
  main: 'auto' | StyleId
  spread: number
  weights: number[] | null
  sea: boolean
  plain: boolean
  basin: boolean
}

export interface Adjustments {
  riverSeed: number
  shelfSeed: number
  bridgeLine: number
  islands: { x: number; y: number; r: number; seed: number }[]
}

export interface Settings {
  rebuild?: Reconstruction
  version: string
  seed: string
  width: number
  height: number
  land: number
  count: number
  distribution: 'even' | 'primary'
  strict: boolean
  shape: number
  arms: number
  detail: number
  coastSeed: number
  ridgeSeed: number
  rainSeed: number
  relief: number
  passes: number
  density: number
  riverWidth: number
  bay: 'double' | 'inner' | 'none'
  focus: number
  depth: number
  bridge: number
  channel: number
  lock: 'free' | 'land' | 'water' | 'split'
  mode: 'balance' | 'land' | 'water' | 'natural'
  environment: Environment
  style: WorldStyle
  boundary: 'auto' | 'ocean' | 'extend' | 'custom'
  edges: ('free' | 'sea' | 'land' | 'mixed')[]
  islands: number
  seaLayout: 'auto' | 'single' | 'shared'
  islandCount: number
  islandScale: 'mixed' | 'compact' | 'regular' | 'large' | 'giant'
  islandRange: 'mixed' | 'near' | 'offshore' | 'far' | 'remote'
  islandPlain: boolean
  latitude: 'auto' | 'world' | 'tropic' | 'north' | 'south' | 'polar'
  adjust?: Adjustments
  workshop?: unknown
  terrain?: unknown
  contour?: unknown
  elevation?: unknown
  divisions?: unknown
  hydrology?: unknown
  heightPlan?: unknown
  imageImport?: unknown
  ocean?: unknown
}

export interface Reconstruction {
  version:1
  mode:'faithful'|'guided'|'free'
  keep:number
  source:'image'|'drawing'|'random'
  controls:Settings
  height?:string
  fixed?:string
}
