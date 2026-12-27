import { useMemo, useState } from 'react'
import { ArrowLeft, Check, Grid3X3, Layers, Link2, Minus, Plus, Scan, Unlink2 } from 'lucide-react'
import { format } from '../engine'
import { fields } from '../editor/area'
import { inkInfo, reader } from '../editor/model'
import { Camera, type Point } from '../viewport/camera'
import { CompareCanvas, type Mark, type Pose } from './CompareCanvas'
import { frame } from './compare'
import { hint, options, usePlots, type Draw, type View } from './comparePlots'
import type { Surface } from './surface'
import type { ScoreConfig, Summary } from './scoreTypes'
import { probe } from './scoreRoutes'
import css from './Compare.module.css'

const modes={single:'單圖',side:'雙圖並排',quad:'多圖並排',split:'滑動比對',diff:'差異地圖'}
type Mode=keyof typeof modes
interface Props{
  maps:Surface[]
  onClose:()=>void
  onMerge:(targetId:string,donorId:string)=>void
  onSelect:(id:string)=>void
  config?:ScoreConfig
  onChange?:(value:ScoreConfig)=>void
  summaries?:Record<string,Summary>
}
function describe(s:Surface,p:Point|null,offset:Point,draw?:Draw){
  if(!p)return s.sheet.w+' × '+s.sheet.h+' 格'
  const x=p.x-offset.x,y=p.y-offset.y
  if(x<0||y<0||x>=s.sheet.w||y>=s.sheet.h)return '範圍外'
  const c=reader(s.sheet,s.base)(x+s.sheet.w*y)
  return [x+', '+y,inkInfo[c.ink]?.label,c.wet===1?'河流':c.wet===2?'湖泊':'',c.plant?'植被':'',
    c.ice?'凍結':'',draw?.describe?.(x,y)??(c.z===null?'':'高 '+c.z)].filter(Boolean).join(' · ')
}
const initials='ABCD'
export function Compare(props:Props){
  return <Viewer key={JSON.stringify(props.maps.map(s=>s.id))} {...props}/>
}

