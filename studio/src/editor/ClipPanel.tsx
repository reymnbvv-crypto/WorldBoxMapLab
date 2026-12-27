import { useState } from 'react'
import { Check, ChevronDown, ClipboardPaste, Copy, FlipHorizontal2, FlipVertical2, Layers, Move,
  RotateCcw, RotateCw, Scissors, X } from 'lucide-react'
import { fields } from './area'
import { bounds, type Mode, type Source } from './clip'
import type { Clipboard } from './useClipboard'
import { inkInfo } from './model'
import { ClipLibrary } from './ClipLibrary'
import css from './Clip.module.css'

function Attributes({value,change,max=255}:{value:number,change:(n:number)=>void,max?:number}) {
  return <details>
    <summary>地理屬性<span>{fields.filter((_,i)=>value&(1<<i)).length} / 8</span><ChevronDown size={14}/></summary>
    <div className={css.grid+' '+css.fields}>
      {fields.map((label,i)=><label key={label}>
        <input type="checkbox" id={'clipField'+i} disabled={!(max&(1<<i))}
          checked={!!(value&(1<<i))} onChange={()=>change(value^(1<<i))}/>{label}
      </label>)}
    </div>
    <div className={css.actions} style={{marginTop:9}}>
      <button onClick={()=>change(max)}>全選</button><button onClick={()=>change(0)}>清除</button>
    </div>
    <p>選擇要套用的屬性。地形片段會保留完整來源格，供海陸、植被等相依屬性比對。</p>
  </details>
}

