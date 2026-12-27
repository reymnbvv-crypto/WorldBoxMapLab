import { setMask } from './area'
import { catalog, depthInk, iceSurface, isSoil } from './catalog'
import type { Tiles } from './model'
import { biome } from './selection'
import { grid, lobes, type Grid } from './smartGrid'
import { relief } from './smartRelief'
import { watercourse } from './smartRiver'
import { titles, type Kind, type SmartRequest, type SmartResult } from './smartTypes'

function automatic(g:Grid):Kind{
  const {at,land,wet,high,ink,flags}=g
  if(wet[at])return wet[at]===1?'river':'lake'
  if(!land[at]){
    const water=g.choose(i=>!land[i])
    if(!water.some((v,i)=>!!v&&g.frame(i)))return 'lake'
    const {outside,id}=lobes(g,water,mouthRadius(g),true)
    return outside.has(id)?'sea':id?'inland':'bay'
  }
  if(high[at])return 'range'
  if((flags[at]&1)||iceSurface(ink[at]))return 'ice'
  const {labels,sizes,total}=g.groups(land)
  return sizes[labels[at]]>=Math.min(total*.1,g.n*.05)&&sizes[labels[at]]>=g.n*.02?'continent':'island'
}

function landmass(g:Grid,kind:Kind){
  const {w,h,at,n,size,land,bit,groups,distance}=g
  if(!land[at])throw Error('請點選陸地。')
  // 湖泊、河道不會把一整塊陸地切開。
  const body=g.choose(i=>!!land[i])
  if(kind==='continent'||kind==='island')return {area:body,detail:'已知 · 海陸邊界，包含內陸河湖'}
  if(kind==='mainland'||kind==='peninsula'){
    const neck=1+Math.round(size*Math.min(10,Math.min(w,h)/48))
    const {labels,outside,id}=lobes(g,body,neck,false)
    if(kind==='peninsula'&&outside.has(id))throw Error('這裡連著陸地主體。請點半島末端或提高靈敏度。')
    const test=(i:number)=>!!body[i]&&(kind==='mainland'?outside.has(labels[i]):labels[i]===id)
    return {area:kind==='mainland'?bit(test):g.choose(test),detail:'推估 · 依地峽寬度切分陸塊'}
  }
  const {labels,sizes}=groups(land),seed=labels[at]
  const gap=1+Math.round(size*Math.min(64,Math.min(w,h)/6))
  const possible=bit(i=>!!land[i]&&sizes[labels[i]]<=Math.max(sizes[seed]*3,n*.025))
  if(kind==='islands'){
    const d=distance(bit(i=>!body[i]))
    const near=new Set<number>()
    for(let i=0;i<n;i++)if(possible[i]&&d[i]<=gap+1)near.add(labels[i])
    return {area:bit(i=>near.has(labels[i])),detail:'推估 · 距起點島嶼 '+gap+' 格內的鄰島'}
  }
  // 允許經由第三座島相連。排除體積明顯更大的陸塊，避免經由大陸接通整片海岸。
  const d=distance(bit(i=>!possible[i]))
  const chain=g.choose(i=>!!possible[i]||!land[i]&&d[i]<=Math.ceil(gap/2))
  return {area:bit(i=>!!possible[i]&&!!chain[i]),detail:'推估 · 連續跳島，跨越約 '+gap+' 格海峽'}
}

function mouthRadius({w,h,size}:Grid){
  return 1+Math.round(size*Math.min(14,Math.min(w,h)/32))
}

function waterbody(g:Grid,kind:Kind){
  const {at,land,wet,w,choose}=g
  if(kind==='lake'&&wet[at]===2)return {area:choose(i=>wet[i]===2),detail:'已知 · 湖泊標記'}
  if(land[at])throw Error('請點選水面。')
  const body=choose(i=>!land[i])
  const open=body.some((v,i)=>!!v&&g.frame(i))
  if(kind==='lake'){
    if(open)throw Error('這片水面通往世界邊界，可改選內海、海灣或外海。')
    return {area:body,detail:'推估 · 被陸地完整包圍的水面'}
  }
  if(!open&&kind==='inland')return {area:body,detail:'推估 · 未連到世界邊界的水面'}
  const radius=mouthRadius(g)
  const {labels,outside,id}=lobes(g,body,radius,true)
  if(kind==='sea'){
    if(!open)throw Error('這片水面未連到外海。')
    return {area:choose(i=>!!body[i]&&outside.has(labels[i])),detail:'推估 · 可通往開放邊界的海域'}
  }
  if(kind==='inland'||id&&!outside.has(id)){
    if(outside.has(id))throw Error('這裡是開放海域，請點選狹窄水口內側或提高靈敏度。')
    return {area:choose(i=>!!body[i]&&labels[i]===id),detail:'推估 · 以狹窄水口區分內外海'}
  }
  // 寬口海灣沒有完整的地峽，改從岸邊錨點估計水面。
  const d=g.distance(body)
  if(d[at]>radius*2)throw Error('請在海灣靠岸的一側點選。')
  const x=at%w,y=Math.floor(at/w)
  return {area:choose(i=>!!body[i]&&d[i]<=radius*2&&(x-i%w)**2+(y-Math.floor(i/w))**2<=(radius*4)**2),
    detail:'推估 · 依海岸距離與點選位置圈取灣內水面'}
}

