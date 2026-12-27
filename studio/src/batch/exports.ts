import { engine, selectedOf } from '../engine'
import { composite, usesSource } from '../editor/model'
import { drawSurface } from './compare'
import { ratings } from './score'
import { asMap, encode, library } from './runtime'
import type { Book, Row } from './catalog'

export const formats={report:'設定與比較報告',project:'候選工程',png:'地格預覽 PNG',game:'WorldBox 存檔'}
export type Format=keyof typeof formats
export type Output={name:string,file:Blob}
function png(canvas:HTMLCanvasElement) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>{
    canvas.width=0
    if(blob)resolve(blob)
    else reject(Error('無法轉換地格預覽。'))
  },'image/png'))
}
export function report(book:Book,rows:Row[]) {
  const scores=ratings(rows.filter(r=>r.info&&!r.rejected).map(r=>({id:r.id,summary:r.info!.summary})),book.config)
  const items=rows.map(row=>{
    const {id,name,seed,recipe,detail,parents,keep,rejected,info,error}=row
    const group=book.rounds.find(r=>r.rows.includes(row))!
    return {id,name,seed,round:group.name,source:group.sources[row.source].name,parents,recipe,detail,
      keep:!!keep,rejected:!!rejected,check:info?.check,variant:info?.variant,notes:info?.notes,error,
      metrics:info&&{...info.summary,sample:undefined,navigation:undefined},rating:scores[id]}
  })
  return {version:1,format:'WorldBoxMapLab.comparison',axes:engine.styles.axes,config:book.config,items}
}

// 只同時保留一個下載分卷的位元組。每個世界都先走原有的 v17 驗證，再包裝完整 ZIP。
export async function exportRows(book:Book,rows:Row[],format:Format,signal:AbortSignal,
  progress:(s:string)=>void,emit:(item:Output)=>void) {
  const {load}=library(book,signal)
  const issues:string[]=[],limit=40*1024*1024
  let entries:[string,Uint8Array][]=[],size=0,part=0,n=0
  const flush=()=>{
    if(!entries.length)return
    emit({name:'WorldBox-'+format+'-'+(++part)+'.zip',file:engine.archive.bundle(entries)})
    entries=[]
    size=0
  }
  async function put(name:string,file:Blob) {
    if(size+file.size>limit)flush()
    if(rows.length===1&&format!=='report'||file.size>limit)emit({name,file})
    else{
      const data=new Uint8Array(await file.arrayBuffer())
      signal.throwIfAborted()
      entries.push([name,data])
      size+=data.length
    }
  }
  const json=(x:unknown)=>new Blob([JSON.stringify(x,null,2)],{type:'application/json'})
  if(format==='report')await put('comparison.json',json(report(book,rows)))
  for(const [index,row] of rows.entries()){
    signal.throwIfAborted()
    if(!row.info)continue
    progress('正在驗證 '+(index+1)+' / '+rows.length+' · '+row.name)
    const prefix=String(index+1).padStart(3,'0')+'-'+row.name.replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,40)
    try{
      const value=await load(row)
      const {world,sheet}=value
      const v=selectedOf(world)
      let data:Blob,ext:string
      if(format==='project'){
        data=await encode(value,row.name)
        ext='.wblab'
      }else if(format==='png'){
        data=await png(drawSurface(asMap(value,row.id,row.name),'terrain'))
        ext='.png'
      }else if(format==='report'){
        data=json(world.snapshot)
        ext='.json'
      }else{
        if(v.reasons.length&&(!sheet||usesSource(sheet)))throw Error(v.reasons.join('。'))
        const map=sheet?composite(sheet,v.data):v.data
        if((map.plantCount??0)>180000)throw Error('植被超過 180,000 筆。')
        const info=engine.world.exportInfo(map,row.name,null)
        const result=await engine.world.build(await engine.blankV17(null),'terrain',null,map,info)
        data=result.zip
        ext='.zip'
      }
      signal.throwIfAborted()
      await put(prefix+ext,data)
      n++
    }catch(e){
      signal.throwIfAborted()
      issues.push(row.name+' · '+(e as Error).message)
    }
  }
  flush()
  return '已完成 '+n+' 案'+(issues.length?'，略過 '+issues.length+' 案。'+issues.join(' / '):'，請下載下方檔案。')
}
