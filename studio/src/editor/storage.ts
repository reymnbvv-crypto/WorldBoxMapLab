// 檔案上限以解壓後的 UTF-8 位元組計。限制每次送入的壓縮資料，避免一次膨脹整份檔案。
const limit = 192 * 1024 * 1024
const tooLarge = '工程內容超過 192 MiB，請減少圖層或另存較小的工程。'

export async function packProject(value:unknown):Promise<Blob> {
  const json = JSON.stringify(value)
  if (!json) throw Error('無法建立工程檔。')
  if (json.length > limit) throw Error(tooLarge)
  const raw = new Blob([json], {type:'application/json'})
  if (raw.size > limit) throw Error(tooLarge)
  if (typeof CompressionStream === 'undefined') return raw
  return new Response(raw.stream().pipeThrough(new CompressionStream('gzip')), {
    headers:{'Content-Type':'application/gzip'},
  }).blob()
}

export async function unpackProject(blob:Blob):Promise<unknown> {
  // gzip 壓縮無法縮小的資料時也有少量封裝成本。
  if (blob.size > limit + 1024 * 1024) throw Error('工程檔過大，無法開啟。')
  const header = new Uint8Array(await blob.slice(0,2).arrayBuffer())
  const gzip = header[0] === 0x1f && header[1] === 0x8b
  if (gzip && typeof DecompressionStream === 'undefined') throw Error('此瀏覽器無法解壓縮工程檔，請更新瀏覽器。')
  if (!gzip && blob.size > limit) throw Error(tooLarge)
  let offset = 0
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      if (offset >= blob.size) return controller.close()
      const next = await blob.slice(offset, offset + 32768).arrayBuffer()
      offset += next.byteLength
      controller.enqueue(new Uint8Array(next))
    },
  })
  const reader = (gzip ? source.pipeThrough(new DecompressionStream('gzip')) : source).getReader()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  let size = 0, text = ''
  try {
    while (true) {
      const {done,value} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw Error(tooLarge)
      text += decoder.decode(value,{stream:true})
    }
    return JSON.parse(text + decoder.decode())
  } catch (e) {
    await reader.cancel().catch(()=>{})
    if (size > limit) throw e
    throw Error('無法解讀工程檔，請確認檔案完整且格式正確。')
  }
}

export interface Version {
  id: number
  kind: 'auto'|'named'
  title: string
  project: string
  time: number
  size: number
}

// 清單與工程分開，瀏覽版本時不必載入所有大檔。寫入與淘汰屬於同一筆交易。
function openBackups() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    if (!globalThis.indexedDB) throw Error('此瀏覽器無法儲存本機備份，請直接下載工程檔。')
    const request = indexedDB.open('WorldBoxMapLab.projects',1)
    request.onupgradeneeded = ()=>{
      const db = request.result
      const list = db.createObjectStore('versions',{keyPath:'id',autoIncrement:true})
      list.createIndex('kind','kind')
      db.createObjectStore('files')
    }
    request.onsuccess = ()=>resolve(request.result)
    request.onerror = ()=>reject(request.error)
  })
}
async function transact<T>(mode:IDBTransactionMode, fn:(list:IDBObjectStore,files:IDBObjectStore,set:(value:T)=>void)=>void) {
  const db = await openBackups()
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx = db.transaction(['versions','files'],mode)
      let result:T
      tx.oncomplete = ()=>resolve(result)
      tx.onabort = ()=>reject(tx.error)
      fn(tx.objectStore('versions'),tx.objectStore('files'),value=>{result=value})
    })
  } finally {
    db.close()
  }
}

export function listBackups() {
  return transact<Version[]>('readonly',(list,_,set)=>{
    const request = list.getAll()
    request.onsuccess = ()=>set(request.result.reverse())
  })
}
export function addBackup(blob:Blob, project:string, title?:string) {
  return transact<void>('readwrite',(list,files)=>{
    const request = list.add({project, title:title || project, kind:title?'named':'auto', time:Date.now(), size:blob.size})
    request.onsuccess = ()=>{
      files.add(blob,request.result)
      if (title) return
      // 自增主鍵保證多分頁同時寫入也不會覆蓋，僅自動版本參與輪替。
      const entries = list.index('kind').openKeyCursor('auto','prev')
      let count = 0
      entries.onsuccess = ()=>{
        const cursor = entries.result
        if (!cursor) return
        if (++count > 5) {
          list.delete(cursor.primaryKey)
          files.delete(cursor.primaryKey)
        }
        cursor.continue()
      }
    }
  })
}
export function deleteBackup(id:number) {
  return transact<void>('readwrite',(list,files)=>{
    list.delete(id)
    files.delete(id)
  })
}
export async function readBackup(id:number) {
  const blob = await transact<Blob|undefined>('readonly',(_,files,set)=>{
    const request = files.get(id)
    request.onsuccess = ()=>set(request.result)
  })
  if (!blob) throw Error('這份備份已刪除或已被新的自動備份取代。')
  return blob
}
