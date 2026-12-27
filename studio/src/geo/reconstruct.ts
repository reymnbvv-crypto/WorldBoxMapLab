import { engine } from '../engine'
import { pack, plain, setCell, setMask, type Cell } from '../editor/area'
import { inks, isHigh, isSoil, mountainGrade } from '../editor/catalog'
import { heightInk } from '../editor/brushTypes'
import { layerLimit } from '../editor/layerOps'
import type { Layer, Tiles } from '../editor/model'
import { clamp, geo, noise, patch } from '../editor/nature/landUtil'
import { analyse, biomeIds, runoff, weather } from './analysis'
import { grid, distance, type Grid } from './grid'
import { scopes, type Scopes } from './scope'
import { seams } from './seams'
import { issues, type Progress, type Request, type Result } from './types'

const grades=engine.biomes.codes.map(pair=>pair.map(code=>inks.indexOf(code)))
function terrain(old:Cell,z:number):Cell {
  const grade=heightInk(z)
  const ink=grade===5||grade===6?grades[biomeIds[old.ink]]?.[grade-5]??grade:grade
  return {...plain(ink),z,wet:0,plant:old.plant&&engine.ecology.assets.has(inks[ink]),ice:old.ice&&grade>=8}
}

function reshape(g:Grid,r:Request,a:Scopes,key:number) {
  const {w,h,z,ink,wet,land,n,read,put}=g,base=z.slice(),kind=r.repair?.kind
  // 只柔化三面臨水的低地尖角和三面環陸的淺灣。四向孤島、地峽、
  // 海峽及河口不參與。讀取舊輪廓，避免單次掃描沿海岸連鎖侵蝕。
  if(!kind&&r.options.enabled.sea&&r.options.strength){
    const coast=land.slice()
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x,p=a.power('sea',i)
      if(!p||wet[i]||z[i]>1450||(!coast[i]&&ink[i]!==3))continue
      const sides=coast[i-1]+coast[i+1]+coast[i-w]+coast[i+w]
      if(sides!==(coast[i]?1:3)||patch(key+6,x,y,4)>p)continue
      const ring=[i-w-1,i-w,i-w+1,i+1,i+w+1,i+w,i+w-1,i-1]
      if(ring.some(j=>wet[j]))continue
      let turns=0
      for(let k=0;k<8;k++)if(coast[ring[k]]!==coast[ring[(k+1)%8]])turns++
      if(turns===2)put(i,coast[i]?plain(3):terrain(read(i),240))
    }
  }
  const shore=distance(land,w)
  for(let i=0;i<n;i++){
    if(!a.codes[i]||!r.options.strength)continue
    const x=i%w,y=Math.floor(i/w)
    const neighbors=[i-1,i+1,i-w,i+w].filter(j=>j>=0&&j<n&&Math.abs(j%w-x)<2)
    if(kind){
      if(!g.focus[i])continue
      if(kind==='shore')put(i,terrain(read(i),240))
      if(kind==='strait'||kind==='traffic'){
        const j=neighbors.filter(j=>kind==='strait'?land[j]&&!wet[j]&&!mountainGrade(ink[j]):mountainGrade(ink[j])>0)
          .sort((a,b)=>base[a]-base[b]).find(j=>!g.locked[j])
        if(j!==undefined&&a.codes[j])put(j,kind==='strait'?plain(3):terrain(read(j),3500))
        else g.failed[i]=1
      }
      if(kind==='height'){
        const values=neighbors.map(j=>base[j]).sort((a,b)=>a-b)
        put(i,terrain(read(i),values[1]))
      }
      if(kind==='sink')put(i,{...plain(3),wet:2,z:z[i]})
      continue
    }
    if(!land[i]){
      const p=a.power('sea',i)
      if(p&&shore[i]<30000&&patch(key+1,x,y,6)<=p){
        const span=Math.max(2,Math.min(w,h)/72)*(1+.4*noise(key,x/16,y/16))
        const depth=shore[i]<span?3:shore[i]<3*span?2:1
        if(depth!==ink[i])put(i,plain(depth))
      }
      continue
    }
    if(wet[i]||mountainGrade(ink[i])||!a.masks.relief[i])continue
    const adj=neighbors.filter(j=>land[j]&&!wet[j])
    if(!adj.length)continue
    const local=adj.reduce((v,j)=>v+base[j],0)/adj.length
    const target=clamp(local,base[i]-1750,base[i]+1750)
    const height=Math.round(clamp(base[i]+.55*a.power('relief',i)*(target-base[i]),0,4650))
    if(Math.abs(height-base[i])>=24)put(i,terrain(read(i),height))
  }
}

