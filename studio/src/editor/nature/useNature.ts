import { useEffect, useMemo, useRef, useState } from 'react'
import type { Variant } from '../../engine'
import { getMask, type Cell } from '../area'
import { baseInk } from '../catalog'
import { activeLayer, composite, count, reader, type Sheet, type Layer } from '../model'
import { options, layerLimit } from '../layerOps'
import { estimatedZ } from '../brushTypes'
import { type BrushInput } from '../../viewport/brush'
import { freshLayer, install, overlay, convert, reasons, type View } from './display'
import { initial, sketches, paintGuides, shuffle, stamp, weight, type Preview, type Recipe, type SeedKey } from './recipe'
import { names, steps } from './types'
import { recommend } from './recommend'
import type { Progress, Request } from './generate'

interface Props {
  sheet:Sheet|null
  variant?:Variant
  seed:string
  active:boolean
  commit:(s:Sheet,label:string)=>boolean
  notify:(s:string,error?:boolean)=>void
  back:()=>void
}
interface Draft {
  sheet:Sheet
  recipe:Recipe
  editing:boolean
  previews:Preview[]
  index:number
  last?:Layer
  auto?:boolean
}
export const elevation=(cell:Cell)=>cell.z??estimatedZ[baseInk(cell.ink)]??0

export function useNature({sheet,variant,seed,active,commit,notify,back}:Props) {
  const [draft,set]=useState<Draft>()
  const [mode,view]=useState<View>('result')
  const [size,resize]=useState(11)
  const [brush,choose]=useState<'guide'|'keep'|'free'|'erase'>('guide')
  const [intent,setIntent]=useState(0)
  const [amount,setAmount]=useState(60)
  const [fields,setFields]=useState(255)
  const [advanced,setAdvanced]=useState(false)
  const [number,setNumber]=useState(3)
  const [progress,status]=useState('')
  const task=useRef<Worker|undefined>(undefined)
  const history=useRef<Recipe[]>([])
  const layer=sheet&&activeLayer(sheet)
  const init=useMemo(():Draft|undefined=>{
    if(!active||!sheet||!layer||!variant)return
    const source=layer.recipe?{recipe:layer.recipe}:recommend(sheet,layer,seed.slice(0,48),variant)
    return {sheet,...source,editing:!!layer.recipe,previews:[],index:0}
  },[sheet,layer,seed,active,variant])
  const state=init&&draft?.sheet===sheet?draft:init
  const recipe=state?.recipe
  const preview=state?.previews[state.index]
  const editing=!!state?.editing
  const locked=!!(editing&&sheet&&layer&&!options(sheet.layers,layer).canEdit)
  const busy=!!progress
  const pending=!!preview||busy
  const keep=brush==='guide'?amount:brush==='keep'?100:brush==='free'?0:-1
  const colors={guide:'#ffcb4b',keep:'#ff565d',free:'#33ea6d',erase:'#c5d4e9'}
  const stale=!!(sheet&&layer?.recipe&&stamp(sheet,layer.recipe.sources)!==layer.recipe.fingerprint)
  const paintFields=advanced?fields:255
  const marking=!!preview&&mode==='guide'&&(brush==='keep'||brush==='erase')
  const hasMask=!!recipe&&recipe.guides.some(t=>Object.values(t).some(page=>page.includes(101)))
  const fixedHere=hasMask&&!!preview&&preview.layer.recipe?.guides!==recipe?.guides
  const image=useMemo(()=>sheet&&recipe&&overlay(sheet,recipe,preview,mode,paintFields),[sheet,recipe,preview,mode,paintFields])
  const result=useMemo(()=>sheet&&preview&&variant?install(sheet,preview.layer):null,[preview,sheet,variant])
  const map=useMemo(()=>result&&variant?composite(result,variant.data):null,[result,variant])
  const read=useMemo(()=>sheet&&variant&&active?reader(mode==='original'?sheet:result??sheet,variant):null,[sheet,result,variant,active,mode])
  const height=useMemo(()=>{
    if(!sheet||!read||mode!=='height')return
    const canvas=document.createElement('canvas'),{w,h}=sheet
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')!,img=ctx.createImageData(w,h)
    for(let i=0;i<w*h;i++){
      const cell=read(i)
      const at=((h-1-Math.floor(i/w))*w+i%w)*4
      const t=Math.sqrt(elevation(cell)/16640)
      if(!t)continue
      img.data[at]=Math.round(255*t)
      img.data[at+1]=Math.round(100+135*t)
      img.data[at+2]=Math.round(80+t*90)
      img.data[at+3]=185
    }
    ctx.putImageData(img,0,0)
    return canvas
  },[sheet,read,mode])
  useEffect(()=>{
    set(undefined);view('result');setIntent(0);history.current=[]
    status('')
    // 僅在進入工具時，且能明確判斷處理項目才自動預覽。取消、切換模式和調參不會自行重跑。
    if(init?.auto&&!advanced)run()
    return ()=>{task.current?.terminate();task.current=undefined}
  },[init])
  function switchMode(detail:boolean){
    setAdvanced(detail)
    if(!detail&&!marking)view('result')
  }
  function cancel() {
    task.current?.terminate();task.current=undefined
    status('');view('result');history.current=[]
    set(undefined)
  }
  function patch(change:Partial<Recipe>) {
    if(!state||busy)return
    const next={...state.recipe,...change}
    if(next.options.mountainGuide!=='course')next.version=3
    set({...state,recipe:next,last:preview?.layer??state.last,previews:[],index:0})
    if(!advanced||mode!=='guide'&&mode!=='height')view('result')
  }
  function paint(indices?:Uint32Array) {
    if(!state||!sheet||busy||(!advanced&&!marking))return
    const shape=brush==='guide'?intent:0
    let next=paintGuides(state.recipe,sheet,indices,paintFields,keep,shape,!advanced)
    if(next===state.recipe)return
    history.current=[...history.current.slice(-15),state.recipe]
    if(shape) {
      const step=shape>=95?'river':shape===8?'mountain':shape===6?'relief':'coast'
      const options={...next.options,enabled:{...next.options.enabled,[step]:true}}
      // 空白稿首次沿筆跡作用，避免在遠離引導的地方新造山脈。
      const scope=!editing&&!next.sources.length&&!state.recipe.sketch&&!sheet.selection&&next.scope==='all'?'around':next.scope
      next={...next,scope,options}
    }
    if(next.sketch!==state.recipe.sketch)set({...state,recipe:next,previews:[],index:0,last:preview?.layer??state.last})
    else set({...state,recipe:next})
    view('guide')
  }
  function undo() {
    const previous=history.current.pop()
    if(previous&&state){
      const reset=previous.sketch!==state.recipe.sketch
      set({...state,recipe:{...state.recipe,sketch:previous.sketch,guides:previous.guides,scope:reset?previous.scope:state.recipe.scope},
        ...(reset?{previews:[],index:0,last:preview?.layer??state.last}:{})})
    }
  }
  function run(key?:SeedKey|'all') {
    if(busy||!state||!recipe||!sheet||!variant||!layer)return
    if(locked)return notify('請先顯示並解鎖生成圖層和群組。')
    if(!editing&&sheet.layers.length>=layerLimit)return notify('圖層數量已達上限。')
    if(!steps.some(s=>recipe.options.enabled[s]))return notify('請選擇至少一項自然化模組。')
    // 連續重抽整組要略過目前組所有種子，避免候選 2、3 在下一輪重複出現。
    const skip=key==='all'?Math.max(1,state.previews.length-state.index):1
    const r=key?shuffle(recipe,key==='all'?undefined:key,skip):recipe
    const target=editing?layer:freshLayer(sheet,'自然化')
    const {data,z,land,wet,climate}=variant
    const job:Request={sheet,v:{data,z,land,wet,climate},recipe:{...r,fingerprint:stamp(sheet,r.sources)},target,
      previous:preview?.layer??state.last,total:number,reroll:key}
    const messages:Preview[]=[]
    status('準備地形…')
    function fail(msg:string) {
      task.current?.terminate();task.current=undefined
      status('');notify(msg,true)
    }
    try {
      const worker=new Worker(new URL('./nature.worker.ts',import.meta.url),{type:'module'})
      task.current=worker
      worker.onerror=e=>{if(worker===task.current)fail(e.message||'無法載入自然化模組，請重新整理。')}
      worker.onmessage=({data:d}:MessageEvent<Progress>)=>{
        if(worker!==task.current)return
        if('error' in d){fail(d.error);return}
        if('step' in d){status((d.index+1)+' / '+number+' · '+names[d.step]);return}
        // 緩存的結果共用原工程的不可變遮罩，避免把選區與八份屬性頁隨每個候選複製進歷史。
        d.value.layer.recipe={...job.recipe,turns:d.value.layer.recipe!.turns}
        messages.push(d.value)
        if(messages.length!==number)return
        worker.terminate();task.current=undefined
        const first=messages[0]
        set({...state,previews:messages,index:0,recipe:first.layer.recipe!,last:undefined})
        status('');view('result')
      }
      worker.postMessage(job)
    } catch(e){fail((e as Error).message)}
  }
  function pick(i:number) {
    if(!state||busy)return
    set({...state,index:i,recipe:{...state.recipe,turns:state.previews[i].layer.recipe!.turns}})
    if(mode==='original')view('result')
  }
  function apply(promote?:'manual'|'zone') {
    if(!sheet||!variant||!recipe||busy||(!preview&&!promote)||preview&&!preview.affected&&!count(preview.diff)&&!promote)return
    try {
      let s=preview?install(sheet,{...preview.layer,recipe}):sheet
      if(promote)s=convert(s,variant,recipe,promote,fields)
      if(commit(s,promote==='manual'?'保留為手繪':promote==='zone'?'建立長期保護':editing?'更新自然化':'套用自然化')){
        cancel();back()
      }
    } catch(e){notify((e as Error).message,true)}
  }
  function flatten(){
    if(!sheet||!editing||locked||pending)return
    if(commit({...sheet,layers:sheet.layers.map(l=>l===layer?{...l,recipe:undefined}:l)},'轉為手繪')){cancel();back()}
  }
  function fresh() {
    if(!sheet||!layer||pending)return
    set({sheet,recipe:initial(sheet,layer,seed.slice(0,48)),editing:false,previews:[],index:0})
    history.current=[];view('result')
  }
  function select(b:typeof brush){choose(b);view('guide')}
  function describe(i:number) {
    if(!sheet||!read||!recipe)return ''
    const cell=read(i),code=preview&&getMask(preview.blocked,i,sheet.w)
    const guide=weight(recipe,i,sheet.w,paintFields)
    const shape=recipe.sketch&&getMask(recipe.sketch,i,sheet.w)
    return (cell.z===null&&mode==='height'?' · 推估 '+elevation(cell):'')+
      (mode==='guide'&&shape?' · 引導'+sketches[shape]:'')+
      (mode==='guide'&&guide?' · 保留 '+(guide-1)+'%':'')+
      (mode==='blocked'&&code?' · '+reasons.filter((_,k)=>code&(1<<k)).join('、'):'')
  }
  const input:Partial<BrushInput>={
    color:colors[brush],tool:'paint',shape:'circle',size,precision:undefined,
    conflict:undefined,enabled:!busy&&(advanced||marking),layerId:'nature-'+brush,paintPreview:undefined,
    onSize:resize,onStroke:paint,onSample:()=>notify('引導筆刷只標示範圍。切回筆刷即可取樣地格。'),
    onBlocked:()=>notify(busy?'正在生成預覽。':preview?'選取「保留這裡」後，左鍵塗抹要保留的範圍。':'按「預覽」比較結果，或切到進階繪製引導。'),
    overlay:(ctx,{left,top,scale})=>{
      const overlay=height??image
      if(overlay){
        ctx.imageSmoothingEnabled=false
        ctx.drawImage(overlay,left,top,overlay.width*scale,overlay.height*scale)
      }
    }}
  return {active,mode,view,size,resize,brush,select,intent,setIntent,amount,setAmount,fields,setFields,keep,number,setNumber,
    advanced,switchMode,marking,hasMask,fixedHere,suggested:init?.recipe.options.enabled,
    state,recipe,preview,editing,stale,progress,pending,busy,locked,canUndo:!!history.current.length,
    input,map:mode==='original'?null:map,read,describe,patch,paint,undo,run,pick,apply,cancel,flatten,fresh,
    changed:preview?count(preview.diff):0}
}
export type Nature=ReturnType<typeof useNature>
