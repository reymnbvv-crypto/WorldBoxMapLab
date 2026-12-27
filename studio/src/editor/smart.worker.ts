import { recognise } from './smart'
import type { SmartRequest } from './smartTypes'

self.onmessage=(e:MessageEvent<SmartRequest>)=>{
  try {
    const result=recognise(e.data)
    self.postMessage(result,{transfer:Object.values(result.mask).map(v=>v.buffer)})
  }catch(e){self.postMessage({error:(e as Error).message})}
}
