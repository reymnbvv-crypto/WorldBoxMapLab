import { useLayoutEffect, useRef } from 'react'
import { RefreshCcw } from 'lucide-react'
import { families, titles, type Target } from './smartTypes'
import type { Selection } from './useSelection'
import css from './Selection.module.css'

export function SmartControls({q}:{q:Selection}){
  const {target,setTarget,sensitivity,setSensitivity,last,retry,busy}=q.smart
  return <>
    <label className={css.line}>
      <span>地理單元</span>
      <select id="smartKind" disabled={busy} value={target} onChange={e=>setTarget(e.target.value as Target)}>
        <option value="auto">自動辨識</option>
        {Object.entries(families).map(([group,options])=><optgroup key={group} label={group}>
          {options.map(kind=><option key={kind} value={kind}>{titles[kind]}</option>)}
        </optgroup>)}
      </select>
    </label>
    <label className={css.line}>
      <span>靈敏度</span>
      <input id="smartSensitivity" type="range" min="0" max="100" value={sensitivity} disabled={busy}
        onChange={e=>setSensitivity(+e.target.value)}/>
      <output htmlFor="smartSensitivity">{sensitivity}</output>
    </label>
    {busy?<div className={css.inline} role="status">
      <span>正在辨識地理單元…</span><button onClick={q.smart.cancel}>取消</button>
    </div>:last?<div className={css.result} id="smartResult" role="status">
      <div className={css.inline}>
        <span>{titles[last.anchor.kind]} · ({last.anchor.x}, {last.anchor.y})</span>
        <button id="smartRetry" onClick={retry} disabled={busy}><RefreshCcw size={13}/>在原點重選</button>
      </div>
      <p>{last.detail}。可調整類別或靈敏度後重選。</p>
    </div>:<p>點一下地圖辨識地理單元。靈敏度調整推估範圍，已知的海陸、河道及群系沿用地格邊界。</p>}
  </>
}

export function SmartPreview({q}:{q:Selection}){
  const {busy,cancel,apply,pending}=q.smart
  const element=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    if(pending)element.current?.scrollIntoView({block:'nearest'})
  },[pending])
  if(busy&&q.tool!=='smart')return <div className={css.inline} role="status">
    <span>正在辨識地理單元…</span><button onClick={cancel}>取消</button>
  </div>
  if(!pending)return null
  const {result,index,add,remove}=pending
  return <div className={css.result} id="dynamicPreview" ref={element} role="status">
    <strong>{q.named[index]?.name} · {titles[result.anchor.kind]}</strong>
    <div className={css.line}>
      <span className={css.plus}>新增 {add.toLocaleString()} 格</span>
      <span className={css.minus}>移除 {remove.toLocaleString()} 格</span>
    </div>
    <p>{result.detail}。套用會更新命名選區及目前選區，保護區維持原範圍。</p>
    <div className={css.line}>
      <button id="dynamicApply" onClick={apply}>套用更新</button>
      <button id="dynamicCancel" onClick={cancel}>取消</button>
    </div>
  </div>
}
