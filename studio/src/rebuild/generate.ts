import { engine, type Result, type Variant } from '../engine'
import type { Reconstruction, Settings } from '../settings/types'
import { composite, fresh, usesSource, type Sheet } from '../editor/model'
import { layout } from './layout'
import { finishLayers } from './layers'
import { surface, type Surface } from './surface'
import { composition, delta, initialPlan, mountain, origin, resizing, same, shift, validSize, type Request, type Review } from './plan'

type Grid={w:number,h:number,land:Uint8Array,z?:Uint16Array,locked?:Uint8Array,depth?:Uint16Array}
type Contour={mix:number[],spread:number,relief:number,passes:number,water:boolean,release:boolean,lakes:number,
  salts:{ridge:number},local:unknown[]}
const api=engine as unknown as {
  terrain:{pack:(v:Grid)=>{layers:{z:string,locked:string,land:string}}}
  ocean:{defaults:()=>object}
  contour:{start:(c:Settings)=>Settings}
}
const generation=engine.generate
function controls(r:Request,notes:string[]) {
  const {settings:c,baseline,plan}=r
  const w=c.width*64,h=c.height*64,W=baseline.width*64,H=baseline.height*64
  const [dx,dy]=shift(plan,W,H,w,h)
  const environment={...c.environment}
  if(resizing(r)&&!plan.fresh){
    const scale=plan.method==='scale'
    environment.zones=environment.zones.map(z=>({...z,
      x:scale?Math.floor((z.x+.5)*w/W):z.x+dx,y:scale?Math.floor((z.y+.5)*h/H):z.y+dy,
      r:scale?Math.max(1,Math.min(128,Math.round(z.r*Math.sqrt(w*h/(W*H))))):z.r
    })).filter(z=>z.x>=0&&z.y>=0&&z.x<w&&z.y<h)
    if(environment.zones.length!==c.environment.zones.length)notes.push('新邊界外的群系核心會隨裁切移除。')
  }
  const settings={...c,environment}
  delete settings.workshop
  delete settings.adjust
  return generation.baseSettings(settings)
}

