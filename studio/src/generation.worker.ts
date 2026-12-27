import { engine, type Candidate, type Result, type Variant, type World } from './engine'
import type { Settings } from './settings/types'

export type Task =
  | {kind:'generate'|'candidate', settings:Settings}
  | {kind:'restore', snapshot:unknown}

// 用可轉移的顯示資料代替引擎內的分區方法、快取和中途流場。
function project(v: Variant): Variant {
  const {id,data,ratio,land,walk,types,z,wet,q,rain,climate,area,terrain,t,points,
    pre,cut,cross,crossLand,landBlock,shipBlock,edits,suppressed,threshold,
    analysis,identical,score,penalty,reasons} = v
  return {form:v.form,id,data,ratio,land,walk,types,z,wet,q,rain,climate,area,
    vegetation:v.vegetation && {missing:v.vegetation.missing},
    terrain: terrain && {alt:terrain.alt, depth:terrain.depth},t,points,pre,cut,
    cross,crossLand,landBlock,shipBlock,edits,suppressed,threshold,analysis,identical,score,penalty,reasons}
}

function display(result: Result, selected: Variant): World {
  const snapshot = engine.generate.snapshot(result, selected)
  const {w,h,s,skeleton,outline,regions} = result.b
  const list = result.list.map(project)
  const pick = list.find(v => v.id === result.pick.id)!
  return {snapshot, result:{c:snapshot.settings, b:{w,h,s,skeleton,outline,regions}, shore:result.shore, list, pick}}
}

function candidate(r: Result): Candidate {
  const {pick:v,b:{w,h}} = r
  const scale = Math.min(1,720/w,480/h)
  const thumb = new OffscreenCanvas(Math.round(w*scale), Math.round(h*scale))
  const ctx = thumb.getContext('2d',{willReadFrequently:true})!
  const images: Candidate['images'] = {}
  for (const key of v.climate ? ['terrain','relief','biomes'] : ['terrain','relief']) {
    const layer = engine.view.render(r,v,key)
    ctx.drawImage(layer,0,0,thumb.width,thumb.height)
    images[key] = ctx.getImageData(0,0,thumb.width,thumb.height)
    layer.width = 0
  }
  return {snapshot:engine.generate.snapshot(r,v),images,total:v.score,scores:v.analysis?.scores ?? [],
    ratio:v.ratio,count:v.t.counts[1],islands:v.t.islands,reasons:v.reasons}
}

function transfers(object: unknown) {
  const seen = new Set<object>()
  const buffers = new Set<ArrayBuffer>()
  function walk(value: unknown) {
    if (!value || typeof value !== 'object' || seen.has(value)) return
    seen.add(value)
    if (ArrayBuffer.isView(value)) {
      if (value.buffer instanceof ArrayBuffer) buffers.add(value.buffer)
    } else if (value instanceof ImageData) walk(value.data)
    else if (!(value instanceof Set)) Object.values(value).forEach(walk)
  }
  walk(object)
  return Array.from(buffers)
}
self.onmessage = (e: MessageEvent<Task>) => {
  try {
    const task = e.data
    const {generate} = engine
    const {result,selected} = task.kind === 'restore' ? generate.restore(task.snapshot)
      : {result:generate.run(task.settings),selected:null}
    const output = task.kind === 'candidate' ? candidate(result) : display(result,selected ?? result.pick)
    self.postMessage({output}, {transfer:transfers(output)})
  } catch (err) {
    self.postMessage({error:err instanceof Error ? err.message : String(err)})
  }
}
