import { merge } from './mergeTerrain'
import type { MergeJob, Message } from './mergeSpec'

const send=(message:Message)=>self.postMessage(message)
self.onmessage=({data}:MessageEvent<MergeJob>)=>{
  try {
    send({review:merge(data,progress=>send({progress}))})
  } catch(e){send({error:(e as Error).message})}
}
