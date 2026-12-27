import { engine } from '../engine'
import type { Stroke } from '../viewport/brush'
import { clamp, type Point } from '../viewport/camera'
import { block, getMask, limits, pack, plain, slot, type Cell } from './area'
import { baseInk, catalog, depthInk, iceSurface, inks, isHigh, isSea, isSoil, mountainGrade } from './catalog'
import { activeLayer, writable, type Brush, type Layer, type Sheet, type Tiles } from './model'
import { estimatedZ, heightInk, topZ, type Precision } from './brushTypes'
import { conflicts } from './protection'

export interface PaintSource {
  sheet:Sheet
  brush:Brush
  read:(index:number)=>Cell
  ignore:boolean
  plantCount:number
}
export const soilPairs=engine.biomes.codes.map(row=>row.map(code=>inks.indexOf(code)))
const pairs=inks.map((_,ink)=>soilPairs.find(pair=>pair.includes(ink)))
const midZ=(c:Cell)=>c.z??estimatedZ[baseInk(c.ink)]??0

// 以世界格座標和種子取樣。一次筆畫內的事件數、選區分頁順序及預覽次數都不影響結果。
function noise(seed:string) {
  let value=2166136261
  for(let i=0;i<seed.length;i++) value=Math.imul(value^seed.charCodeAt(i),16777619)
  return (x:number,y:number,stream:number)=>{
    let n=value^Math.imul(x,0x9e3779b9)^Math.imul(y,0x85ebca6b)^Math.imul(stream,0x51d7348d)
    n=Math.imul(n^(n>>>16),0x7feb352d)
    n=Math.imul(n^(n>>>15),0x846ca68b)
    return ((n^(n>>>16))>>>0)/4294967296
  }
}

// 只複製本次修改涉及的分頁。替換地格時一併更新或清除附屬資料。
function layerWriter(layer:Layer,w:number) {
  const tiles={...layer.tiles},detail={...layer.detail}
  let changes=0
  function put(i:number,c:Cell) {
    const k=block(i,w),j=slot(i,w),bits=pack(c)
    if(tiles[k]?.[j]===c.ink&&(detail[k]?.[j]??0)===bits)return
    if(tiles[k]===layer.tiles[k])tiles[k]=tiles[k]?.slice()??new Uint8Array(4096)
    tiles[k][j]=c.ink
    if(bits||detail[k]?.[j]) {
      if(detail[k]===layer.detail?.[k])detail[k]=detail[k]?.slice()??new Uint32Array(4096)
      detail[k][j]=bits
    }
    changes++
  }
  function finish() {
    if(!changes)return
    for(const k in detail)if(detail[k]!==layer.detail?.[k]&&!detail[k].some(Boolean))delete detail[k]
    return {...layer,tiles,detail:Object.keys(detail).length?detail:undefined}
  }
  return {put,finish}
}

function allowed(c:Cell,p:Precision,filter:Set<number>) {
  if(filter.size&&!filter.has(c.ink))return false
  if(p.minZ>0||p.maxZ<topZ) {
    if(c.z==null||c.z<p.minZ||c.z>p.maxZ)return false
  }
  switch(p.surface) {
    case 'land':return !isSea(c.ink)&&!c.wet
    case 'sea':return isSea(c.ink)&&!c.wet
    case 'water':return isSea(c.ink)||!!c.wet
    case 'soil':return isSoil(c.ink)
    case 'peak':return mountainGrade(c.ink)>0
    default:return true
  }
}

// 草原、沙漠等配對依新高度改用對應高低土，不重算氣候與流域。
function regrade(c:Cell,z:number,p:Precision):Cell|undefined {
  const ocean=isSea(c.ink)&&!c.wet
  if(!p.coast&&ocean)return
  if(p.coast&&z<=0)return ocean?c:plain(3)
  z=clamp(z,0,topZ)
  if(!ocean&&z===midZ(c)&&c.z!=null)return c
  if(c.wet)return {...c,z}
  const grade=heightInk(z)
  let ink=grade
  if((grade===5||grade===6)&&isSoil(c.ink)) {
    ink=pairs[c.ink]?.[grade-5]??(isHigh(c.ink)===(grade===6)?c.ink:inks.indexOf(grade===6?'soil_high':'soil_low'))
  }
  return {ink,z,wet:0,plant:c.plant&&!!catalog[ink].plant,ice:c.ice&&ink>=8&&ink<=9}
}

