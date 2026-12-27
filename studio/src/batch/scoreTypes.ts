import type { Issue, Stats, Window } from '../geo/types'

export const samples=32

export interface Summary extends Stats {
  w:number
  h:number
  area:Window
  coverage:'world'|'region'|'basic'
  issues:Partial<Record<Issue,number>>
  passes:number
  ranges:number
  basins:number
  soil:number
  plains:number[]
  inner:boolean
  compared:number
  changed:number
  heightDelta:number|null
  coast:number|null
  retained:number|null
  sample:string
  navigation:string
}

export const preferences={
  original:'原設定權重',balanced:'綜合均衡',civil:'大陸文明',land:'陸地戰爭',water:'海洋戰爭',
  strategy:'戰略地形',nature:'自然地理',faithful:'忠實還原',custom:'完全自訂',
}
export const requirements={
  continents:['主要大陸','塊',10],plain:['最大連片土壤','格',8388608],
  reach:['陸路連通','%',100],open:['水路通航','%',100],harbors:['可設港口','格',8388608],
  passes:['山口','處',8388608],coast:['海岸保留','%',100],retained:['原地格保留','%',100],
} as const
export type Requirement=keyof typeof requirements
export const filters=Object.keys(requirements) as Requirement[]
export type Probe=[number,number,number,number]

export type ScoreConfig=Record<Requirement,number>&{
  preset:keyof typeof preferences
  weights:number[]
  inner:boolean
  road:Probe|null
  ship:Probe|null
}
export const defaultConfig:ScoreConfig={
  preset:'original',weights:[20,20,20,20,20],continents:0,plain:0,reach:0,open:0,harbors:0,
  passes:0,coast:0,retained:0,inner:false,road:null,ship:null,
}

export interface Rating {
  total:number|null
  reasons:string[]
  matched:number
  conditions:number
  road:number|null
  ship:number|null
  channel:number|null
  diversity:number|null
  tags:string[]
}
