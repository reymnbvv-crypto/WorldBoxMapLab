import { names } from '../editor/nature/types'
import { randomSeed } from '../engine'
import type { Plan } from '../rebuild/plan'
import type { Settings } from '../settings/types'
import type { Extension } from '../geo/extend'

export const modes={quick:'快速批量',range:'範圍隨機',cross:'組合實驗'}
export const targets={world:'整個世界',selection:'目前選區',local:'分區地理連動',nature:'自然化',expand:'自然延伸'}
export const subjects={auto:'依來源推薦',...names,all:'全部六項'}
export const levels={detail:'細節修飾',blend:'自然融合',reshape:'自由重塑'}
export type Nature={subject:keyof typeof subjects,level:keyof typeof levels}
export interface Rule {key:string,kind:'list'|'range'|'fixed',values:string}
type Field={label:string,min?:number,max?:number,options?:Record<string,string>,environment?:boolean}
const number=(label:string,min=0,max=100,environment=false):Field=>({label,min,max,environment})
const seed=(label:string,e=false)=>number(label,0,9999999,e)
export const fields:Record<string,Field>={
  ridgeSeed:seed('山脈種子'),wind:{label:'盛行風',options:{W:'西風',E:'東風',N:'北風',S:'南風'},environment:true},
  relief:number('山脈高度'),passes:number('主脊鞍部',0,5),rainSeed:seed('降雨種子'),
  density:number('支流密度'),riverWidth:number('河道筆寬',1,5),lakes:number('湖泊'),
  rainfall:number('降雨量',10,200,true),shadow:number('雨影強度',0,100,true),
  heat:number('氣溫',0,100,true),vegetation:number('植被',0,100,true),snow:number('冰雪',0,100,true),
  transition:number('群系過渡',0,100,true),climateSeed:seed('氣候種子',true),biomeSeed:seed('群系種子',true),
  plantSeed:seed('植被種子',true),latitude:{label:'緯度',options:{auto:'自動',world:'全球',tropic:'熱帶',north:'北半球',south:'南半球',polar:'極地'}},
  coastSeed:seed('岸線種子'),land:number('陸地率',10,95),count:number('主要大陸',1,5),shape:number('大陸起伏'),
  arms:number('半島與灣岸'),detail:number('岸線細節'),depth:number('海灣深入'),bridge:number('陸橋寬度',1,15),
  channel:number('海峽寬度',1,15),islandCount:number('大型島嶼',-1,4),islands:number('島嶼'),
  bay:{label:'水域格局',options:{none:'不指定',inner:'內海',double:'相對雙灣'}},
  distribution:{label:'大陸分布',options:{primary:'主次',even:'平均'}},
  style:{label:'地理風格',options:{A:'中原',B:'歐洲',C:'東亞',D:'地中海',E:'自然'}},
}
export type Values=Record<string,string|number>
export type Options={target:keyof typeof targets,mode:keyof typeof modes,plan:Plan,count:number,
  rules:Rule[],randomize:boolean,extension:Extension,nature:Nature}
export type Recipe=Pick<Options,'target'|'mode'|'plan'>&{seed:string,values:Values,extension?:Extension,nature?:Nature}
export const maxBatch=100
export const newRules=(mode:Options['mode']):Rule[]=>mode==='cross'?
  [{key:'ridgeSeed',kind:'list',values:'1001,1002,1003'},{key:'wind',kind:'list',values:'W,E'}]:
  [{key:'relief',kind:'range',values:'55,85'},{key:'density',kind:'range',values:'40,70'}]

function parse(r:Rule) {
  const field=fields[r.key]
  const list=r.values.trim().split(/[,、，\s]+/).filter(Boolean)
  if(!list.length||r.kind==='range'&&list.length!==2||r.kind==='fixed'&&list.length!==1)throw Error('請填妥「'+field.label+'」的數值。')
  const values=list.map(x=>{
    if(field.options){
      const key=Object.keys(field.options).find(k=>k===x.toUpperCase()||k===x||field.options![k]===x)
      if(!key)throw Error(field.label+' 可填 '+Object.keys(field.options).join('、'))
      return key
    }
    const n=Number(x)
    if(!Number.isInteger(n)||n<field.min!||n>field.max!)throw Error(field.label+' 須為 '+field.min+'～'+field.max+'。')
    return n
  })
  if(r.kind==='range'&&(field.options||values[0]>values[1]))throw Error(field.label+' 的區間不正確。')
  return {...r,list:[...new Set(values)]}
}

