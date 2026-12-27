import { useMemo, useState } from 'react'
import { LocateFixed } from 'lucide-react'
import { engine } from '../engine'
import { useStudio } from '../store'
import { composite } from '../editor/model'
import { getMask } from '../editor/area'
import { visit } from '../editor/constraints'
import type { Editor } from '../editor/useEditor'
import { codec, measure } from '../saves/codec'
import { Viewport } from '../viewport/Viewport'
import { views, issues, type Metrics, type View, type Issue } from './types'
import type { Geo } from './useGeo'
import css from '../Shell.module.css'

export const legend:Partial<Record<View,string>>={
  impact:'綠 原範圍　黃 銜接帶　橙 額外連動　紅 保護或受阻　灰藍 唯讀參考',
  diff:'桃紅 變更地格（含高程與生態）',problems:'橘色 診斷位置　亮黃 目前類別　白框 目前位置',
  height:'深藍 海面　綠 低地　淺褐 高山　白 山峰',slope:'相鄰四格最大高差 · 暗藍低，亮黃高',
  heat:'藍 寒冷　橙 炎熱',moisture:'褐 乾燥　青 濕潤',rain:'暗藍 少雨　亮青 多雨',
  flow:'灰藍 集水量　青 河流　藍 湖泊',routes:'綠 可通行　藍 航道　金 港口　灰 障礙',
}
const labels=['','原範圍','銜接帶','額外連動','保護或受阻','唯讀參考']
const impactColors=[0,0x36ea98,0xf7db52,0xfc8836,0xfa4564,0x394b62]
function local(m:Metrics,x:number,y:number) {
  const a=m.area,u=x-a.x,v=y-a.y
  return u>=0&&v>=0&&u<a.w&&v<a.h?v*a.w+u:-1
}
function mix(a:number,b:number,p:number){
  p=Math.min(1,Math.max(0,p))
  const c=(shift:number)=>Math.round(((a>>shift)&255)*(1-p)+((b>>shift)&255)*p)
  return c(16)<<16|c(8)<<8|c(0)
}
export function shade(m:Metrics,i:number,view:View){
  switch(view){
    case 'height':return m.z[i]===0?0x16396b:m.z[i]<5400?mix(0x419667,0xbb925f,m.z[i]/5400):mix(0xbb925f,0xffffff,(m.z[i]-5400)/6200)
    case 'slope':return mix(0x172945,0xffcf5a,Math.sqrt(m.slope[i]/4400))
    case 'rain':return mix(0x142039,0x65ffdf,m.rain[i]/2.3)
    case 'heat':return mix(0x357ac7,0xff9038,m.heat[i]/100)
    case 'moisture':return mix(0x994d20,0x43eedb,m.moisture[i]/100)
    case 'flow':return m.wet[i]===1?0x30f4fb:m.wet[i]===2?0x208cff:mix(0x0b1830,0xa2c4df,Math.log1p(m.flow[i])/8)
    case 'routes':return [0x333944,0x48bb7f,0x286dcc,0xffdb59][m.routes[i]]
    default:return 0
  }
}
export function available(g:Geo) {
  return (Object.keys(views) as View[]).filter(k=>k==='terrain'||(k==='impact'||k==='diff'?!!g.preview:!!g.result?.metrics&&(k!=='routes'||!!g.result.metrics.routes.length)))
    .map(id=>({id,label:views[id]}))
}
function render(target:ReturnType<typeof measure>,g:Geo,key:View) {
  const canvas=codec.palette.render(target)
  if(key==='terrain'||!g.result)return canvas
  const {w,h}=target,{metrics:m,impact,changed}=g.result
  const ctx=canvas.getContext('2d')!
  const image=ctx.getImageData(0,0,w,h),p=image.data
  function paint(i:number,color:number,t:number){
    const j=((h-1-Math.floor(i/w))*w+i%w)*4
    p[j]=p[j]*(1-t)+(color>>16)*t
    p[j+1]=p[j+1]*(1-t)+((color>>8)&255)*t
    p[j+2]=p[j+2]*(1-t)+(color&255)*t
  }
  if(key==='impact'){
    visit(impact,w,(i,v)=>paint(i,impactColors[v],v===5?.48:.7))
  }else{
    for(let j=0;j<p.length;j+=4){p[j]*=.48;p[j+1]*=.48;p[j+2]*=.48}
    if(key==='diff')visit(changed,w,i=>paint(i,0xff6bb8,.92))
    else if(m&&key==='problems'){
      for(const k of Object.keys(m.issues) as Issue[])for(const i of m.issues[k]!)
        if(g.preview||!g.ignored[k]?.has(i))paint(i,k===g.kind?0xffef5d:0xff7948,1)
    }else if(m){
      const a=m.area
      for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++)paint((y+a.y)*w+x+a.x,shade(m,y*a.w+x,key),.91)
    }
  }
  ctx.putImageData(image,0,0)
  return canvas
}

