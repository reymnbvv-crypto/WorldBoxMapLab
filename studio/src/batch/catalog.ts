import type { Summary, ScoreConfig } from './scoreTypes'
import { defaultConfig } from './scoreTypes'
import { maxBatch, validRecipe, validOptions, type Options, type Recipe } from './recipes'
import { validConfig, validSummary } from './score'

// 同一輪的每個來源只有一份壓縮工程，未收藏案只要參數即可重算。獨立的完整案不巢狀包含其他批次。
export type Thumb='terrain'|'relief'|'biomes'
export type Info={images:Record<Thumb,string>,summary:Summary,check:string,notes:string[],variant:string}
export type Row={
  id:string,name:string,seed:string,source:number,recipe?:Recipe,info?:Info,
  file?:string,keep?:boolean,rejected?:boolean,error?:string,parents:string[],detail?:string
}
export type Source={name:string,file:string,parent?:string,seed?:string,selection?:boolean}
export type Round={id:string,name:string,sources:Source[],rows:Row[],options?:Options}
export type Book={version:1,active:string,rounds:Round[],config:ScoreConfig}
export function empty():Book {return {version:1,active:'',rounds:[],config:defaultConfig}}
export const all=(book:Book)=>book.rounds.flatMap(r=>r.rows)
export const uid=()=>crypto.randomUUID()
export const bytes=(n:number)=>n>=1048576?(n/1048576).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB'
export function roundSize(r:Round) {
  return r.sources.reduce((n,f)=>n+f.file.length,0)+r.rows.reduce((n,row)=>
    n+(row.file?.length??0)+(row.info?.summary.navigation?.length??0)+
    Object.values(row.info?.images??{}).reduce((s,v)=>s+v.length,0)+4096,1024)
}
export const estimated=(b:Book)=>b.rounds.reduce((n,r)=>n+roundSize(r),0)
export function replace(book:Book,round:Round):Book {
  return {...book,active:round.id,rounds:book.rounds.some(r=>r.id===round.id)?
    book.rounds.map(r=>r.id===round.id?round:r):[...book.rounds,round]}
}
export function updateRows(book:Book,edits:Map<string,Partial<Row>>):Book {
  return {...book,rounds:book.rounds.map(r=>({...r,rows:r.rows.map(row=>
    edits.has(row.id)?{...row,...edits.get(row.id)}:row)}))}
}
export function checked(b:Book) {
  const ids=new Set<string>()
  function ensure(ok:unknown):asserts ok {if(!ok)throw Error('候選清單格式不符，已保留目前工程。')}
  function id(v:string){return typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)}
  const name=(x:string,max=96)=>typeof x==='string'&&x.length<=max
  const file=(v:string)=>typeof v==='string'&&v.length>0&&v.length%4===0&&!/[^A-Za-z0-9+/=]/.test(v)
  ensure(b?.version===1&&validConfig(b.config)&&Array.isArray(b.rounds)&&b.rounds.length<=1000)
  for(const r of b.rounds){
    ensure(id(r.id)&&!ids.has(r.id)&&name(r.name)&&Array.isArray(r.sources)&&Array.isArray(r.rows)&&r.rows.length>0&&r.rows.length<=maxBatch)
    ids.add(r.id)
    if(r.options!==undefined)ensure(validOptions(r.options))
    for(const s of r.sources)ensure(name(s.name)&&(s.file===''||file(s.file))&&(!s.parent||id(s.parent)))
    for(const c of r.rows){
      ensure(id(c.id)&&!ids.has(c.id)&&name(c.name)&&name(c.seed,128)&&name(c.error??'',1024)&&name(c.detail??'',1000))
      ids.add(c.id)
      ensure(Array.isArray(c.parents)&&c.parents.every(id)&&Number.isInteger(c.source)&&c.source>=0&&c.source<r.sources.length)
      const source=r.sources[c.source]
      ensure(c.recipe?validRecipe(c.recipe)&&c.seed===c.recipe.seed&&!!source.file&&!!source.seed&&name(source.seed,128)&&
        typeof source.selection==='boolean':!!c.info&&!!c.file)
      if(c.file!==undefined)ensure(c.info&&file(c.file))
      if(c.keep)ensure(!!c.file)
      if(c.info){
        const m=c.info
        ensure(validSummary(m.summary)&&name(m.check)&&name(m.variant)&&Array.isArray(m.notes)&&m.notes.every(v=>name(v,1024)))
        for(const v of [m.images.terrain,m.images.relief,m.images.biomes])
          ensure(typeof v==='string'&&v.length<=1024*1024&&v.startsWith('data:image/png;base64,')&&file(v.slice(22)))
      }
    }
  }
  ensure(b.rounds.some(r=>r.id===b.active))
  return b
}
