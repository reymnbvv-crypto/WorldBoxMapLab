import { setMask, type Cell } from '../editor/area'
import { heightInk, topZ } from '../editor/brushTypes'
import type { Tiles } from '../editor/model'
import { clamp, noise } from '../editor/nature/landUtil'
import type { Grid } from './extend'

function smooth(t:number){
  const v=clamp(t)
  return v*v*(3-2*v)
}

// 沿邊取樣海岸和山脊。以內側剖面與邊界的位移估計走向，避免把最後一排垂直複製到新區域。
function profile(g:Grid,horizontal:boolean,high:boolean) {
  const {left,right,bottom,top,w,z}=g
  const start=horizontal?(high?top:bottom)*w+left:bottom*w+(high?right:left)
  const step=horizontal?1:w,inward=(high?-1:1)*(horizontal?w:1)
  const last=horizontal?right-left:top-bottom
  const slopes=new Float32Array(last+1)
  const at=(j:number,d=0)=>z[start+step*clamp(j,0,last)+d*inward]
  for(let j=0;j<=last;j++){
    let score=Infinity
    for(let shift=-6;shift<=6;shift++){
      let cost=100*Math.abs(shift)
      for(let k=-4;k<=4;k++){
        const a=at(j+k),b=at(j+k+shift,8)
        cost+=!!a===!!b?Math.abs(a-b):6000
      }
      if(cost<score){
        score=cost
        slopes[j]=-shift/8
      }
    }
  }
  return (pos:number,d:number,drift:number)=>{
    const j=clamp(pos,0,last)
    const slope=(slopes[j]+slopes[Math.min(j+2,last)]+slopes[Math.max(0,j-2)])/3
    const t=pos+(d-1)*(drift-slope)
    const p=Math.floor(t)
    // 海平面以負值參與混合，避免陸地和海洋相接時形成直線。
    const a=at(p)||-2400,b=at(p+1)||-2400
    return a+(b-a)*(t-p)
  }
}

export function relief(g:Grid,locked:(i:number,c:Cell)=>number,blocked:Tiles) {
  const {w,h,key,span,z,wet,left,right,top,bottom,inside,o,origin,progress}=g
  const north=profile(g,true,true),south=profile(g,true,false)
  const east=profile(g,false,true),west=profile(g,false,false)
  const {style}=o
  const scale=span*(style==='custom'?.32+.014*o.scale:style==='islands'?.38:1)
  const strength=style==='mountain'?1.55:style==='custom'?o.relief/50:style==='islands'?.57:.92
  const bias=style==='land'||style==='mountain'?.33:style==='ocean'?-.74:
    style==='islands'?-.22:style==='custom'?(o.land-50)*.024:0
  const reach=style==='continent'?18:clamp(span*.64,24,62)
  // 與圖層相同的 64 格分區。所有座標以最初世界為基準，不因分區或擴充順序重新取種。
  for(let y0=0;y0<h;y0+=64){
    for(let x0=0;x0<w;x0+=64){
      if(inside(x0,y0))continue
      for(let y=y0;y<y0+64;y++)for(let x=x0;x<x0+64;x++){
        const u=x-origin.x,v=y-origin.y,i=y*w+x
        const dx=Math.max(0,left-x,x-right),dy=Math.max(0,bottom-y,y-top)
        const d=Math.sqrt(dx*dx+dy*dy)
        const p=(.86*u-.51*v)/scale,q=(.51*u+.86*v)/scale
        const a=p+.24*noise(key,p*1.6,q*1.6),b=q+.24*noise(key+1,p*1.6,q*1.6)
        const detail=noise(key+6,p*11,q*11)
        const regional=.68*noise(key+2,a,b)+.32*noise(key+3,a*2.3,b*2.3)+.14*noise(key+4,p*5,q*5)
        let land=regional+.074*detail+.032*noise(key+5,.43*u,.43*v)+bias
        if(style==='continent'){
          const distance=d*(1+.23*noise(key+10,p,q))
          land+=-.83+1.24*smooth((distance-21)/21)-.33*smooth((distance-62)/34)
        }
        let anchor=0,influence=0
        if(d<reach*1.45){
          const drift=.52*noise(key+7,p*2,q*2)+.16*detail
          if(dx)anchor+=(x<left?west:east)(y-bottom,d,drift)*dx
          if(dy)anchor+=(y<bottom?south:north)(x-left,d,drift)*dy
          anchor/=dx+dy
          influence=1-smooth((d-1)/(reach*(1+.33*noise(key+8,p*2,q*2))))
          const shore=anchor<=0?-.42-.18*clamp(-anchor/2400):.24+.43*clamp(anchor/4000)
          land=land*(1-influence)+shore*influence
        }
        if(land<=0)continue
        // 曲折的主脊與短支脈相交，海岸往內漸升；靠近原邊界時沿用已知高程。
        const ridge=1-Math.abs(noise(key+11,a*2.4,b*1.45))
        const branch=1-Math.abs(noise(key+12,b*3.4,a*5.6))
        const mass=clamp(.44+.62*noise(key+13,a*1.5,b*1.5)+(style==='mountain'?.31:0))
        const rock=mass*strength*(8000*ridge**4+3900*branch**5+800*detail)
        const height=130+Math.min(1,land)*(2350+rock)+smooth(land/.28)*(640+rock*.46)
        const follow=anchor>4650?influence**.64:influence
        z[i]=Math.round(clamp(height*(1-follow)+Math.max(1,anchor)*follow,1,topZ))
      }
    }
    progress(.08+.32*(y0+64)/h)
  }
  // 融合只修順伸出邊界的坡度，保留原海岸與水系。不可動的格仍參與後續降雨模擬。
  if(o.blend==='keep')return
  for(let y=bottom;y<=top;y++)for(let x=left;x<=right;x++){
    const i=y*w+x,d=g.distance(x,y)
    if(d>=o.band||!z[i]||wet[i])continue
    const facing=x-left===d&&left?-1:right-x===d&&right<w-1?1:y-bottom===d&&bottom?-w:w
    const next=z[i+facing*(d+1)]
    if(!next)continue
    const target=Math.round(z[i]+(next-z[i])*.38*(1-smooth(d/o.band)))
    const c=g.read(i),fields=locked(i,c)
    if(fields&(2|8|32|64|128)&&target!==z[i]){
      if(fields===255||fields&2||heightInk(target)!==heightInk(z[i])){
        setMask(blocked,i,w)
        continue
      }
    }
    z[i]=target
  }
}
