import {BIOME,ICE,PLANT,type Context} from './types'
import {clamp,coastDistance,geo,keyOf,mainland,noise,patch} from './landUtil'

const none=255
const candidates=geo.biomes.rows.map((_,k)=>k).filter(k=>geo.biomes.rows[k][4]>0)

// 沿相通的土壤擴散指定圖層的群系偏好，不跨海、翻山或改寫引導原件。
function hints(c:Context,ids:Uint8Array) {
  const {source,w,radius,materials,ink}=c
  const nearest=new Uint8Array(ink.length).fill(none)
  const dist=new Uint16Array(ink.length)
  const queue=new Int32Array(ink.length)
  let n=0
  for(let i=0;i<ink.length;i++)if(materials[ink[i]].soil&&ids[source[i]]!==none){
    nearest[i]=ids[source[i]]
    queue[n++]=i
  }
  for(let a=0;a<n;a++){
    const i=queue[a]
    if(dist[i]>=radius)continue
    for(const j of [i-1,i+1,i-w,i+w]){
      if(nearest[j]!==none||!materials[ink[j]].soil||Math.abs(i%w-j%w)>1)continue
      nearest[j]=nearest[i]
      dist[j]=dist[i]+1
      queue[n++]=j
    }
  }
  return {nearest,dist}
}

// 保留原有氣候資料，補上新畫地形的緯度、山地雨影和現在的河湖岸線。
function weather(c:Context,key:number) {
  const {w,h,o,z,wet,materials,ink,climate}=c
  const s=Math.min(w,h),b={w,h,s},land=mainland(c),shore=coastDistance(land,w,h)
  const types=ink.map((code,i)=>{
    const m=materials[code]
    return wet[i]|| (m.sea?0:m.mountain?m.mountain-1:m.soil?m.high?5:4:3)
  })
  const bank=geo.climate.banks(b,{wet,z,types})
  const t=new Float32Array(ink.length),moisture=new Float32Array(ink.length)
  // 地圖原先沒有氣候資料時，沿用舊版的西風與迎風坡降雨。
  for(let i=0;i<t.length;i++)t[i]=.78+.48*noise(key+40,i%w*6/s,Math.floor(i/w)*6/s)
  const rain=geo.climate.precipitation(b,land,z,t,{wind:'W',shadow:68,rainfall:100})
  for(let i=0;i<t.length;i++)if(land[i]){
    const x=i%w,y=Math.floor(i/w)
    const latitude=Math.abs(2*(y+.5)/h-1)
    const prev=climate?.heat[i]??none,humidity=climate?.rain[i]??none
    const local=clamp(1.02-.86*latitude**1.55-.63*z[i]/10000)
    const heat=prev===none?local:.69*prev/100+.31*local
    t[i]=clamp(heat+(o.temperature-50)*.012+.068*noise(key+41,5*x/s,5*y/s))
    const rainLevel=.145+.7*rain[i]/(rain[i]+.94)-.105*t[i]
    const base=humidity===none?rainLevel:.6*humidity/100+.4*rainLevel
    moisture[i]=clamp(base+(o.moisture-50)*.012+.13*noise(key+42,5*x/s,5*y/s)
      +.39*bank[i]+.085*Math.exp(-shore[i]/(.028*s)))
  }
  return {t,moisture,bank}
}

