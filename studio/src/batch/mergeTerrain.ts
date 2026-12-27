import { getMask, limits, pack, readLayer, setCell, setMask, type Cell, type Zone } from '../editor/area'
import { catalog, isSea, isSoil } from '../editor/catalog'
import { capture, project, bounds } from '../editor/clip'
import { visit } from '../editor/constraints'
import { layerLimit, nameLimit } from '../editor/layerOps'
import { composite, count, reader, visible, type Layer, type Sheet, type Tiles } from '../editor/model'
import { generate } from '../editor/nature/generate'
import { patch } from '../editor/nature/landUtil'
import { enable, guide } from '../editor/nature/options'
import { hash, initial } from '../editor/nature/recipe'
import { combinePaste, conflicts } from '../editor/protection'
import { whole } from '../editor/selection'
import { distance } from '../geo/grid'
import { reconstruct } from '../geo/reconstruct'
import { defaults, localLimit, type GeoOptions } from '../geo/types'
import { attributes, fusions, modes, type MergeJob, type Review } from './mergeSpec'

function delta(a:Cell,b:Cell){
  return a.ink!==b.ink||pack(a)!==pack(b)
}
// 組合兼有貼上與生成的性質，兩種保護都要檢查。把鎖定、分組與舊工坊的限制
// 轉成暫用遮罩，讓重建和最後寫入使用相同的規則。來源的保護不帶到底圖。
function protection({target:{sheet:s,oldLocks},plan:p}:MergeJob,keep:number) {
  const zones:Zone[]=(s.zones??[]).map(z=>({...z,generation:z.generation||z.manual}))
  const hold=(mask:Tiles|undefined,fields=255)=>{
    if(mask&&fields)zones.push({mask,fields,name:'組合保留',enabled:true,generation:true,manual:false})
  }
  hold(s.retained?.tiles)
  hold(oldLocks)
  for(const l of s.layers)if(l.kind==='layer'&&visible(s,l)){
    if(l.locked||s.layers.some(g=>g.id===l.parent&&g.locked)||
      p.preserve&&!l.recipe&&!/^(world|geo|extend)-\d+$/.test(l.id))hold(l.tiles)
    l.recipe?.guides.forEach((mask,k)=>{
      if(!Object.keys(mask).length)return
      const fixed:Tiles={}
      visit(mask,s.w,(i,v)=>{if(v===101)setMask(fixed,i,s.w)})
      hold(fixed,1<<k)
    })
  }
  const locks=limits({...s,zones:zones.slice()},'generation')
  if(keep)hold(whole(s),keep)
  return {zones,locks}
}
function mismatch(a:Cell,b:Cell,guard:number) {
  return !!(guard&2&&a.z!==b.z)||conflicts(a,b,guard)
}
function newLayer(s:Sheet,name:string):Layer {
  let n=1
  while(s.layers.some(l=>l.id==='merge-'+n||l.recipe?.sources.includes('merge-'+n)))n++
  const label=('組合 '+n+' · '+name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')).slice(0,nameLimit)
  return {id:'merge-'+n,name:label,kind:'layer',parent:null,locked:false,visible:true,tiles:{}}
}

// 先讓岸線和群系邊界沿連續斑塊退向內側，再把銜接帶交給山川、水深、氣候重建。
// 整張貼滿時沒有內部接縫。單格、窄線、河道與山脈都不會因退縮而消失。
function innerBand(area:Tiles,s:Sheet,draft:Layer,read:(i:number)=>Cell,key:number,width:number,strength:number) {
  const inverse=new Uint8Array(s.w*s.h).fill(1)
  visit(area,s.w,i=>{inverse[i]=0})
  const depth=distance(inverse,s.w)
  const band:Tiles={}
  let max=0
  visit(area,s.w,(i,v)=>{
    max=Math.max(max,depth[i])
    if(depth[i]<=width)setMask(band,i,s.w,v)
  })
  const span=Math.min(width,max-1)*strength/100
  if(span>0)visit(band,s.w,i=>{
    if(depth[i]-.25>span*patch(key+11,i%s.w,Math.floor(i/s.w),width+2))return
    const a=read(i),b=readLayer(draft,i,s.w)!
    if(a.wet||b.wet||catalog[b.ink].experimental)return
    if((isSoil(a.ink)||isSea(a.ink))&&(isSoil(b.ink)||isSea(b.ink))&&a.ink!==b.ink)setCell(draft,i,s.w,a)
  })
  return band
}

export function merge(job:MergeJob,progress:(s:string)=>void=()=>{}):Review {
  const {target,donor,plan:p}=job,{sheet:s,base,settings}=target,{w,h}=s
  const t=p.transform
  if(s.layers.length>=layerLimit)throw Error('組合至少需要一個圖層，請先回到底圖合併或刪除圖層。')
  if(!Number.isInteger(t.scale)||t.scale<1||t.scale>800||![t.x,t.y,t.angle].every(Number.isInteger))throw Error('請檢查位置、角度和縮放比例。')
  const separate=p.mode==='fields',guided=p.mode==='guide',natural=p.fusion==='nature'
  const from=separate?t.fields:guided?31:255,renew=separate?p.rebuild:guided?224:0
  if(!(from|renew)||from&renew)throw Error('請選擇要取用或重建的項目。')
  const active=from|renew,keep=255&~active
  const read=reader(s,base),source=reader(donor.sheet,donor.base)
  progress('讀取來源選區及變形位置')
  const clip=capture({sheet:donor.sheet,read:source,readBase:source,ignore:false},
    {source:'visible',structure:false,fields:255,zones:false})
  const {x,y}=bounds(clip,t)
  const geom=project(clip,t)
  const {zones,locks}=protection(job,keep)
  const draft=newLayer(s,donor.name),incoming=clip.layers[0]
  const mask:Tiles={},blocked:Tiles={},changed:Tiles={},limited:Tiles={},notes=new Set<string>()
  const seed=p.seed||settings.seed,k=hash(seed)
  let clipped=0,incompatible=0,missing=0
  for(let slot=0;slot<geom.slots.length;slot++){
    const j=geom.slots[slot]-1
    if(j<0)continue
    const a=x+slot%geom.w,b=y+Math.floor(slot/geom.w)
    if(a<0||b<0||a>=w||b>=h){clipped++;continue}
    const i=b*w+a,weight=getMask(clip.mask,j,geom.width)
    // 羽化採用固定種子的連續斑塊。原本的完整強度會逐格移植。
    if(weight<255&&patch(k,a,b,3)>weight/255)continue
    const old=read(i),src=readLayer(incoming,j,geom.width)!
    if(src.wet===null||src.z===null&&!isSea(src.ink))missing++
    const guard=getMask(locks,i,w)
    if(guard===255||catalog[old.ink]?.experimental){setMask(blocked,i,w);continue}
    // 要重建的山川從來源取得引導形狀，生態則使用目標地圖的降雨與氣溫。
    const sample=from|(renew&31)
    const next=sample?combinePaste(old,src,sample):old
    if(!next||mismatch(old,next,keep)){setMask(blocked,i,w);incompatible++;continue}
    if(mismatch(old,next,guard)){setMask(blocked,i,w);continue}
    setMask(mask,i,w,weight)
    setCell(draft,i,w,next)
  }
  if(!geom.total)throw Error('目前的水陸篩選或縮放沒有留下地格，請調整後再試。')
  if(clipped===geom.total)throw Error('整個選區都在底圖外，請移到圖內或按「適合底圖」。')
  const allowed=count(mask)
  const physical=guided||natural?active&31:renew&31
  const life=guided||natural?active&224:renew&224
  const linked=p.fusion==='link'||natural
  const spill=linked||p.fusion==='blend'&&p.widen
  const staged:Sheet={...s,selection:mask,zones,layers:[draft,...s.layers]}
  if(allowed&&physical&&w*h<=localLimit){
    progress('依來源地貌重建海陸與山河')
    const recipe=initial(staged,draft,seed)
    recipe.version=3
    recipe.fields=physical|life
    recipe.scope='all'
    recipe.radius=Math.max(8,p.seam)
    recipe.options={...guide(recipe.options,'course'),strength:p.strength,riverMode:'auto',
      enabled:{...enable(),coast:!!(physical&1),relief:!!(physical&2),ocean:!!(physical&4),mountain:!!(physical&8),river:!!(physical&16)}}
    const result=generate({sheet:staged,v:base,recipe,target:{...draft,id:'merge-tmp'},total:1},0,()=>{})
    result.messages.forEach(note=>notes.add(note))
    visit(result.layer.tiles,w,i=>setCell(draft,i,w,readLayer(result.layer,i,w)!))
  }
  const edge=p.fusion!=='strict'&&allowed?innerBand(mask,s,draft,read,k,p.seam,p.strength):undefined
  const seam=p.fusion==='blend'?edge:undefined
  const originalPlants=composite(s,base.data).plantCount??0
  let plants=originalPlants
  visit(draft.tiles,w,i=>{plants+=Number(readLayer(draft,i,w)!.plant)-Number(read(i).plant)})
  const region=linked?mask:seam
  const large=physical&&w*h>localLimit
  if(large)notes.add('大型工程採選區及周圍地形連動，山形與水系只在分區內銜接。')
  // 同一個底圖由 5F 重算氣候和排水。單純融合只處理接縫帶，內側完整移植。
  const link=!!region&&!!count(region)
  if(allowed&&(link||life||large)){
    if(staged.layers.length>=layerLimit)throw Error('自然融合需要一個暫存圖層，請先合併圖層或選擇嚴格保留。')
    progress('連接山川並檢查地理衝突')
    const selection=life||large?mask:region
    const adjust=link||large?active:life
    const geoSheet={...staged,selection,zones:zones.slice()}
    // 重建生態需要選區內部的水文，但不可因此重寫核心已移植的山河。
    if(life&&!linked&&!large){
      const core:Tiles={}
      visit(mask,w,i=>{if(!seam||!getMask(seam,i,w))setMask(core,i,w)})
      geoSheet.zones.push({name:'內部移植',fields:255&~life,mask:core,generation:true,manual:false,enabled:true})
    }
    const o:GeoOptions={...defaults(staged,seed),source:'selection',preserve:false,scope:linked?'trace':link?'blend':'strict',
      widen:spill,seam:p.seam,strength:p.strength,
      enabled:{relief:!!(adjust&2),range:!!(adjust&8),river:!!(adjust&16),sea:!!(adjust&5),climate:!!(adjust&224),life:!!(adjust&224),traffic:false}}
    const r=reconstruct({page:'link',sheet:geoSheet,base,settings,plants,options:o},()=>{})
    for(const note of r.notes)notes.add(note)
    if(r.blocked){
      notes.add('地理銜接有 '+r.blocked+' 格受保護或地形限制，保留已移植的相容屬性。')
      visit(r.impact,w,(i,v)=>{if(v===4)setMask(limited,i,w)})
    }
    visit(r.layer!.tiles,w,i=>{
      // 分項重建生態時只取用生態結果，避免銜接程序改動選區核心的其他屬性。
      const inRange=!!getMask(mask,i,w),inSeam=seam&&!!getMask(seam,i,w)
      if(!inRange&&!spill)return
      const next=readLayer(r.layer!,i,w)!
      const original=readLayer(draft,i,w)??read(i)
      if(inRange&&!inSeam&&!linked&&!large&&mismatch(original,next,255&~life))return
      setCell(draft,i,w,next)
    })
    if(r.metrics){
      const problems=r.metrics.issues
      const breaks=(problems.gap?.length??0)+(problems.rise?.length??0)
      if(breaks)notes.add('分析區內有 '+breaks+' 處可能斷流或逆坡，可在「地理 → 診斷」檢查。')
    }
  }
  progress('逐格核對保護與區外變更')
  // 所有步驟合為單一差異層；回頭檢查原底圖，防止多次轉換累積突破分項保護。
  const layer:Layer={...draft,tiles:{},detail:undefined}
  let outside=0
  plants=originalPlants
  visit(draft.tiles,w,i=>{
    const old=read(i),next=readLayer(draft,i,w)!
    if(!delta(old,next))return
    if(mismatch(old,next,keep|getMask(locks,i,w))||catalog[old.ink]?.experimental||getMask(blocked,i,w)){
      setMask(blocked,i,w)
      return
    }
    if(!getMask(mask,i,w)){
      if(!spill)throw Error('發現未授權的區外變動，已停止組合。')
      outside++
    }
    plants+=Number(next.plant)-Number(old.plant)
    setCell(layer,i,w,next)
    setMask(changed,i,w)
  })
  visit(limited,w,i=>{if(!getMask(changed,i,w))setMask(blocked,i,w)})
  if(plants>180000)throw Error('組合後植被超過 180,000 株，請縮小選區或保留底圖植被。')
  const detail=[
    target.name+' ← '+donor.name,modes[p.mode],fusions[p.fusion],
    '來源框 ('+clip.x+', '+clip.y+') '+clip.w+' × '+clip.h,'落點 ('+x+', '+y+')',
    t.scale+'% · '+t.angle+'°'+(t.flipX?' 水平翻轉':'')+(t.flipY?' 垂直翻轉':''),
    '取用 '+attributes(from),'重建 '+attributes(renew),'保留 '+attributes(keep),
    '強度 '+p.strength+'%','接縫 '+p.seam+' 格'+(spill?'，向外連動':''),p.preserve?'保留手繪':'允許覆蓋手繪',
    '種子 '+seed,'影響 '+count(changed)+' 格，區外 '+outside+' 格，超出底圖 '+clipped+' 格'
  ].join(' · ')
  return {layer,mask,changed,blocked,outside,clipped,incompatible,missing,total:geom.total,notes:[...notes],detail}
}