type Runoff=ReturnType<typeof runoff>
// 沿已排好的下游順序增加自然支流，必須能四向接到海岸或既有河湖。
// 下游受阻時不在上游留下截斷的水路，也不把斜向河段當成相連。
function tributaries(g:Grid,r:Request,a:Scopes,f:Runoff) {
  if(r.repair||!r.options.strength||r.options.water==='keep'||!r.options.enabled.river||!g.land.includes(0))return
  const {w,wet,z,land,ink}=g
  const eligible=(i:number)=>a.masks.river[i]&&land[i]&&!wet[i]&&!mountainGrade(ink[i])&&
    (!g.touched[i]||!g.raw(g.global(i)).wet)
  const water=(level:number,type=1)=>({...plain(3),wet:type,z:level})
  for(const i of f.sequence){
    const power=a.power('river',i)
    if(!power||!eligible(i))continue
    if(f.filled[i]-z[i]>Math.max(500,980-480*power)&&f.q[i]>16){
      g.put(i,water(z[i],2))
      continue
    }
    const j=f.down[i]
    if(f.q[i]<(1.6-.6*power)*f.threshold||j>=0&&(!wet[j]||z[j]>z[i]))continue
    const c=water(z[i])
    if(!g.allowed(i,c)){g.failed[i]=1;continue}
    if(j>=0&&Math.abs(j-i)!==w&&Math.abs(j-i)!==1){
      const a=i+(j%w-i%w),b=j-(j%w-i%w)
      if(!wet[a]&&!wet[b]){
        const k=[a,b].sort((a,b)=>z[a]-z[b]).find(k=>eligible(k)&&g.allowed(k,water(z[j])))
        if(k===undefined)continue
        g.put(k,water(z[j]))
      }
    }
    g.put(i,c)
  }
}

const natural=geo.biomes.rows.map((_,i)=>i).filter(i=>geo.biomes.rows[i][4]>0)
function populate(g:Grid,r:Request,a:Scopes,f:Runoff,key:number) {
  if(!r.options.enabled.life)return
  const {w,z,ink,n,wet,read,put}=g,e=r.settings.environment
  const {temperature,humidity,bank}=weather(g,r,f)
  const original=ink.slice()
  for(let i=0;i<n;i++){
    if(!a.masks.life[i]||wet[i]||g.locked[i]===255||r.repair&&!g.focus[i])continue
    const x=i%w+f.dx,y=Math.floor(i/w)+f.dy
    const power=a.power('life',i)
    if(!power||!r.repair&&patch(key+3,x,y,9)>power)continue
    const old=read(i),t=temperature[i],moist=humidity[i]
    if(!isSoil(old.ink)){
      if(mountainGrade(old.ink)>=8)put(i,{...old,ice:t<e.snow*.0048})
      continue
    }
    const k=biomeIds[old.ink]
    let best=-Infinity,id=k
    const span=Math.max(9,.12*f.b.s)
    if(r.repair?.kind==='biome'){
      const near=[i-1,i+1,i-w,i+w].map(j=>biomeIds[original[j]]).filter(v=>v>=0)
      for(const j of near)if(near.filter(v=>v===j).length>best){best=near.filter(v=>v===j).length;id=j}
    }else if(a.masks.climate[i]||r.repair){
      for(const j of natural){
        const row=geo.biomes.rows[j]
        const score=-1.65*(t-row[1])**2-(j===5?.16:1)*(moist-row[2])**2-.47*(z[i]*.0001-row[3])**2+
          .045*noise(key+71*j,x/span,y/span)+(j===k?.018:0)+(j===6?.13*bank[i]-.052:0)
        if(score>best){best=score;id=j}
      }
    }
    const next=grades[id]?.[Number(isHigh(old.ink))]??old.ink
    const chance=.0036*e.vegetation*(isHigh(next)?1.4:.83)*(.36+moist)*(.9+.55*noise(key+4,x/7,y/7))
    const plant=engine.ecology.assets.has(inks[next])&&patch(key+5,x,y,.64)<chance
    if(!put(i,{...old,ink:next,plant})&&next!==old.ink&&plant!==old.plant){
      if(!put(i,{...old,ink:next}))put(i,{...old,plant:plant&&engine.ecology.assets.has(inks[old.ink])})
    }
  }
}

