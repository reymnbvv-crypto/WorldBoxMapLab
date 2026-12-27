'use strict'
// 在 node studio/scripts/prepare.mjs 後執行。STUDIO_SHOTS 可指定地格與匯出預覽目錄。
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const studio=path.resolve(__dirname,'../studio')
const {buildSync}=require(require.resolve('esbuild',{paths:[studio]}))
const {outputFiles}=buildSync({
  stdin:{resolveDir:path.join(studio,'src'),contents:`
    export {seams} from './geo/seams'
    export {conflicts} from './editor/protection'
    export {heightInk} from './editor/brushTypes'
    export {inks,mountainGrade} from './editor/catalog'
    export {engine} from './engine'`},
  platform:'node',format:'cjs',bundle:true,write:false,
})
const bundle={}
require('node:vm').compileFunction(outputFiles[0].text,['module'])(bundle)
const {seams,conflicts,heightInk,inks,mountainGrade,engine}=bundle.exports
const w=128,h=128,n=w*h,at=(x,y)=>x+w*y
const shots=[]
function preview(c,name){
  if(!process.env.STUDIO_SHOTS)return
  const {createCanvas}=require('@napi-rs/canvas')
  const {PNG}=require('pngjs')
  const dir=process.env.STUDIO_SHOTS
  fs.mkdirSync(dir,{recursive:true})
  global.document={createElement:()=>createCanvas(2,2)}
  const world={w,h,tiles:c.ink,map:inks}
  const canvas=engine.palette.render(world)
  const tiles=canvas.toBuffer('image/png')
  fs.writeFileSync(path.join(dir,'seams-'+name+'.png'),tiles)
  shots.push(engine.palette.png(canvas).then(png=>{
    assert.deepEqual(PNG.sync.read(tiles).data,PNG.sync.read(Buffer.from(png)).data)
    fs.writeFileSync(path.join(dir,'seams-'+name+'-preview.png'),png)
  }))
}

function fixture(mode,extra={}) {
  const ink=new Uint8Array(n).fill(5),z=new Uint16Array(n).fill(1800),wet=new Uint8Array(n)
  const land=new Uint8Array(n).fill(1),locked=new Uint8Array(n),scope=new Uint8Array(n)
  const down=new Int32Array(n).fill(-1),q=new Float32Array(n)
  const read=i=>({ink:ink[i],z:z[i],wet:wet[i],ice:false,plant:false})
  const allows=(i,c)=>!!scope[i]&&!conflicts(read(i),c,locked[i])
  const set=(i,height,water=0)=>{
    z[i]=height;ink[i]=water?3:heightInk(height);wet[i]=water
  }
  const edited=new Set()
  const put=(i,c)=>{
    assert(allows(i,c),'不可更動未授權格 '+i)
    assert(c.z>=0&&c.z<=16640)
    if(c.z===z[i]&&c.ink===ink[i]&&c.wet===wet[i])return false
    z[i]=c.z;ink[i]=c.ink;wet[i]=c.wet
    edited.add(i)
    return true
  }
  for(let y=26;y<=100;y++)scope.fill(1,at(26,y),at(101,y))
  const river=['keep','detour','carve'].includes(mode)
  return {w,h,ink,z,wet,land,locked,down,q,read,allows,set,put,edited,scope,seed:'5F 峽谷',strength:85,
    river:river?scope:new Uint8Array(n),range:river?new Uint8Array(n):scope,
    mountain:river?'join':mode,water:river?mode:'keep',priority:mode==='carve'?'river':'mountain',
    repair:false,...extra}
}
function linked(start,end,test){
  const seen=new Set([start])
  for(const i of seen)for(const j of [i-w,i+w,i-1,i+1]){
    if(Math.abs(i%w-j%w)>1||!test(i,j)||seen.has(j))continue
    if(j===end)return true
    seen.add(j)
  }
  return false
}
const downhill=(c,start=at(10,64),end=at(116,64))=>
  linked(start,end,(i,j)=>c.wet[j]===1&&c.z[j]<=c.z[i])
const across=c=>linked(at(10,64),at(116,64),(_,j)=>mountainGrade(c.ink[j]))
function mountains(mode,gap,extra){
  const c=fixture(mode,extra)
  for(let x=10;x<=116;x++)if(!gap||x<gap[0]||x>gap[1]){
    for(let y=60;y<=68;y++)c.set(at(x,y),9900-Math.abs(y-64)*1170)
  }
  c.set(at(38,64),12500)
  c.locked[at(38,64)]=255
  return c
}
function rivers(mode,gap,extra){
  const c=fixture(mode,extra)
  for(let x=10;x<=116;x++){
    const i=at(x,64)
    if(gap&&x>=gap[0]&&x<=gap[1]){
      for(let y=52;y<=76;y++)c.set(at(x,y),10200)
    }else{
      c.set(i,1550-7*x,1)
      c.down[i]=i+1;c.q[i]=100*x
    }
  }
  return c
}

