import type { ReactNode } from 'react'
import { ArrowUpRight, ChartNoAxesCombined, ChevronLeft, MapPin } from 'lucide-react'
import { engine, selectedOf, format, percent, type Route, type World } from './engine'
import { measurements, recommendation, shipNote, sourceSummary } from './analysisData'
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

const islandSize = {compact:'偏小',regular:'適中',large:'偏大',giant:'巨型'}

export function Analysis({world,onClose,onLocate,onWeights,onCompare}:{
  world:World,onClose:()=>void,onLocate:(point:Point,layer:string)=>void
  onWeights?:()=>void,onCompare?:()=>void
}) {
  const {result:{c,list,pick,b}}=world
  const v=selectedOf(world)
  const {t,data,form:f}=v
  const {analysis:a,drain,islands}=measurements(v)
  const source=c.terrain ? sourceSummary(world.result,v) : null
  const stable=world.snapshot.stages.traffic>=3
  const preInvalid=stable&&v.points&&v.before&&(!v.before[v.points[0]]||!v.before[v.points[1]])
  const outlet=drain?.basins.find(item=>item.region===c.focus-1)
  const omitted=(outlet?.expected??0)-(outlet?.visible??0)
  const {choose,layer}=useStudio()
  const weights=a ? engine.styles.priorities(c.style).slice() : []
  if (a && c.mode==='land') weights[1]*=3
  if (a && c.mode==='water') weights[2]*=3
  function marker(index:number|undefined,label?:string,layer='terrain') {
    if (index==null || index<0 || index>=data.tiles.length) return '—'
    const x=index%data.w, y=Math.floor(index/data.w)
    return <button className={css.mark} data-cell={index} title={'定位至 ('+x+', '+y+')'} onClick={()=>onLocate({x,y},layer)}>
      {label??x+', '+y}<ArrowUpRight size={13}/></button>
  }
  const n=a?.network, sea=a?.sea
  const fixed=n?.comparable!=null
  return <>
    <div className={shell.title}><ChartNoAxesCombined/>分析評分<button onClick={onClose}><ChevronLeft/>返回</button></div>
    <div className={shell.scroll+' '+css.analysis}>
      {list.length>1&&<div id="variants" className={css.options}>
        {list.map(option=><button key={option.id} data-variant={option.id} aria-pressed={v===option} onClick={()=>choose(option.id)}>
          <span>{engine.generate.names[option.id]}
            <small>{option.reasons.length?'未達條件':pick===option?(c.mode==='natural'?'採用':'建議'):
              option.identical?(option.id==='channel'&&option.analysis?.sea?.valid?'原貌已通航':'同原貌'):''}</small>
            <b>{option.reasons.length?'—':option.score?.toFixed(1)??'—'}</b></span>
          <span>陸路 {steps(option.t.road)}　水路 {steps(option.t.ship)}</span>
        </button>)}
        <p id="recommendation">{recommendation(world.result)}</p>
        {!!v.reasons.length&&<p className={css.problem}>此案僅供比較，無法匯出。{v.reasons.join('、')}</p>}
      </div>}
      {v.report&&<Section title="生成底圖 · 評分明細">
        <div className={css.scores} id="worldScores">
          {v.report.scores.map((value,i)=><div key={i}>
            {engine.styles.axes[i]}<div className={css.track}><i style={{width:(value??0)+'%'}}/></div>
            <b>{value??'—'}</b>
          </div>)}
        </div>
        <Row label="綜合分數">{v.report.score??'—'}</Row>
        <p>陸地率與大陸數偏差扣 {v.report.penalty.toFixed(1)} 分。交通依目前底圖的陸塊與通海測點評估。</p>
        {v.reasons.map(r=><p className={css.problem} key={r}>{r}</p>)}
        <button className={css.mark} id="adjustScore" onClick={onWeights}>調整權重<ArrowUpRight size={13}/></button>
      </Section>}
      {a&&<Section title={engine.styles.labels[engine.styles.lead(c.style)]+'型 · 評分明細'}>
        <div className={css.scores}>
          {a.scores.map((value,i)=><div key={i}>
            {engine.styles.axes[i]}<div className={css.track}><i style={{width:(value??0)+'%'}}/></div>
            <b>{value??'—'}</b><small>× {weights[i]}</small>
          </div>)}
        </div>
        <p>右欄為權重。大陸數和陸地率偏差扣 {v.penalty?.toFixed(1)} 分。可以在「風格」調整權重。</p>
        {onWeights&&<button className={css.mark} id="adjustScore" onClick={onWeights}>調整權重<ArrowUpRight size={13}/></button>}
      </Section>}
      {v.points&&<div className={css.switch}>
        {[['terrain','遊戲地格'],['routes','測線'],...(a?[['regions','腹地']]:[]),['diff','差異']].map(([id,text])=>
          <button key={id} aria-pressed={layer===id} onClick={()=>useStudio.setState({layer:id})}>{text}</button>)}
      </div>}
      <Section id="trafficReport" title={source?'匯入世界 · 地形摘要':'全圖交通'}>
        {source&&<div>
          <p>以下數據量測目前的生成底圖，不包含獨立手繪圖層。</p>
          <Row label="地圖尺寸">{data.w} × {data.h} 格</Row>
          <Row label="來源陸地">{format(t.landTotal)} 格</Row>
          <Row label="高度來源">{source.height}</Row>
          <Row label="水深來源">{source.depth}</Row>
        </div>}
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
          {!j&&<Row label="開河前">{v.pre?steps(v.pre):preInvalid?'測點不符':'未連通'}</Row>}
          {!j&&t.banks&&<Row label="兩端可達格數">{t.banks.map(format).join(' / ')}</Row>}
          <Row label="可通行方形寬度">{width(r.width)}</Row>
          {!r.unavailable&&<Row label="測點">{marker(v.points?.[2*j],undefined,'routes')}　{marker(v.points?.[2*j+1],undefined,'routes')}</Row>}
          {!j&&v.cut!=null&&v.cut>=0?<p>按流量由大到小加入水格，陸路首斷於 {marker(v.cut,undefined,'routes')}。</p>:
            (j?v.shipBlock:v.landBlock)!=null&&<Row label={j?'海峽直航受阻':'陸橋路線受阻'}>{marker(j?v.shipBlock:v.landBlock,undefined,'routes')}</Row>}
          {j===1&&stable&&shipNote(r)&&<p>{shipNote(r)}</p>}
          {r.invalid&&<p>測點落在不適用的地格，無法比較這對測點。</p>}
        </div>)}
        <p>四向移動估算，避開山地和山峰，水深不限。方形寬度允許繞路。兩端在同區時，可達格數相同。實際通行和建港仍待遊戲驗證。</p>
        {onCompare&&<button className="secondary" id="compareGenerated" onClick={onCompare}>與遊戲重存檔逐格比對</button>}
      </Section>
      {!!b.plans?.length&&a&&<Section id="corePlans" title="成圖核心參數" collapsed>
        <table className={css.plans}>
          <thead><tr>{['核心','灣岸','山勢','平原','集水'].map(name=><th key={name}>{name}</th>)}</tr></thead>
          <tbody>{b.plans.map((plan,i)=><tr key={i}><th scope="row">{i+1}</th>
            {[plan.coast,plan.mountain,plan.plain,plan.runoff].map((n,j)=><td key={j}>{n.toFixed(2)}</td>)}
          </tr>)}</tbody>
        </table>
        <p>核心編號依生成骨架排列。灣岸、山勢與集水為倍率，平原為 0 到 1 的平坦程度。</p>
        <button className="secondary" id="showCores" onClick={()=>useStudio.setState({layer:'skeleton'})}>查看骨架</button>
      </Section>}
      {n&&a&&<Section id="networkReport" title="腹地與戰略隘口" collapsed>
        <div>
          <Row label="最大腹地占土壤">{percent(a.plain.share)}</Row>
          <Row label="中型腹地">{a.plain.medium} 處</Row>
          <Row label="連通測線">{n.connected} / {n.links.length} 條</Row>
          {fixed&&<Row label="中斷 / 端點失效">{n.links.length-n.connected-(n.invalid??0)} / {n.invalid??0} 條</Row>}
          {fixed&&<Row label="三案均可量測">{n.comparable} 條</Row>}
          <Row label="河湖切斷">{n.lost} 條</Row>
        </div>
        {n.centers.some(p=>p.origin!=null)&&<div>
          <p>部分原點失效，三案改用同一腹地的共用點。</p>
          {n.centers.map((p,i)=>p.origin!=null&&<div key={i} className={css.row}>
            {marker(p.origin,'P'+(i+1)+' 原點','regions')} → {marker(p.i,'共用點','regions')}
          </div>)}
        </div>}
        {n.links.length>0?<div>
          <p>P 點為平原內部測點。步數比較開河前與成圖。</p>
          {n.links.map((link,i)=><div key={i} className={css.row}>
            {marker(n.centers[link.a].i,'P'+(link.a+1)+' → P'+(link.d+1),'regions')}
            <span>{fixed&&link.invalid&&link.pre==null?'端點失效':(link.pre??'中斷')+' → '+(link.invalid?'端點失效':link.route?.steps??'中斷')}
              {link.comparable===false?' · 不計分':''}</span>
          </div>)}
        </div>:<p>沒有適合比較的腹地對。</p>}
        {n.pass&&<p>模擬封閉 {marker(n.pass.pos,'P'+(n.pass.a+1)+'–P'+(n.pass.d+1)+' 間 '+n.pass.span+' 格隘口','regions')} 後，
          陸路從 {n.pass.steps} 步變為{n.pass.alternate==null?'中斷':n.pass.alternate+' 步'}。僅在分析副本模擬。</p>}
      </Section>}
      {sea&&<Section id="inlandReport" title="內海與出口" collapsed>
        <p>{sea.valid?'內海通外海，封口後面積 '+format(sea.area)+' 格。':fixed&&!sea.enclosed?
          '封口未隔開水域，出口無法判定。':sea.mouth?'可通外海，封口後未符合內海條件。':'內海未通外海。'}</p>
        {sea.exits&&<div>
          <Row label="環海主要大陸">{sea.shores} 塊</Row>
          <Row label="內海島嶼">{sea.innerIslands} 座</Row>
          <Row label="內海出口">{sea.outlets} 處</Row>
          {sea.coastalReach!=null&&<Row label="相通沿岸陸路最大覆蓋">{percent(sea.coastalReach)}</Row>}
          <p>分別封住其他出口，量測本口連接內外海的寬度。</p>
          {sea.exits.map((exit,i)=><div key={i}>
            <Row label={'出口 '+(i+1)}>{marker(exit.i,exit.valid?width(exit.width):fixed&&!sea.enclosed?'無法判定':'中斷','regions')}</Row>
            {exit.alternate&&<p>封住此口仍有替代航線。</p>}
            {exit.gap!=null&&<p>封口檢查已補入 {marker(exit.gap,'岸邊一格','regions')}，地圖維持原樣。</p>}
          </div>)}
        </div>}
      </Section>}
      <Section id="landReport" title="大陸與河網">
        <div>
          <Row label="成圖陸地率">{percent(v.ratio)}</Row>
          {!source&&<Row label="目標陸地率">{c.land}%</Row>}
          <Row label="河湖前陸地率">{percent(t.landTotal/data.tiles.length)}</Row>
          <Row label="大陸門檻 5 / 10 / 15%">{t.counts.join(' / ')} 塊</Row>
          <Row label="次要島嶼">{t.islands} 座</Row>
          {t.offshore!=null&&<Row label="外海離島 / 最大面積">{t.offshore} 座 / {format(t.offshoreMax??0)} 格</Row>}
          {t.placed!=null&&<Row label="島群生成新增">{t.placed} 座</Row>}
          {t.islandSoil!=null&&<Row label="小陸塊土壤">{format(t.islandSoil)} 格</Row>}
          {t.edges&&v.lakeDepth!=null&&<Row label="湖面填高門檻">{v.lakeDepth}／萬</Row>}
          {v.edits!=null&&<Row label="與原貌相異">{format(v.edits)} 格</Row>}
          <Row label="成河流量門檻">{Number.isFinite(v.threshold)?Math.round(v.threshold):'關閉'}</Row>
          {v.suppressed!=null&&<Row label="保留陸橋省略的河格">{v.suppressed} 格</Row>}
          {drain&&<Row label="最長連續河段">{drain.longest} 格</Row>}
          {a&&outlet&&<Row label={'指定盆地 · 核心 '+c.focus}>{a.basin?'有排水出口':'未達檢查條件'}</Row>}
          {omitted>0&&<p>陸橋保護使盆地下游省略 {omitted} 格。</p>}
          <Row label="植被">{format(data.plantCount??0)} 筆</Row>
          <Row label="冰雪">{format(data.ice.size)} 格</Row>
        </div>
        {t.shares?.length>0&&<p>前五大陸塊占比　{t.shares.map(percent).join('、')}</p>}
        {t.edges&&<p>河湖前沿邊界最長連續接壤<br/>{t.edges.map((e,i)=>engine.atlas.sides[i]+' '+e.max+' 格').join('　')}
          {t.neck&&'。主體有狹窄陸帶。'}</p>}
        {v.identical&&<p>本案遊戲地格及凍結狀態與原貌相同。</p>}
        {t.edges&&Math.abs(v.ratio*100-c.land)>3&&<p className={css.problem}>實際陸地率偏離目標超過 3 個百分點，請檢查河湖、通道與邊界條件。</p>}
      </Section>
      {f&&<Section id="formReport" title="地形檢查" collapsed>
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
        <p>點數字可在遊戲地格定位。河段沿中心線計算，排除湖面。集水區含未畫成河流的上游地格。海岸採開河前海陸分界，山地方塊量最厚處。</p>
      </Section>}
      {islands&&<Section id="islandReport" title="大型島嶼與氣候" collapsed>
        <p>{engine.climate.latitude(c).name} · {islands.length?'島嶼面積按河湖前陸塊計，腹地按成圖計。':'本圖沒有規劃大島。'}</p>
        {islands.map((island,i)=><div key={i}>
          {marker(island.i,'島 '+(i+1)+' · '+islandSize[island.size])}　{marker(island.anchor,'所屬大陸')}
          {!island.intact?<p>原島已分裂或接壤。</p>:<>
            <Row label="面積">{format(island.area)} 格</Row>
            <Row label="占所屬大陸">{(100*island.ratio).toFixed(2)}%{!island.range&&'（超出規劃範圍）'}</Row>
            <Row label="最大相連土壤">{format(island.patch)} 格 · {Math.round(100*island.patch/island.area)}%</Row>
            {Number.isFinite(island.gap)&&<Row label="距最近大陸">{island.gap} 格水域</Row>}
            <p>{island.port?'腹地可步行至外海岸':'腹地未連到外海岸'}</p>
          </>}
        </div>)}
      </Section>}
    </div>
  </>
}