function classify(c:Context,key:number,weatherData:ReturnType<typeof weather>) {
  const {w,h,o,z,ink,pairs}=c,{t,moisture,bank}=weatherData
  const ids=new Uint8Array(c.materials.length).fill(none)
  pairs.forEach(([a,b],k)=>{ids[a]=ids[b]=k})
  const soil=ink.map(v=>ids[v])
  if(!(o.ecologyFields&BIOME)||o.biome==='existing')return soil
  const hint=o.biome==='auto'&&c.source.some(Boolean)?hints(c,ids):null
  const out=soil.slice(),scale=Math.min(w,h)*.12
  for(let i=0;i<soil.length;i++){
    // 裸低土和裸高土沒有既有群系，仍可在允許的範圍補種。
    const m=c.materials[ink[i]]
    if(!m.soil||m.special)continue
    const p=c.power(i,BIOME),x=i%w/scale,y=Math.floor(i/w)/scale
    if(!p||p<1&&patch(key+8,x,y,.38)>p)continue
    if(typeof o.biome==='number'){out[i]=o.biome;continue}
    if(hint&&hint.nearest[i]!==none&&!hint.dist[i]){out[i]=hint.nearest[i];continue}

    // 4G 群系適性，加入鄰近原群系和引導層。稀有奇幻群系只由指定來源帶入。
    let best=-Infinity
    const score=(k:number)=>{
      const row=geo.biomes.rows[k],dt=t[i]-row[1],dm=moisture[i]-row[2],dz=z[i]*.0001-row[3]
      let a=-1.65*dt*dt-(k===5?.16:1)*dm*dm-.47*dz*dz
      if(k===6)a+=.095*bank[i]-.088*clamp((z[i]-1150)/1200)-.052*(1-bank[i])
      const seed=key+71*k
      a+=o.blend*.00062*(noise(seed,x,y)+.38*noise(seed+1,3.2*x,3.2*y))
      if(k===soil[i])a+=.018
      if(k===hint?.nearest[i])a+=.46*(1-hint.dist[i]/(c.radius+1))**2
      if(a>best){best=a;out[i]=k}
    }
    for(const k of candidates)score(k)
    if(hint&&hint.nearest[i]!==none&&!geo.biomes.rows[hint.nearest[i]][4])score(hint.nearest[i])
  }
  return out
}

export function ecology(c:Context) {
  const {o,w,h,ink,materials,pairs,wet}=c
  const key=keyOf(c),s=Math.min(w,h),weatherData=weather(c,key)
  const {t,moisture}=weatherData
  const next=classify(c,key,weatherData)
  const grow=!!(o.ecologyFields&PLANT),freeze=!!(o.ecologyFields&ICE)
  let plants=0
  const additions:number[]=[]
  for(let i=0;i<ink.length;i++){
    const old=c.get(i),m=materials[old.ink]
    if(old.plant)plants++
    if(wet[i]||m.special||m.sea)continue
    const x=i%w,y=Math.floor(i/w)
    if(freeze&&(old.ink===8||old.ink===9)){
      const ice=t[i]<o.frost*.0048
      if(ice!==old.ice&&c.power(i,ICE)>=patch(key+55,x,y,s*.046))c.put(i,{...old,ice})
    }
    if(next[i]===none)continue
    const power=grow?c.power(i,PLANT):0
    // 未允許變更植被時也須保留原物種，不能只保留「有植被」這一位。
    const id=next[i]
    const speciesFixed=old.plant&&power<patch(key+54,x,y,s*.04)
    const code=speciesFixed?old.ink:pairs[id][Number(m.high)]
    let plant=old.plant
    if(power){
      const density=clamp(.67+.65*noise(key+50,x*16/s,y*16/s),.1,1.3)
      const chance=.0036*o.vegetation*density*(m.high?1.4:.83)*(.36+moisture[i])*(id===3?.5:1)
      plant=!!materials[code].plant&&!old.ice&&c.random(x,y,51)<power*chance+(old.plant?1-power:0)
    }
    if(code===old.ink&&plant===old.plant)continue
    if(c.put(i,{...old,ink:code,plant:old.plant&&plant})){
      if(old.plant&&!plant)plants--
      if(!old.plant&&plant)additions.push(i)
    }
  }
  // 先處理釋出的位置。若超量，以等機率抽樣配置剩餘名額，避免偏向地圖南側。
  let room=Math.max(0,180000-plants),left=additions.length
  if(room<left)c.warn('扣除保留的植被後，已將新植被抽樣至地圖上限 180,000 株。')
  for(const i of additions){
    const choose=c.random(i%w,Math.floor(i/w),52)*left--<room
    if(choose&&c.put(i,{...c.get(i),plant:true}))room--
  }
}