export function GeoViewport({editor:e}:{editor:Editor}){
  const g=e.geo,s=e.sheet!,{preview,view,result}=g,m=result?.metrics
  const [cell,inspect]=useState<{x:number|null,y:number|null,detail:string}>({x:null,y:null,detail:''})
  const {resetKey,savedView}=useStudio()
  const layers=available(g)
  const key=layers.some(l=>l.id===view)?view:'terrain'
  const target=useMemo(()=>preview?composite(preview.expanded!,e.source!):e.composed??measure(e.source!),[preview,e.composed,e.source])
  const before=useMemo(()=>preview&&key==='terrain'?codec.palette.render(preview.page==='expand'?
    composite(preview.before!,e.source!):e.composed??measure(e.source!)):undefined,[preview,e.source,e.composed,key])
  const source=useMemo(()=>render(target,g,key),[target,key,result,g.kind,g.ignored])
  const {w,h}=target
  function describe(x:number,y:number){
    const i=y*w+x,j=m?local(m,x,y):-1
    let text=engine.palette.info(target.map[target.tiles[i]]).label
    if(key==='impact')text+=' · '+(labels[getMask(result!.impact,i,w)]||'固定')
    if(key==='diff')text+=getMask(result!.changed,i,w)?' · 有變更':' · 未變更'
    if(!m||j<0)return text
    if(key==='problems')for(const k of Object.keys(m.issues) as Issue[])if(m.issues[k]?.includes(i))text+=' · '+issues[k]
    if(m.wet[j])text+=m.wet[j]===1?' · 河流':' · 湖泊'
    if(key==='routes')text+=' · '+['障礙','可通行','航道','港口'][m.routes[j]]
    if(key==='flow')text+=' · 流量 '+m.flow[j].toFixed(1)
    if(key==='slope')text+=' · 高差 '+m.slope[j]
    if(['heat','rain','moisture'].includes(key))return text+' · 溫 '+m.heat[j]+'% · 濕 '+m.moisture[j]+'% · 雨 '+m.rain[j].toFixed(2)
    return text+' · '+(m.estimated[j]?'推估':'')+'高程 '+m.z[j]
  }
  const larger=preview?.page==='expand'
  return <>
    <Viewport pan brush={{...e.input,selection:preview?.expanded?.selection??s.selection,overlay:undefined,enabled:false,interaction:undefined,onBlocked:()=>{},onSample:()=>{}}}
      source={source} before={before} comparisonLabels={['原世界','預覽']} resetKey={resetKey}
      savedView={larger?undefined:savedView??e.view.current} onView={view=>{
        if(!larger){e.view.current=view;g.returnView.current={sheet:s,view}}
      }}
      focusCell={g.focus} layer={key} layers={layers} onLayer={v=>g.setView(v as View)}
      legend={legend[key]} describe={describe} onInspect={(x,y,detail)=>inspect({x,y,detail})}
      beforeDescribe={(x,y)=>{const i=y*w+x;const prior=preview!.before!
        if(larger){
          const left=prior.ox-s.ox,bottom=prior.oy-s.oy
          if(x<left||y<bottom||x>=left+s.w||y>=bottom+s.h)return '新增範圍'
          return '原圖 · '+engine.palette.info(e.target!.map[e.target!.tiles[(y-bottom)*s.w+x-left]]).label
        }
        return '原圖 · '+engine.palette.info(e.target!.map[e.target!.tiles[i]]).label}}/>
    <footer className={css.status}>
      <span className={css.coords}><LocateFixed size={15}/> X <b id="coordX">{cell.x??'—'}</b> Y <b id="coordY">{cell.y??'—'}</b></span>
      <span id="tileInfo" className={css.tile}>{cell.detail||'拖曳平移 · 滾輪縮放'}</span>
      <span className={css.stats}>{w} × {h} 格</span>
      <span className={css.version} data-warning={g.pending}>{preview?'地理預覽':views[key]} <small>v{__STUDIO_VERSION__}</small></span>
    </footer>
  </>
}
