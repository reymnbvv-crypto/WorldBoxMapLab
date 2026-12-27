import { topZ } from '../brushTypes'
import { BIOME, ICE, PLANT, steps, type Options, type Step } from './types'

export function enable(...selected:Step[]):Options['enabled'] {
  return Object.fromEntries(steps.map(s=>[s,selected.includes(s)])) as Options['enabled']
}

export const styles={detail:'細節修飾',blend:'自然融合',reshape:'自由重塑',custom:'完全自訂'}
export const terrains={natural:'自然起伏',smooth:'平滑',plain:'平原',plateau:'高原',basin:'盆地',hills:'丘陵',erode:'侵蝕',seam:'融接邊緣'}
export const mountains={fold:'年輕褶皺',old:'古老侵蝕',plateau:'高原',coastal:'沿海',volcano:'火山',custom:'自訂'}
export const mountainGuides={outline:'保留完整輪廓',course:'保留主要走向',area:'僅參考位置與規模'}
export const routes={exact:'精確河道',points:'沿控制點',auto:'自動尋路'}
export const priorities={carve:'保留河道開谷',terrain:'保留地勢尋路',free:'自由創作'}

// 切換程度只調整強度、形狀和高程偏移，保留玩家指定的地貌、模組與保護設定。
export const levels={
  detail:{strength:30,offset:1,coastFidelity:95,fidelity:95,maxChange:450},
  blend:{strength:60,offset:4,coastFidelity:75,fidelity:80,maxChange:2800},
  reshape:{strength:90,offset:12,coastFidelity:40,fidelity:45,maxChange:4800},
  custom:{},
}
const ecology=BIOME|PLANT|ICE
export const defaults:Options={
  enabled:enable('coast'),style:'blend',...levels.blend,
  roughness:35,scale:40,islets:20,keepArea:true,keepChannels:true,keepIslands:true,beaches:true,
  terrain:'natural',variation:35,smooth:40,minHeight:0,maxHeight:topZ,keepMean:true,
  mountainStyle:'fold',mountainGuide:'course',ridgeHeight:12500,mountainWidth:15,peaks:45,branches:30,erosion:25,slopes:60,
  keepRidge:true,keepPass:true,keepWater:true,snow:true,
  riverMode:'exact',riverPriority:'carve',bends:30,riverWidth:2,streams:20,valley:40,banks:true,delta:true,lakes:true,
  shelf:50,seaVariation:35,trenches:20,oceanLink:65,
  biome:'auto',moisture:50,temperature:50,vegetation:35,frost:25,blend:60,ecologyFields:ecology,
}

export type Amount={
  [K in keyof Options]:Options[K] extends number?K:never
}[keyof Options]
const ranges:Partial<Record<Amount,[number,number]>>={
  offset:[0,128],minHeight:[0,topZ],maxHeight:[0,topZ],maxChange:[0,topZ],ridgeHeight:[0,topZ],
  riverWidth:[1,257],mountainWidth:[1,257],
}
export function limits(key:Amount):[number,number]{return ranges[key]??[0,100]}
const choices={style:styles,terrain:terrains,mountainStyle:mountains,mountainGuide:mountainGuides,riverMode:routes,riverPriority:priorities}

// 簡易與進階的山形選單共用。只有重新指定山形時才連帶調整貼合度與保留主脊。
export function guide(o:Options,mountainGuide:Options['mountainGuide']):Options {
  return {...o,mountainGuide,keepRidge:mountainGuide!=='area',
    fidelity:mountainGuide==='outline'?100:mountainGuide==='area'?0:levels.blend.fidelity}
}
export function level(o:Options,style:Options['style']):Options {
  const next={...o,style,...levels[style]}
  if(!next.enabled.mountain||style==='custom')return next
  return guide(next,style==='detail'?'outline':style==='reshape'?'area':'course')
}

// 工程和範本共用此驗證。重建兩層物件，只保留已知欄位，不轉型或截短錯誤資料。
export function parseOptions(raw:unknown):Options {
  const o=raw as Options
  function check(valid:boolean){
    if(!valid)throw Error('自然化參數無效，請檢查數值、選項與模組。')
  }
  check(!!o?.enabled&&steps.every(s=>typeof o.enabled[s]==='boolean'))
  const selected=steps.filter(s=>o.enabled[s])
  check(!!selected.length&&o.minHeight<=o.maxHeight)
  const clean={...defaults,enabled:enable(...selected)}
  for(const key of Object.keys(defaults) as (keyof Options)[]){
    if(key==='enabled')continue
    const v=o[key]
    if(key==='mountainGuide'&&v===undefined)continue // v0.22 的工程及範本沿用原有走向。
    if(key==='biome')check(v==='auto'||v==='existing'||typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=22)
    else if(key==='ecologyFields')check(typeof v==='number'&&Number.isInteger(v)&&v>0&&(v&ecology)===v)
    else if(typeof defaults[key]==='boolean')check(typeof v==='boolean')
    else if(typeof defaults[key]==='string')check(typeof v==='string'&&Object.hasOwn(choices[key as keyof typeof choices],v))
    else {
      const [lo,hi]=limits(key as Amount)
      check(typeof v==='number'&&Number.isInteger(v)&&v>=lo&&v<=hi)
    }
    Object.assign(clean,{[key]:v})
  }
  return clean
}
