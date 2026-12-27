import { engine, selectedOf, type World } from '../engine'
import { groundInk, usesSource, type Sheet, type Tiles } from '../editor/model'
import { setMask } from '../editor/area'

export function oldLocks(s:Sheet,world:World,keep:string) {
  const saved=keep==='selection'?s.selection:s.named?.[Number(keep.slice(1))]?.mask
  const mask:Tiles={}
  if(keep&&saved)for(const k in saved)mask[k]=saved[k].slice()
  const workshop=world.snapshot.settings.workshop as {guards?:unknown[]}|undefined
  const forms=world.result.forms as {locked:boolean,body:number[]}[]|undefined
  if(usesSource(s)&&(workshop?.guards?.length||forms?.some(f=>f.locked))){
    const {data}=selectedOf(world)
    const api=engine as unknown as {remodel:{mask:(g:{w:number,h:number},guards:unknown[])=>Uint8Array}}
    const fixed=api.remodel.mask(data,workshop?.guards??[])
    for(const f of forms??[])if(f.locked)for(const i of f.body)fixed[i]=1
    for(let i=0;i<fixed.length;i++)if(fixed[i]){
      const x=i%data.w+s.ox,y=Math.floor(i/data.w)+s.oy,j=y*s.w+x
      if(x>=0&&y>=0&&x<s.w&&y<s.h&&!groundInk(s,j))setMask(mask,j,s.w)
    }
  }
  return Object.keys(mask).length?mask:undefined
}
