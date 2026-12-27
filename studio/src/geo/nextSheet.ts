import { count, extend, type Sheet } from '../editor/model'
import { byIndex, combine } from '../editor/selection'
import type { Request, Result } from './types'

// 手動連動和批量作業共用原點偏移、未處理修改範圍和結果圖層。
export function nextSheet(s:Sheet,result:Result,r:Request) {
  const l=result.layer!
  let before=s
  if(r.page==='expand'){
    const {edges,seed}=r.extension!
    before=extend(s,...edges,1)
    before.origin={x:edges[3]*64,y:edges[2]*64,w:s.w,h:s.h,...before.origin,seed:seed.trim()?seed:s.origin?.seed??r.settings.seed}
  }
  const source=r.page==='expand'?undefined:r.repair?byIndex(s.w,r.repair.cells):r.options.source==='selection'?s.selection:undefined
  const left=source&&s.trace?combine(s.trace,source,'subtract'):r.page==='expand'?before.trace:undefined
  const trace=left&&count(left)?left:undefined
  const expanded={...before,layers:[l,...before.layers],active:l.id,trace,lastKind:trace?s.lastKind:undefined}
  return {...result,expanded,before}
}
