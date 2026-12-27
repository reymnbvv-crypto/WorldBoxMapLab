import { useState } from 'react'
import { Brush, CircleDashed, Lasso, Pentagon, SquareDashed, WandSparkles, Move, Layers, Minus, Plus, Square,
  Compass, LocateFixed, Pencil, Trash2, Save, RefreshCcw, Scan, Bookmark, SlidersHorizontal, SquareDashedMousePointer, Combine } from 'lucide-react'
import { engine } from '../engine'
import { count } from './model'
import type { Interval, Wand } from './selection'
import type { Selection } from './useSelection'
import { SmartControls, SmartPreview } from './smartControls'
import { titles } from './smartTypes'
import css from './Selection.module.css'

const tools=[
  ['rect','矩形',SquareDashed],['ellipse','橢圓',CircleDashed],['lasso','套索',Lasso],
  ['polygon','多邊形',Pentagon],['brush','筆刷',Brush],['wand','魔術棒',WandSparkles],
] as const
const modes=[
  ['replace','新建',Square,'左鍵'],['add','增加',Plus,'Shift'],['subtract','減少',Minus,'Alt'],
  ['intersect','交集',Combine,'Shift + Alt'],
] as const
const wandTypes=[
  ['surface','相連的陸地或水域'],['land','相連陸地'],['water','相連水域'],['ink','相同地格'],
  ['biome','相同群系'],['height','指定高度範圍'],['depth','指定水深範圍'],
] as const
const shapes=[['circle','圓形'],['square','方形'],['diamond','菱形']] as const
const actions=[
  ['grow','擴張','向外擴大'],['shrink','收縮','向內縮小'],['smooth','平滑','清除細碎鋸齒'],
  ['edge','取邊界','向內外各選取指定格數'],['holes','填孔','填補選區內的孔洞'],['feather','羽化','沿內側邊緣漸減強度'],
] as const
function NumberField({id,value,apply,label,max=129,min=1}:{id:string,value:number,apply:(n:number)=>void,label:string,max?:number,min?:number}) {
  const [blank,setBlank]=useState(false)
  return <input type="number" id={id} aria-label={label} value={blank?'':value} min={min} max={max} onChange={ev=>{
    const n=ev.currentTarget.valueAsNumber
    setBlank(!Number.isFinite(n))
    if (Number.isFinite(n)) apply(Math.max(min,Math.min(max,Math.round(n))))
  }} onBlur={()=>setBlank(false)} onKeyDown={ev=>{if(ev.key==='Enter') ev.currentTarget.blur()}}/>
}
function WandControls({q}:{q:Selection}) {
  const elevation=q.wand==='height'
  const interval=elevation?q.height:q.depth
  function set(index:number,value:number) {
    const next:Interval=[...interval]
    next[index]=value
    if (index===0&&value>interval[1]) next[1]=value
    if (index===1&&value<interval[0]) next[0]=value
    if (elevation) q.setHeight(next)
    else q.setDepth(next)
  }
  return <>
    <label className={css.line}><span>相連條件</span>
      <select id="wandKind" value={q.wand} onChange={e=>q.setWand(e.target.value as Wand)}>
        {wandTypes.map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select>
    </label>
    {(elevation||q.wand==='depth')&&<div className={css.line}>
      <span>{elevation?'高度':'水深'}</span>
      {[0,1].map(i=>{
        const label=(elevation?'高度':'水深')+(i?'上限':'下限')
        return <div key={i} className={css.bounds}>
          {elevation?<NumberField id={'wandHeight'+i} min={0} max={engine.elevation.top} value={interval[i]}
            label={label} apply={v=>set(i,v)}/>:
            <select id={'wandDepth'+i} aria-label={label} value={interval[i]} onChange={e=>set(i,+e.target.value)}>
              {['淺水','近海','深海'].map((name,j)=><option value={j+1} key={name}>{name}</option>)}
            </select>}
          {!i&&'　至'}
        </div>
      })}
    </div>}
    <p>{elevation?'高度採生成高程 0～'+engine.elevation.top+'。跳過無高程資料的手繪格。':
      '點一格作為起點，只沿上、下、左、右尋找。'}</p>
  </>
}

function Saved({q}:{q:Selection}) {
  const [name,setName]=useState('')
  const [dynamic,setDynamic]=useState(false)
  const [edit,setEdit]=useState<Selection['named'][number]>()
  const index=edit?q.named.indexOf(edit):-1
  function clear() {setName('');setEdit(undefined);setDynamic(false)}
  return <section>
    <h3><Bookmark size={16}/>命名選區<small>{q.named.length} 個</small></h3>
    {index<0&&q.smart.anchor&&<label className={css.dynamic}>
      <input id="saveDynamic" type="checkbox" checked={dynamic} onChange={e=>setDynamic(e.target.checked)}/>
      動態選區 · {titles[q.smart.anchor.kind]}
    </label>}
    <form className={css.save} onSubmit={e=>{e.preventDefault();if(q.save(name,index,false,dynamic)) clear()}}>
      <input id="selectionName" aria-label="選區名稱" placeholder="輸入選區名稱" maxLength={48} value={name}
        onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();clear()}}}/>
      <button id="saveSelection" type="submit" disabled={!name.trim()||(!q.total&&index<0)}><Save size={14}/>{index<0?'儲存':'改名'}</button>
      {index>=0&&<button type="button" onClick={clear}>取消</button>}
    </form>
    {q.named.length>0&&<div id="namedSelections" className={css.list}>
      {q.named.map(({name:label,mask,anchor},i)=><div key={label} className={css.item}>
        <button data-load="" title={'載入「'+label+'」'} className={css.load} onClick={()=>q.load(i)}>
          {anchor?<LocateFixed size={15} aria-label="動態選區"/>:<Scan size={15}/>}<span>{label}</span><small>{count(mask).toLocaleString()} 格</small></button>
        <button data-rename="" title="重新命名" aria-label={'重新命名 '+label} onClick={()=>{
          setEdit(q.named[i]);setName(label);document.getElementById('selectionName')?.focus()
        }}><Pencil size={14}/></button>
        {anchor?<button data-refresh="" title={'重新辨識'+titles[anchor.kind]+'，比較增減'}
          disabled={q.smart.busy} aria-label={'重新辨識 '+label} onClick={()=>q.smart.refresh(i)}><RefreshCcw size={14}/></button>:
        <button data-update="" title="以目前選區更新" aria-label={'更新範圍 '+label} disabled={!q.total}
          onClick={()=>{if(q.save(label,i,true))clear()}}><RefreshCcw size={14}/></button>}
        <button data-remove="" title="刪除選區" aria-label={'刪除選區 '+label} onClick={()=>{q.remove(i);clear()}}><Trash2 size={14}/></button>
      </div>)}
    </div>}
    <SmartPreview q={q}/>
    <p>點名稱依上方組合方式載入。{q.smart.anchor||q.named.some(n=>n.anchor)?
      '動態選區保留上次範圍，按重新辨識可比較增減。':q.tool==='smart'?'用新建方式辨識單一地理單元，即可另存為動態選區。':'選區隨工程保存。'}</p>
  </section>
}

