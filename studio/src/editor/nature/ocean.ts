import {DEPTH,type Context} from './types'
import {geo,keyOf,mainland,patch} from './landUtil'

export function ocean(c:Context) {
  const {w,h,o,z,ink,materials}=c
  const land=mainland(c)
  if(!land.includes(0))return
  // 和 4E 共用歐氏距岸、陸棚、對岸、封閉水域及遠洋地貌。即使只改選區，
  // 仍須觀察整個世界，否則選區邊緣會被當成海岸或出海口。
  const seed=keyOf(c)
  const depth=geo.ocean.build({w,h,z,land,seed},{
    ...geo.ocean.defaults(),mode:'natural',shelf:o.shelf,shallow:o.shelf,
    variation:o.seaVariation,relief:o.oceanLink,link:o.oceanLink,offshore:o.trenches,
  })
  const span=Math.max(4,Math.min(w,h)*.054)
  for(let i=0;i<ink.length;i++){
    if(land[i]||materials[ink[i]].special)continue
    const to=depth[i]<=200?3:depth[i]<=2000?2:1
    const initial=materials[ink[i]].sea
    const delta=to-initial
    if(!delta)continue
    const power=c.power(i,DEPTH)
    if(!power)continue
    // 三個水深級距不可直接插值後一律取整，否則低強度完全沒有作用。
    const amount=Math.floor(Math.abs(delta)*power+patch(seed+101,i%w,Math.floor(i/w),span))
    if(amount)c.put(i,{...c.get(i),ink:initial+Math.sign(delta)*amount})
  }
}