function NumberInput({id,title,value,min,max,change}:{id:string,title:string,value:number,min:number,max:number,change:(n:number)=>void}) {
  const [draft,setDraft]=useState<string>()
  return <label className={css.row}><span>{title}</span>
    <input type="number" id={id} min={min} max={max} value={draft??value}
      onBlur={()=>setDraft(undefined)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onChange={e=>{
        const n=e.target.valueAsNumber
        setDraft(e.target.value)
        if(Number.isFinite(n))change(Math.round(Math.max(min,Math.min(max,n))))
      }}/>
  </label>
}

function Preview({clip:c}:{clip:Clipboard}) {
  const {action,transform:t,fragment}=c.preview!
  const {pasted:p,removed:r,update}=c
  const b=bounds(fragment,t)
  const cut=action==='cut',paste=action==='paste'
  return <>
    <div className={css.title}>{cut?<Scissors/>:paste?<ClipboardPaste/>:<Move/>}
      {cut?'剪下預覽':paste?'貼上預覽':'移動與變形'}<span>{b.w} × {b.h} 格</span></div>
    {!paste&&<>
      <label className={css.row}><span>原址</span>
        <select id="clipFill" value={c.fill} onChange={e=>c.setFill(+e.target.value)}>
          <option value="0">恢復下層</option>
          {inkInfo.slice(1).map((ink,i)=><option key={i+1} value={i+1}>{ink.label}</option>)}
        </select>
      </label>
      <p>搬移與剪下使用完整地形，確認前都能取消。{cut?'確認後保留在剪貼簿。':''}</p>
    </>}
    {cut?<button id="clipToMove" onClick={c.move}><Move/>改為移動地形</button>:<>
      <p>拖曳或按方向鍵移動，按 Shift 每次移動 10 格。右鍵平移視角。</p>
      <div className={css.grid}>
        <NumberInput id="clipX" title="X" value={b.x} min={-8192} max={8192} change={x=>c.shift(x-b.x,0)}/>
        <NumberInput id="clipY" title="Y" value={b.y} min={-8192} max={8192} change={y=>c.shift(0,y-b.y)}/>
        <NumberInput id="clipAngle" title="角度" value={t.angle} min={-360} max={360} change={angle=>update({angle})}/>
        <NumberInput id="clipScale" title="倍率 %" value={t.scale} min={1} max={800} change={scale=>update({scale})}/>
      </div>
      <div className={css.actions}>
        <button id="clipLeft" title="逆時針 90°" onClick={()=>update({angle:(t.angle-90)%360})}><RotateCcw/>90°</button>
        <button id="clipRight" title="順時針 90°" onClick={()=>update({angle:(t.angle+90)%360})}><RotateCw/>90°</button>
        <button id="clipFlipX" title="水平翻轉" aria-label="水平翻轉" aria-pressed={t.flipX}
          onClick={()=>update({flipX:!t.flipX})}><FlipHorizontal2/></button>
        <button id="clipFlipY" title="垂直翻轉" aria-label="垂直翻轉" aria-pressed={t.flipY}
          onClick={()=>update({flipY:!t.flipY})}><FlipVertical2/></button>
      </div>
      <div className={css.actions}>
        <button id="clipCenter" onClick={c.center}>置中</button>
        <button id="clipReset" onClick={()=>update({angle:0,flipX:false,flipY:false,scale:100})}>重設變形</button>
      </div>
      {t.angle%90!==0||t.scale!==100?
        <p className={css.warn}>最近鄰重新取樣，細小地形可能消失。按「重設變形」比較原圖。</p>:<p>精確變形 · 每格保持原有尺寸</p>}
      {paste&&<>
        <label className={css.row}><span>範圍</span>
          <select id="clipMode" value={t.mode} onChange={e=>update({mode:e.target.value as Mode})}>
            <option value="all">全部選取地格</option>
            <option value="land">僅貼陸地</option><option value="water">僅貼水域</option>
          </select>
        </label>
        <Attributes value={t.fields} max={fragment.fields} change={fields=>update({fields})}/>
      </>}
      <label className={css.row}><span>預覽不透明度</span>
        <input type="range" id="clipOpacity" min="0" max="100" value={c.opacity} onChange={e=>c.setOpacity(+e.target.value)}/>
        <output>{c.opacity}%</output>
      </label>
    </>}
    <div className={css.results} aria-live="polite">
      {r&&<span>原址將修改 {r.removed} 格 · 鎖定 {r.blocked} 格</span>}
      {r&&r.underlying>0&&<p>另有 {r.underlying} 格來自底圖，恢復下層會保留原樣。</p>}
      {p&&<span id="clipChanges">貼上 {p.written} 格 · 保護 {p.skipped} 格 · 越界 {p.outside} 格</span>}
      {p&&p.incompatible>0&&<p className={css.warn}>略過 {p.incompatible} 格不相容地形，請檢查海陸與地理屬性。</p>}
      {p&&p.same>0&&<p>指定屬性相同，略過 {p.same} 格。</p>}
      {p&&p.skipped>0&&paste&&<p className={css.warn}>紅色地格受保護，貼上時會略過。</p>}
      {c.missing>0&&!!(t.fields&18)&&<p>{c.missing} 格缺少原始高程或水系資料，僅使用可取得的屬性。</p>}
    </div>
    {c.warning&&<p className={css.error}>{c.warning}</p>}
    <div className={css.actions}>
      <button id="clipCancel" onClick={c.cancel} title="取消 (Esc)"><X/>取消</button>
      <button id="clipApply" className={css.apply} onClick={c.confirm} disabled={!!c.warning} title="確認 (Enter)">
        <Check/>{cut?'確認剪下':paste?'確認貼上':'確認移動'}</button>
    </div>
  </>
}

export function ClipPanel({clip:c}:{clip:Clipboard}) {
  const {options:o,setOptions,selected}=c
  return <section id="clipPanel" className={css.panel} aria-label="地形剪貼簿">
    {c.active?<Preview clip={c}/>:<>
      <div className={css.title}><Copy/>複製地形</div>
      <label className={css.row}><span>來源</span>
        <select id="clipSource" value={o.source} onChange={e=>setOptions({...o,source:e.target.value as Source})}>
          <option value="visible">可見圖層與底圖</option><option value="layer">目前圖層</option>
          <option value="group">目前群組的可見成員</option><option value="base">未手繪的底圖</option>
        </select>
      </label>
      <div className={css.grid}>
        <label><input id="clipStructure" type="checkbox" checked={o.structure&&o.source!=='base'}
          disabled={o.source==='base'} onChange={e=>setOptions({...o,structure:e.target.checked})}/>保留圖層結構</label>
        <label><input id="clipZones" type="checkbox" checked={o.zones}
          onChange={e=>setOptions({...o,zones:e.target.checked})}/>包含保護設定</label>
      </div>
      <Attributes value={o.fields} change={fields=>setOptions({...o,fields})}/>
      {!selected&&<p>先到「選區」框選地形，或按 Ctrl＋A 全選。</p>}
      <div className={css.actions}>
        <button id="clipCopy" title="複製 (Ctrl+C)" disabled={!selected||!o.fields} onClick={c.copy}><Copy/>複製</button>
        <button id="clipCut" title="剪下 (Ctrl+X)" disabled={!selected} onClick={c.cut}><Scissors/>剪下</button>
        <button id="clipPaste" title="貼上 (Ctrl+V)" className={css.accent} disabled={!c.item} onClick={c.paste}><ClipboardPaste/>貼上</button>
      </div>
      <div className={css.actions}>
        <button id="clipDuplicate" title="複製至新圖層 (Ctrl+J)" disabled={!selected||!o.fields} onClick={c.duplicate}><Layers/>複製至新層</button>
        <button id="clipMove" title="移動與變形 (Ctrl+T)" disabled={!selected} onClick={c.move}><Move/>移動與變形</button>
      </div>
      <div className={css.sep}/>
      <ClipLibrary clip={c}/>
    </>}
  </section>
}
