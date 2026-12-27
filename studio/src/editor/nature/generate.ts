import { engine, type Variant } from '../../engine'
import { block, getMask, limits, pack, readLayer, setCell, setMask, unpack, type Cell } from '../area'
import { estimatedZ, topZ } from '../brushTypes'
import { baseInk, catalog, depthInk, isSoil, isHigh, mountainGrade } from '../catalog'
import { groundInk, reader, visible, type Layer, type Sheet, type Tiles } from '../model'
import { combine, conflicts as protectedChange } from '../protection'
import { hash, shuffle, weight, type Preview, type Recipe, type SeedKey } from './recipe'
import { HEIGHT, steps, type Context, type Step } from './types'
import { coasts } from './coasts'
import { relief } from './relief'
import { mountains, protectedSlopes } from './mountains'
import { rivers } from './rivers'
import { ocean } from './ocean'
import { ecology } from './ecology'

const modules:Record<Step,(c:Context)=>void>={coast:coasts,relief,mountain:mountains,river:rivers,ocean,ecology}
const materials=catalog.map(({ink,code,plant,experimental})=>({code,sea:depthInk(ink),mountain:mountainGrade(ink),
  soil:isSoil(ink),high:isHigh(ink),plant:!!plant,special:experimental}))
const pairs=engine.biomes.codes.map(pair=>pair.map(code=>materials.findIndex(m=>m.code===code)))
const approximate=materials.map((m,i)=>estimatedZ[baseInk(i)]??(m.soil?1200:0))
type Input=Pick<Variant,'land'|'data'|'wet'|'z'|'climate'>
export interface Request {
  sheet:Sheet
  v:Input
  recipe:Recipe
  target:Layer
  previous?:Layer
  total:number
  reroll?:SeedKey|'all'
}
export type Progress={index:number;step:Step}|{value:Preview}|{error:string}
function random(seed:number) {
  return (x:number,y:number,salt=0)=>{
    let k=seed^Math.imul(x,0x9e3779b1)^Math.imul(y,0x85ebca77)^Math.imul(salt,0xc2b2ae3d)
    k=Math.imul(k^(k>>>16),0x7feb352d)
    k=Math.imul(k^(k>>>15),0x846ca68b)
    return ((k^(k>>>16))>>>0)/4294967296
  }
}

// 兩次掃描近似圓形距離，避免隨著筆畫長度及半徑逐格擴張。
function falloff(source:Uint8Array,w:number,radius:number) {
  const n=source.length,dist=new Uint16Array(n).fill(30000)
  for(let i=0;i<n;i++) {
    if(source[i]){dist[i]=0;continue}
    const x=i%w
    if(x)dist[i]=dist[i-1]+3
    if(i>=w)dist[i]=Math.min(dist[i],dist[i-w]+3,x?dist[i-w-1]+4:30000,x<w-1?dist[i-w+1]+4:30000)
  }
  const strength=new Uint8Array(n)
  for(let i=n-1;i>=0;i--) {
    const x=i%w
    if(x<w-1)dist[i]=Math.min(dist[i],dist[i+1]+3)
    if(i<n-w)dist[i]=Math.min(dist[i],dist[i+w]+3,x?dist[i+w-1]+4:30000,x<w-1?dist[i+w+1]+4:30000)
    strength[i]=Math.max(0,Math.min(255,Math.ceil((1-dist[i]/(3*radius+1))*510)))
  }
  return strength
}
// 完整高度固定也保留手繪格「尚未定高」的狀態。預覽可以估算，不能藉此寫回。
function conflicts(a:Cell,b:Cell,f:number) {
  return !!(f&HEIGHT&&a.z!==b.z)||protectedChange(a,b,f)
}
function keep(c:Cell,prior:Cell,fields:number) {
  if(!fields||!conflicts(prior,c,fields))return c
  const mixed=combine(c,prior,fields)
  return conflicts(prior,mixed,fields)?prior:mixed
}