export function SelectionPanel({selection:q}:{selection:Selection}) {
  const b=q.box
  return <div className={css.panel} id="selectionPanel">
    <section>
      <div className={css.head}><SquareDashedMousePointer size={16}/><strong>範圍選取</strong>
        <small>{b&&(b.x1-b.x0+1)+' × '+(b.y1-b.y0+1)+'　'}<b id="selectionCount">{q.total.toLocaleString()}</b> 格</small>
      </div>
      <div className={css.tools} role="group" aria-label="選取工具">
        {tools.map(([key,title,Icon])=><button id={'select-'+key} key={key} aria-pressed={q.tool===key}
          onClick={()=>q.setTool(key)}><Icon size={15}/>{title}</button>)}
        <button id="select-smart" className={css.smart} aria-pressed={q.tool==='smart'} onClick={()=>q.setTool('smart')}>
          <Compass size={15}/>智慧選取</button>
      </div>
      <div className={css.modes} role="group" aria-label="選區組合方式">
        {modes.map(([key,title,Icon,hint])=><button key={key} id={'combine-'+key} title={title+' ('+hint+')'}
          disabled={!!q.vertices} aria-pressed={q.mode===key} onClick={()=>q.setMode(key)}><Icon size={13}/>{title}</button>)}
      </div>
      {q.tool==='smart'?<SmartControls q={q}/>:q.tool==='wand'?<WandControls q={q}/>:q.tool==='polygon'?<>
        <div className={css.inline}><span>已放置 {q.vertices} 個頂點</span>
          <button id="finishPolygon" disabled={q.vertices<3} onClick={q.enter}>完成</button>
          <button disabled={!q.vertices} onClick={q.escape}>取消</button>
        </div><p>逐點繪製，雙擊、點回起點或按 Enter 完成。</p>
      </>:q.tool==='brush'?<>
        <div className={css.line}>
          <span>直徑</span><input aria-label="選取筆刷直徑" type="range" min="1" max="129" value={q.size} onChange={e=>q.setSize(+e.target.value)}/>
          <NumberField id="selectionSize" value={q.size} label="選取筆刷大小" apply={q.setSize}/>格
        </div>
        <div className={css.tools}>{shapes.map(([key,title])=><button key={key} id={'select-shape-'+key}
          aria-pressed={q.shape===key} onClick={()=>q.setShape(key)}>{title}</button>)}</div>
      </>:<p>{q.tool==='move'?'拖曳或按方向鍵平移範圍，地形留在原位。':'Shift 增加、Alt 減少、Shift + Alt 取得交集。'}</p>}
      <div className={css.actions}>
        <div className={css.modes}>
          <button id="selectAll" onClick={q.selectAll} title="全選 (Ctrl+A)">全選</button>
          <button id="selectInvert" onClick={q.invert} title="反選 (Ctrl+Shift+I)">反選</button>
          <button id="selectNone" disabled={!q.total} onClick={q.clear} title="取消選取 (Ctrl+D)">取消</button>
          <button id="select-move" aria-pressed={q.tool==='move'} onClick={()=>q.setTool('move')} disabled={!q.total}>
            <Move size={14}/>移動</button>
        </div>
      </div>
    </section>
    <section>
      <div className={css.head}><SlidersHorizontal size={16}/><strong>調整選區</strong>
        <button id="selectionFromLayer" title="選取目前圖層或群組中已繪製的格子" onClick={q.layer}><Layers size={15}/>從圖層取得</button>
      </div>
      <div className={css.line}>
        <span>半徑</span><input aria-label="調整範圍" type="range" min="1" max="128" value={q.radius} onChange={e=>q.setRadius(+e.target.value)}/>
        <NumberField id="selectionRadius" label="調整半徑" max={128} value={q.radius} apply={q.setRadius}/>格
      </div>
      <div className={css.tools}>{actions.map(([key,title,desc])=><button key={key} id={'adjust-'+key} title={desc}
        disabled={!q.total} onClick={()=>q.adjust(key)}>{title}</button>)}</div>
      {q.feathered&&<p>選區已保存羽化強度。目前精確繪製仍採硬邊。</p>}
    </section>
    <Saved q={q}/>
  </div>
}
