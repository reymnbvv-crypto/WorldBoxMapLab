import mapLab from '../../generated/engine.js'
import {heightInk} from '../brushTypes'
import type {Cell} from '../area'
import type {Context} from './types'

type Grid={w:number,h:number,land:Uint8Array,z:Int32Array}
type ClimateGrid={w:number,h:number,s:number}
type OceanOptions={
  mode:string,shallow:number,shelf:number,variation:number,relief:number,link:number,offshore:number
}

// 只接入 4D～4G 的純地理模組。編輯器的筆色、地格和保護規則仍由每格的 Context 處理。
export const geo=mapLab as {
  core:{
    clamp:(v:number,lo?:number,hi?:number)=>number
    noise:(key:number,x:number,y:number)=>number
    coastDistance:(a:Uint8Array,w:number,h:number)=>Float32Array
    groups:(a:Uint8Array,w:number,h:number)=>{labels:Int32Array,sizes:number[],total:number}
  }
  ocean:{
    defaults:()=>OceanOptions
    build:(grid:Grid&{seed:number},options:OceanOptions)=>Uint16Array
  }
  climate:{
    banks:(b:ClimateGrid,v:{z:Int32Array,wet:Uint8Array,types:Uint8Array})=>Float32Array
    precipitation:(b:ClimateGrid,land:Uint8Array,z:Int32Array,variation:Float32Array,
      e:{wind:string,shadow:number,rainfall:number})=>Float32Array
  }
  biomes:{rows:[string,number,number,number,number,...unknown[]][]}
}
export const {clamp,noise,coastDistance,groups}=geo.core
export const keyOf=(c:Context,salt=0)=>Math.floor(c.random(0,0,salt)*4294967296)

// 河湖屬於陸塊，不能從河口向內侵蝕，或沿河道生成陸棚。
export function mainland({ink,materials,wet}:Context) {
  return ink.map((v,i)=>Number(!!wet[i]||!materials[v].sea))
}

// 群系和水深等離散值以連續地理區塊混合，避免在羽化帶內逐格抽出雜點。
export function patch(key:number,x:number,y:number,span:number) {
  const u=(.82*x+.57*y)/span,v=(.82*y-.57*x)/span
  return clamp(.5+.51*noise(key,u,v)+.19*noise(key+1,2.68*u,2.68*v),.01,.99)
}

const soilGrades=new WeakMap<Context['pairs'],number[][]>()

export function atHeight(c:Context,old:Cell,z:number):Cell {
  const grade=heightInk(z)
  let ink=grade
  if((grade===5||grade===6)&&c.materials[old.ink].soil){
    let grades=soilGrades.get(c.pairs)
    if(!grades){
      grades=[]
      const bare=['soil_low','soil_high'].map(code=>c.materials.findIndex(m=>m.code===code))
      for(const pair of [...c.pairs,bare])if(pair.every(v=>v>0)){
        grades[pair[0]]=grades[pair[1]]=pair
      }
      soilGrades.set(c.pairs,grades)
    }
    ink=grades[old.ink]?.[grade-5]??grade
  }
  return {ink,z,wet:old.wet,plant:old.plant&&c.materials[ink].plant,ice:old.ice&&ink>=8&&ink<=9}
}
