import { useState } from 'react'
import { ArrowDownUp, Check, ChevronLeft, ChevronRight, Eye, EyeOff, GitBranch, Mountain,
  MousePointer2, Move, PenLine, Redo2, Spline, Trash2, Undo2, Waves, X } from 'lucide-react'
import { clamp } from '../viewport/camera'
import { inkInfo } from './catalog'
import type { PathEditor } from './usePath'
import css from './Path.module.css'

type NumberProps={id:string;label:string;value:number;min?:number;max?:number;set:(v:number)=>void}
function NumberBox({id,label,value,min=1,max=257,set}:NumberProps){
  const [draft,change]=useState<string>()
  return <input type="number" id={id} aria-label={label} min={min} max={max}
    value={draft??value} onChange={e=>change(e.target.value)}
    onBlur={()=>{
      change(undefined)
      if(!draft||!Number.isFinite(Number(draft)))return
      const n=clamp(Math.round(Number(draft)),min,max)
      if(n!==value)set(n)
    }} onKeyDown={e=>{
      if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();change(undefined)}
    }}/>
}
function Slider(props:NumberProps){
  return <div className={css.row}><span>{props.label}</span>
    <input type="range" min={props.min??1} max={props.max??257} value={props.value}
      aria-label={'調整'+props.label} onChange={e=>props.set(+e.target.value)}/>
    <NumberBox {...props}/>
  </div>
}
function material(ink:number){return <option key={ink} value={ink}>{inkInfo[ink].label}</option>}

