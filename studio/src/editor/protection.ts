import { baseInk, isHigh, isSea, isSoil, mountainGrade, iceSurface, depthInk } from './catalog'
import { engine } from '../engine'
import { inks } from './model'
import type { Cell } from './area'

// 位元順序與 area.fields 一致。生成保護從上一份世界取值，貼上從剪貼簿取值。
const COAST=1, HEIGHT=2, DEPTH=4, RANGE=8, WATER=16, BIOME=32, PLANT=64, ICE=128
const ocean=(c:Cell)=>isSea(c.ink) && !c.wet
const mountain=(c:Cell)=>mountainGrade(c.ink)
const soil=(c:Cell)=>isSoil(c.ink)
const high=(c:Cell)=>isHigh(c.ink)
const grade=(c:Cell)=>baseInk(c.ink)
const asset=(c:Cell)=>engine.ecology.assets.get(inks[c.ink])
// 同一群系有高土和低土兩種字串，不能直接把圖層的色票編號當成群系編號。
function matchGrade(biome:Cell,height:Cell) {
  if (high(biome)===high(height)) return biome.ink
  if (inks[biome.ink]==='soil_low'||inks[biome.ink]==='soil_high')
    return inks.indexOf(high(height)?'soil_high':'soil_low')
  const pair=engine.biomes.codes.find(row=>row.includes(inks[biome.ink]))
  if (!pair) return biome.ink
  const ink=inks.indexOf(pair[Number(high(height))])
  return ink>0?ink:biome.ink
}

export function conflicts(old:Cell,next:Cell,fields:number):boolean {
  if (!fields) return false
  if (fields===255) return old.ink!==next.ink || old.z!==next.z || old.wet!==next.wet ||
    old.plant!==next.plant || old.ice!==next.ice
  // 河湖雖然顯示成淺水，仍位於陸地上。改變河道不應連帶改變海岸。
  if ((fields&COAST) && ocean(old)!==ocean(next)) return true
  if ((fields&HEIGHT) && !ocean(old) && (grade(old)!==grade(next) || (old.z!==null && old.z!==next.z))) return true
  if ((fields&DEPTH) && ocean(old) && (depthInk(old.ink)!==depthInk(next.ink) || !ocean(next))) return true
  if ((fields&RANGE) && mountain(old)!==mountain(next)) return true
  if ((fields&WATER) && (old.wet??0)!==(next.wet??0)) return true
  if ((fields&BIOME) && soil(old) && (!soil(next) || matchGrade(old,next)!==next.ink)) return true
  if ((fields&PLANT) && (old.plant!==next.plant || (old.plant && asset(old)!==asset(next)))) return true
  return !!(fields&ICE) && (old.ice!==next.ice || (iceSurface(old.ink)||iceSurface(next.ink))&&old.ink!==next.ink)
}

function copyTerrain(old:Cell,next:Cell,fields:number) {
  return !!(
    ((fields&COAST) && ocean(old)!==ocean(next)) ||
    ((fields&HEIGHT) && !ocean(next)) ||
    ((fields&DEPTH) && ocean(next)) ||
    ((fields&RANGE) && mountain(old)!==mountain(next)) ||
    ((fields&WATER) && (old.wet??0)!==(next.wet??0))
  )
}

export function combine(old:Cell,next:Cell,fields:number):Cell {
  if (!fields || old===next) return old
  if (fields===255) return next
  // 地格只能表示一種地貌。海陸相異、山地級別或河湖改變時，連同相依資料取回。
  const shape=copyTerrain(old,next,fields)||!!((fields&ICE)&&(iceSurface(old.ink)||iceSurface(next.ink)))
  const type=(fields&BIOME) && soil(next)
  const structure=shape || (type && !soil(old)) ? next : old
  let {ink,z,wet}=structure
  if (soil(old) && soil(next)&&!((fields&ICE)&&(iceSurface(old.ink)||iceSurface(next.ink)))) ink=matchGrade(type?next:old,structure)
  // 植被由地格決定實際物種，其地格須可供植被使用且不能同時凍結。
  let plant=(fields&PLANT)?next.plant:old.plant
  let ice=(fields&ICE)?next.ice:old.ice
  if (plant && (fields&PLANT)) {
    if (engine.ecology.assets.get(inks[ink])!==asset(next)) {
      if (!soil(structure) || high(structure)!==high(next)) {
        z=next.z
        wet=next.wet
      }
      ink=next.ink
    }
    ice=false
  }
  if (ice || !engine.ecology.assets.get(inks[ink])) plant=false
  return {ink,z,wet,plant,ice}
}

// 貼上局部屬性時，只能經明確選取的項目改變目的地。無法相容的格子由預覽另行統計。
export function combinePaste(old:Cell,next:Cell,fields:number):Cell|undefined {
  if (fields===255) return next
  const shore=ocean(old)!==ocean(next)
  if (shore && !(fields&COAST)) return
  if ((fields&BIOME) && soil(next) && !soil(old) && !copyTerrain(old,next,fields)) return
  const result=combine(old,next,fields)
  if (!shore && !(fields&WATER) && (old.wet??0)!==(result.wet??0)) return
  if ((fields&PLANT) && next.plant) {
    // 保護時可帶回植被原本的土壤。貼上時則由已勾選的地貌及群系決定土壤。
    const substrate=combine(old,next,fields&~PLANT)
    if (substrate.ice || asset(substrate)!==asset(next)) return
  }
  if ((fields&ICE) && next.ice && !mountain(result) && result.ink!==next.ink) return
  return result
}
