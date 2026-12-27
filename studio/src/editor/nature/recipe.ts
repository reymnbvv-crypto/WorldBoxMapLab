import { block, getMask, slot } from '../area'
import type { Layer, Sheet, Tiles } from '../model'
import { parsePath } from '../path'
import { defaults, enable, parseOptions } from './options'
import { steps, type Step, type Options } from './types'

export type SeedKey=Step|'branches'
export const keys:SeedKey[]=[...steps,'branches']
export const sketches:Record<number,string>={0:'沿用地形',1:'海洋',5:'陸地',6:'高地',8:'山脊',95:'河道',96:'湖泊'}
export interface Recipe<M=Tiles> {
  // 保留既有生成層的演算法。第二版重建等寬山體，指定完整輪廓或位置規模時才升至第三版。
  version:1|2|3
  seed:string
  turns:Record<SeedKey,number>
  options:Options
  radius:number
  scope:'around'|'all'|'paint'
  sources:string[]
  fingerprint:number
  fields:number
  special:boolean
  area?:M
  sketch?:M
  // 各屬性分開保留。0 沒有畫、1 自由生成、2～100 部分引導、101 完全固定。
  guides:M[]
}

export function remap<M,N>(r:Recipe<M>,fn:(m:M)=>N):Recipe<N> {
  return {...r,area:r.area===undefined?undefined:fn(r.area),sketch:r.sketch===undefined?undefined:fn(r.sketch),guides:r.guides.map(fn)}
}
export function validate(r:Recipe<number>,mask:(i:number)=>Tiles):Recipe {
  function check(ok:unknown):asserts ok {
    if(!ok)throw Error('生成圖層參數、種子或保留遮罩無效。')
  }
  const integer=(n:number,lo=0,hi=4294967295)=>Number.isInteger(n)&&n>=lo&&n<=hi
  check((r?.version===1||r?.version===2||r?.version===3)&&typeof r.seed==='string'&&/^[^\u0000-\u001f\u007f]{0,48}$/.test(r.seed)&&
    r.turns&&keys.every(k=>integer(r.turns[k]))&&integer(r.fingerprint)&&integer(r.fields,1,255)&&
    integer(r.radius,1,256)&&['around','all','paint'].includes(r.scope)&&typeof r.special==='boolean'&&
    Array.isArray(r.sources)&&r.sources.length<=128&&r.sources.every(id=>typeof id==='string'&&/^[\w-]{1,80}$/.test(id))&&
    Array.isArray(r.guides)&&r.guides.length===8)
  const {version,seed,sources,scope,radius,special,fields,fingerprint}=r
  const turns=Object.fromEntries(keys.map(k=>[k,r.turns[k]])) as Recipe['turns']
  const options=parseOptions(r.options)
  check(version===3||options.mountainGuide==='course')
  return {version,turns,seed,options,sources,scope,radius,special,fields,fingerprint,
    sketch:r.sketch===undefined?undefined:mask(r.sketch),
    area:r.area===undefined?undefined:mask(r.area),guides:r.guides.map(mask)}
}
export function hash(s:string) {
  let h=2166136261
  for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)
  return h>>>0
}
// 路徑及可見性屬於來源，修改圖層名稱或選取新工具都不會觸發更新提示。
const fingerprints=new WeakMap<Layer,number>()
export function stamp(s:Sheet,ids:string[]) {
  return hash(JSON.stringify(s.layers.filter(l=>ids.includes(l.id)).map(l=>{
    if(!fingerprints.has(l))fingerprints.set(l,hash(JSON.stringify(l.path?parsePath(l.path):null)))
    return [l.id,l.visible,!l.parent||s.layers.find(p=>p.id===l.parent)?.visible,fingerprints.get(l)]
  })))
}
export function initial(s:Sheet,l:Layer,seed:string):Recipe {
  const layers=s.layers.filter(a=>a.kind==='layer'&&a.visible&&(!a.parent||s.layers.find(g=>g.id===a.parent)?.visible)&&(a===l||a.parent===l.id)&&Object.keys(a.tiles).length)
  const sources=layers.map(a=>a.id)
  const paths=layers.flatMap(a=>a.path?[a.path.kind]:[])
  const turns=Object.fromEntries(keys.map(k=>[k,0])) as Recipe['turns']
  return {version:2,seed:seed.replace(/[\u0000-\u001f\u007f]/g,''),turns,options:paths.length?{...defaults,enabled:enable(...paths)}:defaults,
    scope:sources.length?'around':'all',radius:24,fields:255,special:false,area:s.selection,sources,
    fingerprint:stamp(s,sources),guides:Array<Tiles>(8).fill({})}
}
export function shuffle(r:Recipe,key?:SeedKey,n=1) {
  const turns={...r.turns}
  for(const k of keys)if(!key||k===key||key==='mountain'&&k==='branches')turns[k]=(turns[k]+n)>>>0
  return {...r,turns}
}

// 同一筆的八個屬性常共用遮罩。只複製觸及的頁，另存草繪地貌，原稿不落在底圖。
export function paintGuides(r:Recipe,s:Sheet,indices:Uint32Array|undefined,fields:number,keep:number,intent:number,onlyFixed=false) {
  function draw(old:Tiles,value:number) {
    const next={...old}
    const pages=new Set<number>()
    function paint(i:number) {
      if(s.selection&&!getMask(s.selection,i,s.w))return
      const k=block(i,s.w),j=slot(i,s.w)
      if(onlyFixed&&keep<0&&old[k]?.[j]!==101)return
      if((next[k]?.[j]??0)===value)return
      if(!pages.has(k)){next[k]=old[k]?.slice()??new Uint8Array(4096);pages.add(k)}
      next[k][j]=value
    }
    if(indices)for(const i of indices)paint(i)
    else if(s.selection)for(const key in s.selection) {
      const page=s.selection[key],base=Math.floor(+key/(s.w>>6))*64*s.w+(+key%(s.w>>6))*64
      for(let j=0;j<page.length;j++)if(page[j])paint(base+(j>>6)*s.w+(j&63))
    }
    for(const k of pages)if(!next[k].some(Boolean))delete next[k]
    return pages.size?next:old
  }
  const touched=new Map<Tiles,Tiles>()
  const guides=r.guides.map((old,index)=>{
    if(!(fields&(1<<index)))return old
    if(!touched.has(old))touched.set(old,draw(old,keep+1))
    return touched.get(old)!
  })
  const old=r.sketch??{}
  const sketch=(keep>0&&keep<100||keep<0&&fields===255&&!onlyFixed)?draw(old,intent):old
  if(sketch===old&&guides.every((v,i)=>v===r.guides[i]))return r
  return {...r,guides,sketch:Object.keys(sketch).length?sketch:undefined}
}
export function weight(r:Recipe,i:number,w:number,fields:number) {
  let highest=0
  for(let j=0;j<8;j++)if(fields&(1<<j))highest=Math.max(highest,getMask(r.guides[j],i,w))
  return highest
}

export interface Preview {
  layer:Layer
  diff:Tiles
  blocked:Tiles
  reasons:number[]
  messages:string[]
  affected:number
  estimated:number
}