for(const mode of ['pass','end','join','split']){
  const c=mountains(mode)
  if(mode==='pass')preview(c,'mountains')
  const result=seams(c)
  preview(c,mode)
  assert.deepEqual(result.blocked,[],mode)
  assert(c.edited.size>0&&c.z[at(38,64)]===12500)
  assert.equal(across(c),['join','split'].includes(mode),mode)
  if(mode==='pass'||mode==='end'){
    assert(c.ink[at(64,64)]<7)
    assert.equal(c.ink[at(53,64)]<7,mode==='end')
  }
  if(mode==='split'){
    assert(c.ink[at(64,64)]<7)
    for(const sign of [-1,1])assert(Array.from({length:24},(_,k)=>c.ink[at(64,64+sign*(k+1))]).some(mountainGrade))
  }
}
for(const gap of [[51,72],[26,100]]){
  const c=mountains('join',gap,{repair:true,power:i=>Math.min(.85,(i%w-25)*.08,(101-i%w)*.08)})
  assert(!across(c))
  assert.deepEqual(seams(c).blocked,[])
  assert(across(c))
}
for(const mode of ['keep','detour','carve']){
  const c=rivers(mode,[58,64])
  if(mode==='keep')preview(c,'dam')
  const result=seams(c)
  preview(c,mode)
  assert.deepEqual(result.blocked,[],mode)
  if(mode==='keep')assert.equal(c.edited.size,0)
  else{
    assert(downhill(c),mode)
    if(mode==='detour'){
      for(let x=58;x<=64;x++)for(let y=52;y<=76;y++)assert.equal(c.z[at(x,y)],10200)
    }else{
      assert(c.wet.some((v,i)=>v&&i%w===61&&Math.abs(64-Math.floor(i/w))<6))
      assert(c.z.some((v,i)=>!c.wet[i]&&i%w===61&&v<5000&&Math.abs(64-Math.floor(i/w))<6))
    }
  }
}
{
  const c=rivers('detour',[51,79])
  assert.deepEqual(seams(c).blocked,[])
  assert(downhill(c))
  for(let x=51;x<=79;x++)for(let y=52;y<=76;y++)assert.equal(c.z[at(x,y)],10200)
  preview(c,'wide')
}
for(const repair of [true,false]){
  const c=rivers('carve',[58,64],{repair})
  for(let y=26;y<=100;y++)c.locked[at(61,y)]=255
  const result=seams(c)
  assert(result.blocked.length&&result.notes.length)
  assert.equal(c.edited.size,0)
}
{
  const c=rivers('carve',null,{repair:true})
  c.z[at(56,64)]=5200
  assert(!downhill(c))
  assert.deepEqual(seams(c).blocked,[])
  assert(downhill(c))
  assert.deepEqual([...c.edited],[at(56,64)])
}
{
  const c=rivers('detour')
  const branch=at(72,92)
  for(let y=65;y<=92;y++){
    const i=at(72,y)
    c.set(i,c.z[at(72,64)]+(y-64)*12,1)
    c.down[i]=i-w;c.q[i]=15*(100-y)
  }
  assert.deepEqual(seams(c).blocked,[])
  assert(downhill(c)&&downhill(c,branch))
  preview(c,'tributary')
}
// 入口恰好在框外，框內全是缺口。維持河寬與四向連續，不靠對角線假接。
for(const width of [1,2,3,5]){
  const c=fixture('carve')
  for(let x=10;x<=116;x++)if(x<26||x>100){
    for(let y=64;y<64+width;y++)c.set(at(x,y),1550-7*x,1)
  }
  const result=seams(c)
  assert.deepEqual(result.blocked,[])
  assert(downhill(c))
  assert(c.wet.filter((v,i)=>v&&i%w===58).length>=width)
}
{
  // 出口比入口高，不能反轉已知流向來掩蓋逆坡。
  const c=rivers('detour')
  c.z[at(100,64)]=3500
  assert(seams(c).blocked.length)
  assert.equal(c.edited.size,0)
}
{
  // 高處繞行時，河心和河岸都不得挖掉旁邊較矮的丘陵。
  const c=fixture('detour')
  for(let x=10;x<=116;x++){
    c.set(at(x,64),5200)
    if(x<26||x>100)for(let y=65;y<68;y++)c.set(at(x,y),6400-5*x,1)
  }
  assert.deepEqual(seams(c).blocked,[])
  for(let x=10;x<=116;x++)assert.equal(c.ink[at(x,64)],7)
  assert(downhill(c,at(10,66),at(116,66)))
}
// 指定位置修復，不得順手連上同類的另一個斷口。
for(const fault of ['gap','ridge']){
  const focus=new Uint8Array(n)
  const c=fault==='gap'?rivers('carve'):mountains('join')
  const i=at(59,64),j=at(64,64)
  c.set(i,2100);c.set(j,2100);focus[i]=255
  const result=seams({...c,repair:true,fault,focus})
  assert.deepEqual(result.blocked,[])
  assert.deepEqual([...c.edited],[i])
  assert(fault==='gap'?c.wet[i]===1:c.ink[i]>=8)
}
{
  const c=rivers('carve')
  const focus=new Uint8Array(n)
  c.set(at(117,64),640,2)
  c.set(at(65,64),1590,1)
  focus[at(64,64)]=255
  const request={...c,repair:true,fault:'rise',focus}
  c.locked[at(64,64)]=2;c.locked[at(65,64)]=2
  assert(seams(request).blocked.length>0)
  assert.equal(c.edited.size,0)
  c.locked[at(65,64)]=0
  assert.deepEqual(seams(request).blocked,[])
  assert(downhill(c))
  assert.deepEqual([...c.edited],[at(65,64)])
}
Promise.all(shots).then(()=>console.log('5F 山脈續接、分叉、山口、終止，河道保留、繞行、開谷、逆坡、支流及保護通過。'))
