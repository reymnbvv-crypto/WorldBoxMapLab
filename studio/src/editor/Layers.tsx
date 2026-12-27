import { stamp } from './nature/recipe'
import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import {
  ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Copy, Earth, Eye, EyeOff,
  Folder, FolderOpen, FolderPlus, GripVertical, Layers2, LayersArrowDown, Lock,
  LockOpen, Spline, Pencil, Plus, SquareDashed, Trash2, X, type LucideIcon,
} from 'lucide-react'
import type { Layer, Sheet } from './model'
import {
  addLayer, copyLayer, layerLimit, mergeLayer, moveLayer, nameLimit, options, removeLayer,
  type DropEdge,
} from './layerOps'
import css from './Layers.module.css'

interface Props {
  sheet:Sheet
  onChange:(next:Sheet,label:string)=>void|boolean
  onSelect:(id:string)=>void
  notify:(s:string,error?:boolean)=>void
}

function Action({id,label,icon:Icon,disabled,run}:{
  id:string,label:string,icon:LucideIcon,disabled?:boolean,run:()=>void
}) {
  return <button type="button" id={id} title={label} aria-label={label}
    disabled={disabled} onClick={run}><Icon size={16}/></button>
}

function Rename({layer,finish}:{layer:Layer,finish:(name?:string)=>void}) {
  const [title,setTitle]=useState(layer.name)
  const submit=()=>{if (title.trim()) finish(title.trim())}
  return <div className={css.rename} onMouseDown={e=>{
    // Safari 點按按鈕時不會將焦點移到按鈕，保留輸入焦點直到送出。
    if ((e.target as Element).closest('button')) e.preventDefault()
  }} onBlur={e=>{
    if (!e.currentTarget.contains(e.relatedTarget)) finish()
  }}>
    <input autoFocus value={title} maxLength={nameLimit} id="layerName" aria-label="新名稱"
      onFocus={e=>e.target.select()}
      onChange={e=>setTitle(e.target.value.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g,''))}
      onKeyDown={e=>{
        if (e.nativeEvent.isComposing) return
        if (e.key==='Enter' || e.key==='Escape') {
          e.stopPropagation()
          e.preventDefault()
          if (e.key==='Enter') submit()
          else finish()
        }
      }}/>
    <Action id="layerNameSave" icon={Check} label="套用名稱" run={submit} disabled={!title.trim()}/>
    <Action id="layerNameCancel" icon={X} label="取消重新命名" run={()=>finish()}/>
  </div>
}

