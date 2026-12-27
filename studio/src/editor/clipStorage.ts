import { samePalette } from './catalog'
import { engine } from '../engine'
import { inks, type Layer, type Tiles } from './model'
import { type Detail, type Zone } from './area'
import { clipBytes, stride, type Fragment } from './clip'
import { layerLimit, nameLimit } from './layerOps'
import { packProject, unpackProject } from './storage'

const format='WorldBoxMapLab.clip'
const invalid='地形片段內容無效，請檢查檔案或版本。'
function check(ok:unknown):asserts ok {
  if(!ok)throw Error(invalid)
}
const integer=(n:number,lo:number,hi:number)=>Number.isInteger(n)&&n>=lo&&n<=hi
function validName(value:string) {
  return typeof value==='string'&&value.trim()&&value.length<=nameLimit&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)
}

function pages(data:Tiles|Detail) {
  return Object.entries(data).map(([k,p])=>{
    const bytes=new Uint8Array(p.byteLength)
    if(p instanceof Uint32Array) {
      const view=new DataView(bytes.buffer)
      p.forEach((v,i)=>view.setUint32(i*4,v,true))
    } else bytes.set(p)
    return [+k,btoa(String.fromCharCode(...bytes))] as const
  })
}
function encoded(c:Fragment) {
  return {...c,format,version:2,inks,mask:pages(c.mask),
    zones:c.zones.map(z=>({...z,mask:pages(z.mask)})),
    layers:c.layers.map(l=>({...l,tiles:pages(l.tiles),detail:pages(l.detail??{})}))}
}
export async function clipFile(c:Fragment) {
  return packProject(encoded(c))
}

export async function readFragment(file:Blob):Promise<Fragment> {
  if(file.size>96*1024*1024) throw Error('地形片段超過 96 MiB。')
  const p=await unpackProject(file) as ReturnType<typeof encoded>
  check(p?.format===format&&(p.version===1||p.version===2)&&samePalette(p.inks,p.version===1))
  const {x,y,w,h,name,fields}=p
  check(validName(name)&&integer(fields,1,255)&&integer(w,1,8192)&&integer(h,1,8192)&&
    w*h<=8388608&&integer(x,0,8192-w)&&integer(y,0,8192-h))
  check(Array.isArray(p.layers)&&integer(p.layers.length,1,layerLimit)&&Array.isArray(p.zones)&&p.zones.length<=clipBytes/4096)
  const cols=stride(w)>>6,blocks=cols*Math.ceil(h/64)
  let remaining=clipBytes
  function decode(list:ReturnType<typeof pages>,size:number,accept:(k:number,page:Uint8Array)=>void) {
    check(Array.isArray(list)&&list.length<=blocks)
    const seen=new Set<number>()
    for(const row of list) {
      check(Array.isArray(row)&&row.length===2)
      const [k,code]=row
      check(integer(k,0,blocks-1)&&!seen.has(k)&&typeof code==='string'&&code.length===Math.ceil(size/3)*4)
      seen.add(k)
      remaining-=size
      check(remaining>=0)
      const raw=atob(code)
      check(raw.length===size)
      const out=new Uint8Array(size)
      for(let i=0;i<out.length;i++)out[i]=raw.charCodeAt(i)
      accept(k,out)
    }
  }
  function read(list:ReturnType<typeof pages>,within?:Tiles,ink=false) {
    const result:Tiles={}
    decode(list,4096,(k,bytes)=>{
      const dx=(k%cols)*64,dy=Math.floor(k/cols)*64
      for(let i=0;i<4096;i++) if(bytes[i]) {
        check(dx+(i&63)<w&&dy+(i>>6)<h&&(!within||within[k]?.[i])&&(!ink||bytes[i]<p.inks.length))
      }
      check(bytes.some(Boolean))
      result[k]=bytes
    })
    return result
  }
  const mask=read(p.mask),covered:Tiles={}
  check(Object.keys(mask).length)
  const ids=new Set<string>()
  let group:string|null=null
  const layers=p.layers.map((l):Layer=>{
    check(l&&validName(l.name)&&typeof l.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(l.id)&&
      !ids.has(l.id)&&(l.kind==='group'||l.kind==='layer')&&l.visible===true&&typeof l.locked==='boolean')
    ids.add(l.id)
    if(l.parent===null)group=l.kind==='group'?l.id:null
    else check(group&&l.parent===group&&l.kind==='layer')
    const tiles=read(l.tiles,mask,true),detail:Detail={}
    check((l.kind==='layer')===!!Object.keys(tiles).length)
    for(const k in tiles) {
      const page=covered[k]??(covered[k]=new Uint8Array(4096))
      for(let j=0;j<4096;j++) if(tiles[k][j]) page[j]=1
    }
    decode(l.detail,16384,(k,bytes)=>{
      check(tiles[k])
      const view=new DataView(bytes.buffer),a=new Uint32Array(4096)
      for(let i=0;i<4096;i++) {
        const d=view.getUint32(i*4,true)
        if(!d)continue
        const ink=tiles[k][i]
        check(ink&&(d>>>4)<=65536&&(!(d&1)||(!(d&2)&&!!engine.ecology.assets.get(inks[ink]))))
        a[i]=d
      }
      detail[k]=a
    })
    return {id:l.id,name:l.name,kind:l.kind,visible:true,locked:l.locked,parent:l.parent,tiles,detail}
  })
  for(const k in mask)check(mask[k].every((v,i)=>!v||covered[k]?.[i]))
  const zones=p.zones.map((z):Zone=>{
    check(z&&validName(z.name)&&integer(z.fields,1,255)&&typeof z.enabled==='boolean'&&
      typeof z.manual==='boolean'&&typeof z.generation==='boolean'&&(z.manual||z.generation))
    const region=read(z.mask,mask)
    check(Object.keys(region).length)
    return {name:z.name,mask:region,enabled:z.enabled,manual:z.manual,generation:z.generation,fields:z.fields}
  })
  return {x,y,w,h,name,fields,layers,mask,zones}
}

