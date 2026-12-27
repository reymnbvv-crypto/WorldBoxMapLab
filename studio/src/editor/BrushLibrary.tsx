import { useRef, useState } from 'react'
import { BookMarked, Check, Copy, Download, FolderOpen, PenLine, Plus, Search, Star, Trash2, X } from 'lucide-react'
import { Dialog, download } from '../Dialogs'
import { catalog, categories, inkInfo } from './catalog'
import { precisionModes } from './brushTypes'
import { presetFormat, type Preset } from './presets'
import type { Library } from './useLibrary'
import type { Editor } from './useEditor'
import css from './BrushLibrary.module.css'

const matches=(text:string,query:string)=>text.toLowerCase().includes(query.trim().toLowerCase())
function SearchBox({value,onChange}:{value:string,onChange:(s:string)=>void}){
  return <label className={css.search}><Search size={16}/>
    <input type="search" aria-label="搜尋" value={value} onChange={ev=>onChange(ev.target.value)} placeholder="搜尋名稱或代碼"/>
  </label>
}
function Tiles({lib,pick}:{lib:Library,pick:(ink:number)=>void}) {
  const {book}=lib
  const [query,search]=useState('')
  const [category,change]=useState('全部')
  const [inspected,inspect]=useState(lib.brush.ink)
  const chosen=catalog[inspected]
  const ids=category==='最近使用'?book.latest:category==='最愛'?book.favorites:
    catalog.filter(item=>item.ink&&(category==='全部'||category===item.group)).map(a=>a.ink)
  const list=ids.map(i=>catalog[i]).filter(t=>matches(t.label+' '+t.code,query))
  return <div className={css.library} id="tileLibrary">
    <div className={css.head}>
      <SearchBox value={query} onChange={search}/>
      <span>顯示 {list.length} / {catalog.length-1}</span>
    </div>
    <div className={css.tabs}>{['全部',...categories,'最愛','最近使用'].map(t=>
      <button key={t} data-category={t} aria-pressed={category===t} onClick={()=>{change(t);search('')}}>{t}</button>)}</div>
    <div className={css.grid} key={category+query}>
      {list.map(t=><button type="button" key={t.ink} data-tile={t.code} title={t.code} aria-pressed={inspected===t.ink}
        onClick={()=>inspect(t.ink)} onDoubleClick={()=>pick(t.ink)}>
        <i style={{background:t.color}}/><span>{t.label}<small>{t.code}</small></span>
        {book.favorites.includes(t.ink)?<Star className={css.star} size={13}/>:t.experimental&&<small className={css.amber}>試</small>}
      </button>)}
      {!list.length&&<p>這裡還沒有符合的地格。</p>}
    </div>
    <div className={css.info}>
      <div className={css.head}><i style={{background:chosen.color}}/><strong>{chosen.label}</strong>
        <button id="tileFavorite" title="地格最愛" aria-label="地格最愛" aria-pressed={book.favorites.includes(inspected)}
          onClick={()=>lib.favorite(inspected)}><Star size={16}/></button>
        <span className={chosen.experimental?css.amber:css.mint}>{chosen.tested?'已驗證':chosen.experimental?'樣本確認 · 實驗性':'樣本確認'}</span>
      </div>
      <p>{chosen.code}　{chosen.plant?'植被 '+chosen.plant:'無已驗證植被搭配'}</p>
      <p>{chosen.note}</p>
      <button id="applyTile" className="primary" onClick={()=>pick(inspected)}><Check size={16}/>使用地格</button>
    </div>
  </div>
}

