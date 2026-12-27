import { getMask, setCell, setMask, type Zone } from '../area'
import { visit } from '../constraints'
import { layerLimit } from '../layerOps'
import { reader, type Sheet, type Layer, type Tiles } from '../model'
import type { Variant } from '../../engine'
import type { Recipe, Preview } from './recipe'
export const reasons=['未指定、上方圖層','鎖定圖層','生成保護','固定筆刷','特殊地格','相依屬性衝突','植被上限']
export const views={result:'結果',original:'原圖',split:'分隔線',diff:'差異',blocked:'保護衝突',guide:'引導遮罩',height:'推估高度'}
export type View=keyof typeof views

export function install(s:Sheet,l:Layer):Sheet {
  const layers=s.layers.some(a=>a.id===l.id)?s.layers.map(a=>a.id===l.id?l:a):[l,...s.layers]
  return {...s,layers,active:l.id}
}
export function freshLayer(s:Sheet,name:string):Layer {
  const layers=new Set(s.layers.map(l=>l.name))
  let i=1
  while(layers.has(name+' '+i))i++
  return {id:crypto.randomUUID(),visible:true,locked:false,kind:'layer',parent:null,name:name+' '+i,tiles:{}}
}

export function convert(s:Sheet,v:Variant,r:Recipe,to:'zone'|'manual',fields:number) {
  const all:Tiles={}
  r.guides.forEach((m,j)=>visit(m,s.w,(i,a)=>{
    if(a!==101)return
    const k=1<<j
    setMask(all,i,s.w,getMask(all,i,s.w)|k)
  }))
  const merged=new Map<number,Tiles>()
  if(!Object.keys(all).length){
    if(!s.selection)throw Error('請先塗抹 100% 固定，或建立選區。')
    visit(s.selection,s.w,i=>setMask(all,i,s.w,fields))
  }
  if(to==='manual'){
    if(s.layers.length>=layerLimit)throw Error('目前圖層數已達上限。')
    const read=reader(s,v),l=freshLayer(s,'保留地形')
    visit(all,s.w,i=>setCell(l,i,s.w,read(i)))
    return install(s,l)
  }
  visit(all,s.w,(i,f)=>{
    if(!merged.has(f))merged.set(f,{})
    setMask(merged.get(f)!,i,s.w)
  })
  const zones:Zone[]=[...(s.zones??[])]
  for(const [fields,mask] of merged)zones.push({name:'自然化保留 '+(zones.length+1),mask,fields,enabled:true,manual:true,generation:true})
  return {...s,zones}
}

export function overlay(s:Sheet,r:Recipe,p:Preview|undefined,mode:View,fields:number) {
  if(mode!=='diff'&&mode!=='guide'&&mode!=='blocked')return
  const canvas=document.createElement('canvas'),{w,h}=s
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d')!
  const img=ctx.createImageData(w,h)
  const pixels=new Uint32Array(img.data.buffer)
  function draw(i:number,color:number){
    pixels[(h-1-Math.floor(i/w))*w+i%w]=color
  }
  if(mode==='guide') {
    const values=new Uint8Array(w*h)
    r.guides.forEach((m,j)=>{
      if(fields&(1<<j))visit(m,w,(i,value)=>{
        if(values[i]>=value)return
        values[i]=value
        draw(i,value===101?0xb45d56ff:value===1?0x996dea33:0x964bcbff)
      })
    })
  }else if(p&&mode==='diff')visit(p.diff,w,i=>draw(i,0x92e652fe))
  else if(p)visit(p.blocked,w,(i,value)=>draw(i,value&32?0xc54e46ff:0x97f98b65))
  ctx.putImageData(img,0,0)
  return canvas
}