function sculpt(source:PaintSource,i:number,c:Cell,p:Precision,amount:number,ramp:number) {
  const {sheet:{w,h},read}=source
  const z=midZ(c)
  let to=p.height
  if(p.heightAction==='raise')to=z+p.increment
  if(p.heightAction==='lower')to=z-p.increment
  if(p.heightAction==='ramp')to=ramp
  if(p.heightAction==='smooth') {
    const x=i%w,y=Math.floor(i/w)
    let n=0,total=0
    for(let r=Math.max(0,y-1);r<=Math.min(y+1,h-1);r++)for(let j=Math.max(0,x-1);j<=Math.min(x+1,w-1);j++) {
      const neighbor=read(r*w+j)
      if(!p.coast&&isSea(neighbor.ink)&&!neighbor.wet)continue
      total+=midZ(neighbor)
      n++
    }
    to=n?total/n:z
  }
  return regrade(c,Math.round(z+(to-z)*amount),p)
}

function water(c:Cell,p:Precision,gradient:number):Cell|undefined {
  const depth=depthInk(c.ink)
  switch(p.waterAction) {
    case 'set':return plain(4-p.depth)
    case 'river':
    case 'lake':return {...plain(4-p.depth),wet:p.waterAction==='lake'?2:1,z:c.z}
    default:{
      if(!depth)return
      const ink=p.waterAction==='gradient'?gradient:clamp(depth+(p.waterAction==='deeper'?-1:1),1,3)
      return ink===depth?c:{...c,ink}
    }
  }
}

function biome(c:Cell,p:Precision):Cell|undefined {
  if(!isSoil(c.ink))return
  const high=p.soil==='same'?isHigh(c.ink):p.soil==='high'
  const ink=soilPairs[p.biome][Number(high)]
  const z=c.z==null||high===isHigh(c.ink)?c.z:high?clamp(c.z,2441,4650):clamp(c.z,401,2440)
  return {...c,ink,z,plant:c.plant&&!!catalog[ink].plant}
}

// 兩種已知的冰雪編碼。高山使用獨立凍結索引，其餘只採樣本已出現的完整字串。
function freeze(c:Cell,p:Precision):Cell|undefined {
  const code=inks[c.ink].split(':')[0]
  if(p.ice==='thaw') {
    if(!c.ice&&!iceSurface(c.ink))return c
    return {...c,ice:false,ink:inks.indexOf(code)}
  }
  if(c.ice||iceSurface(c.ink))return c
  if(c.ink===8||c.ink===9)return {...c,ice:true,plant:false}
  const effect=isSoil(c.ink)?'snow_block':code==='sand'?'snow_sand':code==='hills'?'snow_hills':'ice'
  const ink=inks.indexOf(code+':'+effect)
  if(ink>0)return {...c,ink,plant:false}
}

// 逐格保存間距檢查讀過的結果，只有筆觸附近會配置記憶體，既有植被不會被擠掉。
function occupancy({read,sheet:{w,h}}:PaintSource,gap:number) {
  const seen:Tiles={}
  return (x:number,y:number)=>{
    for(let ry=Math.max(0,y-gap);ry<=Math.min(y+gap,h-1);ry++)for(let rx=Math.max(0,x-gap);rx<=Math.min(x+gap,w-1);rx++) {
      const i=ry*w+rx,k=block(i,w),j=slot(i,w)
      const page=seen[k]??(seen[k]=new Uint8Array(4096))
      if(!page[j])page[j]=read(i).plant?2:1
      if(page[j]===2)return false
    }
    const i=y*w+x
    seen[block(i,w)][slot(i,w)]=2
    return true
  }
}

function ramp(source:PaintSource,origin?:Point,end?:Point) {
  const {brush:{precision:p},sheet:{w},read}=source
  if(!origin||!end)return
  const dx=end.x-origin.x,dy=end.y-origin.y,d=dx*dx+dy*dy
  if(!d)return
  const start=read(origin.y*w+origin.x)
  const a=p.mode==='depth'?depthInk(start.ink)||3:midZ(start)
  const b=p.mode==='depth'?4-p.depth:p.height
  return (x:number,y:number)=>a+(b-a)*clamp(((x-origin.x)*dx+(y-origin.y)*dy)/d,0,1)
}

