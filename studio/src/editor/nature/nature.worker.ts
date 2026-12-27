import { generate, type Request, type Progress } from './generate'

const send=(data:Progress)=>self.postMessage(data)
self.onmessage=({data}:{data:Request})=>{
  try {
    for(let k=0;k<data.total;k++)send({value:generate(data,k,send)})
  } catch(e) {send({error:(e as Error).message})}
}
