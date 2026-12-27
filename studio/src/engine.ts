// 只在這個邊界接收舊版 JS。快照沿用原格式，畫布和 React 狀態不寫進 JSON。
import runtime from './generated/engine.js'
import type { Environment, Settings, StyleId, WorldStyle } from './settings/types'

export type VariantId = 'natural' | 'bridge' | 'channel'
export interface Snapshot {
  settings: Settings
  stages: Record<string, number>
  variant: VariantId
}
export interface GameMap {
  w: number
  h: number
  map: string[]
  tiles: Uint16Array
  ice: Set<number>
  plants?: Uint8Array
  plantCount?: number
  name: string
}
export interface Route {
  steps?: number
  stretch?: number
  width?: number
  diagonal?: boolean
  invalid?: boolean
  local?: boolean
  unavailable?: boolean
  relocated?: boolean
  cells: number[]
}
interface Traffic {
  counts: number[]
  islands: number
  landTotal: number
  road?: Route
  ship?: Route
  reach: number
  open: number
  port: { count: number, coverage: number, ports: Uint8Array }
  sea: Uint8Array
  oceanCount: number
  offshore?: number
  offshoreMax?: number
  placed?: number
  islandSoil?: number
  banks?: number[]
  shares: number[]
  edges?: {max:number}[]
  neck?: boolean
  big?: {i:number,anchor:number,intact:boolean,area:number,patch:number,port:boolean,gap:number,ratio:number}[]
}
type Field = ArrayLike<number>
export interface Variant {
  report?:import('./rebuild/plan').Report
  id: VariantId
  data: GameMap
  ratio: number
  protect?: Uint8Array
  bareLand?: Uint8Array
  sourceLand?: Uint8Array
  remodelLand?: Uint8Array
  bridgeLine?: unknown
  coastStats?: unknown
  remodelStats?: unknown
  seaCounts?: unknown
  seaEdit?: unknown
  passes?: number[]
  before?: Field
  drain?: unknown
  survey?: unknown
  land: Uint8Array
  walk: Field
  types: Field
  z: Field
  wet: Field
  q: Field
  rain: Field
  climate?: { bank: Field, temperature: Field, humidity: Field }
  vegetation?: {missing:Map<string,number>,count:number,ice:Set<number>}
  area?: {goals?:number[]|null, field: Field, lock: Field, counts: number[], warnings: string[], total: number}
  terrain?: { depth?: Field, alt?: {heights: Field, quality: Field, slope: Field, movable?:Uint8Array, values:Field, reference:Field,lower:Field,upper:Field} }
  t: Traffic
  points?: number[]
  pre?: Route
  cut?: number
  cross?: number
  crossLand?: boolean
  landBlock?: number
  shipBlock?: number
  edits?: number
  suppressed: number
  lakeDepth?:number
  threshold: number
  form?: {
    riverAt:number,straight:number,mouthAt?:number,diagonalAt:number,diagonal:number,
    catchment:number,coastAt:number,shore:number,peakAt:number,summit:number,mountainAt:number,mountain:number
  }
  analysis?: {
    scores: (number|null)[]
    plain: {share:number,medium:number}
    sea?: {valid:boolean,outlets:number,innerIslands:number,shores:number,exits:{i:number,valid:boolean,width:number}[]}
    network: {
      connected: number, comparable?: number, lost: number
      centers:{i:number}[]
      links:{a:number,d:number,invalid?:boolean,pre:number|null,route?:Route,comparable?:boolean}[]
      pass?:{pos:number,span:number,steps:number,alternate:number|null}
    }
  }
  identical?: boolean
  score: number|null
  penalty?: number
  reasons: string[]
}
export interface DivisionPlan {
  savePlan: ()=>unknown
  overrides: ()=>{key:number,count:number}[]
}
export interface Result {
  forms?: unknown[]
  divisions?: DivisionPlan
  sourcePlan?: DivisionPlan
  c: Settings
  b: { w: number, h: number, s: number, skeleton?: Field, outline?: Field, regions?: unknown[],
    plans?: {coast:number,mountain:number,plain:number,runoff:number}[], excluded?: Field, gate?: {points?:number[]} }
  shore: Field
  pick: Variant
  list: Variant[]
}
export type World = { result: Result, snapshot: Snapshot }
export type Candidate = {
  snapshot: Snapshot
  images: Record<string, ImageData>
  total: number|null
  scores: (number|null)[]
  ratio: number
  count: number
  islands: number
  reasons: string[]
}
export type ExportInfo = {name: string, slot: string|null, prefix: string, filename: string}
type Overlay<T> = (ctx: CanvasRenderingContext2D, object: T, x: number, y: number, scale: number) => void

interface Engine {
  elevation: {top:number}
  divisions: {resume: (record:unknown)=>DivisionPlan}
  workshop: {remap: (source:DivisionPlan,actual:DivisionPlan)=>void}
  contourSurvey: {build: (b:{w:number,h:number,contour:{plan:DivisionPlan}},v:Variant)=>unknown}
  generate: {
    baseSettings:(input:Settings)=>Settings
    defaults: Settings
    names: Record<VariantId,string>
    run: (input: Settings) => Result
    snapshot: (result: Result, selected: Variant) => Snapshot
    restore: (json: unknown) => {result: Result, selected: Variant}
  }
  strategy: {rank: (c: Settings, list: Variant[]) => Pick<Result,'pick'|'list'>}
  view: {
    render: (result: Result, v: Variant, layer: string, changes?:Uint8Array,delta?:Int16Array) => HTMLCanvasElement
    legends: Record<string,string>
    seaDetail: (v: Variant, index: number) => string
    overlay: Overlay<Variant>
    network: Overlay<Variant>
    labels: Overlay<Result>
  }
  styles: {
    ids: StyleId[]
    labels: string[]
    axes: string[]
    lead: (s: WorldStyle) => number
    priorities: (s: WorldStyle) => number[]
  }
  biomes: {codes: string[][], defaults: Environment}
  palette: {info: (code: string) => {label:string, color:string}}
  core: {regions:(c: Settings) => number}
  climate: {latitude:(c: Settings) => {name:string}}
  atlas: {sides: string[], supports: (v:string)=>boolean, hasIslands: (v:string)=>boolean}
  ecology: {assets: Map<string,string>, sampled: string[]}
  archive: {read: (files: File[]) => Promise<unknown>}
  terrain: {fileLimit: number}
  world: {
    exportInfo: (target: GameMap, name: string, slot: string|null) => ExportInfo
    load: (archive: unknown) => Promise<unknown>
    build: (template: unknown, kind:'terrain', arg:null, target:GameMap, options:ExportInfo) => Promise<{zip:Blob,filename:string}>
  }
  blankV17: (local: unknown) => Promise<unknown>
}
export const engine = runtime as Engine
export const selectedOf = ({result,snapshot}: World) =>
  result.list.find(v => v.id === snapshot.variant)!
export const percent = (n: number) => Number.isFinite(n) ? (100*n).toFixed(1)+'%' : '—'
export const format = (n: number) => n.toLocaleString('en-US')
export const randomSeed = () => '島嶼 ' + crypto.getRandomValues(new Uint32Array(1))[0]
