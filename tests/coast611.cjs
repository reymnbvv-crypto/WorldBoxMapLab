'use strict';
// G37. Count axis-aligned, one-tile spurs with water on both sides.
// Measure land before rivers. A narrow river bank is not a coastal defect.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Worker,isMainThread,parentPort}=require('node:worker_threads');
const {config,generate,checkMap,styles}=require('./terrain66.cjs');
const {atlas,straits,insular,archipelago,core}=MapLab;
const version='0.6.11',prior='0.6.10',out=path.resolve('驗證輸出/v'+version+'-驗證');
const stage=process.argv.includes('--stage');
function spurs(mask,b,types){
  const {w,h}=b;
  let count=0,longest=0,tiles=0,sand=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;
    if(!mask[i])continue;
    if(mask[i-1]+mask[i+1]+mask[i-w]+mask[i+w]!==1)continue;
    const dir=mask[i-1]?-1:mask[i+1]?1:mask[i-w]?-w:w,side=Math.abs(dir)===1?w:1;
    let n=0,j=i;
    while(j>=w&&j<w*(h-1)&&j%w>0&&j%w<w-1&&mask[j]&&!mask[j-side]&&!mask[j+side]){
      n++;j+=dir;
    }
    if(n<3||!mask[j])continue;
    count++;tiles+=n;longest=Math.max(longest,n);
    if(types)for(let k=0;k<n;k++)sand+=+(types[i+k*dir]===3);
  }
  return {count,longest,tiles,...(types?{sand}:{})};
}
let draft,charged;
const place=insular.place,chains=archipelago.place;
insular.place=(c,b,l)=>{draft=l.slice();return place(c,b,l);};
archipelago.place=(c,b,l)=>{charged=l.slice();return chains(c,b,l);};
function sample({key,...opts},id,full=false){
  const c=config(key,{...opts,version:id}),r=full?generate.run(c):null;
  const b=full?r.b:atlas.finish(c,atlas.base(c));
  if(r)checkMap(r);
  const v=full?r.list[0]:straits.variant(c,b,b.shore,'natural');
  const delta=charged.reduce((n,a,i)=>n+a-draft[i],0);
  if(id===version){
    assert.equal(delta,b.coastBudget.reduce((n,t)=>n+t.residual,0));
    assert.equal(b.big.reduce((n,f)=>n+f.area,0),b.coastBudget.reduce((n,t)=>n+t.area,0));
    if(!b.big.length)assert.deepEqual(charged,draft);
    const base=['water','split'].includes(c.lock)?'channel':'natural';
    const before=straits.variant(c,b,draft,base).land,after=straits.variant(c,b,charged,base).land;
    const g=core.groups(before,b.w,b.h),j=core.groups(after,b.w,b.h);
    for(const f of b.big){
      const budget=b.coastBudget.find(t=>t.id===f.id);
      assert.equal(g.sizes[g.labels[f.anchor]]-j.sizes[j.labels[f.anchor]],budget.area-budget.residual);
      assert.equal(j.sizes[j.labels[f.i]],f.area);
    }
  }
  return {draft:spurs(draft,b),main:spurs(charged,b),land:spurs(v.land,b,v.types),budget:b.coastBudget,
    area:b.big.reduce((sum,f)=>sum+f.area,0),islands:b.big.length,delta,ratio:v.ratio,big:v.t?.big,
    errors:v.reasons,gate:v.t?.ship.width,passages:v.t?.inland?.exits.map(e=>e.width)};
}
const focal={key:'B',seed:'遠島 134',width:16,height:9};
if(!isMainThread)parentPort.on('message',({i,spec})=>{
  const old=sample(spec,prior),now=sample(spec,version);
  assert.deepEqual(old.draft,now.draft);
  parentPort.postMessage({i,row:{spec,old,now}});
});
async function run(){
  const tasks=[],rows=[];
  for(const [width,height] of [[6,4],[10,6],[16,9]])for(const key of styles.ids)
    for(const seed of ['遠島 134','晨星 731','北海 12','長雲 2771'])
      tasks.push({key,width,height,seed,islandCount:1,islandScale:'giant'});
  for(const key of styles.ids)for(const opt of [
    {islandCount:4,islandScale:'regular'},{islandCount:2,islandScale:'large',detail:100},
    {islandCount:1,islandScale:'giant',boundary:'extend',count:1,land:95},
    {islandCount:0},{islandCount:1,islandScale:'compact',width:3,height:2},
    {islandCount:1,islandScale:'regular',lock:'water',bay:'double',channel:9}
  ])tasks.push({key,...opt});
  let cursor=0;
  await Promise.all(Array.from({length:4},()=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename);
    const next=()=>cursor<tasks.length?worker.postMessage({i:cursor,spec:tasks[cursor++]}):worker.terminate().then(resolve);
    worker.on('message',({i,row})=>{rows[i]=row;next();});
    worker.on('error',reject);next();
  })));
  const old=sample(focal,prior,true),now=sample(focal,version,true),off=sample({...focal,islandCount:0},version,true);
  assert.equal(old.land.count,41);assert.equal(old.land.sand,307);
  assert.equal(now.land.count,0);assert.equal(off.land.count,0);
  assert.equal(now.area,old.area);assert.equal(now.delta,0);
  assert(now.big[0].intact&&now.big[0].port&&now.big[0].range);assert.deepEqual(now.errors,[]);
  const totals=which=>rows.reduce((n,t)=>n+t[which].land.count,0);
  assert(totals('now')<totals('old'));
  const report={version,focal:{spec:focal,old,now,off},rows};
  if(stage){
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'G37.json'),JSON.stringify(report,null,2)+'\n');
  }
  console.log('G37 PASS',rows.length,'coasts',totals('old'),totals('now'),'focus',old.land,now.land,
    'residuals',rows.filter(t=>t.now.delta).map(t=>[t.spec,t.now.delta]));
}
if(isMainThread&&require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={spurs,out,version,prior};