function photo(r:Request,c:Settings,s:Surface,changes:string[],notes:string[],redraw:boolean) {
  const {previous:old,plan:p}=r
  const {width,height,latitude,environment,rainSeed,density,riverWidth,seed}=c
  const {coast,fixed,holdHeight,heights}=s
  const w=width*64,h=height*64
  const rec:Reconstruction={version:1,mode:p.mode,keep:p.keep,controls:c,source:origin(old,r.sheet)}
  if(!redraw&&(p.keep&1)&&changes.some(k=>composition.includes(k))){
    // 未套用的構圖值不應變成下次計算差異的基準。
    const patch=Object.fromEntries(composition.map(k=>[k,r.baseline[k as keyof Settings]]))
    rec.controls={...c,...patch}
    if(c.style.sea||engine.styles.lead(c.style)===3)rec.controls.bay='inner'
  }
  const shared={version:'0.6.11',width,height,seed,latitude,environment,rainSeed,density,riverWidth,rebuild:rec}
  const blank=!!r.sheet&&!usesSource(r.sheet)
  const hadContour=old.contour as Contour|undefined
  const currentWater=(old.workshop as {sea?:unknown})?.sea??old.ocean
  const ocean=p.ocean==='current'||p.keep&4?currentWater:{...api.ocean.defaults(),mode:p.ocean}
  const topo=changes.some(k=>mountain.includes(k)||k==='style'||k==='seed')
  const original=!resizing(r)&&!blank&&!r.sheet?.cut&&w===r.current.data.w&&h===r.current.data.h
  const reset=topo&&!(p.keep&2)
  const raw=!hadContour&&!old.elevation
  const originalPlan=initialPlan(old,r.sheet)
  const flowChanged=originalPlan.water!==p.water||originalPlan.lakes!==p.lakes
  if(changes.some(k=>mountain.includes(k))&&p.keep&2)
    notes.push('高度已保留。要重塑山勢，請取消保留高度。')
  // 沿用第四階段的原始色階、分區及調整紀錄。只改風向、氣候、河寬時不另造山。
  if(original&&old.terrain&&!redraw&&(!reset||hadContour)&&
     (!old.workshop||!reset)&&(!old.elevation||!reset)&&
     (!r.sheet?.layers.some(l=>l.visible&&Object.keys(l.tiles).length)||p.policy!=='rebuild')&&
     (!hadContour||!old.rebuild?.height||!reset)&&
     (!raw||!topo&&!flowChanged)){
    const next={...old,...shared,ocean}
    if(old.rebuild?.height){rec.height=old.rebuild.height;rec.fixed=old.rebuild.fixed}
    if(hadContour) {
      const layers=(old.terrain as {layers:{locked?:string,land:string}}).layers
      const contour={...hadContour,lakes:p.lakes,water:p.water,release:p.water&&layers.locked===layers.land}
      if(reset)Object.assign(contour,{relief:c.relief,passes:c.passes,mix:c.style.mix,spread:c.style.spread,
        salts:{...contour.salts,ridge:c.ridgeSeed}})
      next.contour=contour
    }
    if(old.elevation)next.hydrology={water:p.water,lakes:p.lakes}
    if(old.workshop&&p.ocean!=='current'&&(old.workshop as {version:number}).version===2)
      next.workshop={...old.workshop,sea:ocean}
    return generation.run(next)
  }
  const reference=redraw?generation.run(c).pick:undefined
  const shape=reference?layout(c,coast,fixed,reference.land,changes,p.mode):{land:coast,notes:[],islands:undefined}
  const {land}=shape
  notes.push(...shape.notes)
  if(old.workshop&&!blank)notes.push('既有調整已併入新的地形來源，原設定可由復原或先前版本取回。')
  if(old.elevation&&!blank)notes.push('重建後改用新的海陸和山系，原始高度設定保留在上一步。')
  const base={...shared,terrain:api.terrain.pack({w,h,land}),divisions:[],
    ...(!blank&&old.imageImport?{imageImport:{...old.imageImport,width,height}}:{})} as unknown as Settings
  const next=api.contour.start(base)
  const f=next.contour as Contour
  Object.assign(f,{water:p.water,lakes:p.lakes,mix:c.style.mix,spread:c.style.spread,relief:c.relief,passes:c.passes})
  f.salts.ridge=c.ridgeSeed
  // 在水文運算前放回指定高度。新增海格交給海底生成，新增島嶼可預留連續腹地。
  const depth=s.depth.slice()
  for(let i=0;i<land.length;i++){
    if(!land[i]){
      heights[i]=0
      holdHeight[i]=0
      if(coast[i])depth[i]=1000
      continue
    }
    depth[i]=0
    if(!coast[i]){
      holdHeight[i]=0
      if(shape.islands?.[i]&&c.islandPlain){
        heights[i]=Math.min(3800,reference?.z[i]||1200)
        holdHeight[i]=1
      }
    }else if(!reset&&!redraw||p.keep&2)holdHeight[i]=1
  }
  if(holdHeight.includes(1)){
    const ref=api.terrain.pack({w,h,land,z:heights,locked:holdHeight})
    rec.height=ref.layers.z
    rec.fixed=ref.layers.locked
  }
  const preserveSea=p.keep&4||!redraw&&p.ocean==='current'
  if(preserveSea)next.terrain=api.terrain.pack({w,h,land,depth})
  else next.ocean=ocean??api.ocean.defaults()
  return generation.run(next)
}

function native(r:Request,c:Settings) {
  const old=r.previous
  const sameSeed=c.seed===old.seed&&c.width===old.width&&c.height===old.height&&c.version===old.version
  if(!r.plan.fresh&&sameSeed){
    if(old.workshop)c.workshop=old.workshop
    if(old.adjust)c.adjust={...old.adjust,bridgeLine:delta(old,c).some(k=>composition.includes(k)||k==='style')?0:old.adjust.bridgeLine}
  }
  const result=generation.run(c)
  // 只調生態或權重時沿用目前方案。
  const changes=delta(r.baseline,c)
  const keep=!r.plan.fresh&&changes.every(k=>['environment','latitude','mode','adjust','workshop'].includes(k))&&
    ['rainfall','shadow','wind'].every(key=>old.environment?.[key as keyof typeof old.environment]===c.environment?.[key as keyof typeof c.environment])
  const selected=keep&&result.list.find(v=>v.id===r.variant)||result.pick
  return {result,selected}
}