export const libraryBytes=96*1024*1024
export interface Asset {id:number,name:string,w:number,h:number,size:number}
function open() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('WorldBoxMapLab.clips',1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('index',{keyPath:'id',autoIncrement:true})
      req.result.createObjectStore('data')
    }
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
async function transact<T>(mode:IDBTransactionMode,run:(list:IDBObjectStore,data:IDBObjectStore,done:(v:T)=>void)=>void) {
  const db=await open()
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(['index','data'],mode)
      let value:T
      tx.oncomplete=()=>resolve(value)
      tx.onabort=()=>reject(tx.error)
      run(tx.objectStore('index'),tx.objectStore('data'),v=>{value=v})
    })
  } finally {db.close()}
}
export const listAssets=()=>transact<Asset[]>('readonly',(list,_,done)=>{
  const req=list.getAll()
  req.onsuccess=()=>done(req.result.reverse())
})
export async function storeAsset(clip:Fragment,name:string) {
  if(!validName(name))throw Error('請輸入有效的素材名稱。')
  const blob=await clipFile({...clip,name})
  const ok=await transact<boolean>('readwrite',(list,data,done)=>{
    const items=list.getAll()
    items.onsuccess=()=>{
      const used=items.result.reduce((n,a:Asset)=>n+a.size,0)
      if(used+blob.size>libraryBytes) {done(false);return}
      const key=list.add({name,w:clip.w,h:clip.h,size:blob.size})
      key.onsuccess=()=>{data.add(blob,key.result);done(true)}
    }
  })
  if(!ok)throw Error('素材庫超過 96 MiB，請先匯出再移除不需要的素材。')
}
export async function assetFile(id:number) {
  const blob=await transact<Blob>('readonly',(_,data,done)=>{
    const req=data.get(id)
    req.onsuccess=()=>done(req.result)
  })
  if(!blob)throw Error('找不到這份素材，請重新開啟素材庫。')
  return blob
}
export const removeAsset=(id:number)=>transact<void>('readwrite',(list,data)=>{
  list.delete(id)
  data.delete(id)
})