function exportItems(items:Preset[],name:string){
  const data={format:presetFormat,version:1,items}
  download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),name.replace(/[\\/:*?"<>|]/g,'_')+'.wbbrush')
}
function Presets({lib}:{lib:Library}) {
  const {book,entries,brush}=lib
  const [query,search]=useState('')
  const [filter,setFilter]=useState('all')
  const [source,setSource]=useState<Preset>()
  const [name,rename]=useState('')
  const [group,categorize]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const text=(p:Preset)=>p.name+' '+p.group+' '+precisionModes[p.brush.precision.mode]+' '+inkInfo[p.brush.ink].label
  const ordered=filter==='recent'?book.recent.map(id=>entries.find(p=>p.id===id)!):entries
  const list=ordered.filter(p=>matches(text(p),query)&&(filter==='all'||filter==='recent'||
    filter==='starred'&&book.starred.includes(p.id)||filter==='custom'&&book.custom.includes(p)||filter==='group:'+p.group))
  function setup(p?:Preset){setSource(p);rename(p?.name??'');categorize(p?.group??'')}
  const editing=source&&book.custom.includes(source)
  const id=editing?source.id:undefined
  const status=(p:Preset)=>p.brush.tool==='paint'?precisionModes[p.brush.precision.mode]:
    ({erase:'擦除',release:'交回',sample:'取樣'} as const)[p.brush.tool]
  return <div id="presetLibrary" className={css.library}>
    <div className={css.head}>
      <SearchBox value={query} onChange={search}/>
      <select id="presetFilter" aria-label="篩選預設" value={filter} onChange={ev=>setFilter(ev.target.value)}>
        <option value="all">全部預設</option><option value="starred">最愛</option>
        <option value="recent">最近使用</option><option value="custom">自訂筆刷</option>
        {[...new Set(entries.map(p=>p.group))].map(g=><option value={'group:'+g} key={g}>{g}</option>)}
      </select>
      <input type="file" id="presetFile" hidden ref={file} accept=".wbbrush,.json" onChange={ev=>{
        const f=ev.target.files?.[0];ev.target.value=''
        if(f){setFilter('all');search('');void lib.importFile(f)}
      }}/>
      <button id="importBrush" onClick={()=>file.current?.click()}><FolderOpen/>匯入</button>
      <button id="allBrushes" disabled={!book.custom.length} onClick={()=>exportItems(book.custom,'我的筆刷')}><Download/>所有自訂</button>
    </div>
    <div className={css.list}>
      {list.map(p=><div className={css.item} data-preset={p.id} key={p.id}>
        <button data-use="" title={'套用 '+p.name} onClick={()=>lib.usePreset(p.id)}>
          <i style={{background:inkInfo[p.brush.ink].color}}/><span>{p.name}<small>{p.group} · {status(p)} · {p.brush.size} 格 · {p.brush.precision.strength}%</small></span>
        </button>
        <div className={css.icons}>
          <select aria-label={p.name+' 快捷鍵'} value={book.slots.indexOf(p.id)}
            onChange={e=>lib.slot(p.id,+e.target.value)}>
            <option value={-1}>快捷鍵</option>{book.slots.map((_,i)=><option key={i} value={i}>Shift + {i+1}</option>)}
          </select>
          <button title="最愛" aria-label="最愛" aria-pressed={book.starred.includes(p.id)} onClick={()=>lib.star(p.id)}><Star/></button>
          <button title="複製預設" aria-label="複製預設" onClick={()=>{setup({...p,id:'',name:p.name.slice(0,44)+' 副本',group:'我的筆刷'})}}><Copy/></button>
          <button title="下載筆刷" aria-label="下載筆刷" onClick={()=>exportItems([p],p.name)}><Download/></button>
          {book.custom.includes(p)&&<>
            <button title="改名與分類" aria-label="改名與分類" onClick={()=>setup(p)}><PenLine/></button>
            <button title="刪除筆刷" aria-label="刪除筆刷" onClick={()=>{if(id===p.id)setup();lib.remove(p.id)}}><Trash2/></button>
          </>}
        </div>
      </div>)}
      {!list.length&&<p>沒有符合的筆刷。</p>}
    </div>
    <form className={css.info} onSubmit={ev=>{
      ev.preventDefault()
      if(lib.store(name,group,id,source?.brush??brush)){setup();setFilter('all');search('')}
    }}>
      <div className={css.head}><BookMarked/><strong>{editing?'改名與分類':source?'複製預設':'儲存目前筆刷'}</strong>
        {source&&<button type="button" onClick={()=>setup()}><X/>取消</button>}
      </div>
      <div className={css.head}>
        <input id="presetName" placeholder="筆刷名稱" aria-label="筆刷名稱" maxLength={48} value={name} required onChange={ev=>rename(ev.target.value)}/>
        <input id="presetGroup" placeholder="我的筆刷" aria-label="筆刷分類" maxLength={24} value={group} onChange={ev=>categorize(ev.target.value)}/>
        <button id="savePreset" className="primary" disabled={!name.trim()}><Plus/>{editing?'套用':'儲存'}</button>
      </div>
      <p>點名稱套用。自訂筆刷保存在此瀏覽器，工程另存目前的參數。快捷鍵可重新指定。</p>
    </form>
  </div>
}
export function BrushLibrary({editor:e}:{editor:Editor}){
  const lib=e.library
  if(!lib.panel)return null
  const tiles=lib.panel==='catalog'
  return <Dialog wide title={tiles?'地格資料庫':'筆刷預設'} close={()=>lib.show()}>
    {tiles?<Tiles lib={lib} pick={ink=>{e.pick('paint',ink);lib.show()}}/>:<Presets lib={lib}/>}
    {lib.error?<p role="alert">{lib.error}</p>:lib.message&&<p role="status">{lib.message}</p>}
  </Dialog>
}
