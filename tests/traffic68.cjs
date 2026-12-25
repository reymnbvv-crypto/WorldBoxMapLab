'use strict';
// node tests/traffic68.cjs [--stage]. No save files required.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const {generate,config,checkMap}=require('./terrain66.cjs');
const {createCanvas}=require('@napi-rs/canvas');
global.document={createElement:()=>createCanvas(2,2)};
const version='0.6.8',out=path.resolve('驗證輸出/v0.6.8-驗證');
const cfg=({key,...opts})=>config(key,{...opts,version});
const render=(r,v)=>MapLab.view.render(r,v,'terrain').toBuffer('image/png');
const xy=(i,w)=>[i%w,Math.floor(i/w)];
function equivalent(a,b){
  for(const [k,v] of a.list.entries()){
    const t=b.list[k];
    for(const name of ['land','types','walk','water','wet','z','q','protect'])assert.deepEqual(v[name],t[name],name);
    for(const name of ['tiles','map','ice','plants'])assert.deepEqual(v.data[name],t.data[name],name);
  }
}
function readings(r){
  const {w}=r.b;
  return r.list.map(v=>{
    const n=v.analysis.network,s=v.t.ship;
    const moves=n.centers.flatMap((p,j)=>p.origin==null?[]:[{point:j+1,from:xy(p.origin,w),to:xy(p.i,w)}]);
    for(const l of n.links){
      if(l.route)assert(l.route.cells.every(i=>v.walk[i]));
      if(l.invalid)assert(!l.route);
    }
    if(n.comparable!=null){
      assert.equal(n.lost,n.links.filter(l=>l.pre!=null&&!l.invalid&&!l.route).length);
      assert.deepEqual(n.centers,r.list[0].analysis.network.centers);
      for(const p of n.centers)if(p.origin!=null){
        assert(v.walk[p.i]);
        if(v.walk[p.origin])assert(MapLab.routes.path(v.walk,w,p.origin,p.i));
      }
    }
    return {id:v.id,water:v.points.slice(2).map(i=>xy(i,w)),steps:s.steps,width:s.width,
      local:!!s.local,unavailable:!!s.unavailable,invalid:!!s.invalid,relocated:!!s.relocated,
      links:n.links.length,connected:n.connected,failed:n.links.filter(l=>l.invalid).length,
      lost:n.lost,comparable:n.comparable,moves,reach:v.t.reach,scores:v.analysis.scores,score:v.score};
  });
}
function paired(spec){
  const c=cfg(spec),a=generate.run(c),b=generate.run({...c,lock:'land'});
  checkMap(a);checkMap(b);equivalent(a,b);
  const now=readings(a),locked=readings(b);
  assert.deepEqual(now,locked);
  assert.deepEqual(render(a,a.list[1]),render(b,b.list[1]));
  for(const v of a.list){
    const [,,x,y]=v.points;
    if(!v.t.ship.unavailable)assert(x!==y&&!v.land[x]&&!v.land[y]&&!v.t.ship.invalid);
  }
  const prev=generate.run({...c,version:'0.6.7'});
  equivalent(prev,a);
  return {spec,prior:readings(prev).slice(0,2),current:now,recommended:a.pick.id};
}
function sea({spec,prior}){
  const r=generate.run(cfg(spec));checkMap(r);
  const v=r.list[0],s=v.t.inland,exits=s.exits;
  const gaps=exits.filter(e=>e.gap!=null).map(e=>xy(e.gap,r.b.w));
  if(prior.valid){
    assert.deepEqual(gaps,[]);assert(s.valid);assert.equal(s.area,prior.area);
    assert.equal(s.outlets,prior.outlets);
    assert.deepEqual(exits.filter(e=>e.valid).map(e=>e.width),prior.gates.map(g=>g.width));
  }
  if(spec.seaLayout==='shared'){
    assert.equal(s.outlets,2);
    assert(exits.every(e=>e.valid&&e.alternate));
  }
  if(spec.seed==='大潮 119'&&spec.seaLayout==='single'){
    assert.deepEqual(gaps,[[147,44]]);assert.equal(s.area,2874);assert.equal(s.shores,1);
    assert.equal(exits[0].width,9);assert(s.valid&&!v.reasons.length);
    assert(!r.list[1].t.inland.mouth&&r.list[1].reasons.length);
    assert(!r.b.basinSea.gates[0].plug.includes(exits[0].gap));
    equivalent(generate.run({...r.c,version:'0.6.7'}),r);
  }
  return {spec,previous:prior.valid,valid:s.valid,area:s.area,shores:s.shores,
    widths:exits.map(e=>e.width),gaps,errors:v.reasons};
}
async function series(tasks){
  const rows=new Array(tasks.length);
  let cursor=0,done=0;
  await Promise.all(Array.from({length:5},()=>new Promise((resolve,reject)=>{
    const t=new Worker(__filename,{workerData:true});
    const send=()=>cursor<tasks.length?t.postMessage({i:cursor,task:tasks[cursor++]}):t.terminate().then(resolve);
    t.on('error',reject);
    t.on('message',({i,row})=>{rows[i]=row;if(++done%50===0)console.log(done,'/',tasks.length);send();});
    send();
  })));
  return rows;
}
if(!isMainThread&&workerData)parentPort.on('message',({i,task})=>{
  try{parentPort.postMessage({i,row:task.prior?sea(task):paired(task.spec)});}
  catch(e){console.error(task.spec);throw e;}
});
if(isMainThread&&require.main===module)(async()=>{
  const {crossings,seas}=require('../fixtures/geography.json');
  const cases=crossings.map(spec=>({spec}));
  assert.equal(cases.length,160);assert.equal(seas.length,180);
  const rows=await series(cases.concat(seas)),pairs=rows.slice(0,cases.length),mouths=rows.slice(cases.length);
  const count=(a,f)=>a.filter(f).length;
  for(const land of [48,95]){
    const a=pairs.filter(x=>x.spec.land===land);
    assert.equal(a.length,80);
    const summary={land,n:a.length,local:count(a,x=>x.current[1].local),na:count(a,x=>x.current[1].unavailable),
      priorInvalid:count(a,x=>x.prior[1].failed),nowInvalid:count(a,x=>x.current[1].failed),
      gain:count(a,x=>x.current[1].connected>x.current[0].connected),loss:count(a,x=>x.current[1].connected<x.current[0].connected)};
    console.log(summary);
  }
  console.log('inland',mouths.length,'valid',count(mouths,x=>x.valid),'adjusted',count(mouths,x=>x.gaps.length));
  if(process.argv.includes('--stage')){
    fs.mkdirSync(out,{recursive:true});
    for(const [name,data] of [['G24',pairs],['G26',mouths]])fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify({version,rows:data})+'\n');
  }
  console.log('G24 / G26 PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={version,out,cfg,render,readings,equivalent};
