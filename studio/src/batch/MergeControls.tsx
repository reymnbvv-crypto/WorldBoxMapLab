import { RotateCcw, RotateCw, FlipHorizontal2, FlipVertical2, Scan, LocateFixed } from 'lucide-react'
import { fields } from '../editor/area'
import type { Transform } from '../editor/clip'
import type { Sheet } from '../editor/model'
import type { Combine, Tool } from '../editor/selection'
import type { Selection } from '../editor/useSelection'
import { families, titles, type Target } from '../editor/smartTypes'
import { fusions, modes, type MergePlan } from './mergeSpec'
import css from './Merge.module.css'

const tools={rect:'矩形',ellipse:'橢圓',lasso:'套索',polygon:'多邊形',brush:'選取筆刷',wand:'魔術棒',smart:'智慧選取',move:'移動選區'}
const operations={replace:'新建',add:'聯集',subtract:'相減',intersect:'交集'}
const filters={all:'完整範圍',land:'僅陸地',water:'僅水域'}
const attrTypes={source:'取用來源',target:'保留底圖',renew:'重新生成'}

export function SelectionTools({q,restore}:{q:Selection,restore:()=>void}){
  const a=q.smart
  return <>
    <label>選取工具<select id="mergeTool" value={q.tool} onChange={e=>q.setTool(e.target.value as Tool)}>
      {Object.entries(tools).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>
    {q.tool==='smart'&&<>
      <label>地理單元<select id="mergeSmart" value={a.target} disabled={a.busy} onChange={e=>a.setTarget(e.target.value as Target)}>
        <option value="auto">自動辨識</option>
        {Object.entries(families).map(([name,list])=><optgroup key={name} label={name}>
          {list.map(k=><option key={k} value={k}>{titles[k]}</option>)}
        </optgroup>)}
      </select></label>
      <label>靈敏度<input type="range" min={0} max={100} value={a.sensitivity} onChange={e=>a.setSensitivity(+e.target.value)}/>{a.sensitivity}</label>
      {a.busy?<button onClick={a.cancel}>辨識中，按此取消</button>:a.last?<><p>{a.last.detail}</p><button onClick={a.retry}>在原點重新辨識</button></>:
        <p>點選來源圖上的地格，辨識山系、流域、群島或其他單元。</p>}
    </>}
    {q.tool==='brush'&&<label>筆刷格數<input type="range" min={1} max={129} value={q.size} onChange={e=>q.setSize(+e.target.value)}/>{q.size}</label>}
    {q.tool==='wand'&&<label>相連條件<select value={q.wand} onChange={e=>q.setWand(e.target.value as typeof q.wand)}>
      <option value="surface">海陸</option><option value="ink">相同地格</option><option value="biome">相同群系</option>
    </select></label>}
    {q.tool==='polygon'&&<div className={css.row}>
      <button disabled={q.vertices<3} onClick={q.enter}>完成多邊形 · {q.vertices} 點</button>
      <button disabled={!q.vertices} onClick={q.escape}>取消</button>
    </div>}
    <div className={css.row}>
      {Object.entries(operations).map(([k,v])=>
        <button key={k} aria-pressed={q.mode===k} onClick={()=>q.setMode(k as Combine)}>{v}</button>)}
    </div>
    <div className={css.row}>
      <button id="mergeAll" onClick={q.selectAll}>全選</button>
      <button onClick={q.invert}>反選</button>
      <button onClick={q.clear}>清除</button>
      <button onClick={restore}>還原</button>
    </div>
    {!!q.named.length&&<label>命名選區<select value="" onChange={e=>{if(e.target.value!=='')q.load(+e.target.value)}}>
      <option value="">選擇範圍</option>
      {q.named.map((n,i)=><option key={i} value={i}>{n.name}</option>)}
    </select></label>}
    <label>邊緣格數<input type="range" min={1} max={32} value={q.radius} onChange={e=>q.setRadius(+e.target.value)}/>{q.radius}</label>
    <div className={css.row}>
      <button disabled={!q.total} onClick={()=>q.adjust('grow')}>擴張</button>
      <button disabled={!q.total} onClick={()=>q.adjust('shrink')}>收縮</button>
      <button disabled={!q.total} onClick={()=>q.adjust('feather')}>羽化</button>
    </div>
    <p>可拖曳框選或按全選。羽化會漸減邊緣移植量。需要逐格複製時請使用未羽化的選區。</p>
  </>
}

type Changes=(delta:Partial<MergePlan>)=>void
export type Box={x0:number,x1:number,y0:number,y1:number}
export function Placement({box,origin,s,plan:p,change}:{box:Box,origin:{x:number,y:number},s:Sheet,plan:MergePlan,change:Changes}){
  const t=p.transform
  const set=(delta:Partial<Transform>)=>change({transform:{...t,...delta}})
  const w=box.x1-box.x0+1,h=box.y1-box.y0+1
  const centre={x:Math.floor((s.w-w)/2),y:Math.floor((s.h-h)/2)}
  const a=t.angle*Math.PI/180,cs=Math.abs(Math.cos(a)),sn=Math.abs(Math.sin(a))
  const fit=Math.max(1,Math.min(800,Math.floor(100*Math.min(s.w/(w*cs+h*sn),s.h/(h*cs+w*sn))+1e-8)))
  return <>
    <p>在底圖上拖曳半透明來源，或輸入旋轉前的左下角座標。角度以順時針計，旋轉、縮放後取最近地格。</p>
    <div className={css.row}>
      <button onClick={()=>set({...origin,angle:0,scale:100,flipX:false,flipY:false})}>原座標</button>
      <button onClick={()=>set(centre)}><LocateFixed/>置中</button>
      <button id="mergeFit" onClick={()=>set({...centre,scale:fit})}><Scan/>適合底圖</button>
    </div>
    {(origin.x!==box.x0||origin.y!==box.y0)&&<p>已依擴圖前的原點對齊，X 位移 {origin.x-box.x0}，Y 位移 {origin.y-box.y0}。</p>}
    <div className={css.pair}>
      {([['x','X',-16384,16384],['y','Y',-16384,16384],['angle','角度 °',-360,360],['scale','比例 %',1,800]] as const)
        .map(([k,label,min,max])=><label key={k}>{label}
          <input id={'merge-'+k} type="number" value={t[k]} min={min} max={max} step={1}
            onChange={e=>set({[k]:Math.min(max,Math.max(min,Math.round(+e.target.value)))})}/>
        </label>)}
    </div>
    <div className={css.row}>
      <button title="向左轉 90 度" onClick={()=>set({angle:(t.angle-90)%360})}><RotateCcw/></button>
      <button title="向右轉 90 度" onClick={()=>set({angle:(t.angle+90)%360})}><RotateCw/></button>
      <button title="水平翻轉" aria-pressed={t.flipX} onClick={()=>set({flipX:!t.flipX})}><FlipHorizontal2/></button>
      <button title="垂直翻轉" aria-pressed={t.flipY} onClick={()=>set({flipY:!t.flipY})}><FlipVertical2/></button>
    </div>
    <label>來源地格<select value={t.mode} onChange={e=>set({mode:e.target.value as Transform['mode']})}>
      {Object.entries(filters).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>
    <h4>合併方式</h4>
    <label>地形<select id="mergeMode" value={p.mode} onChange={e=>change({mode:e.target.value as MergePlan['mode']})}>
      {Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>
    {p.mode==='fields'&&<>
      <div className={css.row}>
        <button onClick={()=>change({rebuild:224,transform:{...t,fields:10}})}>山系</button>
        <button onClick={()=>change({rebuild:224,transform:{...t,fields:26}})}>水系與河床</button>
        <button onClick={()=>change({rebuild:0,transform:{...t,fields:224}})}>生態</button>
      </div>
      <div className={css.pair}>
        {fields.map((name,i)=>{
          const bit=1<<i,value=t.fields&bit?'source':p.rebuild&bit?'renew':'target'
          return <label key={i}>{name}
            <select id={'mergeField'+i} value={value} onChange={e=>change({
              transform:{...t,fields:e.target.value==='source'?t.fields|bit:t.fields&~bit},
              rebuild:e.target.value==='renew'?p.rebuild|bit:p.rebuild&~bit})}>
              {Object.entries(attrTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        })}
      </div>
      <p>山脈與河床會受高度限制。屬性無法相容時會保留底圖並標出位置。</p>
    </>}
    {p.mode==='guide'&&<p>以來源海陸、地勢及山川為引導，在底圖氣候下重新安排峰谷、水系與生態。</p>}
    <label>融合<select id="mergeFusion" value={p.fusion} onChange={e=>change({fusion:e.target.value as MergePlan['fusion']})}>
      {Object.entries(fusions).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>
    {p.fusion!=='strict'&&<label>接縫寬度<input type="range" min={1} max={32} value={p.seam} onChange={e=>change({seam:+e.target.value})}/>{p.seam} 格</label>}
    {p.fusion==='blend'&&<label className={css.check}><input type="checkbox" id="mergeWiden" checked={p.widen} onChange={e=>change({widen:e.target.checked})}/>預覽向外融合</label>}
    <p>{p.fusion==='strict'?'不修飾接縫。要精確複製原始地格，請搭配精確移植及 100% 比例。':
      p.fusion==='blend'?'只修飾接縫。來源覆蓋整張底圖時，四周沒有內部接縫。':
      p.fusion==='link'?'追蹤山川、排水與盛行風。原範圍以外的變更需要另行確認。':
      '重新塑造移植區內地形，連動周圍山川與生態。超出範圍前需要另行確認。'}</p>
    {(p.fusion!=='strict'||p.mode==='guide'||p.mode==='fields'&&!!p.rebuild)&&<>
      <label>重建強度<input type="range" value={p.strength} min={1} max={100} onChange={e=>change({strength:+e.target.value})}/>{p.strength}%</label>
      <label>變化種子<input value={p.seed} maxLength={48} onChange={e=>change({seed:e.target.value})}/></label>
    </>}
    <label className={css.check}><input id="mergePreserve" type="checkbox" checked={p.preserve} onChange={e=>change({preserve:e.target.checked})}/>保留手繪、路徑及既有組合圖層</label>
    <p>鎖定、分項保護、固定引導與實驗性地格始終受保護。</p>
  </>
}
