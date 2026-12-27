import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookMarked, Copy, Download, FolderOpen, PenLine, Plus, Search, Star, Trash2, X } from 'lucide-react'
import { Dialog, download } from '../../Dialogs'
import { validateText } from '../presets'
import css from '../BrushLibrary.module.css'
import layout from './Settings.module.css'
import { defaults, enable, parseOptions, styles } from './options'
import { names, steps, type Options, type Step } from './types'

interface Template {id:string,name:string,group:string,options:Options}
interface Library {custom:Template[],starred:string[],recent:string[],slots:string[]}
const storageKey='WorldBoxMapLab.nature.1',format='WorldBoxMapLab.nature',limit=256
const uid=()=>crypto.getRandomValues(new Uint32Array(4)).join('-')
function preset(id:string,name:string,selected:readonly Step[],fields:Partial<Options>):Template {
  return {id,name,group:'內建風格',options:{...defaults,enabled:enable(...selected),style:'custom',...fields}}
}
const builtins=[
  preset('fjord','北歐峽灣',['coast','mountain','ocean'],{
    strength:75,roughness:88,scale:60,offset:8,coastFidelity:55,islets:18,beaches:false,
    mountainStyle:'coastal',ridgeHeight:11700,erosion:52,branches:18,shelf:17,trenches:65,oceanLink:85,
  }),
  preset('japan','日本列島',['coast','relief','mountain','ocean'],{
    roughness:60,scale:32,offset:6,islets:50,terrain:'hills',variation:55,mountainStyle:'volcano',
    mountainWidth:11,peaks:68,branches:22,shelf:30,trenches:75,
  }),
  preset('alps','阿爾卑斯式山系',['mountain'],{
    strength:80,ridgeHeight:15600,mountainWidth:23,peaks:85,branches:70,erosion:14,slopes:78,
  }),
  preset('old','古老山地',['relief','mountain'],{
    terrain:'erode',smooth:70,mountainStyle:'old',ridgeHeight:8900,mountainWidth:19,
    peaks:20,branches:45,erosion:85,slopes:82,snow:false,
  }),
  preset('rainforest','熱帶雨林河網',['river','ecology'],{
    riverMode:'auto',riverPriority:'terrain',bends:82,streams:85,riverWidth:3,valley:20,
    biome:2,moisture:90,temperature:85,vegetation:88,frost:0,blend:45,
  }),
  preset('plateau','乾燥高原',['relief','ecology'],{
    terrain:'plateau',keepMean:false,variation:18,smooth:70,maxChange:4200,
    moisture:15,temperature:68,vegetation:13,frost:20,blend:45,
  }),
  preset('islets','破碎群島',['coast','ocean'],{
    strength:82,coastFidelity:45,offset:10,roughness:85,scale:22,islets:95,keepArea:false,shelf:68,seaVariation:65,
  }),
  preset('fantasy','奇幻大陸',steps,{
    strength:85,offset:10,coastFidelity:50,roughness:70,scale:75,islets:65,variation:72,maxChange:4200,
    mountainStyle:'custom',ridgeHeight:16000,peaks:82,branches:65,riverMode:'auto',streams:65,
    seaVariation:85,trenches:72,vegetation:60,frost:50,
  }),
]

