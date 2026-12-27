import { decode, probe } from './scoreRoutes'
import { filters, requirements, samples, type Rating, type ScoreConfig, type Summary } from './scoreTypes'
export * from './scoreTypes'
export { analyseCandidate } from './scoreMeasure'
export { validSummary, validConfig } from './scoreValidation'

export const presets={
  balanced:[20,20,20,20,20],civil:[20,35,10,15,20],land:[10,45,5,30,10],
  water:[10,10,50,20,10],strategy:[10,20,20,40,10],nature:[10,10,10,10,60],
}

function settlement(s:Summary) {
  if(!s.soil||s.coverage==='basic')return null
  const n=s.area.w*s.area.h
  return 100*(.4*Math.min(1,s.soil/(n*.5))+.35*Math.min(1,s.plain/(n*.25))+.25*s.reach)
}

function total(s:Summary,c:ScoreConfig) {
  if(s.coverage==='basic')return null
  if(c.preset==='original')return s.score
  if(c.preset==='faithful')return s.retained===null?null:100*(s.coast===null?s.retained:.6*s.coast+.4*s.retained)
  const weights=c.preset==='custom'?c.weights:presets[c.preset]
  const sum=weights.reduce((v,w,i)=>v+(s.scores[i]===null?0:w),0)
  if(!sum)return null
  let avg=weights.reduce((v,w,i)=>v+w*(s.scores[i]??0),0)/sum
  if(c.preset==='civil')avg=.5*avg+.5*(settlement(s)??0)
  return Math.max(0,avg-s.penalty)
}

export function evaluate(s:Summary,c:ScoreConfig):Rating {
  const failed:string[]=[]
  let conditions=0
  for(const k of filters){
    const min=c[k]
    if(!min)continue
    conditions++
    const [label,unit]=requirements[k]
    const v=s.coverage==='basic'&&k!=='coast'&&k!=='retained'?null:s[k]
    if(v===null){failed.push(label+' 無可比較資料');continue}
    const actual=unit==='%'?v*100:v
    if(actual+1e-8<min)failed.push(label+' '+Math.floor(actual*100)/100+unit+'，至少需 '+min+unit)
  }
  if(c.inner){
    conditions++
    if(s.coverage!=='world')failed.push('缺少全圖內海分析')
    else if(!s.inner)failed.push('未找到可通外海的內海')
  }
  const road=probe(s,'road',c.road),ship=probe(s,'ship',c.ship)
  if(c.road)conditions++
  if(c.ship)conditions++
  if(road.reason)failed.push(road.reason)
  if(ship.reason)failed.push(ship.reason)
  const score=total(s,c)
  return {total:score===null?null:Math.round(score*10)/10,conditions,matched:conditions-failed.length,
    reasons:[...new Set([...s.reasons,...failed])],road:road.steps,ship:ship.steps,get channel(){return ship.width},
    diversity:null,tags:[]}
}

const decoded=new WeakMap<Summary,Uint8Array>()
const distances=new WeakMap<Summary,WeakMap<Summary,number>>()
function sample(s:Summary){
  if(!decoded.has(s))decoded.set(s,decode(s.sample))
  return decoded.get(s)!
}
function difference(a:Summary,b:Summary) {
  const existing=distances.get(a)?.get(b)??distances.get(b)?.get(a)
  if(existing!==undefined)return existing
  const p=sample(a),q=sample(b)
  let sum=0
  for(let i=0;i<p.length;i+=2){
    const bits=p[i+1]^q[i+1]
    if(p[i]!==q[i])sum+=.6
    if(bits&3)sum+=.1
    if(bits&12)sum+=.15
    if(bits&240)sum+=.15
  }
  const na=a.area.w*a.area.h,nb=b.area.w*b.area.h
  const fraction=Math.max(...(['land','mountains','river','lake','trees','ice','soil'] as const)
    .map(k=>Math.abs(a[k]/na-b[k]/nb)))
  const d=Math.min(1,.9*sum/(samples*samples)+.1*fraction)
  if(!distances.has(a))distances.set(a,new WeakMap())
  distances.get(a)!.set(b,d)
  return d
}

type Row={id:string,summary:Summary}
export function ratings(rows:Row[],config:ScoreConfig):Record<string,Rating> {
  const result:Record<string,Rating>=Object.create(null)
  for(const {id,summary} of rows)result[id]=evaluate(summary,config)
  if(rows.length<2)return result
  // 類似候選較多時，與最近鄰的距離優先找出難以替代的地形。
  for(const a of rows){
    let closest=Infinity
    for(const b of rows)if(a!==b)closest=Math.min(closest,difference(a.summary,b.summary))
    result[a.id].diversity=Number.isFinite(closest)?closest:null
  }
  const group=rows.filter(v=>!result[v.id].reasons.length)
  function mark(label:string,get:(s:Summary,r:Rating)=>number|null){
    let best=-Infinity,winner:Row|undefined
    for(const row of group){
      const value=get(row.summary,result[row.id])
      if(value!==null&&value>best){best=value;winner=row}
    }
    if(winner)result[winner.id].tags.push(label)
  }
  mark('綜合最佳',(_,r)=>r.total)
  mark('文明發展',settlement)
  mark('陸地戰爭',s=>s.reach?s.scores[1]:null)
  mark('海洋戰爭',s=>s.open?s.scores[2]:null)
  mark('自然地理',s=>s.scores[4])
  mark('忠實還原',s=>total(s,{...config,preset:'faithful'}))
  mark('差異最大',(_,r)=>r.diversity||null)
  // 以彼此距離最遠的一對為起點，再選離兩者都遠的第三張。重複案不佔用名額。
  let pair:Row[]=[],span=0
  for(let i=0;i<group.length;i++)for(let j=0;j<i;j++){
    const d=difference(group[i].summary,group[j].summary)
    if(d>span){span=d;pair=[group[i],group[j]]}
  }
  if(pair.length){
    let third:Row|undefined,largest=0
    for(const v of group){
      const d=Math.min(...pair.map(o=>difference(v.summary,o.summary)))
      if(d>largest){largest=d;third=v}
    }
    if(third)pair.push(third)
    for(const r of pair)result[r.id].tags.push('多樣代表')
  }else if(group.length)result[group[0].id].tags.push('多樣代表')
  return result
}