export const isRamp=(p:Precision)=>p.mode==='height'&&p.heightAction==='ramp'||p.mode==='depth'&&p.waterAction==='gradient'
export const sampling=(p:Precision)=>p.mode==='height'&&p.heightAction==='sample'
export const simpleColor=(p:Precision)=>p.mode==='tile'&&p.density===100&&p.strength===100&&p.hardness===100&&
  p.pressure!=='strength'&&p.edge!=='rough'&&!p.feather&&!p.allowed.length&&p.surface==='all'&&!p.minZ&&p.maxZ===topZ

// 預覽與提交走同一套判定，整筆從筆畫前的世界讀值，重疊的格子也只會抬升一次。
export function precisionPaint(source:PaintSource,indices:Uint32Array,stroke?:Stroke,preview?:(i:number,c:Cell)=>void) {
  const {sheet:s,brush:{precision:p,ink},ignore,read}=source
  const original=activeLayer(s)
  const writer=preview?null:layerWriter(original,s.w)
  const random=noise(p.seed), total=p.mix.reduce((n,a)=>n+a.weight,0)
  const filter=new Set(p.allowed)
  const gradient=isRamp(p)&&ramp(source,stroke?.origin,stroke?.end)
  const guard=ignore?undefined:limits(s)
  const vacant=p.mode==='vegetation'&&p.plant==='add'&&p.gap?occupancy(source,p.gap):undefined
  let plants=source.plantCount
  const result={written:0,blocked:0,outside:0,incompatible:0,capped:0,unusual:0}
  function step(i:number) {
    const selection=s.selection?getMask(s.selection,i,s.w):255
    if(!selection){result.outside++;return}
    const x=i%s.w,y=Math.floor(i/s.w)
    if(p.density<100&&random(x,y,1)>=p.density/100)return
    let weight=stroke?.weight(i)??1
    // 不規則只作用於外緣，中央滿強度和單格筆尖永遠不會漏畫。
    if(p.edge==='rough'&&weight>0&&weight<1)weight=clamp(weight+random(x,y,2)-.5,0,1)
    let strength=weight*p.strength/100
    if(p.feather)strength*=selection/255
    if(strength<=0||p.mode!=='height'&&strength<1&&random(x,y,3)>=strength)return
    const c=read(i)
    if(!allowed(c,p,filter))return
    let next:Cell|undefined
    switch(p.mode) {
      case 'tile':next=plain(ink);break
      case 'mix':{
        let value=random(x,y,4)*total
        for(const choice of p.mix) {
          value-=choice.weight
          if(value<0){next=plain(choice.ink);break}
        }
        break
      }
      case 'height':next=sculpt(source,i,c,p,strength,gradient?gradient(x,y):p.height);break
      case 'depth':next=water(c,p,gradient?Math.round(gradient(x,y)):4-p.depth);break
      case 'biome':next=biome(c,p);break
      case 'frost':next=freeze(c,p);break
      case 'vegetation':
        if(p.plant==='remove'||!c.ice&&catalog[c.ink].plant)next={...c,plant:p.plant==='add'}
        break
    }
    if(!next){result.incompatible++;return}
    if(next===c)return
    if(guard&&conflicts(c,next,getMask(guard,i,s.w))){result.blocked++;return}
    if(p.mode==='vegetation'&&next.plant) {
      if(c.plant)return
      if(plants>=180000){result.capped++;return}
      if(vacant&&!vacant(x,y))return
      plants++
    }
    if(p.mode!=='tile'&&p.mode!=='mix'&&next.ink===c.ink&&pack(next)===pack(c))return
    if((mountainGrade(next.ink)&&isSea(c.ink)&&!c.wet)||(next.wet&&mountainGrade(c.ink))||
      ((next.ice||iceSurface(next.ink))&&inks[c.ink].includes('desert')))result.unusual++
    if(preview)preview(i,next)
    else writer!.put(i,next)
    result.written++
  }
  if(writable(s,original)&&!sampling(p))for(const i of indices)step(i)
  const updated=writer?.finish()
  const sheet=updated?{...s,layers:s.layers.map(l=>l===original?updated:l)}:s
  return {...result,sheet}
}