// 實驗的笛卡兒積先展開為具體參數。暫停、重試及重開工程都不再重新抽籤。
export function combinations(o:Options) {
  if(o.target==='nature'&&o.plan.keep===255)throw Error('請先解除要自然化的項目。')
  if(o.mode==='quick'||o.target==='expand'||o.target==='nature'||o.target==='local')return {count:o.count,parsed:[]}
  if(!o.rules.length)throw Error('請加入至少一個參數。')
  if(new Set(o.rules.map(r=>r.key)).size!==o.rules.length)throw Error('同一項參數請合併在一列。')
  const parsed=o.rules.map(parse)
  const count=o.mode==='cross'?parsed.reduce((n,r)=>n*r.list.length,1):o.count
  return {count,parsed}
}
export function recipes(o:Options,baseSeed:string,used=new Set<string>()):Recipe[] {
  const {count,parsed}=combinations(o)
  if(!Number.isInteger(count)||count<1||count>maxBatch)throw Error('每個來源一次可排 1～'+maxBatch+' 案，請減少組合數量。')
  used.add(baseSeed)
  return Array.from({length:count},(_,i)=>{
    const values:Values={}
    let index=i
    for(let k=parsed.length-1;k>=0;k--){
      const {list,kind,key}=parsed[k]
      if(o.mode==='cross'){
        values[key]=list[index%list.length]
        index=Math.floor(index/list.length)
      }else values[key]=kind==='range'?+list[0]+Math.floor(Math.random()*(+list.at(-1)!-+list[0]+1)):list[Math.floor(Math.random()*list.length)]
    }
    let seed=baseSeed
    if(o.target==='expand'||o.target==='nature'||o.target==='local'||o.mode==='quick'||o.mode==='range'&&o.randomize){
      while(used.has(seed))seed=randomSeed()
      used.add(seed)
    }
    const selection=o.target==='selection'||o.target==='local'
    const plan={...o.plan,selection,target:selection?'layer' as const:'base' as const,fresh:false}
    if(values.lakes!==undefined)plan.lakes=Number(values.lakes)
    return {mode:parsed.length?o.mode:'quick',target:o.target,plan,seed,values,
      ...(o.target==='nature'?{nature:{...o.nature}}:{}),
      ...(o.target==='expand'?{extension:{...o.extension,seed}}:{})}
  })
}

export function settingsFor(c:Settings,r:Recipe):Settings {
  const out={...c,seed:r.seed,environment:c.environment&&{...c.environment}}
  for(const [k,v] of Object.entries(r.values)){
    if(k==='style')out.style={...c.style,mix:['A','B','C','D','E'].map(f=>f===v?100:0),main:'auto'}
    else if(k!=='lakes')Object.assign(fields[k].environment?out.environment:out,{[k]:v})
  }
  return out
}
export function description(r?:Recipe){
  if(!r)return ''
  if(r.nature)return subjects[r.nature.subject]+' · '+levels[r.nature.level]
  if(r.extension)return '自然延伸 · 北東南西各 '+r.extension.edges.join('、')+' 區塊'
  if(r.target==='local')return targets.local
  return Object.entries(r.values).map(([key,v])=>fields[key].label+' '+(fields[key].options?.[v]??v)).join(' · ')
}

export function validOptions(o:Options){
  if(!o||!Number.isInteger(o.count)||o.count<1||o.count>maxBatch||typeof o.randomize!=='boolean'||
    !Object.hasOwn(targets,o.target)||!Object.hasOwn(modes,o.mode)||!Array.isArray(o.rules)||o.rules.length>Object.keys(fields).length||
    !o.rules.every(r=>Object.hasOwn(fields,r.key)&&['fixed','range','list'].includes(r.kind)&&typeof r.values==='string'&&r.values.length<=800)||
    !o.nature||!Object.hasOwn(subjects,o.nature.subject)||!Object.hasOwn(levels,o.nature.level)||!o.extension)return false
  const plan={...o.plan,selection:false,target:'base' as const}
  if(!validRecipe({target:'expand',mode:o.mode,values:{},seed:'驗證',extension:{...o.extension,seed:'驗證'},plan}))return false
  try{return combinations(o).count<=maxBatch}catch{return false}
}

export function validRecipe(r:Recipe) {
  if(!r||!Object.hasOwn(targets,r.target)||!Object.hasOwn(modes,r.mode)||typeof r.seed!=='string'||
    !r.seed.trim()||r.seed.length>64||!r.plan||!r.values||Object.keys(r.values).length>Object.keys(fields).length)return false
  const p=r.plan
  if(p.fresh||!['keep','terrain','rebuild'].includes(p.policy)||!['guided','faithful','free'].includes(p.mode)||
    !Number.isInteger(p.keep)||p.keep<0||p.keep>255||!['base','layer'].includes(p.target)||
    !['current','natural','legacy'].includes(p.ocean)||!['scale','frame'].includes(p.method)||
    !Number.isInteger(p.dx)||!Number.isInteger(p.dy)||!Number.isInteger(p.lakes)||p.lakes<0||p.lakes>100||typeof p.water!=='boolean'||
    p.selection!==(r.target==='selection'||r.target==='local')||p.selection&&p.target!=='layer')return false
  if((r.target==='nature')!==!!r.nature||(r.target==='expand')!==!!r.extension)return false
  if(r.nature&&(!Object.hasOwn(subjects,r.nature.subject)||!Object.hasOwn(levels,r.nature.level)||p.keep===255))return false
  if(r.target==='expand'){
    const e=r.extension
    if(!e||!Array.isArray(e.edges)||e.edges.length!==4||!e.edges.every(n=>Number.isInteger(n)&&n>=0&&n<128)||
      !['keep','seam','link'].includes(e.blend)||!['auto','land','ocean','continent','islands','mountain','custom'].includes(e.style)||
      ![e.band,e.land,e.relief,e.scale].every(n=>Number.isInteger(n)&&n>=0&&n<=100)||e.seed!==r.seed)return false
  }
  return Object.entries(r.values).every(([k,v])=>Object.hasOwn(fields,k)&&
    (fields[k].options?typeof v==='string'&&Object.hasOwn(fields[k].options!,v):Number.isInteger(v)&&+v>=fields[k].min!&&+v<=fields[k].max!))
}
