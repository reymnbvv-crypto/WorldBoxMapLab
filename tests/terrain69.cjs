'use strict';
// G28 - identical frames, same seeds, natural variant, before drawing rivers.
// G29 - all previously measured sea layouts. No installed game is needed.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Worker,isMainThread,parentPort}=require('node:worker_threads');
const {config,seeds,generate,checkMap,checkFlow}=require('./terrain66.cjs');
const version='0.6.9',prior='0.6.8',keys=MapLab.styles.ids;
const out=path.resolve('驗證輸出/v0.6.9-驗證');
const cfg=(k,opts={},style={})=>config(k,{version,...opts},style);
const fresh=['雨季 1631','峽谷 4072','長雲 2771','山溪 2089','湖光 1244','流沙 2855','落霞 1067','暖泉 5011','西風 7261','平川 8495'];
function overlap(a,b){
  let common=0,total=0;
  for(let i=0;i<a.length;i++){common+=a[i]&b[i];total+=a[i]|b[i];}
  return common/total;
}
function summary(r){
  const v=r.list[0],m=v.form,n=v.analysis.network,t=v.t;
  const g=MapLab.core.groups(v.types.map(x=>+(x>=7)),r.b.w,r.b.h);
  const line=m.riverAt;
  return {land:v.ratio,continents:t.counts[1],capes:t.capes,plain:v.analysis.plain.share,
    medium:v.analysis.plain.medium,basin:v.analysis.basin,rim:v.drain.basins[0]?.rim,
    high:m.high,largest:g.max,summits:m.tops,peakSquare:m.summit,mountainSquare:m.mountain,
    straight:m.straight,diagonal:m.diagonal,sharp:m.sharp,segments:m.segments,
    xy:line<0?null:[line%r.b.w,Math.floor(line/r.b.w)],longest:v.drain.longest,
    river:v.drain.river,wet:v.wet.reduce((n,x)=>n+!!x,0),reach:t.reach,
    comparable:n.comparable,links:n.links.length,connected:n.connected,port:t.port.coverage,
    open:t.open,valid:!v.reasons.length,arm:r.b.basinSea?.arm,inner:t.inland?.valid};
}
function sample(seed){
  const row={seed},masks={};
  for(const id of [prior,version]){
    const record=row[id]={},lands=masks[id]={};
    for(const key of keys){
      const r=generate.run(cfg(key,{seed,version:id}));
      checkMap(r);
      record[key]=summary(r);lands[key]=r.list[0].land;
    }
  }
  return {row,masks};
}
function sea(spec){
  const {key,...options}=spec,r=generate.run(cfg(key,options)),v=r.list[0],s=v.t.inland;
  checkMap(r);
  return {spec,arm:r.b.basinSea.arm,valid:s.valid,area:s.area,shores:s.shores,
    widths:s.exits.map(e=>e.width),independent:s.exits.every(e=>e.valid&&e.alternate),errors:v.reasons};
}
function stats(rows){
  for(const id of [prior,version]){
    const a=rows.flatMap(x=>keys.map(k=>x[id][k]));
    const mean=(xs,f)=>+(xs.reduce((n,t)=>n+f(t),0)/xs.length).toFixed(4);
    const avg=(xs,names)=>Object.fromEntries(names.split(' ').map(k=>[k,mean(xs,t=>t[k])]));
    console.log(id,a.length,avg(a,'straight diagonal sharp segments longest river wet reach open high largest summits mountainSquare peakSquare'));
    console.log('same seed',avg(rows.map(x=>x[id].same),'AC AE CE AB BE'));
    console.log('next seed',avg(rows.map(x=>x[id].other),'AC AE CE AB BE'));
  }
}
async function batch(test,tasks){
  let cursor=0,n=0;
  const data=[];
  await Promise.all(Array.from({length:5},()=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename);
    const next=()=>cursor<tasks.length?worker.postMessage({test,t:tasks[cursor],index:cursor++}):worker.terminate().then(resolve);
    worker.on('message',({index,d})=>{data[index]=d;if(++n%10===0)console.log(test,n,'/',tasks.length);next();});
    worker.once('error',reject);next();
  })));
  return data;
}
if(!isMainThread){
  const count=checkFlow();
  parentPort.on('message',({test,t,index})=>{
    const before=count(),d=test==='G28'?sample(t):sea(t);
    assert.equal(count()-before,test==='G28'?30:3);
    parentPort.postMessage({index,d});
  });
}
async function run(test){
  let rows;
  if(test==='G28'){
    const result=await batch(test,[...seeds,...fresh]);
    rows=result.map(({row,masks},i)=>{
      const start=i<seeds.length?0:seeds.length,end=i<seeds.length?seeds.length:result.length;
      const other=result[i+1===end?start:i+1].masks;
      for(const id of [prior,version]){
        const same=row[id].same={},different=row[id].other={};
        for(const [k,key] of keys.entries())for(const j of keys.slice(k+1)){
          same[key+j]=overlap(masks[id][key],masks[id][j]);
          different[key+j]=overlap(masks[id][key],other[id][j]);
        }
      }
      return {...row,extra:i>=seeds.length};
    });
    stats(rows.slice(0,seeds.length));stats(rows.slice(seeds.length));
  }else{
    const previous=require('../fixtures/geography.json').seas;
    rows=await batch(test,previous.map(x=>x.spec));
    const shared=rows.filter(x=>x.spec.seaLayout==='shared');
    console.log('sea',rows.length,'arms',rows.filter(t=>t.arm).length,'shared',shared.length,
      'independent',shared.filter(t=>t.independent).length,'invalid',rows.filter(x=>!x.valid));
    assert.equal(rows.filter(t=>t.valid).length,180);
    assert.equal(shared.filter(t=>t.independent&&t.widths.length===2).length,100);
  }
  if(process.argv.includes('--stage')){
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,test+'.json'),JSON.stringify({version,rows})+'\n');
  }
}
if(isMainThread&&require.main===module)run(process.argv.includes('G29')?'G29':'G28').catch(e=>{console.error(e);process.exitCode=1;});
module.exports={cfg,out,version,prior,summary,stats};
