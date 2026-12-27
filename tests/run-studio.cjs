'use strict'
// 本機與 CI 使用相同的正式建置、網站子路徑和測試分組。所有操作均從首頁進入。
const {createServer}=require('node:http')
const {readdirSync,readFileSync}=require('node:fs')
const {join,relative,resolve,extname,sep}=require('node:path')
const {spawn}=require('node:child_process')
const {once}=require('node:events')

// 依 Pages 上各項的耗時分組。世界尺寸包含裁切與擴充，片段貼上則與選取工具一起驗證。
const groups={
  world:['redirect','viewport','settings','workspace','analysis','versions','crop','templates'],
  import:['source','importer','terrain','workshop'],
  editing:['brush','layers','selection','protection','clip','precision','paths'],
  generation:['simple','rebuild'],
  geography:['geo','smart'],
  batch:['batch'],
  saves:['parity','saves','project','backup','palette','nature'],
}
const all=Object.values(groups).flat()
function suite(args) {
  if (!args.length)return all
  if(args[0]==='--group') {
    const name=args[1]
    if(args.length!==2||!Object.hasOwn(groups,name))throw Error('未知的測試分組 '+name)
    return groups[name]
  }
  return args
}
const prefix='/WorldBoxMapLab/'
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.svg':'image/svg+xml'}
const files=new Map()
function mount(root,base) {
  for(const entry of readdirSync(root,{recursive:true,withFileTypes:true})) {
    if(!entry.isFile()||!mime[extname(entry.name)])continue
    const file=join(entry.parentPath,entry.name)
    files.set(base+relative(root,file).split(sep).join('/'),file)
  }
}
const server=createServer((req,res)=>{
  const pathname=req.url.split('?')[0]
  const file=files.get(pathname.endsWith('/')?pathname+'index.html':pathname)
  if (!file) {res.writeHead(404).end();return}
  res.writeHead(200,{'Content-Type':mime[extname(file)],'X-Content-Type-Options':'nosniff'})
  res.end(readFileSync(file))
})
async function main() {
  const tests=suite(process.argv.slice(2))
  mount(resolve('studio/dist'),prefix)
  // 選跑效能比較才需要歷史介面。測試網址不會放進網站包。
  const control='/_benchmark/'
  if(tests.includes('benchmark')) mount(resolve('WorldBox-Map-Lab'),control)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const host='http://127.0.0.1:'+server.address().port
    const url=host+prefix
    const entry=await fetch(url)
    if (!entry.ok||!(await entry.text()).includes('Studio 5G')) throw Error('Studio 入口驗證失敗 '+url)
    for (const test of tests) {
      if (!/^[a-z-]+$/.test(test)) throw Error('測試名稱錯誤')
      const sub=spawn(process.execPath,[join(__dirname,'studio-'+test+'.cjs')],{
        stdio:'inherit',env:{...process.env,STUDIO_URL:url,STUDIO_CONTROL_URL:host+control},
      })
      const [code]=await once(sub,'exit')
      if (code!==0) throw Error('Studio 測試未通過 '+test)
    }
  } finally { server.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1})
