import type { Variant } from '../engine'
import { getMask, limits, pack, readLayer, setCell, setMask, type Cell } from '../editor/area'
import { visit } from '../editor/constraints'
import { layerLimit } from '../editor/layerOps'
import { count, reader, visible, type Layer, type Sheet, type Tiles } from '../editor/model'
import { combine, conflicts as violates } from '../editor/protection'

type Policy='keep'|'terrain'|'rebuild'
type Target='base'|'layer'
type Base=Pick<Variant,'data'|'land'|'z'|'wet'>
const different=(a:Cell,b:Cell)=>a.ink!==b.ink||pack(a)!==pack(b)
const restricted=(a:Cell,b:Cell,fields:number)=>!!(fields&2&&a.z!==b.z)||violates(a,b,fields)

// 部分鎖定要保留其餘屬性的調整。如地格無法同時表達兩者，以原有保護為準。
function preserve(prior:Cell,proposal:Cell,fields:number):Cell {
  if(!fields||!restricted(prior,proposal,fields))return proposal
  const merged=combine(proposal,prior,fields)
  return restricted(prior,merged,fields)?prior:merged
}

// 交回生成只清除確實改變的格子。重疊的手繪也要一併交回，避免露出舊筆跡。
// 僅複製有更動的分頁，原圖層、控制點、配方與歷史均不就地修改。
function release(layer:Layer,mask:Tiles):Layer {
  const {tiles,detail}=layer
  let out=layer
  for(const k in tiles){
    const ink=tiles[k],page=mask[k]
    if(!page||!ink.some((v,j)=>v&&page[j]))continue
    if(out===layer)out={...layer,tiles:{...tiles},detail:detail&&{...detail}}
    const copy=ink.slice(),meta=detail?.[k]?.slice()
    for(let j=0;j<4096;j++)if(page[j]){
      copy[j]=0
      if(meta)meta[j]=0
    }
    if(copy.some(Boolean))out.tiles[k]=copy
    else delete out.tiles[k]
    if(meta&&out.detail){
      if(meta.some(Boolean))out.detail[k]=meta
      else delete out.detail[k]
    }
  }
  return out
}

function newLayer(s:Sheet):Layer {
  if(s.layers.length>=layerLimit)throw Error('圖層數已達上限，請先合併圖層或選擇更新底圖。')
  let n=1
  while(s.layers.some(l=>l.id==='world-'+n||l.name==='世界生成 '+n||l.recipe?.sources.includes('world-'+n)))n++
  return {id:'world-'+n,kind:'layer',name:'世界生成 '+n,visible:true,locked:false,parent:null,tiles:{}}
}

// before 和 after 已在相同座標系，均不包含手繪。更新底圖時以 after 為新底，
// 只在 retained 記錄必須取回的差異。另建圖層時沿用 before，不清除任何原圖層。
export function finishLayers(s:Sheet,before:Base,after:Base,policy:Policy,target:Target,
  selectionOnly:boolean,keepFields=0) {
  const {w,h,selection}=s
  if([before,after].some(v=>v.data.w!==w||v.data.h!==h))throw Error('預覽尺寸與圖層不一致。')
  if(selectionOnly&&(!selection||!count(selection)))throw Error('目前選區未涵蓋新地圖，請重新選取。')
  const extra=target==='layer'?newLayer(s):undefined
  const retained:Layer={id:'retained',kind:'layer',name:'保護的底圖',visible:true,locked:true,parent:null,tiles:{}}
  const ground=reader(s,before,true)
  const candidate=reader({...s,retained:undefined},after,true)
  const limitsByCell=limits(s,'generation')
  const owners=new Uint8Array(w*h),fixed=new Uint8Array(w*h)
  const shown=s.layers.filter(l=>l.kind==='layer'&&visible(s,l))
  for(let k=shown.length-1;k>=0;k--){
    const l=shown[k]
    const lock=l.locked||s.layers.some(g=>g.id===l.parent&&g.locked)
    visit(l.tiles,w,i=>{
      owners[i]=k+1
      if(lock)fixed[i]=1
    })
  }
  const conflictMask:Tiles={},blockedMask:Tiles={},changedMask:Tiles={},released:Tiles={}
  let conflicts=0,blocked=0,changed=0
  for(let i=0;i<w*h;i++){
    const old=ground(i),proposed=candidate(i)
    if(selectionOnly&&!getMask(selection!,i,w)){
      if(!extra&&different(old,proposed))setCell(retained,i,w,old)
      continue
    }
    const owner=owners[i],paint=owner?readLayer(shown[owner-1],i,w):undefined
    const prior=paint??old
    const fields=keepFields|getMask(limitsByCell,i,w)
    const rebuild=paint&&policy==='rebuild'&&!fixed[i]
    const basis=rebuild?prior:old
    let next=fixed[i]?old:preserve(basis,proposed,fields)
    // 河湖屬陸地，與海洋分開。手繪原本就在海面上的島不算新衝突。
    const unsupported=paint&&violates(old,proposed,1)&&violates(paint,proposed,1)
    if(unsupported){
      conflicts++
      setMask(conflictMask,i,w)
      if(policy==='terrain')next=old
    }
    if((fixed[i]&&different(prior,proposed))||restricted(basis,proposed,fields)){
      blocked++
      setMask(blockedMask,i,w)
    }
    const result=paint&&!rebuild?paint:next
    const delta=different(prior,result)
    if(delta){
      changed++
      setMask(changedMask,i,w)
      if(extra)setCell(extra,i,w,result)
      else if(rebuild)setMask(released,i,w)
    }
    if(!extra&&different(next,proposed))setCell(retained,i,w,next)
  }
  const handBack=Object.keys(released).length>0
  const layers=extra?[extra,...s.layers]:handBack?s.layers.map(l=>shown.includes(l)?release(l,released):l):s.layers
  const sheet:Sheet=extra?{...s,layers,active:extra.id}:
    {...s,layers,retained:Object.keys(retained.tiles).length?retained:undefined}
  return {sheet,conflicts,blocked,changed,conflictMask,blockedMask,changedMask}
}
