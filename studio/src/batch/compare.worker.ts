import { diffImage, drawSurface, type DrawRequest } from './compare'

self.onmessage=({data:r}:{data:DrawRequest})=>{
  try {
    const {canvas,diff}=r.reference?diffImage(r.reference,r.s,r.offsets,r.field):
      {canvas:drawSurface(r.s,r.layer),diff:undefined}
    const image=(canvas as unknown as OffscreenCanvas).transferToImageBitmap()
    self.postMessage({image,diff},{transfer:[image]})
  }catch(e){self.postMessage({error:(e as Error).message})}
}
