import type { Variant } from '../../engine'
import { getMask, readLayer, type Cell } from '../area'
import { isSea, mountainGrade } from '../catalog'
import { visit } from '../constraints'
import { activeLayer, count, reader, type Brush, type Layer, type Sheet } from '../model'
import { enable } from './options'
import { initial, type Recipe } from './recipe'
import { steps, type Step } from './types'

// 只記錄真正落筆的工具。換筆色、取樣、選取其他圖層都不會蓋掉既有的判斷。
// 工程重開或遇到貼上的地形則根據實際地格推斷。
const recent=new WeakMap<Layer,Step>()
export function rememberStroke(s:Sheet,brush:Brush) {
  const layer=activeLayer(s),p=brush.precision
  if(p.mode==='mix')return
  const step=p.mode==='height'?'relief':p.mode==='depth'?(['river','lake'].includes(p.waterAction)?'river':'ocean'):
    p.mode!=='tile'?'ecology':mountainGrade(brush.ink)?'mountain':brush.ink===6?'relief':brush.ink>9?'ecology':'coast'
  recent.set(layer,step)
}

export function recommend(s:Sheet,l:Layer,seed:string,v:Variant):{recipe:Recipe;auto:boolean} {
  const recipe=initial(s,l,seed)
  const layers=s.layers.filter(a=>recipe.sources.includes(a.id))
  const last=recent.get(l)
  if(last&&layers.length&&!s.selection)return {
    recipe:{...recipe,options:{...recipe.options,enabled:enable(last)}},auto:true,
  }
  const hits=new Set<Step>()
  let sea=false,land=false,painted=false
  function sample(cell:Cell) {
    if(cell.wet){hits.add('river');return}
    if(isSea(cell.ink)){sea=true;return}
    land=true
    if(mountainGrade(cell.ink))hits.add('mountain')
    else if(cell.ink>9||cell.plant||cell.ice)hits.add('ecology')
    else if(cell.z!==null||cell.ink===6)hits.add('relief')
    else if(cell.ink===4)hits.add('coast')
  }
  for(const a of layers){
    if(!a.path&&!s.selection&&recent.has(a)){hits.add(recent.get(a)!);painted=true;continue}
    visit(a.tiles,s.w,i=>{
      if(s.selection&&!getMask(s.selection,i,s.w))return
      painted=true
      if(a.path)hits.add(a.path.kind)
      else sample(readLayer(a,i,s.w)!)
    })
  }
  if(s.selection){
    recipe.scope='all'
    if(!painted){
      recipe.sources=[]
      const read=reader(s,v,true),stride=Math.max(1,Math.ceil(count(s.selection)/8192))
      let j=0
      visit(s.selection,s.w,i=>{if(!(j++%stride))sample(read(i))})
    }
  }
  if(sea)hits.add(land||painted?'coast':'ocean')
  if(!hits.size&&land)hits.add(painted?'coast':'relief')
  if(hits.size)recipe.options={...recipe.options,enabled:enable(...steps.filter(k=>hits.has(k)))}
  return {recipe,auto:hits.size===1}
}
