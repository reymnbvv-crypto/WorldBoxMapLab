import { useState } from 'react'
import { Dialog } from '../Dialogs'
import { useStudio } from '../store'
import { dimensions, extend, fresh, inkInfo, type Sheet } from './model'
import css from './Editor.module.css'

type Kind='blank'|'expand'
export function CanvasDialog({kind,sheet,close,onExtend}:{
  kind:Kind,sheet:Sheet,close:(changed?:boolean)=>void,onExtend?:(edges:[number,number,number,number])=>void
}) {
  const blank=kind==='blank'
  const [name,rename]=useState('我的世界')
  const [numbers,update]=useState(blank?[sheet.w/64,sheet.h/64]:[0,1,0,0])
  const [ink,fill]=useState(1)
  const [error,fail]=useState('')
  const [n,e,s,w]=numbers
  const width=blank?n:sheet.w/64+e+w, height=blank?e:sheet.h/64+n+s
  const fields=blank?['寬度','高度']:['向北','向東','向南','向西']
  function apply(){
    try {
      dimensions(width,height)
      if(blank&&(!name.trim()||/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/.test(name))) throw Error('請輸入有效的世界名稱。')
      if(!blank&&ink===-1&&onExtend){
        if(!(n+e+s+w))throw Error('請至少向外增加一個區塊。')
        close()
        onExtend([n,e,s,w])
        return
      }
      const next=blank?fresh(name.trim(),width*64,height*64,ink):extend(sheet,n,e,s,w,ink)
      if (useStudio.getState().edit(next,blank?'新建空白世界':'擴充世界')) close(true)
    } catch(err) {fail((err as Error).message)}
  }
  return <Dialog title={blank?'新建空白世界':'擴充世界邊界'} close={()=>close()}>
    <form className={css.form} onSubmit={ev=>{ev.preventDefault();apply()}}>
      {blank&&<label>世界名稱<input id="blankName" required maxLength={64} value={name} onChange={ev=>rename(ev.target.value)}/></label>}
      <div className={css.fields}>{fields.map((f,i)=><label key={f}>{f}（區塊）
        <input id={'edge'+i} type="number" required min={blank?1:0} max="128" value={Number.isNaN(numbers[i])?'':numbers[i]}
          onChange={ev=>update(numbers.map((a,j)=>i===j?ev.target.valueAsNumber:a))}/>
      </label>)}</div>
      <label>{blank?'初始地形':'新增範圍填充'}<select id="editorFill" value={ink} onChange={ev=>fill(+ev.target.value)}>
        {!blank&&onExtend&&<option value={-1}>自然延伸…</option>}
        {[1,2,3,4,5,6,7,8,9].map(i=><option key={i} value={i}>{i===1?'全海洋 · ':i===5?'全陸地 · ':''}{inkInfo[i].label}</option>)}
      </select></label>
      <div className={css.summary}>每區塊 64 × 64 格<strong>{width*64||0} × {height*64||0} 格</strong></div>
      <p>{blank?'建立後從一個空白圖層開始。可用復原回到原本的世界。':'保留原世界的地格與圖層。向西或向南擴充時，座標會跟著平移。'}</p>
      {(width>23||height>23||width*height>299||width<2||height<2)&&<p className={css.warn}>超出生成器常用尺寸，遊戲內相容性仍待確認。單邊最多 128 區塊，總計最多 2,048 區塊。</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="primary" id="applyCanvas">{blank?'建立空白世界':ink===-1?'設定自然延伸':'套用擴充'}</button>
    </form>
  </Dialog>
}