export function PathPanel({path:e}:{path:PathEditor}) {
  const {path:p,graph,index,node,style,result,error,dirty,setting,properties,sheet}=e
  const selected=node??style,n=p.nodes.length,river=p.kind==='river'
  const Icon=river?Waves:Mountain
  const status=river?graph.source===index?'源頭':graph.outlet===index?'河口':
    graph.main.has(index)?'主河道':'支流':graph.main.has(index)?'主脊':'支脈'
  const canApply=dirty&&!error&&!!result
  const canEdit=!!e.original&&!e.locked&&!dirty
  return <div className={css.path} id="pathPanel">
    <section>
      <div className={css.top}>
        <Icon size={17}/><strong>{e.original?.name??(river?'河流路徑':'山脈路徑')}</strong>
        <span id="pathStatus">{dirty?'預覽中':e.original?'已套用':'新增'} · {n} 點</span>
        <button id="pathHandles" title={e.handles?'隱藏控制點':'顯示控制點'}
          aria-label="顯示控制點" aria-pressed={e.handles} onClick={()=>e.setHandles(!e.handles)}>
          {e.handles?<Eye size={16}/>:<EyeOff size={16}/>}</button>
      </div>
      <div className={css.actions}>
        {([['line','折線',MousePointer2],['curve','曲線',Spline],['free','手繪',PenLine]] as const).map(([mode,label,Symbol])=>
          <button key={mode} id={'pathMode-'+mode} aria-pressed={p.mode===mode}
            onClick={()=>setting({mode})}><Symbol size={15}/>{label}</button>)}
      </div>
      <div className={css.actions}>
        <button disabled={!n} aria-pressed={e.moving} id="pathMove" onClick={()=>{
          e.setBranch(false);e.setMoving(!e.moving)
        }}><Move size={15}/>平移</button>
        <button disabled={!node} id="pathBranch" aria-pressed={e.branch} onClick={()=>{
          e.setMoving(false);e.setBranch(!e.branch)
        }}><GitBranch size={15}/>分支</button>
        {river?<button id="pathReverse" aria-pressed={p.reverse} onClick={()=>setting({reverse:!p.reverse})}>
          <ArrowDownUp size={15}/>反向</button>:
          <button id="pathTogglePass" disabled={!node} aria-pressed={!!node?.pass}
            onClick={()=>properties({pass:node?.pass?0:4})}>山口</button>}
      </div>
      <p>{e.moving?'拖曳或用方向鍵移動整條路徑。再次按「平移」結束。':
        e.branch?'在地圖落點，從第 '+(index+1)+' 點延伸分支。':
        !e.handles?'控制點已隱藏。按眼睛按鈕可恢復編輯把手。':
        p.mode==='free'?'拖曳手繪路線，放開自動保留轉折點。':
        (p.mode==='line'?'兩點畫直線，續點轉折。':'落點畫曲線。')+'拖動調整，點線插點。雙擊或 Enter 套用。右鍵移動視角。'}</p>
    </section>
    <div className={css.bar}>
      <button id="pathUndo" title="復原路徑草稿" disabled={!e.canUndo} onClick={e.undo}><Undo2 size={15}/></button>
      <button id="pathRedo" title="重做路徑草稿" disabled={!e.canRedo} onClick={e.redo}><Redo2 size={15}/></button>
      <button id="pathCancel" disabled={!dirty&&!e.moving&&!e.branch} onClick={e.escape}><X size={14}/>取消</button>
      <button id="pathApply" className={css.apply} disabled={!canApply} onClick={e.apply}>
        <Check size={15}/>{e.original?'套用修改':'建立圖層'}</button>
    </div>
    <section>
      {error&&<p role="alert" className={css.warning}>{error}</p>}
      {result&&<div id="pathReport" className={css.report}>
        {result.count.toLocaleString()} 格
        {!!result.obscured&&<span>上層遮住 {result.obscured} 格</span>}
        {!!result.skipped&&<span className={css.warning}>保護略過 {result.skipped} 格</span>}
        {!!result.outside&&<span>選區外 {result.outside} 格</span>}
      </div>}
      {e.warnings&&result?.warning&&<p id="pathWarning" className={css.warning}>{result.warning}。仍可自由繪製。</p>}
      <div className={css.top}>
        <strong>{node?'控制點':'起始設定'}</strong>
        {node&&<><span>{status}</span><button title="刪除控制點 (Delete)" id="pathDelete" onClick={e.removePoint}><Trash2 size={15}/></button></>}
      </div>
      {node&&sheet&&<>
        <div className={css.pager}>
          <button id="pathPrev" title="上一點" disabled={!index} onClick={()=>e.choose(index-1)}><ChevronLeft size={16}/></button>
          <NumberBox id="pathIndex" label="選取控制點" value={index+1} max={n} set={i=>e.choose(i-1)}/>
          <span>／ {n}</span>
          <button id="pathNext" title="下一點" disabled={index===n-1} onClick={()=>e.choose(index+1)}><ChevronRight size={16}/></button>
          <button disabled={n<2} title="將此點的寬度及地格套用至全部控制點" id="pathUnify" onClick={e.unify}>全線同值</button>
        </div>
        <div className={css.coords}>
          <label>X<NumberBox id="pathX" label="控制點 X" min={0} max={sheet.w-1} value={node.x} set={x=>properties({x})}/></label>
          <label>Y<NumberBox id="pathY" label="控制點 Y" min={0} max={sheet.h-1} value={node.y} set={y=>properties({y})}/></label>
        </div>
      </>}
      <Slider id="pathWidth" label={river?'河寬':'山體寬'} value={selected.width} set={width=>properties({width})}/>
      <label className={css.row}><span>{river?'水深':'脊頂高度'}</span>
        <select id="pathInk" value={selected.ink} onChange={ev=>properties({ink:+ev.target.value})}>
          {(river?[3,2,1]:[6,7,8,9]).map(material)}
        </select>
      </label>
      {!river&&node&&<Slider id="pathPass" label="山口寬" value={node.pass} min={0} set={pass=>properties({pass})}/>}
      {node&&<p>寬度以格計，沿線漸變。全線同值會統一各點寬度及{river?'水深':'脊頂高度'}。</p>}
    </section>
    <section>
      {river?<><strong>河岸與交界</strong>
        <label className={css.row}><span>河岸</span>
          <select id="pathBank" value={p.bank} onChange={ev=>setting({bank:+ev.target.value})}>
            <option value={0}>原有地形</option>{[4,5].map(material)}
          </select>
        </label>
        {!!p.bank&&<Slider id="pathBankSize" label="岸寬" value={p.bankWidth} max={64} set={bankWidth=>setting({bankWidth})}/>}
        <label className={css.row}><span>河口</span>
          <select id="pathOutlet" value={p.outlet} onChange={ev=>setting({outlet:ev.target.value as typeof p.outlet})}>
            <option value="channel">延續河道</option><option value="lake">接入湖泊</option><option value="ocean">出海</option>
          </select>
        </label>
        <label><input id="pathSnap" type="checkbox" checked={p.snap} onChange={ev=>setting({snap:ev.target.checked})}/>吸附其他河道（3 格內）</label>
        <label><input id="pathCarve" type="checkbox" checked={p.carve} onChange={ev=>setting({carve:ev.target.checked})}/>開鑿河谷</label>
        <p>{p.carve?'壓低河床和兩岸山脊，在下層山脈開出通道。':'河流和山脈交叉時，由較上層的地形覆蓋。'}上層與保護區仍優先。</p>
      </>:<><strong>山脊與坡面</strong>
        <Slider id="pathRidge" label="主脊寬" value={p.ridge} set={ridge=>setting({ridge})}/>
        <label className={css.row}><span>外圍地形</span>
          <select id="pathOuter" value={p.outer} onChange={ev=>setting({outer:+ev.target.value})}>
            {[5,6,7,8].map(material)}
          </select>
        </label>
        <Slider id="pathLeft" label="左坡長 %" value={p.left} min={0} max={200} set={left=>setting({left})}/>
        <Slider id="pathRight" label="右坡長 %" value={p.right} min={0} max={200} set={right=>setting({right})}/>
        <p>沿落點順序區分左右坡。比例愈大，坡面愈長。主脊寬度以各點山體寬為限。</p>
      </>}
    </section>
    <section>
      <div className={css.actions}>
        <button id="pathNew" disabled={dirty} onClick={()=>e.begin(p.kind)}>再畫一條</button>
        <button id="pathFlatten" disabled={!canEdit} onClick={e.flatten}>轉為一般地格</button>
      </div>
      <p>套用後，可在圖層中重新編輯。轉換後移除控制點，保留目前地格。</p>
    </section>
  </div>
}