export function reconstruct(r:Request,progress:Progress):Result {
  const notes:string[]=[],impact:Tiles={},changed:Tiles={}
  const {sheet:s,options:o,page}=r
  progress(.04,'讀取可見地格與分層保護')
  const g=grid(r,notes)
  const {w,h,focus,locked,land,ink,z,wet,n,failed,global}=g
  progress(.16,'追蹤流域與盛行風')
  const f=runoff(g,r)
  if(page==='inspect'){
    progress(.56,'分析河網、氣候、腹地與五項評分')
    return {metrics:analyse(g,r,f),notes,page,impact,changed,outside:0,blocked:0}
  }
  if(s.layers.length>=layerLimit)throw Error('地理連動需要一個新圖層，請先合併或刪除圖層。')
  const a=scopes(g,r,f,notes)
  const seed=o.seed+' · '+o.reroll
  let key=0,peak=0,stream=0
  for(let i=0;i<seed.length;i++)key=(Math.imul(key,31)+seed.charCodeAt(i))|0
  for(let i=0;i<n;i++)if(a.codes[i]){
    if(locked[i]&8&&mountainGrade(ink[i]))peak++
    if(locked[i]&16&&wet[i])stream++
  }
  const priority=o.priority!=='auto'?o.priority:peak&&!stream?'mountain':stream&&!peak?'river':s.lastKind==='river'?'river':'mountain'
  const water=o.water==='auto'?priority==='river'?'carve':'detour':o.water
  if(o.enabled.range||o.enabled.river)notes.push((priority==='river'?'河流':'山脈')+'優先，'+
    (water==='keep'?'保留河道。':water==='carve'&&priority==='river'?'允許開谷。':'遇山繞行。'))
  progress(.27,'辨識山脊與河道進出口')
  const joint=seams({w,h,z,ink,wet,land,locked,down:f.down,q:f.q,range:a.masks.range,river:a.masks.river,
    strength:o.strength,priority,water,mountain:o.mountain,repair:!!r.repair,seed,
    fault:r.repair?.kind,focus,power:(i,water)=>a.power(water?'river':'range',i),
    read:g.read,allows:(i,c)=>!!a.codes[i]&&g.allowed(i,c),put:(i,c)=>!!a.codes[i]&&g.put(i,c)})
  notes.push(...joint.notes)
  for(const i of joint.blocked)failed[i]=1
  progress(.45,'融合坡度、海岸與水深')
  reshape(g,r,a,key)
  progress(.55,'重算排水、氣溫與濕度')
  const flow=runoff(g,r)
  tributaries(g,r,a,flow)
  progress(.65,'調整群系、植被與冰雪')
  populate(g,r,a,flow,key)
  let id=1
  while(s.layers.some(l=>l.id==='geo-'+id||l.recipe?.sources.includes('geo-'+id)||l.name==='地理連動 '+id))id++
  const layer:Layer={id:'geo-'+id,name:'地理連動 '+id,kind:'layer',visible:true,locked:false,parent:null,tiles:{}}
  let outside=0,blocked=0,plants=r.plants,limited=false
  for(let i=0;i<n;i++){
    const j=global(i)
    if(a.codes[i]&&(locked[i]===255||failed[i])){
      blocked++
      setMask(impact,j,s.w,4)
      if(r.repair&&focus[i]&&locked[i]===255)failed[i]=1
    }else setMask(impact,j,s.w,a.codes[i]||5)
    if(!g.touched[i])continue
    const was=g.raw(j),now=g.read(i)
    if(!was.plant&&now.plant&&plants>=180000){now.plant=false;g.put(i,now);limited=true}
    if(was.ink===now.ink&&pack(was)===pack(now))continue
    if(!a.codes[i]||!g.allowed(i,now))throw Error('結果超出允許的範圍，已停止預覽。')
    if(!focus[i])outside++
    plants+=Number(now.plant)-Number(was.plant)
    setMask(changed,j,s.w)
    setCell(layer,j,s.w,now)
  }
  if(limited)notes.push('新增植被已限制在 180,000 株以內。')
  if(r.repair)notes.unshift('只針對「'+issues[r.repair.kind]+'」預覽，請核對周圍改動。')
  progress(.83,'檢查通行、航道與接縫')
  const metrics=analyse(g,r,o.enabled.river&&!r.repair?runoff(g,r):flow)
  return {notes,impact,changed,layer,outside,blocked,metrics,page}
}
