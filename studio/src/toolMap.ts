import type { Point } from './viewport/camera'
import type { Overlay } from './viewport/paint'

// 編輯器接上同一個視窗。變更工具或暫存圖層時，不換掉畫布或相機。
export interface ToolMap {
  layers?: {id:string,label:string}[]
  render?: (layer:string)=>HTMLCanvasElement|null|undefined
  legend?: (layer:string)=>string|undefined
  describe?: (layer:string,index:number)=>string|undefined
  overlay?: Overlay
  onPlace?: (x:number,y:number)=>boolean|void
  onLayer?: (layer:string)=>void
  onCancel?: ()=>boolean|void
  focusCell?: Point
  placing?: boolean
  locked?: boolean
  busy?: string
}