function parseTemplate(raw:unknown):Template {
  const t=raw as Template
  if(!t||!validateText(t.id,80)||!validateText(t.name)||!validateText(t.group,24))throw Error('範本名稱或分類無效。')
  return {id:t.id,name:t.name.trim(),group:t.group.trim(),options:parseOptions(t.options)}
}
const empty:Library={custom:[],starred:[],recent:[],slots:[...builtins.map(t=>t.id),'']}
function load():Library {
  try {
    const text=localStorage.getItem(storageKey)
    if(!text)return empty
    const raw=JSON.parse(text) as Library
    const custom=raw.custom.slice(0,limit).map(parseTemplate)
    const ids=new Set([...custom,...builtins].map(t=>t.id))
    if(ids.size!==custom.length+builtins.length)return empty
    return {custom,starred:raw.starred.filter(id=>ids.has(id)),recent:raw.recent.filter(id=>ids.has(id)).slice(0,12),
      slots:empty.slots.map((_,i)=>ids.has(raw.slots[i])?raw.slots[i]:'')}
  }catch{return empty}
}
async function read(file:File):Promise<Template[]> {
  if(file.size>2*1024*1024)throw Error('範本檔案超過 2 MiB。')
  const data=JSON.parse(await file.text())
  if(data?.format!==format||data.version!==1||!Array.isArray(data.items)||!data.items.length||data.items.length>limit)
    throw Error('無法辨識自然化範本檔案。')
  return data.items.map(parseTemplate)
}
function save(items:Template[],name:string){
  const blob=new Blob([JSON.stringify({format,version:1,items},null,2)],{type:'application/json'})
  download(blob,name.replace(/[\\/:*?"<>|]/g,'_')+'.wbnature')
}

interface Props {value:Options,apply:(o:Options)=>void}
export function Templates({value,apply}:Props){
  const [open,show]=useState(false)
  const [book,replace]=useState(load)
  const [error,report]=useState('')
  const [message,say]=useState('')
  const [query,search]=useState('')
  const [filter,choose]=useState('all')
  const [name,rename]=useState('')
  const [group,categorize]=useState('')
  const [source,select]=useState<Template>()
  const [busy,reading]=useState(false)
  const file=useRef<HTMLInputElement>(null)
  const {custom,starred,recent,slots}=book
  const entries=[...custom,...builtins]
  const editing=!!source&&custom.includes(source)
  const summary=(t:Template)=>[t.group,styles[t.options.style]+' '+t.options.strength+'%',
    steps.filter(s=>t.options.enabled[s]).map(s=>names[s]).join('、')].join(' · ')
  const ordered=filter==='recent'?recent.map(id=>entries.find(t=>t.id===id)!):entries
  const list=ordered.filter(t=>(t.name+' '+summary(t)).toLowerCase().includes(query.trim().toLowerCase())&&(
    filter==='all'||filter==='recent'||filter==='starred'&&starred.includes(t.id)||
    filter==='custom'&&custom.includes(t)||filter==='group:'+t.group))

  function patch(delta:Partial<Library>,note=''){
    const next={...book,...delta}
    replace(next)
    report('')
    say(note)
    try{localStorage.setItem(storageKey,JSON.stringify(next))}
    catch{report('無法寫入瀏覽器。離開面板前，請下載自訂範本。')}
  }
  function setup(t?:Template){
    select(t)
    rename(t?.name??'')
    categorize(t?.group??'')
  }
  function reset(){
    setup()
    search('')
    choose('all')
  }
  function useTemplate(t:Template){
    patch({recent:[t.id,...recent.filter(id=>id!==t.id)].slice(0,12)})
    apply(t.options)
    show(false)
  }
  // 限在範本視窗。輸入文字及操作下拉選單時保留原生按鍵行為。
  useEffect(()=>{
    if(!open||busy)return
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||
        e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||!/^[1-9]$/.test(e.key))return
      const entry=entries.find(t=>t.id===slots[+e.key-1])
      if(entry){e.preventDefault();useTemplate(entry)}
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  function store(){
    const category=group.trim()||'我的範本'
    if(!validateText(name)||!validateText(category,24))return report('請輸入有效的名稱及分類。')
    if(!editing&&custom.length>=limit)return report('最多可儲存 256 個自訂範本。')
    if(custom.some(t=>t!==source&&t.name===name.trim()))return report('自訂範本名稱重複，請換個名稱。')
    const entry={id:editing?source.id:uid(),name:name.trim(),group:category,options:source?.options??value}
    patch({custom:editing?custom.map(t=>t===source?entry:t):[entry,...custom]},'已儲存「'+entry.name+'」。')
    reset()
  }
  function remove(t:Template){
    if(!confirm('刪除「'+t.name+'」？已套用的地形與工程檔不受影響。'))return
    const keep=(id:string)=>id!==t.id
    patch({custom:custom.filter(item=>item!==t),starred:starred.filter(keep),recent:recent.filter(keep),
      slots:slots.map(id=>keep(id)?id:'')},'已刪除範本。')
    if(t===source)setup()
    if(filter==='group:'+t.group&&!custom.some(item=>item!==t&&item.group===t.group))choose('all')
  }
  async function importFile(f:File){
    reading(true)
    try{
      const items=await read(f)
      if(custom.length+items.length>limit)throw Error('匯入後將超過 256 個範本，請先整理。')
      const taken=new Set(custom.map(t=>t.name))
      const add=items.map(t=>{
        let name=t.name,n=2
        while(taken.has(name))name=t.name.slice(0,42)+' '+n++
        taken.add(name)
        return {...t,id:uid(),name}
      })
      patch({custom:[...add,...custom]},'已匯入 '+add.length+' 個範本，保留原有同名項目。')
      reset()
    }catch(e){report(e instanceof SyntaxError?'範本檔案損毀，無法讀取。':(e as Error).message)}
    finally{reading(false)}
  }
  return <>
    <button id="nature-templates" onClick={()=>{reset();say('');report('');show(true)}}><BookMarked size={15}/>參數範本</button>
    {open&&createPortal(<Dialog wide title="自然化範本" close={()=>show(false)} locked={busy}>
      <div className={css.library} id="nature-library" inert={busy}>
        <div className={css.head+' '+layout.tools}>
          <label className={css.search}><Search/>
            <input type="search" id="template-search" aria-label="搜尋範本" placeholder="搜尋名稱或項目" value={query}
              onChange={e=>search(e.target.value)}/>
          </label>
          <select id="template-filter" aria-label="篩選範本" value={filter} onChange={e=>choose(e.target.value)}>
            <option value="all">全部範本</option><option value="starred">最愛</option>
            <option value="recent">最近使用</option><option value="custom">自訂範本</option>
            {[...new Set(entries.map(t=>t.group))].map(g=><option value={'group:'+g} key={g}>{g}</option>)}
          </select>
          <input id="template-file" type="file" ref={file} hidden accept=".wbnature,.json" onChange={e=>{
            const f=e.target.files?.[0]
            e.target.value=''
            if(f)void importFile(f)
          }}/>
          <button id="template-import" onClick={()=>file.current?.click()}><FolderOpen/>匯入</button>
          <button id="template-export" disabled={!custom.length} onClick={()=>save(custom,'我的自然化範本')}><Download/>所有自訂</button>
        </div>
        <div className={css.list}>
          {list.map(t=><div className={css.item} key={t.id} data-template={t.id}>
            <button data-use="" title={'載入 '+t.name} onClick={()=>useTemplate(t)}>
              <span>{t.name}<small>{summary(t)}</small></span>
            </button>
            <div className={css.icons}>
              <select aria-label={t.name+' 快捷鍵'} value={slots.indexOf(t.id)} onChange={e=>{
                const n=+e.target.value
                patch({slots:slots.map((v,i)=>n===i?t.id:v===t.id?'':v)},n<0?'已解除快捷鍵。':'在範本視窗按 '+(n+1)+' 載入此範本。')
              }}>
                <option value={-1}>快捷鍵</option>
                {slots.map((_,n)=><option key={n} value={n}>按 {n+1}</option>)}
              </select>
              <button aria-label="最愛" title="最愛" aria-pressed={starred.includes(t.id)}
                onClick={()=>patch({starred:starred.includes(t.id)?starred.filter(id=>id!==t.id):[t.id,...starred]})}><Star/></button>
              <button aria-label="複製範本" title="複製範本"
                onClick={()=>setup({...t,id:'',name:t.name.slice(0,44)+' 副本',group:'我的範本'})}><Copy/></button>
              <button aria-label="下載範本" title="下載範本" onClick={()=>save([t],t.name)}><Download/></button>
              {custom.includes(t)&&<>
                <button aria-label="改名與分類" title="改名與分類" onClick={()=>setup(t)}><PenLine/></button>
                <button aria-label="刪除範本" title="刪除範本" onClick={()=>remove(t)}><Trash2/></button>
              </>}
            </div>
          </div>)}
          {!list.length&&<p>沒有符合的範本。</p>}
        </div>
        <form className={css.info} onSubmit={e=>{e.preventDefault();store()}}>
          <div className={css.head}><BookMarked/><strong>{editing?'改名與分類':source?'複製範本':'儲存目前參數'}</strong>
            {source&&<button type="button" onClick={()=>setup()}><X/>取消</button>}
          </div>
          <div className={css.head+' '+layout.save}>
            <input id="template-name" aria-label="範本名稱" value={name} maxLength={48} required placeholder="範本名稱" onChange={e=>rename(e.target.value)}/>
            <input id="template-group" aria-label="範本分類" value={group} maxLength={24} placeholder="我的範本" onChange={e=>categorize(e.target.value)}/>
            <button id="template-save" className="primary" disabled={!name.trim()}><Plus/>{editing?'套用':'儲存'}</button>
          </div>
          <p>點名稱或在此視窗按 1～9 載入參數。範本保存在此瀏覽器，可跨世界使用。選區、保護區和種子維持不變。</p>
          {error?<p role="alert">{error}</p>:message&&<p role="status">{message}</p>}
        </form>
      </div>
    </Dialog>,document.body)}
  </>
}
