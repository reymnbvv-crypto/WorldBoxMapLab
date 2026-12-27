// 首頁和 4.5A 的書籤都可直接開啟同一版本，資源使用相對路徑。
// v0.16.0 完整保留在 classic/，與 Studio 的程式互不依賴。
import { mkdirSync, readdirSync, cpSync } from 'node:fs'

const dist = new URL('../dist/',import.meta.url)
const outputs = readdirSync(dist)
const options={recursive:true,force:false,errorOnExist:true}
mkdirSync(new URL('studio/',dist))
for (const file of outputs) cpSync(new URL(file,dist),new URL('studio/'+file,dist),options)
cpSync(new URL('../../WorldBox-Map-Lab/',import.meta.url),new URL('classic',dist),options)
