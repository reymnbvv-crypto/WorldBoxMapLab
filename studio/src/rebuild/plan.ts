import { engine, selectedOf, type GameMap, type World, type Variant } from '../engine'
import type { Reconstruction, Settings } from '../settings/types'
import { count, usesSource, type Sheet, type Tiles } from '../editor/model'

export type Origin=Reconstruction['source']
export type Plan={
  mode:Reconstruction['mode']
  keep:number
  target:'base'|'layer'
  policy:'keep'|'terrain'|'rebuild'
  selection:boolean
  method:'frame'|'scale'
  dx:number
  dy:number
  water:boolean
  lakes:number
  ocean:'current'|'natural'|'legacy'
  fresh:boolean
}
export type Base=Pick<Variant,'land'|'data'|'wet'|'z'|'terrain'>
export interface Request {
  kind:'rebuild'
  previous:Settings
  current:Base
  sheet:Sheet|null
  settings:Settings
  baseline:Settings
  plan:Plan
  variant:Variant['id']
  lockedIslands?:number[][]
}
export interface Review {
  sheet:Sheet|null
  original:GameMap
  conflicts:number
  blocked:number
  changed:number
  changedMask:Tiles
  conflictMask:Tiles
  blockedMask:Tiles
  notes:string[]
  plan:Plan
}
export interface Trial extends Review {world:World}
export type Report={scores:(number|null)[],score:number|null,reasons:string[],penalty:number}
export const sources={image:'圖片匯入',drawing:'空白手繪',random:'隨機世界'}
export const modes={faithful:'忠實保留',guided:'約束生成',free:'自由重建'}
export const labels={keep:'保留手繪原座標',terrain:'連同原地形一起保留',rebuild:'允許重建未鎖定的手繪'}
export function origin(c:Settings,s?:Sheet|null):Origin {
  if(s&&!usesSource(s))return 'drawing'
  return c.rebuild?.source??(c.terrain?'image':'random')
}
export function initialPlan(c:Settings,s:Sheet|null):Plan {
  const blank=!!s&&!usesSource(s)
  const faithful=blank||!!(c.elevation&&!(c.heightPlan as {limits?:unknown})?.limits)
  const selection=!!(s?.selection&&count(s.selection))
  const saved=s?.generation??(blank?undefined:c.rebuild)
  const layers=(!blank&&c.terrain?(c.terrain as {layers:{land:string,locked?:string}}).layers:undefined)
  const water=(s?.generation??(blank?undefined:c.contour??c.hydrology)) as {water?:boolean,lakes?:number}|undefined
  return {mode:saved?.mode??(faithful?'faithful':'guided'),keep:saved?.keep??(faithful?7:c.terrain?1:0),
    target:selection?'layer':'base',selection,policy:'keep',fresh:false,method:'scale',dx:0,dy:0,
    water:water?.water??(!layers||layers.locked!==layers.land),lakes:water?.lakes??40,ocean:'current'}
}

// 匯入世界沒有隨機構圖欄位。用實際輪廓推算初始目標，保留匯入時的氣候、山系和種子。
export function controlsOf(world:World,s:Sheet|null):Settings {
  const c=world.snapshot.settings,blank=!!s&&!usesSource(s)
  const defaults=engine.generate.defaults
  const width=s?s.w/64:c.width,height=s?s.h/64:c.height
  if(s?.generation&&s.generation.controls.width===width&&s.generation.controls.height===height)
    return s.generation.controls
  if(blank)return {...defaults,width,height,seed:s!.name}
  const contour=c.contour as {mix:number[],spread:number,passes:number,relief:number}|undefined
  const v=selectedOf(world)
  const settings=c.rebuild?.controls??(c.terrain?{...defaults,
    land:Math.min(95,Math.max(10,Math.round(v.t.landTotal*100/v.land.length))),
    count:Math.min(5,Math.max(1,v.t.counts[1]||1))}:c)
  const draft={...defaults,...settings,width,height,seed:c.seed}
  if(c.terrain){
    Object.assign(draft,{environment:c.environment,latitude:c.latitude,density:c.density,riverWidth:c.riverWidth,rainSeed:c.rainSeed})
    if(contour)Object.assign(draft,{passes:contour.passes,relief:contour.relief,
      style:{...draft.style,mix:contour.mix,spread:contour.spread}})
  }
  if(s&&(s.ox||s.oy||s.cut))draft.environment={...draft.environment,zones:draft.environment.zones.map(z=>({...z,x:z.x+s.ox,y:z.y+s.oy}))
    .filter(z=>z.x>=0&&z.y>=0&&z.x<s.w&&z.y<s.h)}
  return draft
}
export const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
export const composition=['land','count','distribution','shape','arms','detail','coastSeed','bay','focus','depth','bridge',
  'channel','lock','boundary','edges','islands','seaLayout','islandCount','islandScale','islandRange','islandPlain']
export const mountain=['relief','passes','ridgeSeed']
export function delta(a:Settings,b:Settings) {
  const differences=(Object.keys(b) as (keyof Settings)[]).filter(key=>key!=='style'&&!same(a[key],b[key]))
  const shape=(c:Settings)=>[c.style?.mix,c.style?.spread,c.style?.main,c.style?.sea]
  if(!same(shape(a),shape(b)))differences.push('style')
  return differences
}
export const validSize=(w:number,h:number)=>Number.isInteger(w)&&Number.isInteger(h)&&w>=2&&w<=23&&h>=2&&h<=23&&w*h<=299
export const resizing=(r:Request)=>r.settings.width!==r.baseline.width||r.settings.height!==r.baseline.height
export function shift(plan:Plan,sw:number,sh:number,w:number,h:number){
  if(plan.method==='scale')return [0,0]
  return [Math.max(Math.min(w-sw,0),Math.min(Math.max(0,w-sw),plan.dx)),
    Math.max(Math.min(h-sh,0),Math.min(Math.max(0,h-sh),plan.dy))]
}
