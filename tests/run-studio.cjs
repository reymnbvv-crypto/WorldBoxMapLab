'use strict'
// 在與 Pages 相同的巢狀路徑驗證正式建置，只提供靜態成品給本機測試瀏覽器。
const {createServer}=require('node:http')
const {readdirSync,readFileSync}=require('node:fs')
const {join,relative,resolve,extname,sep}=require('node:path')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const root=resolve('studio/dist')
const prefix='/WorldBoxMapLab/'
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.svg':'image/svg+xml'}
const files=new Map()
for(const entry of readdirSync(root,{recursive:true,withFileTypes:true})) {
  if(!entry.isFile()||!mime[extname(entry.name)])continue
  const file=join(entry.parentPath,entry.name)
  files.set(prefix+relative(root,file).split(sep).join('/'),file)
}
const server=createServer((req,res)=>{
  const pathname=req.url.split('?')[0]
  const file=files.get(pathname.endsWith('/')?pathname+'index.html':pathname)
  if (!file) {res.writeHead(404).end();return}
  res.writeHead(200,{'Content-Type':mime[extname(file)],'X-Content-Type-Options':'nosniff'})
  res.end(readFileSync(file))
})
async function main() {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const url='http://127.0.0.1:'+server.address().port+prefix
    for (const page of [url,url+'studio/']) {
      const entry=await fetch(page)
      if (!entry.ok||!(await entry.text()).includes('Studio 5B')) throw Error('Studio 入口驗證失敗 '+page)
    }
    const legacy=await fetch(url+'classic/')
    if (!legacy.ok || !(await legacy.text()).includes('v0.16.0')) throw Error('舊版入口驗證失敗')
    const suite=process.argv.slice(2)
    for (const test of (suite.length?suite:['parity','viewport','settings','source','workspace','importer','terrain','workshop','saves','analysis','versions','brush','layers','backup','project','selection','protection','clip','crop'])) {
      if (!/^[a-z-]+$/.test(test)) throw Error('測試名稱錯誤')
      const sub=spawn(process.execPath,[join(__dirname,'studio-'+test+'.cjs')],{
        stdio:'inherit',env:{...process.env,STUDIO_URL:['terrain','saves','importer','workshop','project','brush'].includes(test)?url:url+'studio/'},
      })
      const [code]=await once(sub,'exit')
      if (code!==0) throw Error('Studio 測試未通過 '+test)
    }
  } finally { server.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1})
