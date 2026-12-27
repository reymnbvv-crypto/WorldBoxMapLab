import { stamp } from './nature/recipe'
import type { Layer, Sheet, Tiles } from './model'

export const layerLimit = 128
export const nameLimit = 48
export type DropEdge = 'before' | 'inside' | 'after'
const members = (layers:Layer[], parent:string|null) => layers.filter(l => l.parent === parent)
const editable = (layer:Layer) => layer.visible && !layer.locked

// 每次結構變更都讓群組與其成員相鄰。畫布、工程檔和面板共用由上而下的順序。
function update(sheet:Sheet, list:Layer[], active:string):Sheet {
  const layers = members(list,null).flatMap(l => l.kind==='group' ? [l,...members(list,l.id)] : [l])
  return {...sheet,layers,active}
}

function id() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

function availableName(layers:Layer[], base:string) {
  const names = new Set(layers.map(l=>l.name))
  let n=1
  while (names.has(base+' '+n)) n++
  return base+' '+n
}

export function options(layers:Layer[], layer:Layer) {
  const group=layer.kind==='group'
  const peers=members(layers,layer.parent)
  const above=peers[peers.indexOf(layer)-1]
  const below=peers[peers.indexOf(layer)+1]
  const children=group ? members(layers,layer.id) : []
  const parent=layers.find(l=>l.id===layer.parent)
  const inherited=!!parent && !editable(parent)
  const canEdit=!inherited && editable(layer)
  const canMove=canEdit && !children.some(l=>l.locked)
  // 不讓合併或刪除群組悄悄丟棄被隱藏的圖層，亦保留最後一個繪圖層。
  const canFlatten=canEdit && children.every(editable)
  const canRemove=canFlatten && layers.some(l=>l.kind==='layer' && l!==layer && l.parent!==layer.id)
  const canMerge=canFlatten && (group ? children.length>0 : below?.kind==='layer' && editable(below))
  const canCopy=!inherited && layers.length+children.length+1<=layerLimit
  return {above,below,children,parent,inherited,canEdit,canMove,canRemove,canMerge,canCopy}
}

export function addLayer(sheet:Sheet, kind:Layer['kind']) {
  const {layers}=sheet
  if (layers.length>=layerLimit) return sheet
  const active=layers.find(l=>l.id===sheet.active)!
  const group=active.kind==='group' ? active : layers.find(l=>l.id===active.parent)
  const parent=kind==='layer' && group && editable(group) ? group.id : null
  const name=availableName(layers,kind==='group'?'群組':'圖層')
  const item:Layer={id:id(),kind,parent,name,visible:true,locked:false,tiles:{}}
  const list=layers.slice()
  // 選取群組時新增第一個成員。選取成員時新增同級繪圖層。
  const at=parent===active.id ? layers.indexOf(active)+1 :
    layers.indexOf(!parent && group ? group : active)
  list.splice(at,0,item)
  return update(sheet,list,item.id)
}

export function copyLayer(sheet:Sheet, layer:Layer) {
  const {layers}=sheet
  const {canCopy,children}=options(layers,layer)
  if (!canCopy) return sheet
  const name=availableName(layers,layer.name.slice(0,nameLimit-8)+' 副本')
  // 圖塊為不可變資料，副本沿用相同的區塊，直到畫筆修改才複製。
  const copy={...layer,id:id(),name,locked:false}
  const list=layers.slice()
  const copies=children.map(l=>({...l,id:id(),parent:copy.id}))
  list.splice(layers.indexOf(layer),0,copy,...copies)
  const next=update(sheet,list,copy.id)
  // 群組內的生成圖層應跟著同一組的路徑副本，群組外的來源則維持原連結。
  const ids=new Map(children.map((l,j)=>[l.id,copies[j].id]))
  for(const l of copies)if(l.recipe){
    const r=l.recipe,sources=r.sources.map(key=>ids.get(key)??key)
    const current=stamp(sheet,r.sources)===r.fingerprint
    l.recipe={...r,sources,fingerprint:current?stamp(next,sources):r.fingerprint}
  }
  return next
}

export function removeLayer(sheet:Sheet, layer:Layer) {
  const {layers}=sheet
  const {canRemove,above,below}=options(layers,layer)
  if (!canRemove) return sheet
  const list=layers.filter(l=>l!==layer && l.parent!==layer.id)
  const next=below??above??list.find(l=>l.kind==='layer')!
  return update(sheet,list,next.id)
}

// 拖曳、按鈕排序和選擇群組共用同一個移動規則，禁止巢狀群組與移入受保護的群組。
export function moveLayer(sheet:Sheet, source:Layer, target:Layer|null, edge:DropEdge) {
  const {layers}=sheet
  if (source===target || !options(layers,source).canMove) return sheet
  const parent=edge==='inside' ? target?.id??null : target?.parent??null
  if (parent!==null) {
    const group=layers.find(l=>l.id===parent)
    if (!group || group.kind!=='group' || !editable(group) || source.kind==='group') return sheet
  }
  const list=layers.filter(l=>l!==source)
  const at=target ? list.indexOf(target)+Number(edge!=='before') : 0
  list.splice(at,0,{...source,parent})
  const next=update(sheet,list,source.id)
  return parent===source.parent && next.layers.every((l,i)=>l.id===layers[i].id) ? sheet : next
}

function flatten(layers:Layer[]) {
  const tiles:Tiles={}, detail:Record<number,Uint32Array>={}
  const owned=new Set<number>()
  for (let i=layers.length-1;i>=0;i--) {
    for (const [key,block] of Object.entries(layers[i].tiles)) {
      const index=Number(key)
      const info=layers[i].detail?.[index]
      if (!tiles[index]) {
        tiles[index]=block
        if(info)detail[index]=info
        continue
      }
      if (!owned.has(index)) {
        tiles[index]=tiles[index].slice()
        if(detail[index])detail[index]=detail[index].slice()
        owned.add(index)
      }
      const out=tiles[index]
      if(info&&!detail[index])detail[index]=new Uint32Array(4096)
      for (let k=0;k<block.length;k++) if (block[k]) {
        out[k]=block[k]
        if(detail[index])detail[index][k]=info?.[k]??0
      }
    }
  }
  return {tiles,detail}
}

export function mergeLayer(sheet:Sheet, layer:Layer) {
  const {layers}=sheet
  const {canMerge,children,below}=options(layers,layer)
  if (!canMerge) return sheet
  const target=layer.kind==='group' ? children : [layer,below]
  const merged:Layer={...layer,kind:'layer',path:undefined,recipe:undefined,...flatten(target)}
  const list=layers.filter(l=>l===layer || !target.includes(l))
  list[list.indexOf(layer)]=merged
  return update(sheet,list,merged.id)
}