export function generate(job:Request,index:number,progress:(v:Progress)=>void):Preview {
  const {sheet:s,v,target,previous}=job,{w,h}=s,n=w*h
  const recipe=index?shuffle(job.recipe,job.reroll==='all'?undefined:job.reroll,index):job.recipe
  const {options:o,sources,fields,special,guides,area,scope,radius,turns}=recipe
  const original=s.layers.find(l=>l.id===target.id)
  const layers=s.layers.filter(l=>l.kind==='layer'&&l!==original&&visible(s,l))
  const picked=layers.filter(l=>sources.includes(l.id))
  if(sources.length&&!picked.length)throw Error('引導來源已隱藏或移除，請重新指定來源。')
  const paths=picked.flatMap(l=>l.path?[l.path]:[])
  const selected=new Set(picked)
  const above=original?new Set(s.layers.slice(0,s.layers.indexOf(original))):new Set<Layer>()
  const locked=new Set(layers.filter(l=>l.locked||s.layers.some(g=>g.id===l.parent&&g.locked)))
  const indexByPage=s.fill.map((_,k)=>layers.filter(l=>l.tiles[k]))
  const ground=reader({...s,layers:[]},v,true)
  const under=reader({...s,layers:s.layers.filter(l=>l!==original&&!(selected.has(l)&&l.path?.kind==='river'))},v)
  const owner=new Uint8Array(n),source=new Uint8Array(n),mask=limits(s,'generation')
  const ink=new Uint8Array(n),wet=new Uint8Array(n),details=new Uint32Array(n),z=new Int32Array(n)
  const climate=v.climate?{heat:new Uint8Array(n).fill(255),rain:new Uint8Array(n).fill(255)}:undefined
  const messages=new Set<string>()
  if(picked.length<sources.length)messages.add('已略過隱藏或不存在的來源。')
  const guided=guides.some(m=>Object.keys(m).length>0)
  const mark=scope==='paint'||guided||recipe.sketch?new Uint8Array(n):undefined
  // 由上往下確定可見地格的來源。原始圖層與工程資料皆唯讀。
  for(let i=0;i<n;i++){
    let cell:Cell|undefined
    for(const l of indexByPage[block(i,w)]){
      cell=readLayer(l,i,w)
      if(!cell)continue
      if(selected.has(l))source[i]=cell.ink
      owner[i]=above.has(l)?4:locked.has(l)?2:!selected.has(l)?1:0
      break
    }
    if(!cell)cell=ground(i)
    ink[i]=cell.ink
    details[i]=pack(cell)
    if(mark){
      const a=weight(recipe,i,w,255)
      const hint=recipe.sketch&&getMask(recipe.sketch,i,w)
      if(hint){source[i]=hint>=95?3:hint;mark[i]=1}
      if(a){mark[i]=1;if(a>1&&a<101&&!source[i])source[i]=cell.ink}
    }
    if(climate&&v.climate) {
      const x=i%w-s.ox,y=Math.floor(i/w)-s.oy,j=y*v.data.w+x
      if(x>=0&&x<v.data.w&&y>=0&&y<v.data.h&&v.land[j]&&groundInk(s,i)===0) {
        climate.heat[i]=Math.round(100*v.climate.temperature[j])
        climate.rain[i]=Math.round(100*v.climate.humidity[j])
      }
    }
  }
  if(scope==='around'&&!source.some(Boolean))throw Error('請指定可見的引導圖層或塗抹引導，再預覽周圍地形。')
  if(scope==='paint'&&!mark?.some(Boolean))throw Error('請先在地圖塗抹要生成的範圍。')
  const reach=scope==='around'?falloff(source,w,radius):undefined
  const strength=new Uint8Array(n),protection=new Uint8Array(n)
  const diff:Tiles={},blocked:Tiles={},reasons=[0,0,0,0,0,0,0]
  const base=ink.slice(),metadata=details.slice()
  // 只略過指定的山脈路徑（含土質坡腳）與手繪山體。重算時從同一份底圖取回土壤及植被。
  function beneath(i:number):Cell {
    if(!picked.length||owner[i])return unpack(base[i],metadata[i])
    for(const l of indexByPage[block(i,w)]){
      const cell=readLayer(l,i,w)
      if(!cell)continue
      if(!selected.has(l)||locked.has(l)||above.has(l))return cell
      if(l.path?.kind!=='mountain'&&!materials[cell.ink].mountain)return cell
    }
    return ground(i)
  }
  const layer:Layer={...target,tiles:{},detail:undefined,recipe}
  const prior=previous??original
  let affected=0,estimated=0,plants=0
  function write(i:number,c:Cell) {
    ink[i]=c.ink;details[i]=pack(c);z[i]=c.z??approximate[c.ink];wet[i]=c.wet??0
  }
  const get=(i:number)=>unpack(ink[i],details[i])
  function deny(i:number,reason:number) {
    const flag=1<<reason,was=getMask(blocked,i,w)
    if(!(was&flag)){setMask(blocked,i,w,was|flag);reasons[reason]++}
    return false
  }
  for(let i=0;i<n;i++) {
    const raw=get(i)
    const saved=original&&readLayer(original,i,w)
    const last=prior&&readLayer(prior,i,w)
    let extent=scope==='paint'&&!mark?.[i]?0:reach?.[i]??255
    if(area)extent=Math.min(extent,getMask(area,i,w))
    if(s.selection)extent=Math.min(extent,getMask(s.selection,i,w))
    if(!extent||owner[i]){
      if(extent&&owner[i])deny(i,owner[i]===2?1:0)
      // 範圍外保留既有結果。選區內局部重抽時，沿用上一次候選的其他區域。
      const carry=(!extent&&job.reroll?last:saved)
      if(carry)setCell(layer,i,w,carry)
      write(i,owner[i]===4?raw:carry??raw)
    }else {
      const zones=getMask(mask,i,w)
      let fixed=0
      if(guided)for(let j=0;j<8;j++)if(getMask(guides[j],i,w)===101)fixed|=1<<j
      const reserved=!special&&(materials[raw.ink].special||saved&&materials[saved.ink].special)
      if(zones)deny(i,2)
      if(fixed)deny(i,3)
      if(reserved)deny(i,4)
      const permanent=reserved?255:zones|(~fields&255)
      const hint=recipe.sketch&&getMask(recipe.sketch,i,w)
      let cell=raw
      // 山脊草稿可以跨河引導山勢，但在造山模組判斷保留水系之前不能先塗掉河湖。
      const keepWater=recipe.version>=2&&o.enabled.mountain&&o.keepWater&&hint===8&&raw.wet
      if(hint&&o.strength&&!keepWater){
        const draft:Cell={ink:hint>=95?3:hint,wet:hint>=95?hint-94:0,plant:false,ice:false,
          z:hint===1?null:hint>=95?Math.min(raw.z??1200,1200):estimatedZ[hint]}
        if(conflicts(raw,draft,permanent|fixed))deny(i,5)
        else cell=draft
      }
      cell=keep(cell,last??raw,fixed)
      cell=keep(cell,saved??raw,permanent)
      if(fixed&&conflicts(last??raw,cell,fixed))deny(i,5)
      write(i,cell)
      protection[i]=permanent|fixed
      strength[i]=extent
      if(protection[i]!==255)affected++
      if(cell.z===null&&!materials[cell.ink].sea)estimated++
    }
    if(details[i]&1)plants++
  }
  let stage:Step='coast',rigid:Uint8Array|undefined
  const exact=o.enabled.river&&o.riverMode==='exact'?wet.slice():undefined
  // 完整輪廓保留的是山地範圍，允許內部峰谷與積雪改變。其餘模組也須遵守同一界線。
  const outline=o.enabled.mountain&&o.mountainGuide==='outline'?ink.map(k=>Number(!!materials[k].mountain)):null
  function fixedAt(i:number) {
    return protection[i]|(stage!=='mountain'&&rigid?.[i]?rigid[i]:0)|(exact?.[i]?255:0)
  }
  function power(i:number,f:number) {
    if(!strength[i]||fixedAt(i)&f)return 0
    const kept=guided?Math.max(0,weight(recipe,i,w,f)-1):0
    return strength[i]/255*(o.strength/100)*(1-kept/100)
  }
  function allows(i:number,cell:Cell) {
    if(i<0||i>=n||!materials[cell.ink]||!cell.ink||cell.plant&&(cell.ice||!materials[cell.ink].plant)||
      cell.z!==null&&(!Number.isInteger(cell.z)||cell.z<0||cell.z>topZ))return false
    if(ink[i]===cell.ink&&details[i]===pack(cell))return true
    if(!strength[i]||!o.strength)return false
    if(outline&&!!outline[i]!==!!materials[cell.ink].mountain)return false
    const fixed=fixedAt(i)
    if(fixed&&conflicts(get(i),cell,fixed))return deny(i,5)
    if(cell.plant&&!(details[i]&1)&&plants>=180000)return deny(i,6)
    return true
  }
  const seed=(key:Step|'branches')=>random(hash(JSON.stringify([recipe.seed,key,turns[key]])))
  const c:Context={w,h,paths,o,source,materials:special?materials.map(m=>({...m,special:false})):materials,pairs,ink,wet,z,climate,radius,get,under,power,allows,
    revision:recipe.version,beneath,sketched:i=>!!recipe.sketch&&getMask(recipe.sketch,i,w)===8,
    random:seed(stage),branchRandom:seed('branches'),warn:m=>messages.add(m),
    put(i,cell) {
      if(!allows(i,cell))return false
      plants+=Number(cell.plant)-(details[i]&1)
      write(i,cell)
      return true
    }}
  if(o.enabled.mountain&&(o.keepRidge||o.keepPass))rigid=protectedSlopes(c)
  if(affected&&o.strength)for(const step of steps)if(o.enabled[step]){
    stage=step
    c.random=seed(step)
    progress({index,step})
    modules[step](c)
  }
  for(let i=0;i<n;i++)if(strength[i]) {
    const cell=get(i)
    const saved=original&&readLayer(original,i,w)
    if(base[i]!==ink[i]||metadata[i]!==details[i])setCell(layer,i,w,cell)
    if(saved?saved.ink!==ink[i]||pack(saved)!==details[i]:base[i]!==ink[i]||metadata[i]!==details[i])setMask(diff,i,w)
  }
  if(!affected)messages.add('沒有可修改的地格，請檢查範圍、圖層或保護設定。')
  return {layer,diff,blocked,reasons,messages:[...messages],affected,estimated}
}
