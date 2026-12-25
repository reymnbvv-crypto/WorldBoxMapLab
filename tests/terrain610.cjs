'use strict';
// Same seed and frame, all three variants. G34 filters by the deterministic
// size draw first, then actually builds every potential giant world.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Worker,isMainThread,parentPort}=require('node:worker_threads');
const {config,seeds,generate,checkMap,checkFlow,styles}=require('./terrain66.cjs');
const version=process.argv.includes('--v611')?'0.6.11':'0.6.10',out=path.resolve('驗證輸出/v'+version+'-驗證');
const cfg=(key,opts={})=>config(key,{version,...opts});
const {core,insular}=MapLab;
function largest(b,v){
  // Include naturally detached islands too. Measure the largest connected
  // patch on the largest outer island, even in worlds with no planned ones.
  const {w,h}=b,land=core.groups(v.land,w,h);
  const soil=core.groups(v.types.map(x=>+(x===4||x===5)),w,h);
  const water=v.land.map(x=>1-x);
  for(const gate of b.basinSea?.gates||[])for(const i of gate.plug)water[i]=0;
  for(const e of v.t.inland?.exits||[])if(e.gap!=null)water[e.gap]=0;
  const {sea}=MapLab.geography.oceans(b,v.land,water,core.groups(water,w,h));
  const shore=new Set(),edge=new Set(),patch=[];
  for(let i=0;i<w*h;i++){
    const id=land.labels[i];
    if(!id||land.sizes[id]>=.1*land.total)continue;
    if(!i||i<w||i>=w*(h-1)||i%w===0||i%w===w-1){edge.add(id);continue;}
    if(sea[i-1]||sea[i+1]||sea[i-w]||sea[i+w])shore.add(id);
    if(soil.labels[i])patch[id]=Math.max(patch[id]||0,soil.sizes[soil.labels[i]]);
  }
  const id=[...shore].filter(k=>!edge.has(k)).sort((a,b)=>land.sizes[b]-land.sizes[a]||a-b)[0];
  return {largest:land.sizes[id]||0,patch:patch[id]||0};
}
function sample(spec,test){
  const {key,...options}=spec,r=generate.run(cfg(key,options)),v=r.list[0],s=v.t.inland;
  checkMap(r);
  if(test==='G29')return {spec,valid:s.valid,exits:s.exits.map(e=>e.width),
    independent:s.exits.every(e=>e.valid&&e.alternate),errors:v.reasons};
  const plans=insular.intentions(r.c,r.b),big=v.t.big||[];
  const changes=r.list.map(m=>{
    const items=m.t.big||[],n=f=>items.filter(f).length;
    return {lost:n(p=>!p.intact||!p.sea),outside:n(p=>p.intact&&p.sea&&!p.range)};
  });
  const invalid=changes.map(a=>a.lost+a.outside);
  for(const m of r.list)for(const p of m.t.big||[]){
    assert(m.land[p.anchor]&&m.land[p.i]);
    assert(p.patch<=p.soil&&p.soil<=r.b.big.find(f=>f.i===p.i).area);
    if(p.intact&&p.sea)assert(p.gap>0&&p.area<p.parent);
  }
  return {spec,planned:plans.length,big,invalid,changes,errors:v.reasons,eligible:!r.pick.reasons.length,
    ...(test==='G33water'?{channel:r.list[2].t.big,channelErrors:r.list[2].reasons}:{}),budget:r.b.coastBudget,
    latitude:r.c.latitude&&MapLab.climate.latitude(r.c).name,
    ...(test==='G32'?{...largest(r.b,v),islands:v.t.offshore,straight:v.form.straight,land:v.ratio}:{} )};
}
async function batch(test,tasks){
  let cursor=0,n=0;
  const rows=[];
  await Promise.all(Array.from({length:5},()=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{argv:process.argv.slice(2)});
    const next=()=>cursor<tasks.length?worker.postMessage({test,t:tasks[cursor],index:cursor++}):worker.terminate().then(resolve);
    worker.on('message',({index,d})=>{rows[index]=d;if(++n%50===0)console.log(test,n,'/',tasks.length);next();});
    worker.once('error',reject);next();
  })));
  return rows;
}
if(!isMainThread){
  const count=checkFlow();
  parentPort.on('message',({test,t,index})=>{
    const before=count(),d=sample(t,test);
    assert.equal(count()-before,3);
    parentPort.postMessage({index,d});
  });
}
const median=a=>{
  a=[...a].sort((a,b)=>a-b);
  return a.length?(a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2:null;
};
function stats(rows){
  const big=rows.flatMap(t=>t.big),med=f=>median(big.map(f));
  return {n:rows.length,eligible:rows.filter(t=>t.eligible).length,planned:rows.reduce((a,t)=>a+t.planned,0),
    worlds:rows.filter(t=>t.big.length).length,placed:big.length,intact:big.filter(p=>p.intact&&p.sea).length,
    invalid:[0,1,2].map(i=>rows.reduce((a,t)=>a+t.invalid[i],0)),
    port:big.filter(p=>p.port).length,area:med(p=>p.area),ratio:med(p=>p.ratio),patch:med(p=>p.patch),
    share:med(p=>p.patch/p.area),gap:med(p=>p.gap)};
}
let currentWaterCases;
async function run(test){
  let tasks=[],scanned;
  if(test==='G32'){
    for(const id of ['0.6.9',version])for(const key of styles.ids)for(const seed of seeds)tasks.push({key,seed,version:id});
  }else if(test==='G33'){
    for(const height of [2,4,6])for(const islandRange of ['near','remote'])for(const key of styles.ids)
      for(const seed of seeds.slice(0,4))tasks.push({key,seed,height,width:height*1.5,islandCount:1,islandScale:'regular',islandRange});
  }else if(test==='G33water'){
    tasks=(currentWaterCases??require('../fixtures/geography.json').water[version]).map(spec=>({...spec,lock:'water'}));
  }else if(test==='G34'){
    scanned=5000;
    for(let n=0;n<scanned;n++){
      const seed='遠島 '+n;
      if(insular.intentions(cfg('B',{seed}),{main:1}).some(p=>p.size==='giant'))tasks.push({key:'B',seed});
    }
  }else if(test==='G29')tasks=require('../fixtures/geography.json').seas.map(x=>x.spec);
  else throw Error(test);
  const rows=await batch(test,tasks);
  if(test==='G29'){
    const shared=rows.filter(r=>r.spec.seaLayout==='shared');
    console.log(test,rows.length,shared.length,rows.filter(r=>!r.valid));
    assert.equal(rows.filter(r=>r.valid).length,180);
    assert.equal(shared.filter(r=>r.independent&&r.exits.length===2).length,100);
  }else if(test==='G32'){
    for(const id of ['0.6.9',version]){
      const a=rows.filter(t=>t.spec.version===id);
      if(id===version){
        assert(a.every(t=>t.eligible&&t.invalid[0]===0));
        assert(a.some(t=>t.big.length===0)&&a.some(t=>t.big.length>1));
        assert(median(a.map(t=>t.patch))>median(rows.filter(t=>t.spec.version==='0.6.9').map(t=>t.patch)));
      }
      console.log(test,id,stats(a),'largest',median(a.map(t=>t.largest)),'patch',median(a.map(t=>t.patch)),
        'straight',median(a.map(t=>t.straight)),'land',median(a.map(t=>t.land)));
    }
  }else if(test==='G33'){
    currentWaterCases=rows.filter(t=>t.invalid[2]).map(t=>t.spec);
    assert(rows.every(t=>t.big.length===1&&t.big[0].port&&t.eligible&&t.invalid[0]===0));
    for(const h of [2,4,6])console.log(test,h,stats(rows.filter(t=>t.spec.height===h)));
    const gap=key=>stats(rows.filter(t=>t.spec.islandRange===key)).gap;
    assert(gap('remote')>gap('near'));
    for(const d of ['near','remote'])console.log(test,d,stats(rows.filter(t=>t.spec.islandRange===d)));
  }else if(test==='G33water'){
    const ok=rows.filter(t=>t.channel.length===1&&!t.invalid[2]);
    console.log(test,rows.length,ok.length,ok.filter(t=>t.eligible).length);
    assert(ok.length>rows.length/2);
  }else{
    const giants=rows.flatMap(t=>t.big).filter(p=>p.size==='giant');
    assert(giants.length>0&&giants.length<.02*scanned);
    assert(giants.every(p=>p.intact&&p.range&&p.sea&&p.port));
    console.log(test,scanned,stats(rows),'giant',giants.length,'confirmed',giants.filter(p=>p.intact&&p.range&&p.sea).length);
  }
  if(process.argv.includes('--stage')){
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,test+'.json'),JSON.stringify({version,scanned,rows})+'\n');
  }
}
if(isMainThread&&require.main===module)(async()=>{
  for(const name of ['G34','G33','G33water','G32','G29'])if(process.argv.includes(name)||!process.argv.some(x=>/^G\d+(water)?$/.test(x)))await run(name);
})().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={cfg,version,out,stats,median};
