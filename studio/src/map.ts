import { engine, percent, selectedOf, type World, type Variant } from './engine'
import type { BiomeZone } from './settings/types'

const options = {
  terrain:'遊戲地格',relief:'地勢著色',ocean:'海洋水深',
  skeleton:'大陸骨架',outline:'半島與海灣',shore:'岸線細節',
  land:'河湖前海陸',height:'連續高度',flow:'流量與河湖',
  rain:'降雨分布',temperature:'溫度',humidity:'土壤濕度',biomes:'群系分布',plants:'植被與冰雪',
  routes:'陸路與水路',regions:'腹地與隘口',diff:'與原貌差異',
  evidence:'原始灰階／色帶',elevation:'海拔',gradient:'局部坡度',mountains:'山地分布',quality:'高度可信度',deviation:'來源高度偏差',
}

export function layersFor(world:World) {
  const {result} = world
  const v = selectedOf(world)
  const layers: (keyof typeof options)[] = ['terrain','relief','ocean']
  if (result.b.skeleton) layers.push('skeleton','outline','shore')
  layers.push('land','height','flow')
  if (v.climate) layers.push('rain','temperature','humidity','biomes','plants')
  if (v.points && v.t.road) layers.push('routes')
  if (v.analysis) layers.push('regions')
  if (result.list.length>1) layers.push('diff')
  if (v.terrain?.alt) layers.push('evidence','elevation','gradient','mountains','quality')
  if (v.terrain?.alt?.reference) layers.push('deviation')
  return layers.map(id=>({id,label:options[id]}))
}

export function describe(world:World, layer:string, x:number,y:number) {
  const v=selectedOf(world)
  const i=y*v.data.w+x
  const code=v.data.map[v.data.tiles[i]]
  const tile=engine.palette.info(code).label
  const name=tile+(v.data.ice.has(i) ? ' · 凍結' : '')
  const {climate,terrain} = v
  if (layer==='ocean') return engine.view.seaDetail(v,i)
  if (layer==='height') return '高度 '+(v.z[i]/10000).toFixed(3)
  if (layer==='flow') return '流量 '+v.q[i].toFixed(1)+(v.wet[i]?' · 河湖':'')
  const {b,shore}=world.result
  const mask=({skeleton:b.skeleton, outline:b.outline, shore,land:v.land} as Record<string, ArrayLike<number>>)[layer]
  if (mask) return mask[i]?'陸地':'水域'
  if (climate) {
    if (layer==='rain') return v.land[i]?'相對降雨 '+v.rain[i].toFixed(2):'海面'
    if (layer==='temperature') return '暖度 '+percent(climate.temperature[i])
    if (layer==='humidity') return '濕度 '+percent(climate.humidity[i])+(climate.bank[i]?' · 河岸增濕':'')
    if (layer==='plants' && v.data.plants?.[i]) return '植被 · '+engine.ecology.assets.get(code)
    if (layer==='biomes' && v.area?.lock[i]) return '已鎖定 · '+name
  }
  if (layer==='routes' && v.t.port.ports[i]) return '通海候選岸格'
  if (layer==='diff') return name+(v.types[i]!==world.result.list[0].types[i]?' · 與原貌相異':' · 未改變')
  if (terrain?.alt&&['terrain','relief','evidence','elevation','gradient','mountains','quality','deviation','heightDelta'].includes(layer)) {
    const {heights,quality,values,slope,reference,lower,upper}=terrain.alt
    const {config:c}=world.result.c.elevation as {config:{
      unit:string,palette:{type:string,min:number,max:number}[],ramps?:Record<string,unknown>
    }}
    const value=values[i],band=c.palette[value-1],q=quality[i]
    const number=(n:number)=>Number(n.toFixed(c.unit==='m'?1:5))
    const scale=c.unit==='m'?' m':'（相對）'
    if (layer==='deviation'&&v.land[i]) {
      const d=number(heights[i]-reference[i])
      return '偏差 '+(d>0?'+':'')+d+scale+' · 參考 '+number(reference[i])+' · 允許 '+number(lower[i])+'～'+number(upper[i])
    }
    const source=!q?(v.land[i]?'推估':v.seaCounts?'海底推估':'依距岸推估'):c.ramps?.[band?.type]?'漸層 · 鄰近第 '+value+' 色':
      band?'色帶 '+value+' · '+band.min+'～'+band.max:'灰碼 '+value
    const amount=(v.land[i]?'海拔 ':'水深 ')+number(v.land[i]?heights[i]:-heights[i])+scale
    if (layer==='mountains') {
      const kind=!v.land[i]?'原圖水域':v.wet[i]?'河湖':v.types[i]===8?'山峰':v.types[i]===7?'山地':'可通行陸地'
      return kind+' · '+source+' · '+amount
    }
    const extra=layer==='gradient'&&v.land[i]?' · 坡度指標 '+slope[i]:layer==='quality'?' · 可信度 '+q+'%':''
    return source+' · '+amount+extra
  }
  if (!v.land[i] && terrain?.depth) return engine.view.seaDetail(v,i)
  return name
}

export function drawOverlay(ctx: CanvasRenderingContext2D, world:World, v:Variant, layer:string,
    zones:BiomeZone[],x:number,y:number,scale:number) {
  if (layer==='routes') engine.view.overlay(ctx,v,x,y,scale)
  if (layer==='regions') engine.view.network(ctx,v,x,y,scale)
  if (layer==='skeleton') engine.view.labels(ctx,world.result,x,y,scale)
  if ((layer==='biomes'||layer==='terrain') && zones.length) {
    ctx.save()
    for (const z of zones) {
      const {color,label}=engine.palette.info(engine.biomes.codes[z.id][0])
      const cx=x+(z.x+.5)*scale,cy=y+(v.data.h-.5-z.y)*scale
      ctx.beginPath()
      ctx.arc(cx,cy,z.r*scale,0,Math.PI*2)
      ctx.fillStyle=color+'55';ctx.fill()
      ctx.setLineDash([5,3])
      ctx.strokeStyle='#0c1924';ctx.lineWidth=4;ctx.stroke()
      ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke()
      const name=label.split(' · ')[0]
      ctx.font='12px sans-serif';ctx.textAlign='center'
      const width=ctx.measureText(name).width+10
      ctx.fillStyle='#0a192c';ctx.fillRect(cx-width/2,cy-10,width,20)
      ctx.fillStyle='#fff';ctx.fillText(name,cx,cy+4)
    }
    ctx.restore()
  }
}
