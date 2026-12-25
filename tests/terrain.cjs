'use strict';
const assert=require('node:assert/strict');
global.MapLab={archive:{}};
for(const name of ['world','core','coast','relief','hydro','routes','generate'])require('../WorldBox-Map-Lab/js/'+name+'.js');
const {core,coast,relief,hydro,routes,generate}=MapLab;
const opts=override=>({...core.defaults,...override});
const at=(x,y)=>x+21*y;
const grid=f=>Uint8Array.from({length:441},(_,i)=>+f(i%21,Math.floor(i/21)));
const flip=a=>a.map(v=>1-v);
const west=at(2,10),east=at(18,10),south=at(10,0),north=at(10,20);
const road=a=>routes.route(a,21,west,east);
const sea=(a,to=north)=>routes.route(a,21,south,to);
for(const [depth,width] of [[7,5],[9,1],[10,0]]){
  const m=grid((x,y)=>x>=9&&x<=11&&(y<=depth||y>=20-depth));
  assert.equal(road(flip(m)).width,width);
  assert.equal(road(flip(m)).steps,width?16:null);
  assert.equal(sea(m).steps,width?null:20);
  if(!width)assert.equal(sea(m).width,3);
}
console.log('G01 bay gaps 5 / 1 / 0, land 16 / 16 / blocked, sea blocked / blocked / 20');
{
  const m=grid((x,y)=>Math.max(Math.abs(x-10),Math.abs(y-10))!==5);
  const path=()=>routes.path(m,21,at(10,10),east);
  assert.equal(path(),null);
  m[at(15,10)]=1;assert.equal(path().steps,8);
  m[at(10,15)]=1;assert(path());
  m[at(15,10)]=0;assert.equal(path().steps,20);
  m[at(15,10)]=1;m[at(10,15)]=0;assert.equal(path().steps,8);
  console.log('G02 closed, east, both, north, east');
}
{
  const m=grid(x=>x===10);
  assert.equal(road(flip(m)).steps,null);assert.equal(sea(m).steps,20);
  assert.equal(routes.firstCut(grid(()=>1),m,new Float32Array(441).fill(1),21,west,east),north);
  m[at(10,10)]=0;assert.equal(road(flip(m)).steps,16);assert.equal(sea(m).steps,null);
  const diagonal=grid((x,y)=>x===(y>=11?11:10));
  for(const r of [road(flip(diagonal)),sea(diagonal,at(11,20))]){
    assert.equal(r.steps,null);assert(r.diagonal);
  }
  console.log('G03 straight river, land bridge, diagonal-only paths, first cut');
}
{
  const m=grid((x,y)=>x<3||(x>=9&&x<=12&&y>=8&&y<=12));
  const check=()=>routes.diagnose(21,21,flip(m),flip(m),m,[at(5,5),at(17,17),at(1,10),at(10,10)]);
  let t=check();assert.equal(t.port.count,21);assert(!t.port.ports[at(8,10)]);assert(t.open<1);
  for(let x=3;x<10;x++)m[at(x,10)]=1;
  t=check();assert(t.port.ports[at(8,9)]);assert.equal(t.open,1);
  assert.equal(routes.harbors(21,21,grid(()=>0),m).coverage,null);
  console.log('G04 only coasts linked to the designated ocean qualify');
}
{
  for(const [bay,pick] of [['double','bridge'],['inner','channel']]){
    const r=generate.run(opts({bay})),[,land,water]=r.list;
    assert.equal(r.pick.id,pick);
    assert(land.t.road.cells.length&&water.t.ship.cells.length);
    if(bay==='double'){assert.equal(water.t.road.steps,null);assert(land.t.ship.steps>water.t.ship.steps);}
    else{assert.equal(land.t.ship.steps,null);assert(water.t.road.steps>land.t.road.steps);}
    console.log('G05',bay,pick,r.list.map(v=>[v.t.road.steps,v.t.ship.steps]));
  }
  // Keep a single-tile neck identical. Change only the external detours.
  for(const inner of [false,true]){
    const score=bridge=>{
      const m=grid((x,y)=>!x||!y||x===20||y===20||
        (x>=9&&x<=11&&(y!==10||!bridge)&&(!inner||y<16)));
      const t=routes.diagnose(21,21,flip(m),flip(m),m,[west,east,at(10,6),at(10,14)]);
      return routes.score(t,'balance');
    };
    assert.equal(score(true)>score(false),!inner);
  }
}
function drainage(c,b,v,z,rain){
  const f=hydro.drain(v.land,b.w,b.h,z,rain),seen=new Uint8Array(z.length);
  let input=0,output=0;
  for(const i of f.sequence){
    assert(!seen[i]);seen[i]=1;input+=rain[i];
    const j=f.down[i];
    if(j<0){assert.equal(j,-1);output+=f.q[i];}
    else{assert(seen[j]);assert(f.filled[j]<=f.filled[i]);assert(f.q[j]>=f.q[i]);}
  }
  assert.deepEqual(seen,v.land);assert(Math.abs(input-output)<1e-5);
  return f;
}
{
  let samples=0,worst=0;
  const comparison=[];
  for(const [width,height] of [[4,4],[6,4],[3,5]])for(const seed of ['晨星 731','灣岸 5','山脊 8']){
    const c=opts({width,height,seed,detail:85}),b=coast.base(c),model=relief.model(c,b);
    const shores=[coast.detail({...c,detail:0},b),coast.detail(c,b,true),coast.detail(c,b)];
    const locks={};
    for(const [j,shore] of shores.entries())for(const id of ['bridge','channel']){
      const v=coast.variant(c,b,shore,id),{land,points:[a,d,n,s],protect}=v;
      if(locks[id])assert.deepEqual(protect,locks[id]);locks[id]=protect;
      for(let i=0;i<land.length;i++)if(protect[i])assert.equal(land[i],protect[i]===1?1:0);
      const m=core.groups(land,b.w,b.h);
      assert(m.counts[1]>=1);assert(m.sizes.length>1);
      const width=id==='bridge'?routes.width(land,b.w,a,d):routes.width(flip(land),b.w,n,s);
      comparison.push([j,id,m.sizes.length-1-m.counts[1],...m.counts,width]);
      assert(width>=(id==='bridge'?c.bridge:c.channel));
      worst=Math.max(worst,Math.abs(100*m.total/land.length-c.land));samples++;
    }
    const v=coast.variant(c,b,shores[2],'natural'),{z}=relief.heights(b,model,v);
    drainage(c,b,v,z,hydro.rainfall(c,b));
  }
  console.log('G06',samples,'variants, largest pre-river deviation',worst.toFixed(2),'points');
  for(let k=0;k<3;k++){
    const rows=comparison.filter(row=>row[0]===k);
    console.log(['off','uniform','regional'][k], 'islands',rows.reduce((n,r)=>n+r[2],0),
      'strict 2 matches at 5,10,15%', [3,4,5].map(i=>rows.filter(r=>r[i]===2).length),
      'minimum widths', ['bridge','channel'].map(id=>Math.min(...rows.filter(r=>r[1]===id).map(r=>r[6]))));
  }
}
{
  const pass=grid((x,y)=>x<9||x>11);
  pass[at(10,10)]=1;assert.equal(road(pass).steps,null);
  pass[at(9,10)]=1;assert.equal(road(pass).steps,null);
  pass[at(11,10)]=1;assert.equal(road(pass).steps,16);
  const c=opts({passes:2}),b=coast.base(c),r=relief.model(c,b),full=relief.model({...c,passes:0},b);
  assert.equal(r.passes.length,4);
  for(const [x,y] of r.passes){
    const i=Math.round(x)+b.w*Math.round(y);
    assert(r.ridge[i]<full.ridge[i]*.2);assert(full.ridge[i]>.4);
  }
  console.log('G07 both approaches required, all four saddles lowered');
}
{
  const q=new Float64Array([7,5,1]),down=new Int32Array([2,2,-1]);
  hydro.accumulate([2,1,0],down,q);assert.deepEqual(Array.from(q),[7,5,13]);
  const land=grid((x,y)=>x>0&&x<20&&y>0&&y<20),z=new Uint16Array(441).fill(1200);
  z[at(1,10)]=1;z[at(10,10)]=12;
  const v={land,protect:new Uint8Array(441)},rain=new Float32Array(441).fill(1);
  const f=drainage(null,{w:21,h:21},v,z,rain);assert(f.filled[at(10,10)]>z[at(10,10)]);
  const branches={...f,sequence:[at(10,10),at(9,11),at(11,11)],down:new Int32Array(441).fill(-1),q:new Float64Array(441),filled:z};
  branches.sequence.forEach((i,j)=>{branches.q[i]=[13,7,5][j];if(j)branches.down[i]=at(10,10);});
  for(const threshold of [6,10])for(const width of [1,3]){
    const m=hydro.rivers({w:21,h:21},v,z,branches,threshold,width).water;
    assert(m[at(10,10)]);assert.equal(!!m[at(9,11)],threshold===6);
    if(threshold===6)assert(routes.path(m,21,at(9,11),at(10,10)));
    assert.equal(branches.q[at(10,10)],13);
  }
  // Open a single outlet from a level basin, then trace every interior cell to it.
  z.fill(5000);for(let x=2;x<=18;x++)for(let y=2;y<=18;y++)z[at(x,y)]=1000;
  z[at(1,10)]=900;
  const flat=drainage(null,{w:21,h:21},v,z,rain);
  assert.equal(flat.q[at(1,10)],290);
  const cut=generate.run(opts({depth:98})).list[0];
  assert(cut.pre&&cut.t.road.steps===null&&cut.wet[cut.cut]);
  console.log('G08 first interruption',cut.cut%384,Math.floor(cut.cut/384));
  console.log('G08 7 + 5 + 1 = 13, no cycles, flat outlet, lake, diagonal continuity');
}
{
  const c=opts({}),r=generate.run(c);
  const reload=generate.restore(JSON.parse(JSON.stringify(generate.snapshot(r,r.list[2]))));
  assert.deepEqual(reload.selected.data.tiles,r.list[2].data.tiles);
  assert.deepEqual(reload.selected.data.map,r.list[2].data.map);
  for(const diff of [{density:80},{riverWidth:5},{rainSeed:42},{coastSeed:37},{ridgeSeed:37}]){
    const r2=generate.run({...c,...diff},r);
    assert.equal(r.b,r2.b);
    if(!diff.coastSeed)assert.equal(r.shore,r2.shore);
    if(!diff.ridgeSeed&&!diff.coastSeed)assert.deepEqual(r.list[0].z,r2.list[0].z);
    if(diff.density||diff.riverWidth)assert.deepEqual(r.list[0].q,r2.list[0].q);
    assert.notDeepEqual(r.list[0].types,r2.list[0].types);
  }
  for(const [mode,id] of [['land','bridge'],['water','channel'],['natural','natural']])assert.equal(generate.run({...c,mode},r).pick.id,id);
  for(const lock of ['land','water','split']){
    const t=generate.run(opts({lock,count:lock==='split'?3:2,coastSeed:212}));
    assert.equal(t.pick.reasons.length,0);assert.equal(t.pick.id,lock==='land'?'bridge':'channel');
  }
  assert(generate.run(opts({strict:true,count:1,lock:'split'})).list.every(v=>v.reasons.length));
  const second=generate.run(opts({focus:2,lock:'land'}));
  assert.notDeepEqual(second.pick.points,r.pick.points);assert.equal(second.pick.reasons.length,0);
  assert.throws(()=>core.config(opts({count:1,focus:2})));
  assert.throws(()=>generate.run(opts({width:23,height:23})));
  assert.throws(()=>generate.restore({settings:c,stages:{},variant:'natural'}));
  assert.throws(()=>core.config(opts({version:'0.1'})));
  console.log('PASS settings roundtrip, versions, strict, rerolls, modes, protected links');
}
