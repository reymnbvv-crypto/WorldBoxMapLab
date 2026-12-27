import type { Sheet } from '../editor/model'
import { Integer, Select, Slider } from '../settings/Fields'
import { styles, type Extension } from './extend'
import css from './ExtendOptions.module.css'

interface Props {
  batch?:boolean
  sheet:Sheet
  value:Extension
  onChange:(options:Extension)=>void
}

const blends={keep:'固定原世界',seam:'融合舊邊界',link:'地理連動'}
export function ExtendOptions({sheet,value,onChange,batch}:Props) {
  const {edges,style,blend}=value
  const [north,east,south,west]=edges
  const w=sheet.w/64+west+east,h=sheet.h/64+north+south
  const update=(diff:Partial<Extension>)=>onChange({...value,...diff})
  const problem=!edges.some(Boolean)?'請先指定至少一個擴充方向。':
    w>128||h>128||w*h>2048?'每邊最多 128 區塊，總計最多 2,048 區塊。':''
  return <div className={css.options}>
    <div className={css.edges}>{['北','東','南','西'].map((dir,i)=><label key={dir}>向{dir}
      <Integer id={'extendEdge'+i} label={'向'+dir+'增加區塊'} value={edges[i]} max={127} unit="區塊"
        onChange={n=>{const next=edges.slice() as Extension['edges'];next[i]=n;update({edges:next})}}/>
    </label>)}</div>
    <p>每區塊 64 × 64 格，擴充後 <strong>{w*64} × {h*64}</strong> 格。</p>
    {problem?<p role="alert">{problem}</p>:w>23||h>23||w*h>299||w<2||h<2?
      <p className={css.warn}>超出常用尺寸。分區生成可能耗時，遊戲內相容性待確認。</p>:null}
    <Select id="extendStyle" label="地貌風格" value={style} options={styles} onChange={style=>update({style})}/>
    {style==='custom'&&<>
      <Slider id="extendLand" label="陸地傾向" value={value.land} onChange={land=>update({land})}/>
      <Slider id="extendRelief" label="山勢" value={value.relief} onChange={relief=>update({relief})}/>
      <Slider id="extendScale" label="地貌尺度" value={value.scale} onChange={scale=>update({scale})}/>
    </>}
    <Select id="extendBlend" label="原世界" value={blend} options={blends} onChange={blend=>update({blend})}/>
    {blend!=='keep'&&<Slider id="extendBand" label="舊邊界融合" value={value.band} min={1} max={64} unit=" 格"
      onChange={band=>update({band})}/>}
    <p>{blend==='keep'?'只在新區域生成。原世界的每一格都保持不變。':
      (blend==='link'?'融合舊邊界，並在整個原世界依新地勢、風向與河網重算海底和生態。':'只在指定寬度內調整舊世界的地勢、海底與生態。')+
      '保留手繪、特殊地格及受保護內容。'}</p>
    {!batch&&<label className={css.seed}>延伸種子<input id="extendSeed" value={value.seed} maxLength={64}
      placeholder="沿用原種子" onChange={e=>update({seed:e.target.value})}/></label>}
    <p>沿用世界原點和原緯度。接受後會新增一個可獨立隱藏的圖層。</p>
  </div>
}
