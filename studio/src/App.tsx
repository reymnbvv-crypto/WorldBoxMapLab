import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  SquareDashed, Clipboard, Crop, Brush, Archive, FilePlus2, Scaling, Eraser, Pipette, LandPlot, Layers, Palmtree, Shell, Mountain, ShieldCheck, History, MapPin, Split, SwatchBook, ChartPie, Files, FileSearch, MessageSquareText,
  Ban, ChartNoAxesCombined, Check, ChevronDown, CircleHelp, Dices, Download, Earth, Spline,
  FileBox, FolderOpen, GalleryHorizontalEnd, Hand, ImageUp, Image as Picture, Info, LoaderCircle, Maximize,
  Menu, Minimize, MountainSnow, MousePointer2, PanelRight, Redo2, RotateCcw, Save, Scan, ScanSearch,
  Settings2, SlidersHorizontal, Sparkles, Trees, Undo2, Waves, X, Blend, type LucideIcon,
} from 'lucide-react'
import { engine, randomSeed, selectedOf, type Snapshot } from './engine'
import { useStudio } from './store'
import { addBackup, packProject } from './editor/storage'
import { WorldOptions, PreviewInfo, usePlan } from './rebuild/WorldOptions'
import { controlsOf, same, validSize } from './rebuild/plan'
import { SettingsPanel } from './settings/SettingsPanel'
import { ImportPanel, OceanPanel } from './sources'
import type { BiomeZone, Settings } from './settings/types'
import { MapArea, type ImagePreview, type Point } from './MapArea'
import { AdvancedImport, type ImportRequest } from './importer'
import { SaveWorkspace } from './saves'
import { WorkshopPanel, type Tab as WorkshopTab } from './workshop'
import { TerrainPanel } from './terrain'
import type { ToolMap } from './toolMap'
import { BrushLibrary } from './editor/BrushLibrary'
import { isSea, isSoil } from './editor/catalog'
import { ExportDialog, HelpDialog, saveSettings } from './Dialogs'
import { readFragment } from './editor/clipStorage'
import { EditorPanel } from './editor/EditorPanel'
import { useEditor } from './editor/useEditor'
import { Backup } from './editor/Backup'
import { CropDialog } from './editor/CropDialog'
import { CanvasDialog } from './editor/CanvasDialog'
import { land, sea, usesSource } from './editor/model'
import { Analysis } from './Analysis'
const BatchDialog=lazy(()=>import('./BatchDialog'))
import icon from './generated/island.svg'
import css from './Shell.module.css'

const modes=[
  ['world','世界生成',Earth],['import','圖片匯入',ImageUp],['ocean','地圖調整',SlidersHorizontal],['edit','自由編輯',Brush],
] as const
const selectionKeys={m:'rect',l:'lasso',p:'polygon',w:'wand'} as const
const tools={
  world:['世界','世界設定',Earth], geology:['山川','山川與水系',MountainSnow],
  environment:['環境','氣候與生態',Trees],style:['風格','風格與評分',Blend],
} as const
type Tab=keyof typeof tools
type Mode=typeof modes[number][0]
type Modal='help'|'export'|'batch'|'backups'|'blank'|'expand'|'crop'|null
type Zone=Pick<BiomeZone,'id'|'r'>
type MenuItem=[string,LucideIcon,()=>void,string?,boolean?,string?]
type SaveRequest={kind:'open'|'compare'|'stats'|'example'}
type Adjust=WorkshopTab|'water'|'divisions'
const adjustments:[Adjust,string,string,LucideIcon][]=[
  ['divisions','分區','圖片分區、山川與環境',Split],
  ['rolls','分層','分層重算',Layers],['islands','島嶼','新增島嶼與群島',Palmtree],
  ['coast','海岸','調整海岸',Shell],['water','水深','海洋水深',Waves],
  ['remodel','重塑','地形重塑',Mountain],['guards','保護','保護區域',ShieldCheck],
  ['restore','恢復','恢復地形',History],['adjust','局部','局部調整',MapPin],
]
const compact=()=>matchMedia('(max-width: 850px)').matches
const emptyZones:BiomeZone[]=[]

function Tool({id,Icon,title,label,active,disabled,onClick}:{
  id?:string,Icon:LucideIcon,title:string,label?:string,active?:boolean,disabled?:boolean,onClick:()=>void
}) {
  return <button type="button" id={id} title={title} aria-label={title} aria-pressed={active}
    disabled={disabled} onClick={onClick}><Icon/>{label&&<span>{label}</span>}</button>
}

function Flyout({id,label,menu,open,flip,children}:{
  id:string,label:ReactNode,menu:MenuItem[],open:boolean,flip:(value:string)=>void,children?:ReactNode
}) {
  return <div className={css.flyout} data-menu={id}>
    <button id={id} aria-expanded={open} onClick={()=>flip(open?'':id)}>{label}</button>
    {open&&<div className={css.dropdown}>
      {children}
      {menu.map(([text,Icon,fn,key,disabled,itemId])=><button key={text} id={itemId} disabled={disabled}
        onClick={()=>{flip('');fn()}}><Icon/>{text}{key&&<kbd>{key}</kbd>}</button>)}
    </div>}
  </div>
}

