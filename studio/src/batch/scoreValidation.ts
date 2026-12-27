import { issues, localLimit } from '../geo/types'
import { decode, validNetwork } from './scoreRoutes'
import { filters, preferences, requirements, samples, type Summary, type ScoreConfig } from './scoreTypes'

const size=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=max
const number=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max
const text=(s:unknown):s is string=>typeof s==='string'&&s.length<=512
function list<T>(values:unknown,max:number,check:(v:T)=>boolean):values is T[]{
  return Array.isArray(values)&&values.length<=max&&values.every(check)
}
const exact=(a:unknown,length:number,max:number)=>list(a,length,v=>size(v,max))&&a.length===length
export function validConfig(value:unknown):value is ScoreConfig{
  const c=value as ScoreConfig
  return !!c&&typeof c.preset==='string'&&Object.hasOwn(preferences,c.preset)&&
    exact(c.weights,5,100)&&typeof c.inner==='boolean'&&
    filters.every(k=>size(c[k],requirements[k][2]))&&
    [c.road,c.ship].every(p=>p===null||exact(p,4,8191))
}

export function validSummary(value:unknown):value is Summary {
  const s=value as Summary
  if(!s||!size(s.w,8192)||!size(s.h,8192)||!s.w||!s.h||s.w%64||s.h%64||s.w*s.h>2048*4096)return false
  const a=s.area
  if(!a||!size(a.w,s.w)||!size(a.h,s.h)||!a.w||!a.h||!size(a.y,s.h-a.h)||!size(a.x,s.w-a.w))return false
  const n=a.w*a.h
  const basic=s.coverage==='basic'
  if(basic){
    if(s.w*s.h!==n||n<=localLimit||s.navigation!==''||s.score!==null)return false
  }else if(n>localLimit||s.coverage!==(s.w*s.h===n?'world':'region')||!validNetwork(s.navigation,n))return false
  if(typeof s.sample!=='string'||s.sample.length!==4*Math.ceil(samples*samples*2/3))return false
  try{
    if(decode(s.sample).length!==samples*samples*2)return false
  }catch{return false}
  const cells=[s.land,s.continents,s.islands,s.harbors,s.plain,s.river,s.lake,s.mountains,s.trees,s.ice,
    s.estimated,s.passes,s.ranges,s.basins,s.soil,s.compared]
  if(!cells.every(v=>size(v,n))||!size(s.changed,s.compared)||typeof s.inner!=='boolean')return false
  if(!s.issues||typeof s.issues!=='object'||Array.isArray(s.issues)||
    Object.entries(s.issues).some(([k,v])=>!Object.hasOwn(issues,k)||!size(v,n)))return false
  return list(s.plains,4,v=>size(v,n))&&list(s.reasons,64,text)&&
    list(s.biomes,128,row=>Array.isArray(row)&&row.length===2&&text(row[0])&&size(row[1],n))&&
    [s.reach,s.open].every(v=>number(v,1))&&[s.coast,s.retained].every(v=>v===null||number(v,1))&&
    [s.temperature,s.humidity,s.rain,s.penalty].every(v=>number(v,65536))&&
    (s.heightDelta===null||number(s.heightDelta,65536))&&(s.score===null||number(s.score,100))&&
    list(s.scores,5,v=>v===null||size(v,100))&&s.scores.length===5
}
