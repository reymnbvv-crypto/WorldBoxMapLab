import type { Layer, Tiles, Sheet } from './model'
export interface Cell {
  ink:number // 1~3 深海、近海、淺水，4沙，5、6土，7~9山，10～53 其他群系，54～94 其他樣本
  z:number|null // 生成或筆刷高程，單純地格可能沒有數值
  wet:number|null // 0 無、1/2 河湖，直接繪製地格時無此資料
  plant:boolean
  ice:boolean
}
export const fields=['海陸','高度','水深','山脈','水系','群系','植被','冰雪']
export interface Zone {
  name:string
  mask:Tiles
  fields:number // 依 fields 列表 1 2 4 8 16 32 64 128，255 全部
  manual:boolean
  generation:boolean
  enabled:boolean
}
export type Detail=Record<number,Uint32Array>
export function plain(ink:number):Cell {
  return {ink,z:null,wet:null,plant:false,ice:false}
}
export function block(i:number,w:number) {
  return (Math.floor(i/w)>>6)*(w>>6)+((i%w)>>6)
}
export function slot(i:number,w:number) {
  return (Math.floor(i/w)&63)*64+(i%w&63)
}
export function getMask(mask:Tiles,i:number,w:number) {
  return mask[block(i,w)]?.[slot(i,w)]??0
}
export function setMask(mask:Tiles,i:number,w:number,value=255) {
  const k=block(i,w)
  const page=mask[k]??(mask[k]=new Uint8Array(4096))
  page[slot(i,w)]=value
}
export function pack(c:Cell) {
  return Number(c.plant)+2*Number(c.ice)+4*((c.wet??-1)+1)+16*((c.z??-1)+1)
}
export function unpack(ink:number,d:number):Cell {
  return {ink,z:d>>4?(d>>4)-1:null,wet:d&12?((d>>2)&3)-1:null,plant:!!(d&1),ice:!!(d&2)}
}
export function readLayer(l:Layer,i:number,w:number) {
  const k=block(i,w), j=slot(i,w)
  const ink=l.tiles[k]?.[j]
  if(ink)return unpack(ink,l.detail?.[k]?.[j]??0)
}
// 只用於新配置的圖層，不可修改歷史。
export function setCell(l:Layer,i:number,w:number,c:Cell) {
  const k=block(i,w), j=slot(i,w)
  setMask(l.tiles,i,w,c.ink)
  const d=pack(c)
  if (d||l.detail?.[k]) {
    const detail=l.detail??(l.detail={})
    const page=detail[k]??(detail[k]=new Uint32Array(4096))
    page[j]=d
  }
}
const cache=new WeakMap<Zone[],Partial<Record<'manual'|'generation',Tiles>>>()
export function limits(s:Sheet,mode:'manual'|'generation'='manual'):Tiles {
  if(!s.zones)return {}
  const record=cache.get(s.zones)??{}
  const cached=record[mode]
  if (cached)return cached
  const result:Tiles={}
  for(const z of s.zones) if(z.enabled&&z[mode]) {
    for(const k in z.mask) {
      const source=z.mask[k], out=result[k]??(result[k]=new Uint8Array(4096))
      for(let j=0;j<4096;j++) if(source[j])out[j]|=z.fields
    }
  }
  record[mode]=result
  cache.set(s.zones,record)
  return result
}