export function App() {
  const state=useStudio()
  const {current,preview,busy,notice,notify,draft,dirty,change,layer}=state
  const [mode,setMode]=useState<Mode>('world')
  const [tab,setTab]=useState<Tab>('world')
  const [importRequest,importing]=useState<ImportRequest>()
  const [saveRequest,openSave]=useState<SaveRequest>()
  const [adjust,selectAdjust]=useState<Adjust>('water')
  const [workMap,workTools]=useState<ToolMap|null>(null)
  const [terrainMap,terrainTools]=useState<ToolMap|null>(null)
  const [image,setImage]=useState<ImagePreview>(null)
  const [menu,flip]=useState('')
  const [modal,show]=useState<Modal>(null)
  const [pan,setPan]=useState(false)
  const editing=mode==='edit'
  const [panel,setPanel]=useState(()=>!compact())
  const [full,setFull]=useState(false)
  const editor=useEditor(editing,pan,setPan,()=>{setFull(false);setPanel(true)})
  const {clip,selection,path,nature,geo}=editor
  function area(page:typeof editor.section) {
    editor.go(page);setFull(false);setPanel(true)
  }
  const [side,setSide]=useState<number>()
  const [analysis,analyse]=useState(false)
  const [zone,setZone]=useState<Zone|null>(null)
  const [focusCell,focus]=useState<Point>()
  const [section,selectSection]=useState('')
  const settingsBody=useRef<HTMLDivElement>(null)
  useEffect(()=>{settingsBody.current?.scrollTo(0,0)},[tab])
  const file=useRef<HTMLInputElement>(null)
  const [,,Icon]=tools[tab]
  const selected=current&&selectedOf(current)
  const c=current?.result.c
  const {trial}=state
  const options=usePlan(current,state.sheet)
  const [versionName,rename]=useState('')
  const [recording,record]=useState(false)
  const baseline=current?controlsOf(current,state.sheet):engine.generate.defaults
  const {plan}=options
  const detached=!!state.sheet&&(!usesSource(state.sheet)||!!state.sheet.cut||
    state.sheet.w!==selected?.data.w||state.sheet.h!==selected?.data.h)
  const planned=!same(options.initial,plan)
  const randomize=!!(!dirty&&!planned&&!c?.terrain&&!state.sheet&&c&&!c.workshop)
  const newWorld=(fresh:boolean)=>{
    if(fresh===plan.fresh)return
    if(fresh){
      options.patch({...options.initial,fresh:true,keep:0,selection:false,policy:'keep',target:'base'})
      change({...engine.generate.defaults,seed:randomSeed()})
    }else {options.reset();state.revert()}
    setZone(null)
  }
  const showingImage=mode==='import' ? image : null
  const sourceActive=mode==='ocean'&&!analysis&&adjust==='divisions'&&!!c?.terrain
  const workshopTab=mode==='ocean'&&!analysis&&adjust!=='water'&&adjust!=='divisions'?adjust:null
  const tool=sourceActive?terrainMap:workshopTab?workMap:null
  const blocked=!!(trial||recording||geo.pending||nature.pending||path.dirty||clip.active||editor.saving||editor.drawing||busy||dirty||preview||showingImage||!current||tool?.locked||tool?.busy)
  const locked=!!(recording||geo.pending||nature.pending||path.dirty||clip.active||editor.drawing||editor.saving||busy||tool?.busy)
  const returnImage=()=>importing({kind:'reopen',recipe:c?.imageImport})
  useEffect(()=>{
    if (tool?.placing) {setPan(false);if(compact())setPanel(false)}
  },[tool?.placing])
  useEffect(()=>{
    if (compact()&&tool?.focusCell) setPanel(false)
  },[tool?.focusCell])
  useEffect(()=>{
    if ((!c?.terrain && adjust==='divisions')||(c?.terrain&&adjust==='adjust')) selectAdjust('water')
  },[c,adjust])
  const noExport=blocked||!!(selected?.reasons.length&&(!state.sheet||usesSource(state.sheet)))
  const hasProject=!!state.sheet||editing
  const enterEditor=()=>{
    editor.resetTools()
    setMode('edit');setPan(false);analyse(false);focus(undefined);setZone(null);setFull(false)
    setPanel(!compact());useStudio.setState({layer:'terrain'})
  }
  const restore=async(data:unknown)=>{
    const ok=await state.restoreProject(data)
    if (ok) enterEditor()
    return ok
  }
  const allowBatch=!blocked&&!plan.fresh
  const togglePanel=()=>{setPanel(!panel||full);setFull(false)}
  const open=(key:Modal)=>show(key)
  const close=()=>show(null)
  const history=(step:'undo'|'redo')=>{
    if (!blocked) void state.history(step).then(ok=>{if(ok) {focus(undefined);setZone(null)}})
  }
  const save=(json=false)=>{
    if (!blocked && current && selected) {
      if (hasProject&&(!json||state.sheet)) {void editor.save(json);return}
      try {
        saveSettings(current.snapshot,selected.data.name)
        notify('已下載設定檔，包含選定方案。')
      } catch (err) {notify(err instanceof Error ? err.message : String(err),true)}
    } else notify('請先套用或取消預覽與設定。')
  }
  const load=async(value:File|Snapshot)=>{
    if (locked||trial||preview||tool?.locked) return
    if (dirty&&!confirm('載入會取代尚未套用的設定，確定繼續？')) return
    if (state.revision && !confirm('載入檔案會換下目前的編輯內容。請先儲存工程，確定載入嗎？')) return
    if (await state.load(value)) {
      if (useStudio.getState().sheet) {enterEditor();return}
      const source=useStudio.getState().current?.result.c.terrain
      selectAdjust('water');setMode(source?'ocean':'world');setTab('world');analyse(false);focus(undefined);setZone(null)
      if (compact()) setPanel(false)
    }
  }
  async function apply(settings:Settings) {
    if (busy||trial||!current||locked) return
    const sized=settings.width!==baseline.width||settings.height!==baseline.height
    if(plan.fresh&&state.sheet&&!confirm('建立全新世界會換下目前的手繪圖層，可用復原回到原圖。要先預覽新世界嗎？'))return
    setZone(null);focus(undefined);setMode('world');analyse(false);rename('')
    if(settings.seed!==draft.seed)change(settings)
    const ok=await state.previewWorld(sized?{...plan,target:'base'}:plan,settings)
    if(ok){
      settingsBody.current?.scrollTo(0,0)
      setPanel(!compact())
    }
  }
  async function acceptWorld(){
    if(!trial||recording)return
    if(versionName.trim()){
      record(true)
      try{
        const archive=await packProject(await editor.create())
        await addBackup(archive,editor.title,versionName.trim())
      }catch(e){
        notify('無法建立本機版本，未套用變更。'+(e as Error).message,true)
        return
      }finally{record(false)}
    }
    if(state.applyWorld()){
      editor.resetTools()
      settingsBody.current?.scrollTo(0,0)
      options.reset()
      rename('')
      if(compact())setPanel(false)
    }
  }
  function adjustTool(next:Adjust) {
    if (locked) return
    if (next!==adjust && (preview||tool?.locked)) {
      setPanel(true);notify('請先套用或取消目前的調整。');return
    }
    setPanel(true);setFull(false);analyse(false);focus(undefined)
    if (next!==adjust) useStudio.setState({layer:'terrain'})
    if (next===adjust && next==='water') jump('seaSource')
    selectAdjust(next)
  }
  async function fromImage(settings:Settings) {
    const ok=await state.generate(settings)
    if (ok) {
      setMode('ocean');selectAdjust('water');analyse(false);selectSection('');focus(undefined)
      useStudio.setState({layer:'terrain'})
      if(compact())setPanel(false)
    }
    return ok
  }
  function switchMode(next:Mode) {
    if (locked) return
    if (trial) {setPanel(true);setFull(false);notify('請先套用或返回修改世界預覽。');return}
    if (next!==mode&&tool?.locked) {setPanel(true);notify('請先套用或取消目前的調整。');return}
    if (next!==mode && preview) { notify('請先套用或取消水深預覽。');setPanel(true);return }
    if (next!==mode && dirty) { notify('請先套用或重設世界設定。');setPanel(true);analyse(false);return }
    if (next==='edit'||mode==='edit') setPan(false)
    if(state.sheet&&mode!==next&&next==='ocean') notify('地圖調整顯示生成底圖。回「自由編輯」查看手繪合成結果。')
    setMode(next);analyse(false);setPanel(true);setFull(false);setZone(null);focus(undefined);selectSection('')
    if (next==='edit'&&compact()) setPanel(false)
    if (mode!==next) useStudio.setState({layer:'terrain'})
  }
  function selectTab(to:Tab) {
    if (trial) {setPanel(true);setFull(false);return}
    switchMode('world')
    setTab(to)
    if (to==='environment') useStudio.setState({layer:detached||!selected?.climate?'terrain':'biomes'})
  }
  function toggleAnalysis() {
    if (analysis&&panel) {analyse(false);return}
    if (!blocked&&state.sheet&&mode!=='ocean') {switchMode('edit');area('geo');geo.open('inspect');return}
    if (blocked) {notify('請先完成目前的設定或預覽。');return}
    setPanel(true);analyse(true);setFull(false);setZone(null)
  }
  function jump(id:string) {
    setPanel(true);analyse(false);selectSection(id)
    requestAnimationFrame(()=>{
      const element=document.getElementById(id)
      if (element instanceof HTMLDetailsElement) element.open=true
      element?.scrollIntoView({block:'start'})
    })
  }
  function startZone(z:Zone|null) {
    setZone(z)
    if (z) {
      setPan(false);useStudio.setState({layer:detached||!selected?.climate?'terrain':'biomes'})
      if (compact()) setPanel(false)
    }
  }
  function place(x:number,y:number) {
    if (!selected||!zone) return
    const environment=draft.environment
    const index=y*selected.data.w+x
    if (x>=baseline.width*64||y>=baseline.height*64||!(state.sheet?isSoil(editor.read(y*state.sheet.w+x).ink):[4,5].includes(selected.types[index]))) {
      notify('請點選地圖範圍內的高土或低土。');return
    }
    change({...draft,environment:{...environment,zones:[...environment.zones,{x,y,...zone}]}})
    setZone(null);notify('已放置核心，套用後會重新生成群系。')
  }

  useEffect(()=>{
    const query=matchMedia('(max-width: 850px)')
    const listener=()=>setPanel(!query.matches)
    query.addEventListener('change',listener)
    return ()=>query.removeEventListener('change',listener)
  },[])
  useEffect(()=>{
    if (showingImage?.onPlace) {setPan(false);if(compact()) setPanel(false)}
  },[showingImage?.onPlace])
  useEffect(()=>{
    if (!notice) return
    const timer=setTimeout(()=>useStudio.setState({notice:null}),notice.error?9000:3500)
    return ()=>clearTimeout(timer)
  },[notice])
  useEffect(()=>{
    function outside(e:PointerEvent) {
      if (!(e.target as HTMLElement).closest('[data-menu]')) flip('')
    }
    function drop(e:DragEvent) {
      if (modal||document.querySelector('dialog[open]')||!e.dataTransfer||e.defaultPrevented) return
      if (mode==='import'&&(e.target as HTMLElement).closest('#sourceImage')) return
      const files=[...e.dataTransfer.files]
      if(files.length===1&&/\.wbclip$/i.test(files[0].name)) {
        e.preventDefault()
        if(blocked){notify('請先完成目前的設定或預覽。',true);return}
        if(!editing)enterEditor()
        area('clip')
        void readFragment(files[0]).then(item=>{
          clip.store(item)
          notify('已載入「'+item.name+'」，按貼上預覽放置。')
        }).catch(err=>notify(err.message,true))
        return
      }
      if(files.length===1&&/\.wblab$/i.test(files[0].name)) {
        e.preventDefault();void load(files[0]);return
      }
      if (!files.length||!files.every(f=>f.type.startsWith('image/')||/\.(png|jpe?g|webp)$/i.test(f.name)))return
      e.preventDefault()
      if(blocked&&!showingImage){notify('請先完成目前的設定或預覽。');return}
      importing({kind:'open',files})
    }
    function drag(e:DragEvent) {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    function key(e:KeyboardEvent) {
      if (modal||document.querySelector('dialog[open]')||e.defaultPrevented||e.isComposing||e.altKey) return
      const k=e.key.toLowerCase()
      const typing=(e.target as HTMLElement).closest('input,select,textarea,[contenteditable]')
      const mod=e.metaKey||e.ctrlKey
      if(editing&&!menu&&geo.active) {
        if(!typing&&k==='escape'){e.preventDefault();if(geo.pending)geo.cancel();else area('draw');return}
        if(geo.pending){if(!typing&&mod)e.preventDefault();return}
      } else if(editing&&!menu&&nature.active) {
        if(!typing&&k==='escape'){e.preventDefault();if(nature.pending)nature.cancel();else area('draw');return}
        if(!typing&&k==='enter'&&(e.target as HTMLElement).tagName!=='BUTTON'){
          e.preventDefault();if(nature.preview)nature.apply();else nature.run();return
        }
        if(!typing&&mod&&k==='z'&&nature.canUndo&&!nature.busy){e.preventDefault();nature.undo();return}
        if(!typing&&(k==='['||k===']')){e.preventDefault();nature.resize(Math.max(1,Math.min(257,nature.size+(k==='['?-1:1))));return}
        if(nature.pending&&mod&&!typing&&'sozy'.includes(k)){e.preventDefault();return}
      } else if(editing&&!menu&&editor.section==='path') {
        if(!typing&&k==='escape'&&path.escape()){e.preventDefault();return}
        if(!typing&&mod&&(path.dirty||path.canRedo)&&['z','y'].includes(k)){
          e.preventDefault()
          if(k==='y'||e.shiftKey)path.redo()
          else path.undo()
          return
        }
        if(!typing&&!mod) {
          const step=e.shiftKey?10:1
          const x=k==='arrowleft'?-step:k==='arrowright'?step:0
          const y=k==='arrowdown'?-step:k==='arrowup'?step:0
          if(k==='['||k===']'){path.interaction.resize?.(k==='['?-1:1);e.preventDefault();return}
          if(x||y){path.nudge(x,y);e.preventDefault();return}
          if(k==='delete'||k==='backspace'){path.removePoint();e.preventDefault();return}
          if(k==='enter'&&(e.target as HTMLElement).tagName!=='BUTTON'){path.enter();e.preventDefault();return}
        }
        if(mod&&path.dirty&&(k==='s'||k==='o')){e.preventDefault();return}
      } else if(editing&&!menu) {
        if(k==='escape'&&(clip.active||editor.section!=='draw')) {
          if(clip.active){e.preventDefault();clip.cancel();return}
          if(selection.escape()){e.preventDefault();return}
        }
        if(!typing&&!mod&&(clip.active||editor.section!=='draw')) {
          const step=e.shiftKey?10:1
          const x=k==='arrowleft'?-step:k==='arrowright'?step:0
          const y=k==='arrowdown'?-step:k==='arrowup'?step:0
          if(x||y){
            if(clip.active) clip.shift(x,y)
            else selection.nudge(x,y)
            e.preventDefault()
            return
          }
          if(k==='enter'&&(clip.active||(e.target as HTMLElement).tagName!=='BUTTON')){
            if(clip.active)clip.confirm()
            else selection.enter()
            e.preventDefault()
            return
          }
        }
        if(clip.active&&mod&&!typing&&['x','v','c','s','o','t','j','d','a','y','z'].includes(k)){
          e.preventDefault()
          return
        }
      }
      if (k==='escape') {
        if (menu) flip('')
        else if(trial&&!recording) state.cancelWorld()
        else if(zone) setZone(null)
        else if(tool?.onCancel?.()) return
        else if(full) setFull(false)
        else if(compact()) setPanel(false)
        return
      }
      if (locked) return
      if (mod && (k==='s'||k==='o')) {
        e.preventDefault()
        if(k==='s')save()
        else if(!trial&&!preview&&!tool?.locked)file.current?.click()
        return
      }
      if (typing) return
      if(mod) {
        if(editing) {
          const actions:Record<string,()=>void>={a:selection.selectAll,d:selection.clear,c:clip.copy,x:clip.cut,
            v:clip.paste,j:clip.duplicate,t:clip.move}
          if(e.shiftKey&&k==='i') {e.preventDefault();selection.invert();return}
          if(Object.hasOwn(actions,k)) {e.preventDefault();actions[k]();return}
        }
        if(k==='z'||k==='y') {e.preventDefault();history(k==='y'||e.shiftKey?'redo':'undo')}
        return
      }
      if(editing) {
        if(e.shiftKey&&/^Digit[1-9]$/.test(e.code)){
          e.preventDefault()
          editor.library.usePreset(editor.library.book.slots[+e.code.slice(-1)-1])
          return
        }
        if(Object.hasOwn(selectionKeys,k)) {
          area('select');selection.setTool(selectionKeys[k as keyof typeof selectionKeys])
          if(compact())setPanel(false)
          return
        }
        if(k==='b'||k==='v') editor.pick('paint')
        if(k==='e') editor.pick('erase')
        if(k==='i') editor.pick('sample')
        if(k==='['||k===']'){
          const select=editor.section!=='draw'
          const size=Math.max(1,Math.min(select?129:257,(select?selection.size:state.brush.size)+(k==='['?-1:1)))
          if(select)selection.setSize(size)
          else editor.setBrush({size})
          e.preventDefault()
        }
      }
      if (k==='f') setFull(!full)
      if (k==='h'||k==='v') setPan(k==='h')
      if (/^[1234]$/.test(k)) switchMode(modes[+k-1][0])
    }
    window.addEventListener('dragover',drag)
    window.addEventListener('drop',drop)
    window.addEventListener('keydown',key)
    window.addEventListener('pointerdown',outside)
    return ()=>{
      window.removeEventListener('dragover',drag);window.removeEventListener('drop',drop)
      window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',outside)
    }
  })

  const undo=()=>history('undo'),redo=()=>history('redo')
  const noUndo=blocked||!state.past.length, noRedo=blocked||!state.future.length
  const fileMenu:MenuItem[]=[
    ['載入設定檔',FolderOpen,()=>file.current?.click(),'Ctrl O',!!(locked||trial||preview||tool?.locked)],
    ['儲存設定檔',Save,()=>save(true),hasProject?'':'Ctrl S',blocked,'saveJson'],['匯出世界',Download,()=>open('export'),'',noExport],
    ['新建空白世界',FilePlus2,()=>open('blank'),'',blocked,'blankWorld'],
    ['開啟工程檔',FolderOpen,()=>file.current?.click(),'',!!(locked||trial||preview||tool?.locked),'openProject'],
    ['儲存工程檔',Save,()=>editor.save(),hasProject?'Ctrl S':'',blocked,'saveProject'],
    ['批量生成與比較',GalleryHorizontalEnd,()=>open('batch'),'',!allowBatch,'fileBatch'],
    ['工程備份',Archive,()=>open('backups'),'',blocked,'projectBackups'],
    ['讀取遊戲存檔',FileSearch,()=>openSave({kind:'open'}),'',locked||!selected,'save-open'],
    ['與遊戲重存檔比對',Files,()=>openSave({kind:'compare'}),'',locked||!selected,'save-compare'],
    ['目前地圖統計',ChartPie,()=>openSave({kind:'stats'}),'',locked||!selected,'save-stats'],
    ['範例與測試地圖',SwatchBook,()=>openSave({kind:'example'}),'',locked||!selected,'save-example'],
  ]
  const editMenu:MenuItem[]=[
    ['復原',Undo2,undo,'Ctrl Z',noUndo],['重做',Redo2,redo,'Ctrl Y',noRedo],
    ...(editing?([
      ['地理連動與診斷',ChartNoAxesCombined,()=>area('geo'),'',locked],
      ['自然化',Sparkles,()=>area('nature'),'',locked],
      ['選取範圍',SquareDashed,()=>area('select'),'M',locked],
      ['管理保護區',ShieldCheck,()=>area('protect'),'',locked],
      ['複製',Clipboard,clip.copy,'Ctrl C',blocked||!editor.sheet?.selection],
      ['剪下',Eraser,clip.cut,'Ctrl X',blocked||!editor.sheet?.selection],
      ['貼上',Clipboard,clip.paste,'Ctrl V',blocked||!clip.hasClip],
      ['移動與變形',Scaling,clip.move,'Ctrl T',blocked||!editor.sheet?.selection],
      ['裁切世界',Crop,()=>open('crop'),'',blocked],
    ] as MenuItem[]):[]),
    ['還原生成預設值',RotateCcw,()=>{switchMode('world');change(engine.generate.defaults)},'',!!(locked||trial||preview||tool?.locked),'resetConfig'],
    ['捨棄未套用設定',RotateCcw,()=>{options.reset();state.revert();setZone(null)},'',!!trial||(!dirty&&!planned)],
    ['清除操作歷史',History,()=>{
      if(confirm('將保留目前地圖與圖層，清除全部復原及重做紀錄。此動作無法復原，確定繼續？'))
        useStudio.setState({past:[],future:[],lastAction:'保留目前世界',revision:state.revision+1})
    },'',blocked||(!state.past.length&&!state.future.length),'clearHistory'],
  ]
  const viewMenu:MenuItem[]=[
    ['適合視窗',Scan,()=>document.getElementById('fit')?.click(),'0'],
    ['切換格線',Settings2,()=>document.getElementById('grid')?.click(),'G'],
    ['收合／展開設定',PanelRight,togglePanel],['專注模式',Maximize,()=>setFull(!full),'F'],
  ]
  const helpMenu:MenuItem[]=[
    ['操作說明與快速鍵',CircleHelp,()=>open('help')],
    ['AI 圖片提示詞',MessageSquareText,()=>importing({kind:'prompts'}),'',!current||locked,'helpPrompts'],
  ]
  const fly=(id:string,label:ReactNode,items:MenuItem[],children?:ReactNode)=>
    <Flyout id={id} label={label} menu={items} open={menu===id} flip={flip}>{children}</Flyout>
  const active=panel&&!analysis
  const showPanel=panel&&!full
  return <div className={css.app} data-full={full}
    style={side?{'--side':side+'px'} as CSSProperties:undefined}>
    <input type="file" hidden id="configFile" accept=".json,.wblab,application/json,application/gzip" ref={file}
      onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f) void load(f)}}/>
    <header className={css.header}>
      <div className={css.brand}><img src={icon} alt=""/><strong>WorldBox <span>地圖工坊</span></strong>
        <button onClick={()=>open('help')} title={'Studio v'+__STUDIO_VERSION__}>5G</button></div>
      <nav className={css.menus} aria-label="主選單">
        {fly('fileMenu','檔案',fileMenu)}{fly('editMenu','編輯',editMenu)}{fly('viewMenu','檢視',viewMenu)}{fly('helpMenu','說明',helpMenu)}
      </nav>
      <nav className={css.compactMenu}>
        {fly('menu',<Menu aria-label="主選單"/>,[...fileMenu,...editMenu,...viewMenu,...helpMenu])}
      </nav>
      <div className={css.project}>
        {fly('project',<><FileBox/><span>{(state.sheet?.name!==selected?.data.name&&state.sheet?.name)||c?.seed||'世界設定'}{dirty?' *':''}</span><ChevronDown/></>,
          [...fileMenu.slice(0,2),...fileMenu.slice(4,7),['以新種子預覽',Dices,()=>apply({...draft,seed:randomSeed()}),'',blocked]],
          c&&selected&&<div className={css.projectInfo}>{editor.title}<br/>{editor.target?.w} × {editor.target?.h} 格 · 地形 v{c.version}<br/>
            {c.rebuild?'重建世界':c.terrain?'匯入圖片':engine.generate.names[selected.id]}</div>)}
      </div>
      <div className={css.actions}>
        <Tool title="操作說明與快速鍵" onClick={()=>open('help')} Icon={CircleHelp}/><i/>
        <button id="saveConfig" className="secondary" title={(hasProject?'儲存工程檔':'儲存設定檔')+' (Ctrl+S)'} disabled={blocked} onClick={()=>save()}>
          <Save/><span>{hasProject?'儲存工程':'儲存'}</span></button>
        <button className="primary" id="generatorExport" title={selected?.reasons.join('、')||'匯出 WorldBox 世界'}
          disabled={noExport} onClick={()=>open('export')}><Download/><span>匯出世界</span></button>
      </div>
    </header>

    <nav className={css.tabs} aria-label="工作區">
      {modes.map(([key,label,Symbol],i)=><button key={key} id={'mode-'+key} aria-current={key===mode?'page':undefined}
        disabled={locked||!!trial} title={label+' ('+(i+1)+')'} onClick={()=>switchMode(key)}><Symbol/>{label}</button>)}
      <div className={css.actions}>
        <Tool title="復原 (Ctrl+Z)" id="undo" onClick={undo} disabled={noUndo} Icon={Undo2}/>
        <Tool title="重做 (Ctrl+Y)" id="redo" onClick={redo} disabled={noRedo} Icon={Redo2}/><i/>
        {!editing&&<Tool id="analysis" title="分析評分" label="分析評分" Icon={ChartNoAxesCombined} active={analysis&&panel}
          disabled={blocked} onClick={toggleAnalysis}/>}{!editing&&<i/>}
        <Tool title="收合／展開設定" id="togglePanel" Icon={PanelRight} onClick={togglePanel}/>
        <Tool title="專注模式 (F)" id="full" Icon={full?Minimize:Maximize} onClick={()=>setFull(!full)}/>
      </div>
    </nav>

    <main id="stage" className={css.content}>
      <div className={css.rail} data-mode={mode} onClick={ev=>{
        if(editing&&compact()&&(ev.target as Element).closest('[id^="paint-"]')) setPanel(false)
      }} aria-label="地圖工具">
        {editing?<><Tool id="area-select" title="選取工具 (M)" label="選取" Icon={SquareDashed}
          active={!pan&&editor.section==='select'} disabled={locked} onClick={()=>area('select')}/>
          <Tool id="area-protect" title="區域保護" label="保護" Icon={ShieldCheck}
            active={!pan&&editor.section==='protect'} disabled={locked} onClick={()=>area('protect')}/>
          <Tool id="area-clip" title="剪貼簿、移動與變形" label="剪貼" Icon={Clipboard}
            disabled={path.dirty||nature.pending||geo.pending} active={!pan&&editor.section==='clip'} onClick={()=>area('clip')}/>
          <Tool id="area-crop" title="依選區裁切世界" label="裁切" Icon={Crop} disabled={blocked}
            onClick={()=>open('crop')}/>
          <hr/>
          <Tool id="geo-open" title="地理連動與診斷" label="地理" Icon={ChartNoAxesCombined}
            disabled={locked&&!geo.pending} active={geo.active} onClick={()=>area('geo')}/>
          <Tool id="editorBatch" title="批量生成與候選比較" label="批量" Icon={GalleryHorizontalEnd} onClick={()=>open('batch')} disabled={!allowBatch}/>
          <Tool id="nature-open" title="自然化" label="自然化" Icon={Sparkles}
            disabled={locked&&!nature.pending} active={!pan&&nature.active} onClick={()=>area('nature')}/>
          <Tool id="paint-land"  title="切換至陸地筆刷" label="陸地" Icon={LandPlot}
          disabled={locked} active={!pan&&editor.section==='draw'&&state.brush.tool==='paint'&&state.brush.precision.mode==='tile'&&!isSea(state.brush.ink)} onClick={()=>editor.pick('paint',land)}/>
          <Tool id="paint-sea" title="海洋筆刷" label="海洋" Icon={Waves}
            disabled={locked} active={!pan&&editor.section==='draw'&&state.brush.tool==='paint'&&state.brush.precision.mode==='tile'&&isSea(state.brush.ink)} onClick={()=>editor.pick('paint',sea)}/>
          <Tool id="path-mountain" title="山脈路徑" label="山脈" Icon={MountainSnow}
            disabled={locked} active={!pan&&editor.section==='path'&&path.path.kind==='mountain'} onClick={()=>{if(path.begin('mountain'))area('path')}}/>
          <Tool id="path-river" title="河流路徑" label="河流" Icon={Spline}
            disabled={locked} active={!pan&&editor.section==='path'&&path.path.kind==='river'} onClick={()=>{if(path.begin('river'))area('path')}}/>
          <Tool id="paint-erase" title="橡皮擦 (E)" label="擦除" Icon={Eraser}
            disabled={locked} active={!pan&&editor.section==='draw'&&state.brush.tool==='erase'} onClick={()=>editor.pick('erase')}/>
          <Tool id="paint-release" title="交回生成，清除範圍內可編輯層的覆寫" label="交回" Icon={RotateCcw}
            disabled={locked} active={!pan&&editor.section==='draw'&&state.brush.tool==='release'} onClick={()=>editor.pick('release')}/>
          <Tool id="paint-sample" title="吸管 (I)" label="取樣" Icon={Pipette}
            disabled={locked} active={!pan&&editor.section==='draw'&&state.brush.tool==='sample'} onClick={()=>editor.pick('sample')}/>
          <hr/>
          <Tool title="平移 (H)" active={pan} Icon={Hand} onClick={()=>setPan(!pan)}/>
          <Tool title="筆刷與圖層面板" Icon={Layers} disabled={locked} onClick={()=>area('draw')}/>
          <Tool title="擴充世界" Icon={Scaling} onClick={()=>open('expand')} disabled={blocked}/>
        </>:<><Tool title="地格查詢 (V)" active={!pan} Icon={MousePointer2} onClick={()=>setPan(false)}/>
        <Tool title="平移 (H)" active={pan} Icon={Hand} onClick={()=>{setPan(true);setZone(null)}}/>
        <hr/></>}
        {mode==='world'&&<>
          {(Object.keys(tools) as Tab[]).map(id=><Tool key={id} id={'tool-'+id} Icon={tools[id][2]} title={tools[id][1]}
            label={tools[id][0]} active={active&&tab===id} onClick={()=>selectTab(id)}/>)}
          <Tool title="批量生成" label="批量" Icon={GalleryHorizontalEnd} onClick={()=>open('batch')} disabled={!allowBatch}/>
        </>}
        {mode==='import'&&<>
          <Tool title="來源圖片" label="圖片" Icon={Picture} active={active&&(!section||section==='sourceImage')} onClick={()=>jump('sourceImage')}/>
          {!!image&&<>
            <Tool title="取景" label="取景" Icon={Scan} active={active&&section==='imageFraming'} onClick={()=>jump('imageFraming')}/>
            <Tool title="海陸辨識" label="辨識" Icon={ScanSearch} active={active&&section==='imageRecognition'} onClick={()=>jump('imageRecognition')}/>
            <Tool title="地形生成" label="生成" Icon={Sparkles} active={active&&section==='imageGeneration'} onClick={()=>jump('imageGeneration')}/>
          </>}
        </>}
        {mode==='ocean'&&adjustments.map(([id,label,title,Symbol])=>{
          if ((id==='divisions'&&!c?.terrain)||(id==='adjust'&&c?.terrain)) return null
          return <Tool key={id} id={'tool-'+id} title={title} label={label} Icon={Symbol}
            active={active&&adjust===id} disabled={locked} onClick={()=>adjustTool(id)}/>
        })}
        <div className={css.spacer}/>
        {!editing&&<Tool title="設定面板" Icon={Settings2} onClick={togglePanel}/>}
      </div>
      {current&&<MapArea editor={editor} detached={detached&&mode==='world'} showFinal={!analysis&&mode!=='ocean'} world={current} image={showingImage} tools={tool} pan={pan} focusCell={tool?.focusCell??focusCell}
        zones={mode==='world'&&tab==='environment'&&draft.environment?.mode!=='natural'?draft.environment?.zones??emptyZones:emptyZones}
        onPlace={zone&&(layer==='biomes'||layer==='terrain')?place:undefined}/>}
      {showPanel&&<button aria-label="收合面板" className={css.scrim} onClick={()=>setPanel(false)}/>}
      <aside className={css.side} hidden={!showPanel} inert={locked&&!clip.active&&!path.dirty&&!nature.pending&&!geo.pending}>
        <div className={css.resize} title="拖曳調整面板寬度，雙擊重設" onDoubleClick={()=>setSide(undefined)}
          onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) setSide(Math.min(525,Math.max(292,innerWidth-e.clientX)))}}/>
        <button aria-label="關閉設定" className={css.dismiss} onClick={()=>setPanel(false)}><X/></button>
        {editing&&editor.sheet&&<EditorPanel editor={editor} action={key=>key==='open'?file.current?.click():open(key)}/>}
        {analysis&&current&&<Analysis world={current} onCompare={()=>openSave({kind:'compare'})} onWeights={()=>selectTab('style')} onClose={()=>analyse(false)} onLocate={(point,layer)=>{
          focus(point);useStudio.setState({layer});if(compact())setPanel(false)
        }}/>}
        {mode==='world'&&!analysis&&trial&&<>
          <div className={css.title}><Earth/>世界預覽</div>
          <div className={css.scroll} ref={settingsBody}>
            <PreviewInfo trial={trial} view={layer} show={layer=>useStudio.setState({layer})} version={versionName} rename={rename}/>
          </div>
          <div className={css.controls}>
            <button id="cancelWorld" className="secondary" onClick={()=>{state.cancelWorld();options.reset();state.revert()}}>取消</button>
            <button id="reviseWorld" className="secondary" onClick={state.cancelWorld}>返回修改</button>
            <button id="applyWorld" className="primary" disabled={recording} onClick={acceptWorld}><Check/>{recording?'儲存中':'套用'}</button>
          </div>
        </>}
        {mode==='world'&&!analysis&&!trial&&<>
          <div className={css.title}><Icon/>{tools[tab][1]}
            <button id="reset" title="回到已套用的設定" onClick={()=>{options.reset();state.revert();setZone(null)}}><RotateCcw/>重設</button></div>
          <div className={css.scroll} ref={settingsBody}>
            {current&&<WorldOptions {...options} world={current} sheet={state.sheet} baseline={baseline}
              draft={draft} onFresh={newWorld} geology={tab==='geology'}/>}
            <SettingsPanel result={selected??undefined} tab={tab} value={draft} onChange={change} zone={zone}
              onZone={!plan.fresh?startZone:undefined}
              onRain={!plan.fresh&&!detached&&selected?.climate?()=>{setZone(null);useStudio.setState({layer:'rain'});if(compact())setPanel(false)}:undefined}
              onWeights={!dirty&&!planned&&!detached&&!c?.terrain&&selected?.analysis?state.weights:undefined}/>
          </div>
          <div className={css.controls}>
            <button id="openBatch" className="secondary" disabled={!allowBatch} title={allowBatch?'用已套用的設定批量生成':'請先完成設定、預覽或切回調整目前世界'} onClick={()=>open('batch')}>
              <GalleryHorizontalEnd/>批量</button>
            <button id="generate" className="primary" disabled={locked||!current||!draft.seed.trim()||!validSize(draft.width,draft.height)}
              onClick={()=>apply(randomize?{...draft,seed:randomSeed()}:draft)}>
              <Sparkles/>{randomize?'換種子預覽':'預覽變化'}</button>
          </div>
        </>}
        <div className={css.importer} hidden={mode!=='import'||analysis}>
          <div className={css.sourceActions}>
            <button className="secondary" id="advancedImport" onClick={()=>importing({kind:'open'})}><ImageUp/>進階匯入</button>
            <button className="secondary" id="openPrompts" onClick={()=>importing({kind:'prompts'})}><MessageSquareText/>提示詞</button>
            <span>輪廓、灰階高度、彩色圖例與分層校準</span>
          </div>
          <ImportPanel initial={draft} onPreview={setImage} onGenerate={fromImage}/>
        </div>
        {!!c?.imageImport&&!analysis&&mode!=='world'&&!editing&&<button id="returnImport" className={css.reopen}
          disabled={!!(preview||tool?.locked)} onClick={returnImage}><ImageUp/>返回原圖與辨識設定</button>}
        {current&&<WorkshopPanel world={current} tab={workshopTab} onMap={workTools}
          onAccept={state.accept} notify={notify} onTab={selectAdjust}/>}
        {current&&!!c?.terrain&&<TerrainPanel world={current} active={sourceActive} onMap={terrainTools}
          onAccept={state.accept} notify={notify}/>}
        {mode==='ocean'&&!analysis&&adjust==='water'&&c&&<OceanPanel settings={current!.snapshot.settings} current={selected??undefined} trial={preview ? selectedOf(preview) : undefined} previewing={!!preview}
          onPreview={state.trySea} onCancel={state.cancelSea} onApply={state.applySea}/>}
      </aside>
    </main>
    {editing&&<BrushLibrary editor={editor}/>}
    {current&&<AdvancedImport initial={draft} request={importRequest} onGenerate={fromImage} notify={notify}/>}
    {editor.target&&<SaveWorkspace target={editor.target} request={saveRequest} notify={notify}/>}
    {tool?.busy&&<div id="toolBusy" role="status" className={css.toast}><LoaderCircle className={css.spin}/>{tool.busy}</div>}
    {busy&&<div id="busy"  role="status" className={css.toast}><LoaderCircle className={css.spin}/>{busy.title}…
      {current&&<button onClick={()=>busy.controller.abort()}><Ban/>停止</button>}</div>}
    {notice&&(!locked||clip.active||path.dirty||nature.pending||geo.pending)&&<div role={notice.error?'alert':'status'} className={css.toast}>
      {notice.error?<Info/>:<Check/>}{notice.text}<button onClick={()=>useStudio.setState({notice:null})} aria-label="關閉訊息"><X/></button></div>}
    <Backup visible={modal==='backups'} name={editor.title} revision={state.revision}
      create={editor.create} enabled={!blocked&&(!!state.revision||editing||modal==='backups')} restore={restore} onClose={close} notify={notify}/>
    {(modal==='blank'||modal==='expand')&&editor.sheet&&<CanvasDialog kind={modal} sheet={editor.sheet}
      onExtend={edges=>{enterEditor();area('geo');geo.open('expand',edges)}}
      close={changed=>{close();if(changed){enterEditor();useStudio.setState({resetKey:state.resetKey+1})}}}/>}
    {modal==='crop'&&editor.sheet&&editor.target&&<CropDialog sheet={editor.sheet} image={editor.target}
      ignore={editor.ignore} close={changed=>{close();if(changed){enterEditor();useStudio.setState({resetKey:state.resetKey+1})}}}/>}
    {modal==='help'&&<HelpDialog close={close} prompts={current?()=>{close();importing({kind:'prompts'})}:undefined}/>}
    {modal==='export'&&editor.target&&<ExportDialog edited={!!state.sheet} target={editor.target} close={close}/>}
    {modal==='batch'&&c&&<Suspense fallback={<div role="status">正在載入候選工具…</div>}>
      <BatchDialog plan={plan} save={signal=>editor.save(false,signal)} close={()=>{
        close()
        if(current!==useStudio.getState().current){
          if(useStudio.getState().sheet)enterEditor()
          else {setMode('world');analyse(false);setZone(null);focus(undefined);selectSection('')}
        }
      }}/>
    </Suspense>}
  </div>
}
