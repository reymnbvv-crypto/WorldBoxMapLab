import { engine } from '../engine'

// 舊版工程與片段用 0 表示透明，1～53 是固定順序。新地格一律附加。
export const inks=['','deep_ocean','close_ocean','shallow_waters','sand','soil_low:grass_low',
  'soil_high:grass_high','hills','mountains','summit']
const standard=engine.biomes.codes.flat()
for(const code of standard)if(!inks.includes(code))inks.push(code)
const previous=inks.length
inks.push(...engine.ecology.sampled)
export function samePalette(table:unknown,legacy:boolean):boolean {
  return Array.isArray(table)&&table.length===(legacy?previous:inks.length)&&table.every((v,i)=>v===inks[i])
}
export const inkInfo=inks.map(code=>engine.palette.info(code))
const parts=inks.map(code=>code.split(':'))
const depth=parts.map(([base])=>Math.max(0,['','deep_ocean','close_ocean','shallow_waters'].indexOf(base)))
const peaks=parts.map(([base])=>['hills','mountains','summit'].includes(base)?inks.indexOf(base):0)
export const depthInk=(ink:number)=>depth[ink]??0
export const isSea=(ink:number)=>depthInk(ink)>0
export const isSoil=(ink:number)=>parts[ink]?.[0].startsWith('soil_')??false
export const mountainGrade=(ink:number)=>peaks[ink]??0
export const isHigh=(ink:number)=>parts[ink]?.[0]==='soil_high'
export const iceSurface=(ink:number)=>/^(?:ice$|snow_|frozen_)/.test(parts[ink]?.[1]??'')
export const baseInk=(ink:number)=>isSoil(ink)?(isHigh(ink)?6:5):depthInk(ink)||mountainGrade(ink)||inks.indexOf(parts[ink][0])
export const categories=['地形','群系','冰雪','熔岩','坑洞','農田','跨土層'] as const
export const catalog=inks.map((code,ink)=>{
  const [base,surface]=parts[ink]
  const standardBiome=standard.includes(code)
  const group=standardBiome?'群系':iceSurface(ink)?'冰雪':base.startsWith('lava')?'熔岩':
    base.startsWith('pit_')?'坑洞':surface==='field'?'農田':surface?'跨土層':'地形'
  const tested=ink>0&&ink<previous
  const experimental=group==='跨土層'||group==='冰雪'||group==='農田'||group==='熔岩'||group==='坑洞'
  const note=group==='農田'?'只寫入農田地表，不會建立農夫或城市。':
    group==='冰雪'?'這是完整冰雪地格字串，與山地的獨立凍結標記分開。':
    group==='跨土層'?'土壤與群系的高低不同，遊戲可能自行轉換。':
    group==='熔岩'?'只寫入熔岩地格，遊戲可能在時間推進後改變狀態。':
    group==='坑洞'?'坑洞使用獨立地格，與三種一般海水不同。':
    tested?'有工具生成與遊戲回存紀錄。':'已見於 v17 樣本，獨立寫入後的行為待確認。'
  const plant=engine.ecology.assets.get(code)
  return {code,ink,...inkInfo[ink],group,experimental,tested,note,plant,standardBiome}
})
export function specialTiles(map:string[],tiles:Uint16Array) {
  const counts=new Uint32Array(map.length)
  for(const id of tiles)counts[id]++
  return map.flatMap((code,i)=>{
    const item=catalog[inks.indexOf(code)]
    return counts[i]&&item&&!item.tested?[{...item,count:counts[i]}]:[]
  })
}
