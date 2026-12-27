import type { ReactNode } from 'react'
import { ArrowUpRight, ChartNoAxesCombined, ChevronLeft, MapPin } from 'lucide-react'
import { engine, selectedOf, format, percent, type Route, type World } from './engine'
import type { Point } from './MapArea'
import { useStudio } from './store'
import { Section } from './settings/Fields'
import shell from './Shell.module.css'
import css from './Analysis.module.css'

function steps(r?:Route) {
  if (!r || r.unavailable) return '不適用'
  if (r.invalid) return '測點不符'
  if (r.steps==null) return r.diagonal ? '僅對角' : '中斷'
  return (r.local?'局部 ':'')+r.steps+' 步'
}
function Row({label,children}:{label:string,children:ReactNode}) {
  return <div className={css.row}><span>{label}</span><b>{children}</b></div>
}
function width(n?:number) {
  return n ? (n===16?'≥ ':'')+n+' 格' : '—'
}

export function Analysis({world,onClose,onLocate}:{
  world:World,onClose:()=>void,onLocate:(point:Point,layer:string)=>void
}) {
  const {result:{c,list,pick}}=world
  const v=selectedOf(world)
  const {analysis:a,t,data,form:f}=v
  const {choose,layer}=useStudio()
  const weights=a ? engine.styles.priorities(c.style).slice() : []
  if (a && c.mode==='land') weights[1]*=3
  if (a && c.mode==='water') weights[2]*=3
  function marker(index:number|undefined,label?:string,layer='terrain') {
    if (index==null || index<0 || index>=data.tiles.length) return '—'
    const x=index%data.w, y=Math.floor(index/data.w)
    return <button className={css.mark} title={'定位至 ('+x+', '+y+')'} onClick={()=>onLocate({x,y},layer)}>
      {label??x+', '+y}<ArrowUpRight size={13}/></button>
  }
  const n=a?.network
  return <>
    <div className={shell.title}><ChartNoAxesCombined/>分析評分<button onClick={onClose}><ChevronLeft/>返回</button></div>
    <div className={shell.scroll+' '+css.analysis}>
      {list.length>1&&<div id="variants" className={css.options}>
        {list.map(option=><button key={option.id} data-variant={option.id} aria-pressed={v===option} onClick={()=>choose(option.id)}>
          <span>{engine.generate.names[option.id]}
            <small>{option.reasons.length?'未達條件':pick===option?'建議':option.identical?'同原貌':''}</small>
            <b>{option.reasons.length?'—':option.score?.toFixed(1)??'—'}</b></span>
          <span>陸路 {steps(option.t.road)}　水路 {steps(option.t.ship)}</span>
        </button>)}
        {!!v.reasons.length&&<p className={css.problem}>此案僅供比較，無法匯出。{v.reasons.join('、')}</p>}
      </div>}
      {a&&<Section title={engine.styles.labels[engine.styles.lead(c.style)]+'型 · 評分明細'}>
        <div className={css.scores}>
          {a.scores.map((value,i)=><div key={i}>
            {engine.styles.axes[i]}<div className={css.track}><i style={{width:(value??0)+'%'}}/></div>
            <b>{value??'—'}</b><small>× {weights[i]}</small>
          </div>)}
        </div>
        <p>右欄為權重。大陸數和陸地率偏差扣 {v.penalty?.toFixed(1)} 分。可以在「風格」調整權重。</p>
      </Section>}
      {v.points&&<div className={css.switch}>
        {[['terrain','遊戲地格'],['routes','測線'],...(a?[['regions','腹地']]:[]),['diff','差異']].map(([id,text])=>
          <button key={id} aria-pressed={layer===id} onClick={()=>useStudio.setState({layer:id})}>{text}</button>)}
      </div>}
      <Section title={c.terrain?'匯入世界 · 地形摘要':'全圖交通'}>
        {!!c.terrain&&<p>保留來源海陸，僅量測成圖。三案評分只適用於隨機生成。</p>}
        <div>
          <Row label="最大可達陸地">{percent(t.reach)}</Row>
          <Row label="通外海水域">{percent(t.open)}</Row>
          <Row label="候選岸格">{format(t.port.count)} 格</Row>
          <Row label="16 步內港口覆蓋">{percent(t.port.coverage)}</Row>
          {t.oceanCount!=null&&<Row label="獨立外海">{t.oceanCount} 處</Row>}
          {v.cross!=null&&<Row label={'交會處'+(v.crossLand?'陸帶':'水道')+'橫截面'}>{v.cross} 格</Row>}
        </div>
        {v.points&&[t.road,t.ship].map((r,j)=>r&&<div key={j}>
          <h4><MapPin size={14}/>{j?'水路 C → D':'陸路 A → B'}</h4>
          <Row label="成圖最短路">{steps(r)}{r.stretch!=null&&' · '+r.stretch.toFixed(2)+' 倍'}</Row>
          {!j&&<Row label="開河前">{v.pre?steps(v.pre):'未連通'}</Row>}
          <Row label="可通行方形寬度">{width(r.width)}</Row>
          {!r.unavailable&&<Row label="測點">{marker(v.points?.[2*j],undefined,'routes')}　{marker(v.points?.[2*j+1],undefined,'routes')}</Row>}
          {(j?v.shipBlock:v.landBlock)!=null&&<Row label="阻礙">{marker(j?v.shipBlock:v.landBlock,undefined,'routes')}</Row>}
          {r.local&&<p>測點過近或位於同一側，僅供局部參考。</p>}
        </div>)}
        <p>四向移動估算，避開山地和山峰。方形寬度允許繞路。實際通行和建港仍待遊戲驗證。</p>
      </Section>
      {n&&a&&<Section title="腹地與戰略隘口" collapsed>
        <div>
          <Row label="最大腹地占土壤">{percent(a.plain.share)}</Row>
          <Row label="中型腹地">{a.plain.medium} 處</Row>
          <Row label="連通測線">{n.connected} / {n.links.length} 條</Row>
          <Row label="河湖切斷">{n.lost} 條</Row>
        </div>
        {n.links.length>0&&<div>
          <p>各測線開河前後步數</p>
          {n.links.map((link,i)=><div key={i} className={css.row}>
            {marker(n.centers[link.a].i,'P'+(link.a+1)+' → P'+(link.d+1),'regions')}
            <span>{link.pre??'—'} → {link.invalid?'端點失效':link.route?.steps??'中斷'}{link.comparable===false?' · 不計分':''}</span>
          </div>)}
        </div>}
        {n.pass&&<p>模擬封閉 {marker(n.pass.pos,n.pass.span+' 格隘口','regions')} 後，陸路從 {n.pass.steps} 步變為{n.pass.alternate==null?'中斷':n.pass.alternate+' 步'}。</p>}
        {a.sea&&<div>
          <Row label="內海出口">{a.sea.outlets} 處</Row>
          <Row label="內海島嶼">{a.sea.innerIslands} 座</Row>
          {a.sea.exits?.map((exit,i)=><Row key={i} label={'出口 '+(i+1)}>{marker(exit.i,exit.valid?width(exit.width):'無法通行','regions')}</Row>)}
        </div>}
      </Section>}
      <Section title="大陸與河網">
        <div>
          <Row label="成圖陸地率">{percent(v.ratio)}</Row>
          <Row label="河湖前陸地率">{percent(t.landTotal/data.tiles.length)}</Row>
          <Row label="大陸門檻 5 / 10 / 15%">{t.counts.join(' / ')} 塊</Row>
          <Row label="次要島嶼">{t.islands} 座</Row>
          {t.offshore!=null&&<Row label="外海離島">{t.offshore} 座</Row>}
          {v.edits!=null&&<Row label="與原貌相異">{format(v.edits)} 格</Row>}
          <Row label="成河流量門檻">{Number.isFinite(v.threshold)?Math.round(v.threshold):'關閉'}</Row>
          {v.suppressed!=null&&<Row label="保留陸橋省略的河格">{v.suppressed} 格</Row>}
          <Row label="植被">{format(data.plantCount??0)} 筆</Row>
          <Row label="冰雪">{format(data.ice.size)} 格</Row>
        </div>
        {t.edges&&<p>沿邊界最長連續接壤<br/>{t.edges.map((e,i)=>engine.atlas.sides[i]+' '+e.max+' 格').join('　')}
          {t.neck&&'。主體有狹窄陸帶。'}</p>}
      </Section>
      {f&&<Section title="地形檢查" collapsed>
        <div>
          <Row label="最長水平或垂直河段">{marker(f.riverAt,f.straight+' 步')}</Row>
          {f.mouthAt!=null&&<>
            <Row label="最長斜向直河段">{marker(f.diagonalAt,f.diagonal+' 步')}</Row>
            <Row label="最大河口集水區">{marker(f.mouthAt,format(f.catchment)+' 格')}</Row>
          </>}
          <Row label="最長平直海岸">{marker(f.coastAt,f.shore+' 格')}</Row>
          <Row label="最大山峰方塊">{marker(f.peakAt,f.summit+' × '+f.summit)}</Row>
          <Row label="最大山地方塊">{marker(f.mountainAt,f.mountain+' × '+f.mountain)}</Row>
        </div>
      </Section>}
      {!!t.big?.length&&<Section title="大型島嶼" collapsed>
        {t.big.map((island,i)=><div key={i}>
          {marker(island.i,'島 '+(i+1))}　{marker(island.anchor,'所屬大陸')}
          {!island.intact?<p>原島已分裂或接壤。</p>:<>
            <Row label="面積">{format(island.area)} 格</Row>
            <Row label="占所屬大陸">{percent(island.ratio)}</Row>
            <Row label="最大相連土壤">{format(island.patch)} 格</Row>
            {Number.isFinite(island.gap)&&<Row label="距最近大陸">{island.gap} 格水域</Row>}
            <p>{island.port?'腹地可步行至外海岸':'腹地未連到外海岸'}</p>
          </>}
        </div>)}
      </Section>}
    </div>
  </>
}