export function rebuild(r:Request):{result:Result,selected:Variant,review:Review} {
  const p=r.plan,notes:string[]=[]
  if(!validSize(r.settings.width,r.settings.height))throw Error('生成需每邊 2～23 區塊，總數最多 299 區塊。可先在世界設定調整尺寸。')
  if(!p.fresh&&resizing(r)&&p.target==='layer')throw Error('尺寸改變時請選擇更新底圖，圖層會同步調整。')
  const c=controls(r,notes)
  const old=r.previous
  const changes=delta(r.baseline,c)
  const sized=resizing(r),initial=initialPlan(old,r.sheet)
  const ordinary=!old.terrain&&(!r.sheet||usesSource(r.sheet)&&!r.sheet.cut&&
    r.sheet.w===r.current.data.w&&r.sheet.h===r.current.data.h)
  const resizingOnly=sized&&changes.every(k=>k==='width'||k==='height'||k==='environment'&&same(r.baseline.environment,r.settings.environment))
  const useNative=p.fresh||ordinary&&p.mode==='guided'&&!p.keep&&!p.selection&&p.water&&p.lakes===40&&
    p.ocean==='current'&&!resizingOnly&&(!sized||!r.sheet)&&!(old.workshop&&old.seed!==c.seed)
  if(!useNative&&c.version!=='0.6.11')throw Error('調整匯入或手繪地形請選 v0.6.11。歷史版本可用「建立全新世界」重現。')
  if(p.mode==='free'&&initial.mode!=='free'&&!changes.includes('seed'))changes.push('seed')
  const requested=changes.some(k=>composition.includes(k)||k==='strict'||k==='mode'||k==='seed'||k==='style')
  const redraw=requested&&!(p.keep&1)
  if(!p.fresh&&requested&&!redraw&&changes.some(k=>composition.includes(k)||k==='strict'))
    notes.push('海陸已保留，構圖變更受限。若要套用陸地率、大陸、海灣或島嶼設定，請解除海陸保留後預覽。')
  if(!p.fresh&&p.keep&4&&p.ocean!=='current')notes.push('水深已保留，請先解除水深保留。')
  const s=surface(r,notes,!p.fresh&&!useNative&&(redraw||sized||!old.terrain||changes.some(k=>mountain.includes(k)||k==='seed'||k==='style')||p.policy==='rebuild'))
  const world=useNative?native(r,c):{result:photo(r,c,s,changes,notes,redraw),selected:undefined}
  const {result}=world,selected=world.selected??result.pick
  if(p.fresh)notes.push('建立新的隨機世界，將換下原本的底圖與手繪圖層。')
  const original=composite(s.sheet,s.before.data)
  const hold=resizingOnly&&p.mode===initial.mode&&p.keep===initial.keep&&p.water===initial.water&&p.lakes===initial.lakes&&p.ocean==='current'?255:p.keep
  const applied=p.fresh?finishLayers(fresh(original.name,original.w,original.h),{...s.before,data:original},
    selected,'keep','base',false):finishLayers(s.sheet,s.before,selected,p.policy,p.target,p.selection,hold)
  let sheet:Sheet|null=applied.sheet
  if(p.fresh||!r.sheet&&!sheet.retained&&p.target==='base')sheet=null
  else if(p.target==='layer'){
    const {mode,keep,water,lakes}=p
    sheet={...(r.sheet??sheet),layers:sheet.layers,active:sheet.active,generation:c.version==='0.6.11'?
      {mode,keep,water,lakes,controls:{...c,workshop:undefined,adjust:undefined}}:undefined}
  }else sheet.generation=undefined
  return {result,selected,review:{...applied,original,notes,sheet,plan:p}}
}
