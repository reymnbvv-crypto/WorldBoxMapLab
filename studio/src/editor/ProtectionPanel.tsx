import { useState } from 'react'
import { Eye, EyeOff, Plus, Scan, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { count, type Sheet } from './model'
import { fields, type Zone } from './area'
import { combine } from './selection'
import css from './Protection.module.css'

interface Props {
  sheet:Sheet
  commit:(s:Sheet,label:string)=>boolean
  notify:(msg:string,error?:boolean)=>void
  show:boolean
  setShow:(show:boolean)=>void
  opacity:number
  setOpacity:(opacity:number)=>void
  ignore:boolean
  setIgnore:(ignore:boolean)=>void
}
const hints=[
  '固定海洋與陸地的分界，內陸河湖仍屬陸地。',
  '保留陸地高度級別，以及可取得的生成高程。',
  '保留海洋地格的深淺級別。',
  '保留丘陵、山地、山峰的分布和級別。',
  '保留生成器提供的河流與湖泊位置。',
  '保留土壤群系，可改變高低土。',
  '保留植被位置和相容的物種地格。',
  '保留凍結狀態。',
]
function scope(zone:Zone) {
  return zone.manual ? zone.generation?'兩者':'手動' : '生成'
}
function zoneName(zones:Zone[]) {
  const names=new Set(zones.map(z=>z.name))
  let n=1
  while (names.has('保護區 '+n)) n++
  return '保護區 '+n
}
type Settings=Pick<Zone,'fields'|'manual'|'generation'|'name'>

function Rule({zone,name,canSave,save}:{zone?:Zone,name:string,canSave:boolean,save:(rule:Settings)=>void}) {
  const [title,setTitle]=useState(zone?.name??name)
  const [target,setTarget]=useState(zone?scope(zone):'兩者')
  const [checked,setChecked]=useState(zone?.fields??255)
  return <form className={css.form} onSubmit={e=>{
    e.preventDefault()
    if (canSave && checked && title.trim()) save({name:title.trim(),fields:checked,manual:target!=='生成',generation:target!=='手動'})
  }}>
    <label className={css.name}>名稱
      <input id="zoneName" aria-label="保護區名稱" value={title} maxLength={48} onChange={e=>setTitle(e.target.value)}/>
    </label>
    <div role="group" aria-label="限制對象" className={css.scopes}>
      {(['兩者','手動','生成'] as const).map((v,i)=><button key={v} type="button" id={'zoneScope'+i}
        aria-pressed={v===target} onClick={()=>setTarget(v)}>{i===0?'手動與生成':'僅'+v}</button>)}
    </div>
    <div className={css.heading}>
      <strong>保護項目</strong>
      <button type="button" id="zoneAll" onClick={()=>setChecked(255)}>全選</button>
      <button type="button" id="zoneNone" onClick={()=>setChecked(0)}>清除</button>
    </div>
    <div className={css.fields}>
      {fields.map((label,i)=><label key={i} title={hints[i]}>
        <input id={'zoneField'+i} type="checkbox" checked={!!(checked&(1<<i))} onChange={()=>setChecked(checked^(1<<i))}/>
        {label}
      </label>)}
    </div>
    {!checked&&<p role="alert">請至少選擇一個保護項目。</p>}
    <button id="zoneSave" type="submit" className="primary" disabled={!checked || !title.trim() || !canSave}>
      <ShieldCheck size={16}/>{zone?'儲存變更':'以目前選區建立保護區'}
    </button>
  </form>
}

export function ProtectionPanel({sheet,commit,notify,show,setShow,opacity,setOpacity,ignore,setIgnore}:Props) {
  const zones=sheet.zones??[]
  const selected=sheet.selection
  const size=selected?count(selected):0
  const [index,select]=useState(size?-1:0)
  const zone=zones[index]
  const update=(list:Zone[],label:string,active=index)=>{
    if (commit({...sheet,zones:list},label)) {
      select(active)
      notify('已'+label+'。')
    }
  }
  const change=(i:number,delta:Partial<Zone>,label:string)=>{
    update(zones.map((z,j)=>i===j?{...z,...delta}:z),label)
  }
  const remove=()=>{
    if (confirm('刪除「'+zone.name+'」的保護設定？目前地格會保留。')) {
      update(zones.filter((_,i)=>i!==index),'刪除保護區',Math.min(zones.length-2,index))
    }
  }
  const adjust=(how:'add'|'cut'|'replace')=>{
    if (!selected || !size || !zone) return
    const mask=how==='replace'?selected:combine(zone.mask,selected,how==='add'?'add':'subtract')
    if (!count(mask)) {remove();return}
    change(index,{mask},'更新保護範圍')
  }
  const save=(rule:Settings)=>{
    if (/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/.test(rule.name))
      return notify('保護區名稱含有控制字元，請重新命名。',true)
    if (zones.some(z=>z!==zone && z.name===rule.name)) return notify('已有相同名稱的保護區。',true)
    if (zone) change(index,rule,'修改保護區')
    else if(selected && size) update([{...rule,enabled:true,mask:selected},...zones],'建立保護區',0)
  }
  return <section id="protectionPanel" className={css.panel} aria-label="區域保護">
    <div className={css.heading}>
      <ShieldCheck size={17}/><strong>區域保護</strong>
      <small>{zones.filter(z=>z.enabled).length}／{zones.length}</small>
      <button id="showZones" title={show?'隱藏保護範圍':'顯示保護範圍'} aria-label="顯示保護範圍"
        aria-pressed={show} onClick={()=>setShow(!show)}>{show?<Eye size={16}/>:<EyeOff size={16}/>}</button>
      <button id="newZone" onClick={()=>select(-1)}><Plus size={14}/>新增</button>
    </div>
    {show&&<><div className={css.legend}><span>僅手動</span><span>僅生成</span><span>兩者</span></div>
    <label className={css.opacity}>不透明度
      <input id="zoneOpacity" type="range" min="0" max="100" value={opacity} onChange={e=>setOpacity(+e.target.value)}/>
      <span>{opacity}%</span>
    </label></>}
    <label className={css.bypass} data-active={ignore}>
      <input id="ignoreZones" type="checkbox" aria-describedby={ignore?'ignoreScope':undefined} checked={ignore} onChange={e=>setIgnore(e.target.checked)}/>
      忽略手動保護
      {ignore&&<span>可覆寫保護區</span>}
    </label>
    {ignore&&<p id="ignoreScope" role="alert">僅在本次自由編輯內生效，切換工作區或載入工程後重設。生成仍依各區設定保護。</p>}
    {!!zones.length&&<div className={css.list} id="zoneList">
      {zones.map((z,i)=>{
        const Icon=z.enabled?ShieldCheck:ShieldOff
        const label=(z.enabled?'停用':'啟用')+'「'+z.name+'」'
        const selectLabel='將「'+z.name+'」轉為選區'
        return <div key={i} data-zone={i} aria-current={i===index} className={css.item}>
          <button data-toggle="" title={label} aria-label={label} aria-pressed={z.enabled}
            onClick={()=>change(i,{enabled:!z.enabled},z.enabled?'停用保護區':'啟用保護區')}><Icon size={16}/></button>
          <button data-edit="" className={css.edit} title={z.name} onClick={()=>select(i)}>
            <span>{z.name}</span><small>{scope(z)} · {count(z.mask).toLocaleString()} 格</small>
          </button>
          <button data-mask="" title={selectLabel} aria-label={selectLabel} onClick={()=>{
            if (commit({...sheet,selection:z.mask},'保護區轉為選區')) select(i)
          }}><Scan size={15}/></button>
        </div>
      })}
    </div>}
    <div className={css.status}>
      <strong>{zone?'編輯保護區':'新增保護區'}</strong>
      <span>選區 <b id="zoneArea">{size.toLocaleString()}</b> 格</span>
    </div>
    {!!zone&&<div className={css.row}>
      <button id="zoneReplace" disabled={!size} onClick={()=>adjust('replace')}>改用選區</button>
      <button id="zoneAdd" disabled={!size} onClick={()=>adjust('add')}>加上選區</button>
      <button id="zoneCut" disabled={!size} onClick={()=>adjust('cut')}>扣除選區</button>
      <button id="zoneDelete" title="刪除保護區" aria-label="刪除保護區" onClick={remove}><Trash2 size={15}/></button>
    </div>}
    <p>左鍵沿用選取工具，可回「選區」切換工具。{!size&&'按 Ctrl＋A 可選取全圖。'}</p>
    <Rule key={zone?JSON.stringify([index,zone.name,zone.fields,zone.manual,zone.generation]):'new'}
      name={zone?'':zoneName(zones)} zone={zone} canSave={!!zone||!!size} save={save}/>
    <p>重疊時合併各區的保護項目。顯示與隱藏只影響預覽。手繪地格沒有生成高程與河湖資料，會依地格級別判定。</p>
  </section>
}