function coast(g:Grid,kind:Kind){
  const {ink,land,size,bit,distance,choose}=g
  const radius=1+Math.round(size*12)
  if(kind==='shelf'){
    const min=size<.4?3:2
    return {area:choose(i=>!land[i]&&depthInk(ink[i])>=min,radius),detail:'推估 · '+(min===3?'淺水':'近海及淺水')+'的相連海床'}
  }
  const inland=distance(land)
  if(kind==='coast')return {area:choose(i=>inland[i]===1,radius,true),detail:'已知 · 陸地緊鄰海面的邊線'}
  const ocean=distance(bit(i=>!land[i]))
  return {area:choose(i=>inland[i]+ocean[i]<=radius,0,true),detail:'已知 · 海岸兩側各 '+radius+' 格'}
}

function ecology(g:Grid,kind:Kind){
  const {at,ink,flags,land,size,base,sheet,choose,w}=g
  if(kind==='biome'){
    const code=biome[ink[at]]
    if(!code)throw Error('請點選有群系的高土或低土。')
    return {area:choose(i=>biome[ink[i]]===code),detail:'已知 · 相同群系，包含高低土'}
  }
  if(kind==='ice')return {area:choose(i=>!!(flags[i]&1)||iceSurface(ink[i]),0,true),detail:'已知 · 冰凍標記和冰雪地格'}
  if(kind==='vegetation')return {area:choose(i=>!!(flags[i]&2),0,true),detail:'已知 · 相連的植被標記'}
  if(kind==='forest'){
    const radius=Math.round(size*6)
    const trees=catalog.map(c=>c.plant?.includes('tree')??false)
    const d=g.distance(g.bit(i=>!(flags[i]&2)||!trees[ink[i]]))
    const area=choose(i=>d[i]<=radius&&isSoil(ink[i])&&!g.wet[i],1,true)
    return {area,detail:radius?'推估 · 依樹木位置及間距圈取林地':'已知 · 相連樹木'}
  }
  const dry=new Set(['desert','infernal','wasteland'])
  const area=choose(i=>{
    if(!land[i]||g.wet[i])return false
    if(dry.has(biome[ink[i]]!))return true
    const x=i%w-sheet.ox,y=Math.floor(i/w)-sheet.oy
    if(!base.humidity||x<0||y<0||x>=base.data.w||y>=base.data.h)return false
    return base.humidity[y*base.data.w+x]<=.13+size*.35
  })
  return {area,detail:'推估 · 乾旱群系'+(base.humidity?'及原世界低濕度區':'')}
}

function region(g:Grid,kind:Kind){
  switch(kind){
    case 'continent':case 'mainland':case 'peninsula':case 'island':case 'islands':case 'archipelago':
      return landmass(g,kind)
    case 'inland':case 'bay':case 'sea':case 'lake':return waterbody(g,kind)
    case 'shelf':case 'shore':case 'coast':return coast(g,kind)
    case 'segment':case 'river':case 'trunk':case 'branch':case 'up':case 'down':case 'watershed':case 'catchment':
      return watercourse(g,kind)
    case 'biome':case 'vegetation':case 'forest':case 'ice':case 'dry':return ecology(g,kind)
    default:return relief(g,kind)
  }
}

export function recognise(request:SmartRequest):SmartResult{
  const g=grid(request),query=request.query
  const kind=query.kind==='auto'?automatic(g):query.kind
  const {area,detail}=region(g,kind)
  const mask:Tiles={}
  let any=false,estimated=false
  for(let i=0;i<g.n;i++)if(area[i]){
    setMask(mask,i,g.w)
    any=true
    if(g.land[i]&&g.flags[i]&4)estimated=true
  }
  if(!any)throw Error('這一帶找不到「'+titles[kind]+'」，請調整位置、類別或靈敏度。')
  const relief=estimated&&['peak','plateau','plain','basin','valley','pass','watershed','catchment'].includes(kind)
  return {mask,anchor:{...query,kind},detail:relief?detail+'，缺少的高程由地格推估':detail}
}
