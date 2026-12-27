import type { Sheet, Tiles, Layer } from '../editor/model'
import type { Variant } from '../engine'
import type { Settings } from '../settings/types'
import type { Extension } from './extend'
import type { Report } from '../rebuild/plan'

export const matters={relief:'地勢與坡度',range:'山脈與山口',climate:'風向、雨影與降雨',river:'排水、河流與湖泊',life:'群系、植被與冰雪',sea:'海岸與水深',traffic:'交通與腹地分析'}
export type Matter=keyof typeof matters
export const keys=Object.keys(matters) as Matter[]
export const scopes={strict:'嚴格選區',blend:'邊界銜接',radius:'固定半徑',mainland:'同一陸塊',trace:'自動追蹤',world:'全世界'}
export type Scope=keyof typeof scopes
export const issues={gap:'河道中斷',rise:'河床逆坡',sink:'封閉排水',ridge:'山脊接縫',height:'異常高差',
  shore:'孤立海格',strait:'狹窄海峽',biome:'孤立群系',climate:'氣候不符',traffic:'通行瓶頸',conflict:'保護衝突'}
export type Issue=keyof typeof issues
export const views={terrain:'遊戲地格',impact:'影響範圍',diff:'變更差異',problems:'地理診斷',height:'合成高程',slope:'坡度',rain:'降雨與雨影',heat:'氣溫',moisture:'濕度',flow:'排水與河網',routes:'陸路與航道'}
export type View=keyof typeof views
export type Page='link'|'inspect'|'expand'
export type GeoOptions={
  scope:Scope, overrides:Partial<Record<Matter,Scope>>, enabled:Record<Matter,boolean>, strength:number,
  radius:number, seam:number, widen:boolean, preserve:boolean, priority:'auto'|'mountain'|'river',
  mountain:'join'|'split'|'pass'|'end',water:'auto'|'keep'|'detour'|'carve',
  source:'selection'|'trace'|'world', seed:string, reroll:number,
}
export interface Repair {
  selection?:boolean
  kind:Issue
  cells:Uint32Array // 目前世界座標
}
export interface Request {
  page:Page
  sheet:Sheet
  base:Pick<Variant,'data'|'land'|'z'|'wet'>
  settings:Settings
  options:GeoOptions
  repair?:Repair
  extension?:Extension
  oldLocks?:Tiles
  plants:number
}
export type Window={x:number,y:number,w:number,h:number}
export type Diagnostics=Partial<Record<Issue,Uint32Array>>
export interface Stats extends Report {
  land:number,continents:number,islands:number,reach:number,open:number,harbors:number,plain:number,
  river:number,lake:number,trees:number,ice:number,mountains:number,estimated:number,
  rain:number,humidity:number,temperature:number,biomes:[string,number][]
}
export interface Metrics {
  area:Window
  z:Uint16Array
  slope:Uint16Array
  flow:Float32Array
  wet:Uint8Array
  rain:Float32Array
  heat:Uint8Array
  moisture:Uint8Array
  routes:Uint8Array
  estimated:Uint8Array
  issues:Diagnostics
  stats:Stats
}
export interface Result {
  page:Page
  notes:string[]
  metrics?:Metrics
  impact:Tiles // 1 原選區、2 銜接帶、3 額外連動、4 阻擋、5 唯讀參考
  changed:Tiles
  outside:number
  blocked:number
  layer?:Layer
  expanded?:Sheet
  before?:Sheet
}
export function defaults(s:Sheet,seed:string):GeoOptions {
  const kind=s.lastKind
  return {scope:'blend',overrides:{},strength:65,radius:16,seam:0,widen:!!s.trace&&!s.selection,preserve:true,priority:'auto',water:'auto',
    mountain:'join',source:s.selection?'selection':s.trace?'trace':'world',seed,reroll:0,
    enabled:{relief:kind!=='plants',range:kind==='ridge'||!kind,climate:true,river:kind!=='plants',
      sea:kind==='shore',life:true,traffic:true}}
}
export const scopeOf=(o:GeoOptions,m:Matter)=>o.overrides[m]??o.scope
export const localLimit=299*4096
export type Progress=(value:number,label:string)=>void
