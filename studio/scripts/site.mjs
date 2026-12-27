// Vite 每次先清空自己的 dist。只將本次成品移至 studio/，正式站檔案逐位元複製。
import { mkdirSync, readdirSync, renameSync, cpSync } from 'node:fs'

const dist = new URL('../dist/',import.meta.url)
const legacy = new URL('../../WorldBox-Map-Lab/',import.meta.url)
const outputs = readdirSync(dist)
mkdirSync(new URL('studio/',dist))
for (const file of outputs) renameSync(new URL(file,dist),new URL('studio/'+file,dist))
for (const file of readdirSync(legacy)) {
  cpSync(new URL(file,legacy),new URL(file,dist),{recursive:true,force:false,errorOnExist:true})
}
