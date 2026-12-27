import type { Variant } from '../engine'
import type { Sheet, Tiles } from './model'

// 工程僅保存點選位置、已解析的地理類別和靈敏度。原選區遮罩另存，載入時不自動重算。
export const titles={
  continent:'整塊大陸', mainland:'主要陸地', peninsula:'半島', island:'單一島嶼', islands:'鄰近島群', archipelago:'同一群島',
  peak:'單一山峰', ridge:'主脊', spur:'支脈', range:'完整山系', foot:'山麓',
  plateau:'高原', plain:'平原', basin:'盆地', valley:'谷地', pass:'山口',
  segment:'單段河道', trunk:'主流', branch:'全部支流', river:'完整河流', up:'上游', down:'下游', watershed:'集水區', catchment:'完整流域',
  lake:'湖泊', inland:'內海', bay:'海灣', sea:'外海',
  coast:'海岸線', shore:'沿岸區域', shelf:'大陸棚',
  biome:'相連群系', vegetation:'相連植被', forest:'森林', ice:'冰雪', dry:'乾燥區域',
} as const
export type Kind=keyof typeof titles
export type Target=Kind|'auto'
export const families:Record<string,Kind[]>={
  陸地:['continent','mainland','peninsula','island','islands','archipelago'],
  山系:['peak','ridge','spur','range','foot'],地勢:['plateau','plain','basin','valley','pass'],
  河流與流域:['segment','trunk','branch','river','up','down','watershed','catchment'],
  水域:['lake','inland','bay','sea'],海岸:['coast','shore','shelf'],生態:['biome','vegetation','forest','ice','dry'],
}
export type Anchor={kind:Kind,x:number,y:number,sensitivity:number}
export function parseAnchor(a:Anchor|undefined,w:number,h:number) {
  if(a===undefined)return
  if(!a||typeof a.kind!=='string'||!Object.hasOwn(titles,a.kind)||!Number.isInteger(a.x)||a.x<0||a.x>=w||
    !Number.isInteger(a.y)||a.y<0||a.y>=h||!Number.isInteger(a.sensitivity)||a.sensitivity<0||a.sensitivity>100)
    throw Error('動態選區的類型、參考點或靈敏度無效。')
  return {kind:a.kind,x:a.x,y:a.y,sensitivity:a.sensitivity}
}
export type SmartBase=Pick<Variant,'data'|'land'|'z'|'wet'> & {humidity?:ArrayLike<number>}
export type SmartRequest={sheet:Sheet,base:SmartBase,query:Omit<Anchor,'kind'>&{kind:Target}}
export type SmartResult={mask:Tiles,anchor:Anchor,detail:string}
