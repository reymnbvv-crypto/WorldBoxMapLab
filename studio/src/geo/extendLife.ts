import { engine } from '../engine'
import type { Settings } from '../settings/types'
import { baseInk, catalog, depthInk, inks, isSea } from '../editor/catalog'
import { estimatedZ, heightInk } from '../editor/brushTypes'
import { clamp, geo, noise, patch } from '../editor/nature/landUtil'
import type { Cell } from '../editor/area'
import type { Grid } from './extend'

const pairs=engine.biomes.codes.map(row=>row.map(code=>inks.indexOf(code)))
const biome=inks.map((_,ink)=>pairs.findIndex(pair=>pair.includes(ink)))

// 陸棚與河岸只需近距離資料。每格各一位元組，兩次掃描可跨區塊，無須建立整張浮點距離場。
function proximity(source:Uint16Array|Uint8Array,w:number){
  const d=new Uint8Array(source.length)
  for(let i=0;i<d.length;i++)if(!source[i])
    d[i]=Math.min(255,i%w?d[i-1]+1:255,i>=w?d[i-w]+1:255)
  for(let i=d.length-1;i>=0;i--)if(d[i])
    d[i]=Math.min(d[i],(i+1)%w?d[i+1]+1:255,i+w<d.length?d[i+w]+1:255)
  return d
}

function random(key:number,x:number,y:number){
  let a=key^Math.imul(x,131071)^Math.imul(y,5242879)
  a=Math.imul(a^(a>>>16),0x7feb352d)
  a=Math.imul(a^(a>>>15),0x846ca68b)
  return ((a^(a>>>16))>>>0)/4294967296
}

export function climate(g:Grid,settings:Settings,put:(i:number,c:Cell)=>void){
  const {w,h,key,z,wet,read,origin,o,progress}=g
  const env=settings.environment??engine.biomes.defaults
  const {from,to}=engine.climate.latitude({...settings,latitude:settings.latitude??'world'}) as {name:string,from:number,to:number}
  const s=Math.min(origin.w,origin.h),shelf=proximity(z,w),banks=proximity(wet,w)
  const shore=clamp(.055*s,6,32),reach=clamp(.042*s,4,24)
  const {seed}=engine.core as unknown as {seed:(c:Settings,name:string)=>number}
  const climateKey=seed(settings,'climate'),rainKey=seed(settings,'rain'),biomeKey=key^env.biomeSeed
  const active=geo.biomes.rows.map((row,k)=>({k,row,weight:env.weights[k]})).filter(b=>b.weight>0)
  const alongX=env.wind==='W'||env.wind==='E',reverse=env.wind==='E'||env.wind==='N'
  const cross=alongX?h:w,steps=alongX?w:h,stride=alongX?1:w
  let front=new Float32Array(cross).fill(1),next=new Float32Array(cross)
  // 與生成器使用同一盛行風及緯度基準。只保留兩條水氣前緣，讀取舊山地形成的雨影。
  for(let step=0;step<steps;step++){
    const pos=reverse?steps-step-1:step
    for(let j=0;j<cross;j++){
      const x=alongX?pos:j,y=alongX?j:pos,i=y*w+x,u=x-origin.x,v=y-origin.y
      const incoming=.7*front[j]+.15*(front[j-1]??front[j])+.15*(front[j+1]??front[j])
      let rain=0
      if(z[i]){
        const rise=step?Math.max(0,z[i]-z[i+(reverse?stride:-stride)]):0
        const variation=1+.6*noise(rainKey,u*6/s,v*6/s)+.27*noise(rainKey+1,u*15/s,v*15/s)
        next[j]=incoming*Math.exp(-1.05/s*clamp(.54+.52*variation,.42,1.8)-env.shadow*.0000035*rise)
        rain=env.rainfall/100*(.12+incoming*(.52+.52*variation)+Math.min(3.5,(incoming-next[j])*s*.29))
      }else next[j]=incoming+(1-incoming)*Math.min(.8,28/s)
      const distance=g.distance(x,y)
      if(distance>=0&&(o.blend==='keep'||(o.blend==='seam'&&distance>=o.band)||wet[i]))continue
      const old=distance>=0?read(i):undefined
      // 融合帶內緣依連續地理斑塊淡出，避開整條筆直的植被或水深分界。
      if(old&&o.blend==='seam'&&distance>o.band/2&&
        patch(key+41,u,v,7)>2*(1-distance/o.band)&&
        z[i]===(old.z??estimatedZ[baseInk(old.ink)]))continue
      const near=distance<0&&distance>=-14?
        read(clamp(y,g.bottom,g.top)*w+clamp(x,g.left,g.right)):undefined
      const c:Cell={ink:0,z:z[i]||null,wet:old?old.wet:wet[i],ice:false,plant:false}
      if(!z[i]){
        // 外海深淺取決於新海岸距離。最靠近舊圖處同時保留其淺灘與深槽。
        const rim=shore*(1+.31*noise(key+32,u/17,v/17)+.13*noise(key+33,u/4,v/4))
        let depth=shelf[i]/rim
        if(near&&!near.wet&&isSea(near.ink)){
          const fade=clamp((1+distance/14)*1.1)
          depth=Math.min(1.6,depth)*(1-fade)+[0,1.38,.65,.12][depthInk(near.ink)]*fade
        }
        c.ink=depth<.36?3:depth<1?2:1
      }else if(wet[i]){
        c.ink=near?.wet===wet[i]?depthInk(near.ink)||3:3
      }else{
        if(old&&old.z===null&&z[i]===estimatedZ[baseInk(old.ink)])c.z=null
        const latitude=Math.abs(from+(to-from)*(v+.5)/origin.h)
        const heat=clamp(1.02-.86*latitude**1.55-.63*z[i]/10000+(env.heat-50)*.012+
          .068*noise(climateKey,u*5/s,v*5/s))
        const bank=clamp(1-banks[i]/reach)
        const humid=clamp(.145+.70*rain/(rain+.94)-.105*heat+.39*bank+.13*noise(climateKey+1,u*5/s,v*5/s))
        c.ink=heightInk(z[i])
        if(c.ink===5||c.ink===6){
          const prior=near?biome[near.ink]:-1
          let score=-Infinity,choice=0
          for(const {k,row,weight} of active){
            const fit=1.65*(heat-row[1])**2+(k===5?.16:1)*(humid-row[2])**2+.47*(z[i]/10000-row[3])**2
            const value=-fit+.016*Math.log(weight)+.00041*env.transition*noise(biomeKey+k,u/14,v/14)+
              (prior===k?.29*(1+distance/14):0)+(k===6?.067*bank:0)
            if(value>score){score=value;choice=k}
          }
          const high=c.ink===6
          c.ink=pairs[choice][+high]
          const density=.0036*env.vegetation*(.5+humid)*(high?1.4:.83)
          c.plant=!!catalog[c.ink].plant&&random(key^env.plantSeed,u,v)<density
        }else if(c.ink>=8)c.ice=heat<env.snow*.0048
      }
      put(i,c)
    }
    ;[front,next]=[next,front]
    if(step%64===0)progress(.58+.4*step/steps)
  }
}
