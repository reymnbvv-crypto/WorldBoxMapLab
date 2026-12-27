import type { Cell } from '../area'
import type { TerrainPath } from '../path'

export const steps=['coast','relief','mountain','river','ocean','ecology'] as const
export type Step=typeof steps[number]
export const names:Record<Step,string>={coast:'海岸',relief:'地勢',mountain:'山系',river:'河湖',ocean:'海底',ecology:'生態'}
export interface Options {
  enabled:Record<Step,boolean>
  style:'detail'|'blend'|'reshape'|'custom'
  strength:number
  coastFidelity:number
  roughness:number
  scale:number
  offset:number
  islets:number
  keepArea:boolean
  keepChannels:boolean
  keepIslands:boolean
  beaches:boolean
  terrain:'natural'|'smooth'|'plain'|'plateau'|'basin'|'hills'|'erode'|'seam'
  variation:number
  smooth:number
  minHeight:number
  maxHeight:number
  maxChange:number
  keepMean:boolean
  mountainStyle:'fold'|'old'|'plateau'|'coastal'|'volcano'|'custom'
  mountainGuide:'outline'|'course'|'area'
  fidelity:number
  ridgeHeight:number
  mountainWidth:number
  peaks:number
  branches:number
  erosion:number
  slopes:number
  keepRidge:boolean
  keepPass:boolean
  keepWater:boolean
  snow:boolean
  riverMode:'exact'|'points'|'auto'
  riverPriority:'carve'|'terrain'|'free'
  bends:number
  riverWidth:number
  streams:number
  valley:number
  banks:boolean
  delta:boolean
  lakes:boolean
  shelf:number
  seaVariation:number
  trenches:number
  oceanLink:number
  biome:'auto'|'existing'|number
  moisture:number
  temperature:number
  vegetation:number
  frost:number
  blend:number
  ecologyFields:number
}
export const COAST=1, HEIGHT=2, DEPTH=4, RANGE=8, WATER=16, BIOME=32, PLANT=64, ICE=128

// 運算以世界左下角起算，欄位編號與 5B 保護區相同。所有輸出經 put 檢查。
export interface Context {
  revision:1|2|3
  w:number
  h:number
  o:Options
  paths:TerrainPath[]
  ink:Uint8Array  // 目前筆色，1～94
  z:Int32Array    // 高程，缺值已推估
  wet:Uint8Array  // 0 一般 1 河 2 湖
  source:Uint8Array // 指定作為引導的手繪層與路徑的原始筆色，0 為未指定
  materials:{code:string;sea:number;mountain:number;soil:boolean;high:boolean;plant:boolean;special:boolean}[]
  pairs:number[][]  // 標準群系的低、高土筆色
  get:(i:number)=>Cell // 目前真實資料，包括缺值
  under:(i:number)=>Cell // 移除目標路徑的地形，用於調整河床
  beneath:(i:number)=>Cell // 略過草稿與可重建的山體，還原筆畫下的可見地形
  sketched:(i:number)=>boolean // 此格由山脊引導筆刷草繪
  power:(i:number,fields:number)=>number // 0～1，含選區、保護、強度和保留程度
  allows:(i:number,cell:Cell)=>boolean
  put:(i:number,cell:Cell)=>boolean // 變更候選，逐格檢查，遭拒傳回 false
  random:(x:number,y:number,salt?:number)=>number // 0～1，依模組獨立種子（小數座標須先取整）
  branchRandom:(x:number,y:number,salt?:number)=>number
  climate?:{rain:Uint8Array;heat:Uint8Array}
  warn:(msg:string)=>void
  radius:number // 作用半徑（格）
}