export function Layers({sheet,onChange,onSelect,notify}:Props) {
  const {layers}=sheet
  const active=layers.find(l=>l.id===sheet.active)!
  const action=options(layers,active)
  const groups=layers.filter(l=>l.kind==='group')
  const groupSelected=active.kind==='group'
  const full=layers.length>=layerLimit
  const [folded,fold]=useState<string[]>([])
  const [renaming,rename]=useState<Layer>()
  const drag=useRef<Layer|null>(null)
  const [drop,hint]=useState<{id:string,edge:DropEdge}>()
  const list=useRef<HTMLDivElement>(null)

  useEffect(()=>{
    const parent=active.parent
    if (parent) fold(items=>items.includes(parent) ? items.filter(id=>id!==parent) : items)
  },[active.id,active.parent])
  useEffect(()=>{
    const row=list.current?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!row || !list.current) return
    const box=list.current.getBoundingClientRect(),child=row.getBoundingClientRect()
    if (child.top<box.top) list.current.scrollTop+=child.top-box.top
    if (child.bottom>box.bottom) list.current.scrollTop+=child.bottom-box.bottom
  },[layers,active.id,folded])

  function commit(next:Sheet,label:string) {
    return next!==sheet && onChange(next,label)!==false
  }
  function change(layer:Layer,patch:Partial<Layer>,label:string) {
    commit({...sheet,layers:layers.map(l=>l===layer?{...layer,...patch}:l)},label)
  }
  function toggle(layer:Layer) {
    const closing=!folded.includes(layer.id)
    if (closing && active.parent===layer.id) onSelect(layer.id)
    fold(closing ? [...folded,layer.id] : folded.filter(id=>id!==layer.id))
  }
  function preview(e:DragEvent,target:Layer) {
    const source=drag.current
    if (!source || !layers.includes(source)) return
    const box=e.currentTarget.getBoundingClientRect()
    const y=(e.clientY-box.top)/box.height
    const edge=target.kind==='group' && source.kind==='layer' && y>.2 && y<.8
      ? 'inside' : y<.5 ? 'before' : 'after'
    const next=moveLayer(sheet,source,target,edge)
    if (next===sheet) {hint(undefined);return}
    e.preventDefault()
    e.dataTransfer.dropEffect='move'
    if (e.type==='drop') {
      drag.current=null
      hint(undefined)
      commit(next,'移動圖層')
    } else if (drop?.id!==target.id || drop.edge!==edge) hint({id:target.id,edge})
  }

  function row(layer:Layer) {
    const {children,inherited,canMove,canEdit}=options(layers,layer)
    const {id,name,visible,locked}=layer
    const group=layer.kind==='group'
    const stale=layer.recipe&&layer.recipe.fingerprint!==stamp(sheet,layer.recipe.sources)
    const closed=folded.includes(id)
    const show=(visible?'隱藏':'顯示')+name
    const protect=(locked?'解鎖':'鎖定')+name
    const expand=(closed?'展開':'收合')+name
    const editing=renaming===layer && active===layer && canEdit
    const state=inherited ? '群組已隱藏或鎖定' : locked ? '已鎖定' : !visible ? '已隱藏' : ''
    return <div key={id} data-id={id} data-path={layer.path?.kind} data-generated={layer.recipe?true:undefined} data-kind={layer.kind} data-parent={layer.parent}
      className={css.row} aria-current={layer===active} data-muted={!visible || inherited}
      data-drop={drop?.id===id ? drop.edge : undefined}
      onDragOver={e=>preview(e,layer)} onDrop={e=>preview(e,layer)}>
      {editing ? <Rename layer={layer} finish={value=>{
        rename(undefined)
        if (value && value!==name) change(layer,{name:value},'重新命名')
      }}/> : <>
        <span className={css.drag} draggable={canMove} title={canMove?'拖曳排序，拖到群組中央即可加入':state}
          onDragStart={e=>{
            drag.current=layer
            e.dataTransfer.effectAllowed='move'
            e.dataTransfer.setData('application/x-worldbox-layer',id)
          }} onDragEnd={()=>{drag.current=null;hint(undefined)}}><GripVertical size={14}/></span>
        <button type="button" title={show} aria-label={show} data-eye="" aria-pressed={visible} disabled={inherited}
          onClick={()=>change(layer,{visible:!visible},visible?'隱藏圖層':'顯示圖層')}>
          {visible?<Eye size={16}/>:<EyeOff size={16}/>}
        </button>
        {group && <button type="button" title={expand} aria-label={expand} data-fold="" aria-expanded={!closed}
          onClick={()=>toggle(layer)}>{closed?<ChevronRight size={15}/>:<ChevronDown size={15}/>}</button>}
        <button type="button" className={css.select} data-select="" title={state?name+' · '+state:name}
          onClick={()=>{if(layer!==active)onSelect(id)}} onDoubleClick={()=>{if (canEdit) rename(layer)}}>
          {group ? closed ? <Folder size={16}/> : <FolderOpen size={16}/> : layer.recipe ? <Sparkles size={16}/> : layer.path ? <Spline size={16}/> : <SquareDashed size={16}/>}
          <span>{name}</span>{stale&&<small title="引導來源已變動，點選圖層後可預覽更新">需更新</small>}{group && <small>{children.length}</small>}
        </button>
        <button type="button" title={protect} aria-label={protect} data-lock="" aria-pressed={locked} disabled={inherited}
          onClick={()=>change(layer,{locked:!locked},locked?'解鎖圖層':'鎖定圖層')}>
          {locked?<Lock size={15}/>:<LockOpen size={15}/>}
        </button>
      </>}
    </div>
  }

  return <section id="editLayers" className={css.panel} aria-label="編輯圖層">
    <div className={css.heading}>
      <Layers2 size={16}/><strong>圖層</strong><small>{layers.length-groups.length}</small>
      <button type="button" id="layerGroup" disabled={full} title="新增群組" aria-label="新增群組"
        onClick={()=>commit(addLayer(sheet,'group'),'新增群組')}><FolderPlus size={15}/>群組</button>
      <button type="button" id="layerAdd" disabled={full} title="新增圖層" aria-label="新增圖層"
        onClick={()=>commit(addLayer(sheet,'layer'),'新增圖層')}><Plus size={15}/>圖層</button>
    </div>
    <div className={css.stack}>
      <div ref={list} className={css.list} onDragLeave={e=>{
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) hint(undefined)
      }}>
        {layers.map(layer=>layer.parent && folded.includes(layer.parent) ? null : row(layer))}
        <div className={css.base}><Earth size={15}/>底圖<small>唯讀</small><Lock size={14}/></div>
      </div>
      <div className={css.actions} role="group" aria-label="目前圖層操作">
        <Action id="layerUp" icon={ArrowUp} label="上移一層" disabled={!action.canMove || !action.above}
          run={()=>commit(moveLayer(sheet,active,action.above,'before'),'上移圖層')}/>
        <Action id="layerDown" icon={ArrowDown} label="下移一層" disabled={!action.canMove || !action.below}
          run={()=>commit(moveLayer(sheet,active,action.below,'after'),'下移圖層')}/>
        <i/>
        <Action id="layerRename" icon={Pencil} label="重新命名" disabled={!action.canEdit} run={()=>rename(active)}/>
        <Action id="layerCopy" icon={Copy} label={groupSelected?'複製群組':'複製圖層'} disabled={!action.canCopy}
          run={()=>commit(copyLayer(sheet,active),groupSelected?'複製群組':'複製圖層')}/>
        <Action id="layerMerge" icon={LayersArrowDown} label={groupSelected?'合併群組':'向下合併'} disabled={!action.canMerge}
          run={()=>{
            if((groupSelected?action.children:[active,action.below]).some(l=>l?.path||l?.recipe)&&
              !confirm('合併後將保留地格，路徑控制點與生成參數會移除。要繼續合併嗎？'))return
            commit(mergeLayer(sheet,active),groupSelected?'合併群組':'向下合併')
          }}/>
        <i/>
        <Action id="layerRemove" icon={Trash2} label={groupSelected?'刪除群組和成員':'刪除圖層'} disabled={!action.canRemove}
          run={()=>{
            if (commit(removeLayer(sheet,active),groupSelected?'刪除群組':'刪除圖層'))
              notify('已刪除「'+active.name+'」，可復原。')
          }}/>
      </div>
    </div>
    {full && <p>圖層與群組合計最多 {layerLimit} 個。</p>}
    {groupSelected ? <p>{!action.canEdit ? '請先顯示並解鎖群組。' :
      action.children.length ? '選取群組內的圖層即可繪製。' : '按「＋圖層」在此群組內新增圖層。'}</p> :
      groups.length>0 && <label className={css.group}>所在群組
        <select id="layerParent" value={active.parent??''} disabled={!action.canMove} onChange={e=>{
          const target=groups.find(g=>g.id===e.target.value)??null
          commit(moveLayer(sheet,active,target,'inside'),target?'加入群組':'移出群組')
        }}>
          <option value="">無群組</option>
          {groups.map(g=><option key={g.id} value={g.id} disabled={!g.visible||g.locked}>{g.name}</option>)}
        </select>
      </label>}
  </section>
}
