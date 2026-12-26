'use strict';
// node tests/terrain66.cjs [--stage] from the workspace root. No game files are written.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
global.MapLab={archive:{check:assert}};
for(const name of ['world','core','coast','relief','hydro','routes','palette','climate','biomes','ecology',
  'styles','strategy','littoral','ridges','drainage','morphology','landforms','atlas','insular','coast-budget','straits','archipelago','geography','probes','adjust','terrain','height-landform','elevation','spine','landmasses','divisions','contour','contour-ranges','contour-relief','contour-flow','contour-survey','height-plan','height-relief','ocean','water-map','image-recipe','islands','naturalize','remodel','workshop','generate','view'])
  require('../WorldBox-Map-Lab/js/'+name+'.js');
const {generate,styles,core,routes,geography}=MapLab;
const version=require.main===module&&process.argv.includes('--v611')?'0.6.11':
  require.main===module&&process.argv.includes('--v610')?'0.6.10':
  require.main===module&&process.argv.includes('--v69')?'0.6.9':
  require.main===module&&process.argv.includes('--v68')?'0.6.8':
  require.main===module&&process.argv.includes('--v67')?'0.6.7':'0.6.6';
const dir=path.resolve('驗證輸出','v'+version+'-驗證');
const fixture=name=>require('../fixtures/replays.json')['0.6.5'][name].snapshot;
// Load the historical sample only for the tests that use it.
const sampleSeeds=()=>require('../fixtures/geography.json').seeds;
const write=(name,data)=>{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n');};
const config=(key,options={},style={})=>{
  const c={...generate.defaults,version,mode:key==='E'?'natural':'balance',
    bay:key==='D'?'inner':'none',...options,style:{...styles.defaults,mix:styles.ids.map(k=>100*+(key===k)),...style}};
  if(!MapLab.atlas.hasIslands(c.version))for(const k of Object.keys(MapLab.insular.defaults))delete c[k];
  return c;
};
const custom={boundary:'custom',edges:['land','sea','mixed','free']};
function checkFlow(){
  const route=MapLab.drainage.route;
  const draw=MapLab.hydro.rivers;
  MapLab.hydro.rivers=(b,v,z,flow,threshold,...rest)=>{
    const r=draw(b,v,z,flow,threshold,...rest);
    for(const i of flow.sequence)if(flow.q[i]>=threshold){
      const j=flow.down[i],k=i+j%b.w-i%b.w;
      if(r.omitted[i])assert(v.protect[i]===1||r.omitted[j]||
        j>=0&&v.protect[k]===1&&v.protect[j-(j%b.w-i%b.w)]===1);
      else{
        assert(r.water[i]&&(j<0||r.water[j]));
        if(j>=0&&Math.abs(i-j)>1&&Math.abs(i-j)!==b.w)
          assert(r.water[k]||r.water[j-(j%b.w-i%b.w)]||!v.land[k]||!v.land[j-(j%b.w-i%b.w)]);
      }
    }
    return r;
  };
  let count=0;
  MapLab.drainage.route=(c,b,v,z,rain,runoff)=>{
    const flow=route(c,b,v,z,rain,runoff),{sequence,down,filled,q}=flow;
    const done=new Uint8Array(z.length),w=b.w;
    let water=0,exits=0;
    for(const i of sequence){
      assert(v.land[i]&&!done[i]);
      const j=down[i];
      if(j>=0){
        assert(done[j]&&filled[j]<=filled[i]&&q[j]>=q[i]);
        assert(Math.abs(i%w-j%w)<=1&&Math.abs(i-j)<=w+1);
      }else{
        assert.equal(j,-1);
        assert([i-w,i+w,i-1,i+1].some(k=>Math.abs(i%w-k%w)<=1&&v.land[k]===0),'outlet outside map');
        exits+=q[i];
      }
      water+=rain[i]*runoff[i];done[i]=1;
    }
    assert(done.every((v0,i)=>v0===v.land[i]),'every land tile needs a drain');
    assert(Math.abs(exits-water)<1e-7*Math.max(1,water));
    count++;return flow;
  };
  return ()=>count;
}
function checkMap(r){
  for(const v of r.list){
    assert.deepEqual(v.points,r.list[0].points);
    assert.equal(v.drain.breaks,0);
    assert(v.analysis.scores.every(x=>x==null||x>=0&&x<=100));
    const {t,data}=v;
    assert(t.road.cells.every(i=>v.walk[i])&&t.ship.cells.every(i=>v.water[i]));
    if(!v.reasons.length){
      if(r.c.strict)assert.equal(t.counts[1],r.c.count);
      if(r.c.lock==='land')assert(t.road.width>=r.c.bridge);
      if(['split','water'].includes(r.c.lock))assert(t.ship.width>=r.c.channel);
      if(r.c.lock==='split')assert(t.separated);
      if(r.b.main===3||r.c.style.sea)assert(t.inland.valid);
      if(r.c.boundary==='ocean')assert(t.edges.every(x=>x.total===0));
      if(r.c.boundary==='extend')assert(t.edges.some(x=>x.max>=x.target));
    }
    for(const e of t.inland?.exits||[])if(e.valid)assert(e.width>0&&t.sea[e.outside]);
    for(let i=0;i<v.land.length;i++){
      if(v.wet[i])assert.equal(data.map[data.tiles[i]],'shallow_waters');
      if(v.protect[i]===1)assert(v.walk[i]);
      if(v.protect[i]===2)assert(v.water[i]);
    }
  }
  if(r.list.some(v=>!v.reasons.length))assert(!r.pick.reasons.length);
}
function metrics(r,v){
  const {t,form,analysis:a}=v,sea=t.inland;
  const g=core.groups(v.land,r.b.w,r.b.h);
  const ids=new Set();
  for(let d=0;d<4;d++)for(let k=0;k<MapLab.atlas.length(r.b,d);k++)ids.add(g.labels[MapLab.atlas.edge(r.b,d,k)]);
  const minor=g.sizes.filter((n,k)=>!ids.has(k)&&n<g.total*.1);
  return {id:v.id,errors:v.reasons,land:+(v.ratio*100).toFixed(2),continents:t.counts[1],
    edges:t.edges.map(x=>x.max),broad:t.edges.filter(x=>x.max>=x.target).length,
    oceanCount:t.oceanCount,islands:t.offshore,largestOuter:t.offshoreMax,islandSoil:t.islandSoil,placed:t.placed,largestMinor:Math.max(0,...minor),
    capes:t.capes,neck:t.neck,plain:+a.plain.share.toFixed(3),medium:a.plain.medium,basin:a.basin,
    straight:form.straight,shore:form.shore,mountain:form.mountain,summit:form.summit,
    road:t.road.width,ship:t.ship.width,links:a.network.links.length,connected:a.network.connected,
    identicalChannel:r.list[2].identical,sea:sea&&{valid:sea.valid,sharedPlan:sea.planned,shores:sea.shores,
      area:sea.area,exits:sea.outlets,widths:sea.exits.map(x=>x.width),angles:sea.exits.map(x=>Math.round(x.angle*180/Math.PI)),
      bowls:r.b.basinSea.bowls,innerIslands:sea.innerIslands,coastalReach:sea.coastalReach}};
}
function checks(){
  const w=7,h=5,water=new Uint8Array(w*h);
  for(const i of [1,8,17,26,33])water[i]=1;
  const land=water.map(v=>1-v),o=geography.oceans({w,h},land,water,core.groups(water,w,h));
  assert.equal(o.count,2);assert.equal(o.total,4);assert.equal(o.sea[17],0);
  assert(!routes.path(water,w,8,26));assert(!routes.path(o.sea,w,1,33));
  const seam=water.map((v,i)=>+(i===6||i===7));
  assert(!routes.path(seam,w,6,7));assert(!routes.width(seam,w,6,7));
  for(const invalid of [{land:9},{land:96},{islands:-1},{boundary:'x'},{edges:['free']},{seaLayout:'both'}])
    assert.throws(()=>generate.run(config('A',invalid)));
  const c=config('B',{count:1,width:4,height:3}),a=generate.run(c);
  const reroll=generate.run({...c,coastSeed:83},a),fresh=generate.run({...c,coastSeed:83});
  assert.equal(a.b.draft||a.b.outline,reroll.b.draft||reroll.b.outline);assert.notEqual(a.b.shore,reroll.b.shore);
  assert.deepEqual(reroll.shore,fresh.shore);
  for(const [j,v] of fresh.list.entries())assert.deepEqual(v.data.tiles,reroll.list[j].data.tiles);
  const weights=generate.run({...c,mode:'land'},a);assert.equal(weights.list[1].types,a.list[1].types);
  for(const density of [0,85]){
    const change=generate.run({...c,density,riverWidth:5},a);
    for(const [j,v] of change.list.entries()){
      assert.deepEqual(v.land,a.list[j].land);
      assert.deepEqual(v.z,a.list[j].z);
      assert.deepEqual(v.q,a.list[j].q);
    }
  }
  const snap=generate.snapshot(a,a.list[2]);
  assert.deepEqual(generate.restore(snap).selected.data.tiles,a.list[2].data.tiles);
  assert.throws(()=>generate.restore({...snap,stages:{...snap.stages,straits:0}}));
}
function sample(){
  const seeds=sampleSeeds();
  checks();
  const count=checkFlow(),stats=[];
  function test(key,opts={},group='default',style={}){
    const c=config(key,opts,style),r=generate.run(c);
    try{checkMap(r);}catch(e){console.error(key,c.seed,opts);throw e;}
    const natural=metrics(r,r.list[0]),[a,b]=r.b.regions;
    const axis=b?Math.round(Math.atan2(Math.abs(b.y-a.y),Math.abs(b.x-a.x))*180/Math.PI):null;
    stats.push({key,seed:c.seed,group,axis,opts,style,natural,pick:r.pick.id==='natural'?natural:metrics(r,r.pick)});
    return r;
  }
  for(const key of [...styles.ids,'B1']){
    for(const seed of seeds)test(key[0],key==='B1'?{seed,count:1}:{seed},key==='B1'?'one':'default');
    const samples=stats.slice(-seeds.length).map(x=>x.pick),ok=f=>samples.filter(f).length;
    console.log(key,'valid',ok(x=>!x.errors.length),'count',ok(x=>x.continents===(key==='B1'?1:2)),
      'isles',ok(x=>x.placed),'neck',ok(x=>x.neck),'shared',ok(x=>x.sea?.shores>1));
  }
  for(const key of styles.ids)for(const [width,height,land,count] of [[2,2,10,5],[3,5,32,3],[4,4,62,2],[13,2,80,2],[6,4,95,1]]){
    const r=test(key,{width,height,land,count,seed:'河岸 '+width+' '+land},'holdout');
    if(land===95)assert(Math.abs(r.pick.ratio-.95)<.03);
  }
  console.log('holdout PASS');
  for(const layout of ['single','shared'])for(const seed of seeds.slice(0,8))test('D',{seaLayout:layout,seed},'basin');
  console.log('basin series complete');
  for(const opt of [custom,{boundary:'ocean'},{boundary:'extend'},{islands:0},{islands:100},
    {bay:'double'},{bay:'double',lock:'land',bridge:15},{bay:'double',lock:'split',channel:15,strict:true},
    {lock:'water',channel:15},{lock:'land',bridge:15},{land:95,count:1},{land:10,count:1}]){
    const r=test('B',opt,'options');
    if(opt.islands===0)assert(!r.b.islet.some(Boolean));
    if(opt.land===95)assert(Math.abs(r.pick.ratio-.95)<.03);
    assert(!r.pick.reasons.length);
  }
  const impossible=test('D',{count:1,seaLayout:'shared',strict:true},'options');
  assert(impossible.list.every(v=>v.reasons.length));
  assert.equal(count(),stats.length*3);
  if(process.argv.includes('--stage'))write('G16',{version,stats,drainage:count()});
  console.log('G16 PASS',version,stats.length,'worlds',count(),'drainage solutions');
}
module.exports={config,generate,styles,dir,fixture,get seeds(){return sampleSeeds();},write,custom,metrics,checkMap,checkFlow};
if(require.main===module)sample();