function Viewer({maps,onClose,onMerge,onSelect,config,onChange,summaries}:Props){
  const n=maps.length
  const [mode,choose]=useState<Mode>(n>2?'quad':n===2?'side':'single')
  const [layer,toggle]=useState<View>('terrain')
  const [field,showField]=useState(255)
  const [left,pickLeft]=useState(0)
  const [right,pickRight]=useState(1)
  const [linked,link]=useState(true)
  const [grid,lines]=useState(false)
  const [cursor,inspect]=useState<Point|null>(null)
  const [active,activate]=useState(0)
  const [poses,update]=useState<Record<number,Pose>>({})
  const [test,route]=useState<'off'|'road'|'ship'>('off')
  const [start,pin]=useState<Point|null>(null)
  const split=mode==='split',diff=mode==='diff',pair=mode==='side'||mode==='quad'
  const view=diff?'terrain':layer
  const single=mode==='single'
  const duo=useMemo(()=>single?[maps[left]]:[maps[left],maps[right]],[maps,left,right,single])
  const selected=mode==='quad'?maps:duo
  const box=useMemo(()=>frame(selected.map(s=>s.sheet)),[selected])
  const plan=useMemo(()=>({maps:selected,frame:box,view,field:diff?field:0}),[selected,box,view,diff,field])
  const {draws,error}=usePlots(plan)
  const loading=draws.length<(diff?1:selected.length)&&!error
  const stats=draws[0]?.diff
  const region=draws.some((d,i)=>d.area.w!==selected[diff?1:i].sheet.w||d.area.h!==selected[diff?1:i].sheet.h)
  const names=selected.map(s=>initials[maps.indexOf(s)])
  const mixed=box.shifted||selected.some(s=>s.sheet.w!==box.w||s.sheet.h!==box.h)
  const reset={cx:box.w/2,cy:box.h/2,zoom:1}
  const pose=(i:number)=>poses[i]??reset
  const current=pose(active)
  const marks=selected.map(s=>{
    const points:Mark[]=[]
    for(const k of ['road','ship'] as const){
      const pair=config?.[k],labels=k==='road'?'AB':'CD'
      if(test===k&&start)points.push({...start,label:labels[0]})
      else if(pair)points.push({x:pair[0],y:pair[1],label:labels[0]},{x:pair[2],y:pair[3],label:labels[1]})
    }
    return points.filter(p=>p.x<s.sheet.w&&p.y<s.sheet.h)
  })
  function selectPoint(cell:Point,index:number){
    if(!config||!onChange||test==='off')return
    const offset=box.offsets[index],s=selected[index].sheet
    const x=cell.x-offset.x,y=cell.y-offset.y
    if(x<0||y<0||x>=s.w||y>=s.h)return
    if(!start){pin({x,y});return}
    if(start.x===x&&start.y===y)return
    onChange({...config,[test]:[start.x,start.y,x,y]})
    pin(null);route('off')
  }
  function distances(m:Surface){
    const summary=summaries?.[m.id]
    if(!config||!summary)return
    return (['road','ship'] as const).filter(k=>config[k]).map(k=>{
      const r=probe(summary,k,config[k])
      return r.reason||(k==='road'?'陸路 ':'航道 ')+r.steps+' 格'
    }).join(' · ')
  }
  function move(i:number,p:Pose){
    activate(i)
    update(previous=>!pair||linked?Object.fromEntries(selected.map((_,j)=>[j,p])):{...previous,[i]:p})
  }
  function zoom(k:number){
    const c=new Camera(box.w,box.h)
    if(k){Object.assign(c,current);c.magnify(k)}
    move(active,{cx:c.cx,cy:c.cy,zoom:c.zoom});inspect(null)
  }
  function change(m:Mode){
    // 並排、分隔、差異之間取景不變，方便在同一個山口連續比較。
    if(mode==='single'||m==='single'||mode==='quad'||m==='quad')update({})
    else if(!pair||m!=='side')update({0:current,1:current})
    activate(0);inspect(null);choose(m)
  }
  function pick(i:number,r:boolean){
    if(r){
      if(i===left)pickLeft(right)
      pickRight(i)
    }else{
      if(i===right)pickRight(left)
      pickLeft(i)
    }
    update({});activate(0);inspect(null)
  }
  function selectMap(r:boolean){
    return <select value={r?right:left} id={r?'compare-source':'compare-target'}
      aria-label={r?'取用來源':'組合底圖'} onChange={e=>pick(+e.target.value,r)}>
      {maps.map((s,i)=><option key={s.id} value={i}>{initials[i]} · {s.name}</option>)}
    </select>
  }
  return <section className={css.compare} aria-label="候選比較">
    <div className={css.bar}>
      <div className={css.row}>
        <button id="compare-close" title="返回候選總覽" onClick={onClose}><ArrowLeft/>總覽</button>
        {n>1&&<select id="compare-mode" aria-label="比較方式" value={mode} onChange={e=>change(e.target.value as Mode)}>
          {(Object.keys(modes) as Mode[]).filter(k=>k!=='quad'||n>2).map(k=>
            <option value={k} key={k}>{k==='quad'?(n===3?'三圖並排':'四圖並排'):modes[k]}</option>)}
        </select>}
        {diff?<select id="compare-field" aria-label="差異項目" value={field} onChange={e=>showField(+e.target.value)}>
          <option value={255}>全部差異</option>
          {fields.map((name,i)=><option key={i} value={1<<i}>{name}差異</option>)}
        </select>:<select id="compare-layer" aria-label="比較圖層" value={layer} onChange={e=>toggle(e.target.value as View)}>
          {options.map(([k,label])=><option key={k} value={k}>{label}</option>)}
        </select>}
      </div>
      <div className={css.tools}>
        {config&&onChange&&<select id="compare-probe" title="點選兩個固定測點，以各案的相同座標評分" aria-label="設定測點"
          value={test} onChange={e=>{route(e.target.value as typeof test);pin(null)}}>
          <option value="off">測點</option><option value="road">陸路 A–B</option><option value="ship">航道 C–D</option>
        </select>}
        {pair&&<button id="compare-sync" title="同步視角" aria-pressed={linked} onClick={()=>{
          if(!linked)update(Object.fromEntries(selected.map((_,i)=>[i,current])))
          link(!linked)
        }}>{linked?<Link2/>:<Unlink2/>}同步視角</button>}
        <button id="compare-grid" title="格線" aria-pressed={grid} onClick={()=>lines(!grid)}><Grid3X3/></button>
        <button id="compare-minus" title="縮小" onClick={()=>zoom(1/1.4)}><Minus/></button>
        <button id="compare-scale" title="還原視角" onClick={()=>zoom(0)}>{Math.round(100*current.zoom)}%</button>
        <button id="compare-plus" title="放大" onClick={()=>zoom(1.4)}><Plus/></button>
        <button id="compare-fit" title="適合視窗" onClick={()=>zoom(0)}><Scan/></button>
      </div>
    </div>
    {n>1&&<div className={css.pair}>
      {mode!=='single'&&<span>底圖</span>}{selectMap(false)}
      {mode!=='single'&&<>
        <span>來源</span>{selectMap(true)}
        <button id="compare-merge" className="primary" onClick={()=>onMerge(maps[left].id,maps[right].id)}>
          <Layers/>組合</button>
      </>}
    </div>}
    {mixed&&<div className={css.notice}>{box.shifted?'依延伸前原點':'依左下角'}對齊，維持原格距。差異只計共同範圍。</div>}
    {region&&<div className={css.notice}>大圖僅顯示選區周邊的分析結果。</div>}
    {test!=='off'&&<div className={css.notice}>點選{start?'不同的終點':'起點'}，以各案相同地格座標篩選。
      <button onClick={()=>{pin(null);route('off')}}>取消</button></div>}
    <div className={css.board} data-mode={mode} data-count={pair?selected.length:1}>
      {(pair?selected:[selected[0]]).map((s,i)=>
        <article key={s.id+'-'+box.w+'-'+box.h} className={css.pane} data-active={pair&&!linked&&active===i}>
          <div className={css.caption}>
            {(split||diff?selected:[s]).map((m,j)=>
              <div className={css.label} key={m.id}>
                <b>{names[i+j]}</b>
                <strong title={m.name}>{m.name}</strong>
                <button title={'選用 '+m.name} onClick={()=>onSelect(m.id)}><Check size={14}/>選用</button>
              </div>)}
          </div>
          <CompareCanvas index={i} frame={box} pose={pose(i)} draws={draws} grid={grid} split={split}
            marks={marks} select={test==='off'?undefined:selectPoint}
            cursor={cursor} move={p=>move(i,p)} inspect={inspect} activate={()=>activate(i)}/>
          <div className={css.readout}>
            {(split||diff?selected:[s]).map((m,j)=>{
              const label=!cursor&&distances(m)||describe(m,cursor,box.offsets[i+j],draws[i+j])
              return <span key={m.id} title={label}>{names[i+j]}　{label}</span>
            })}
          </div>
        </article>)}
      {loading&&<div role="status" className={css.status}>正在繪製 {diff?'差異':names[draws.length]}…</div>}
      {error&&<div role="alert" className={css.status}>{error}</div>}
    </div>
    <div className={css.foot}>
      {diff?stats&&<span id="compare-count"><i/>差異 {format(stats.changed)} 格 ／ 共同 {format(stats.overlap)} 格
        {!!stats.onlyA&&<em>紫色僅 {names[0]} · {format(stats.onlyA)} 格</em>}
        {!!stats.onlyB&&<em className={css.onlyB}>青色僅 {names[1]} · {format(stats.onlyB)} 格</em>}</span>:
        <span>{hint(layer)}</span>}
      {config&&onChange&&(config.road||config.ship)?
        <button id="compare-clear-probes" onClick={()=>{pin(null);route('off');onChange({...config,road:null,ship:null})}}>清除固定測點</button>:
        <span>拖曳平移 · 滾輪或雙指縮放 · 指向地格同步檢查</span>}
    </div>
  </section>
}
