import { GeoPanel } from '../geo/GeoPanel'
import { NaturePanel } from './nature/NaturePanel'
import { useState } from 'react'
import { Brush as BrushIcon, SwatchBook, Circle, Diamond, Square, ChevronDown, PenTool, FilePlus2, Scaling,
  Archive, FolderOpen, Lock, Sparkles, Undo2, Redo2 } from 'lucide-react'
import { useStudio } from '../store'
import { activeLayer, count, inkInfo, land } from './model'
import { SelectionPanel } from './SelectionPanel'
import { ProtectionPanel } from './ProtectionPanel'
import { ClipPanel } from './ClipPanel'
import { PathPanel } from './PathPanel'
import { precisionModes } from './brushTypes'
import { PrecisionPanel } from './PrecisionPanel'
import { Layers } from './Layers'
import type { Editor } from './useEditor'
import css from './Editor.module.css'

function SizeField({size,apply}:{size:number,apply:(v:number)=>void}) {
  const [empty,clear]=useState(false)
  return <input id="brushSize" aria-label="筆刷大小" type="number" min="1" max="257" value={empty?'':size}
    onBlur={()=>clear(false)} onKeyDown={ev=>{if(ev.key==='Enter')ev.currentTarget.blur()}}
    onChange={ev=>{
      const n=ev.target.valueAsNumber
      clear(!Number.isFinite(n))
      if(Number.isFinite(n)) apply(Math.max(1,Math.min(257,Math.round(n))))
    }}/>
}
type ProjectActions='blank'|'expand'|'open'|'backups'
export function EditorPanel({editor:e,action}:{editor:Editor,action:(v:ProjectActions)=>void}) {
  const {edit,brush:b,notify,lastAction,past,future,history,layer}=useStudio()
  const s=e.sheet!
  const [expanded,expand]=useState(true)
  const pending=!!(e.clip.active||e.path.dirty||e.nature.pending||e.geo.pending)
  const l=activeLayer(s)
  const shortcut=e.section==='path'?e.path.dirty?'套用路徑並自然化':l.path?'自然化這條路徑':'':
    e.section==='select'&&s.selection?'自然化選區':
    e.section==='draw'&&!l.recipe&&(Object.keys(l.tiles).length||l.kind==='group')?'自然化目前圖層':''
  const size=(size:number)=>e.setBrush({size})
  const tool={paint:'筆刷',erase:'橡皮擦',release:'交回生成',sample:'吸管'}[b.tool]
  const colors=b.ink<=9?[1,2,3,4,5,6,7,8,9]:[1,2,3,4,5,6,7,8,9,b.ink]
  return <div className={css.editor}>
    <header className={css.title}><BrushIcon/>自由編輯
      <button id="newBlank" disabled={pending} onClick={()=>action('blank')}><FilePlus2/>空白世界</button>
    </header>
    <nav className={css.sections} aria-label="編輯面板">
      {([['draw','筆刷'],['path','路徑'],['nature','自然化'],['geo','地理'],['select','選區'],['protect','保護'],['clip','剪貼']] as const).map(([key,name])=>
        <button key={key} id={'tab-'+key} aria-pressed={e.section===key} disabled={pending&&key!==e.section}
          onClick={()=>e.go(key)}>{name}</button>)}
    </nav>
    {((s.selection&&e.section!=='select')||e.ignore)&&<div className={css.range}>
      {s.selection&&<><span>已選 {count(s.selection).toLocaleString()} 格</span>
        <button id="clearRange" disabled={pending} onClick={e.selection.clear} title="解除選取 (Ctrl+D)">解除</button></>}
      {e.ignore&&<button id="restoreZones" disabled={pending} onClick={()=>e.setIgnore(false)}>已忽略保護 · 恢復</button>}
    </div>}
    {e.section==='geo'?<GeoPanel editor={e}/>:e.section==='nature'?<NaturePanel sheet={s} nature={e.nature} warnings={e.library.book.warnings}/>:<div className={css.body} key={e.section}>
      {shortcut&&<button id={'nature-from-'+e.section} className={css.shortcut}
        disabled={e.drawing||e.path.dirty&&(!e.path.result||!!e.path.error)}
        onClick={()=>{
          if(e.path.dirty&&!e.path.apply())return
          e.nature.switchMode(false)
          e.go('nature')
        }}><Sparkles size={15}/>{shortcut}</button>}
      {e.section==='path'?<PathPanel path={e.path}/>:
        e.section==='select'?<SelectionPanel selection={e.selection}/>:
        e.section==='protect'?<ProtectionPanel sheet={s} commit={edit} notify={notify} show={e.show} setShow={e.setShow}
          opacity={e.strength} setOpacity={e.setStrength} ignore={e.ignore} setIgnore={e.setIgnore}/>:
        e.section==='clip'?<div className={css.part}><ClipPanel clip={e.clip}/></div>:<>
      <section className={css.part}>
        <div className={css.heading}><SwatchBook size={16}/><strong>{e.pan?'移動畫布':tool}</strong>
          <span className={css.detail}>{b.precision.mode==='tile'?inkInfo[b.ink].label:precisionModes[b.precision.mode]+'筆刷'}</span>
        </div>
        <div className={css.row}>
          <button id="openTiles" onClick={()=>e.library.show('catalog')}>地格庫 · {inkInfo.length-1}</button>
          <button id="openPresets" onClick={()=>e.library.show('presets')}>筆刷預設</button>
          <button id="showLayers" onClick={()=>{
            expand(true)
            requestAnimationFrame(()=>document.getElementById('layerShelf')?.scrollIntoView({block:'start'}))
          }}>圖層</button>
        </div>
        <div className={css.colors}>
          {colors.map(i=><button key={i} style={{backgroundColor:inkInfo[i].color}} aria-label={inkInfo[i].label}
            title={inkInfo[i].label} aria-pressed={b.precision.mode==='tile'&&!e.pan&&b.tool==='paint'&&i===b.ink} onClick={()=>e.pick('paint',i)}/>)}
        </div>
        <div className={css.row}>

          {([['circle',Circle,'圓形'],['square',Square,'方形'],['diamond',Diamond,'菱形'],['ellipse',Circle,'橢圓']] as const).map(([shape,Icon,name])=>
            <button key={shape} id={'brush-'+shape} aria-pressed={b.shape===shape} onClick={()=>e.setBrush({shape})}><Icon size={14}/>{name}</button>)}
        </div>
        <div className={css.row}>
          <strong>大小</strong>
          <input aria-label="調整直徑" type="range" min="1" max="257" value={b.size} onChange={ev=>size(+ev.target.value)}/>
          <SizeField size={b.size} apply={size}/><span>格</span>
        </div>
        <PrecisionPanel precision={e.precision}/>
        {layer==='editorBase'?<button className={css.hint} onClick={()=>useStudio.setState({layer:'terrain'})}>正在預覽底圖，按此回到遊戲地格</button>:
          l.recipe?<button id="editNature" className={css.hint} onClick={()=>e.go('nature')}>{e.nature.stale?'引導來源已改動 · 預覽更新':'重調生成圖層 · 轉為手繪'}</button>:
          l.path?<button className={css.hint} id="editPath" onClick={()=>{if(e.path.edit())e.go('path')}}>編輯{l.path.kind==='mountain'?'山脈':'河流'}路徑 · 調整控制點或轉為地格</button>:
          !e.unlocked?<div className={css.warn}><Lock size={13}/> {l.kind==='group'?'選取繪圖層後即可下筆':'目前圖層或群組已鎖定或隱藏'}</div>:
          <div className={css.hint}>{e.pan?'拖曳移動視角，按 B 回到筆刷。':b.tool==='erase'?'只擦除此圖層，露出下方地格。':
            b.tool==='release'?'清除範圍內所有可編輯層的手繪，顯露底圖。鎖定和隱藏的內容保留。':
            b.tool==='sample'?'點選地格吸取筆色，或按住 Alt 點選。':'左鍵繪製 · 右鍵平移 · Shift ＋ 滾輪調大小'}</div>}
      </section>
      <div className={css.part} id="layerShelf">
        <button className={css.shelf} aria-expanded={expanded} id="toggleLayers" onClick={()=>expand(!expanded)}>
          <span>目前圖層 · {l.name}</span><ChevronDown size={15}/>
        </button>
        <div hidden={!expanded}>
        <Layers sheet={s} onChange={e.changeLayers} notify={notify} onSelect={id=>useStudio.setState({sheet:{...s,active:id}})}/>
        <div className={css.count}>
          <span>{l.name}</span><strong id="brushCount">{l.kind==='group'?s.layers.filter(child=>child.parent===l.id).reduce((n,child)=>n+count(child.tiles),0):count(l.tiles)}</strong> 格
          <button id="previewLayer" title="只改變選中圖層的預覽不透明度" aria-pressed={layer==='editorFade'}
            onClick={()=>useStudio.setState({layer:layer==='editorFade'?'terrain':'editorFade'})}>透視</button>
        </div>
        {layer==='editorFade'&&<div className={css.row}><strong>預覽不透明度</strong>
          <input type="range" id="layerOpacity" aria-label="預覽不透明度" min="0" max="100" value={e.opacity} onChange={ev=>e.setOpacity(+ev.target.value)}/>
          <span>{e.opacity}%</span></div>}
        </div>
      </div>
      </>}
      {(e.section==='draw'||e.section==='path')&&<label className={css.geography}>
        <input id="geoWarnings" type="checkbox" checked={e.library.book.warnings}
          onChange={ev=>e.library.warnings(ev.target.checked)}/>顯示地理合理性提示
      </label>}
      {!pending&&<div className={css.part}>
        <div className={css.history}>
          <button title="復原" disabled={!past.length} onClick={()=>history('undo')}><Undo2 size={15}/></button>
          <button title="重做" disabled={!future.length} onClick={()=>history('redo')}><Redo2 size={15}/></button>
          <span>{lastAction}</span><small>第 {past.length} 步</small>
        </div>
        {e.section==='draw'&&<details>
          <summary><PenTool size={14}/> 操作與觸控<ChevronDown size={14}/></summary>
          <label><input type="checkbox" checked={b.penOnly} id="penOnly" onChange={ev=>e.setBrush({penOnly:ev.target.checked})}/>觸控筆優先，手指只平移縮放</label>
          <p>單指繪製，雙指平移與縮放。按 Shift 點下一格畫直線。按 [ 或 ] 調整大小，Esc 取消當前一筆。</p>
          <p>直接替換地格時會清除其植被和凍結標記。隱藏圖層不會匯出。可在畫布左上切換底圖查看差異。</p>
          <button onClick={()=>e.pick('paint',land)}>回到陸地筆刷</button>
        </details>}
      </div>}
    </div>}
    {!pending&&!e.nature.active&&!e.geo.active&&<div className={css.bottom}>
      <button id="expandWorld" onClick={()=>action('expand')}><Scaling/>擴充</button>
      <button id="openEditor" onClick={()=>action('open')}><FolderOpen/>開啟工程</button>
      <button id="editBackups" onClick={()=>action('backups')}><Archive/>備份</button>
    </div>}
  </div>
}
