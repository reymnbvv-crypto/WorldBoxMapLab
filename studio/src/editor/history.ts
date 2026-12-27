import type { Snapshot } from '../engine'
import type { Sheet, Tiles } from './model'
import type { Frame } from './project'

// 計算新增成本時沿用未變區塊。預算用盡前拒絕這一步，避免為了繼續編輯而默默刪除舊歷史。
const memory=new WeakMap<Snapshot,number>()
function size(snapshot:Snapshot) {
  if (!memory.has(snapshot)) memory.set(snapshot,new Blob([JSON.stringify(snapshot)]).size)
  return memory.get(snapshot)!
}
function difference(before:Sheet|null,sheet:Sheet|null) {
  if (!sheet || before===sheet) return 0
  const masks=(s:Sheet|null)=>[s?.trace,s?.selection,s?.padding,...(s?.layers??[]).flatMap(l=>l.recipe?[l.recipe.area,l.recipe.sketch,...l.recipe.guides]:[]),...(s?.named??[]).map(n=>n.mask),...(s?.zones??[]).map(z=>z.mask)]
    .filter((mask):mask is Tiles=>!!mask)
  let bytes=256+sheet.layers.length*12+(sheet.named?.length??0)*160+(sheet.zones?.length??0)*256
  if(sheet.generation)bytes+=new Blob([JSON.stringify(sheet.generation)]).size
  const previous=new Set(masks(before))
  const added=[...new Set(masks(sheet))].filter(m=>!previous.has(m))
  if(added.length) {
    const pages=new Set<Uint8Array>()
    for(const m of previous)for(const k in m)pages.add(m[k])
    for(const m of added)for(const k in m) {
      bytes+=24
      if(!pages.has(m[k])) {pages.add(m[k]);bytes+=5500}
    }
  }
  if (before?.fill!==sheet.fill) bytes+=sheet.fill.length*8
  const list=sheet.retained?[...sheet.layers,sheet.retained]:sheet.layers
  for (const l of list) {
    const old=l===sheet.retained?before?.retained:before?.layers.find(o=>o.id===l.id)
    if (old===l) continue
    bytes+=256
    if(l.recipe&&l.recipe!==old?.recipe)bytes+=2048+l.recipe.sources.length*92
    if(l.path)bytes+=new Blob([JSON.stringify(l.path)]).size
    if (l.detail&&old?.detail!==l.detail)for (const k in l.detail) {
      if(l.detail[k]!==old?.detail?.[k]) bytes+=21900
    }
    if (old?.tiles===l.tiles) continue
    for (const k in l.tiles) {
      bytes+=24
      if (l.tiles[k]!==old?.tiles[k]) bytes+=5500
    }
  }
  return bytes
}
const costs=new WeakMap<Frame,number>()
export function pushHistory(past:Frame[],previous:Frame,next:Frame,editing:boolean):Frame[] {
  if(!editing && !previous.sheet && !next.sheet) {
    // 沒有工程的普通生成仍採用 4.5B 的 12 步預算。
    const frames=[...past.slice(-11),previous]
    let total=0
    for (let i=frames.length-1;i>=0;i--) {
      total+=size(frames[i].snapshot)
      if(total>24*1024*1024) return frames.slice(i+1)
    }
    return frames
  }
  let used=0,last:Frame|undefined
  for(const frame of [...past,previous,next]) {
    let cost=costs.get(frame)
    if (cost===undefined) {
      cost=128+difference(last?.sheet??null,frame.sheet)+(last?.snapshot===frame.snapshot?0:size(frame.snapshot))
      costs.set(frame,cost)
    }
    used+=cost
    last=frame
  }
  if(used>112*1024*1024||past.length>=30000)
    throw Error('操作歷史已達容量上限。請下載完整工程，再從「編輯」清除歷史以繼續創作。')
  return [...past,previous]
}
