'use strict';
// G52。預設使用合成格網與實際分區子種子。--large 測最大圖。
// --samples <路徑> 可另外核對 v0.9.0 九圖的原分區與手動分區。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
require('./terrain66.cjs');
const {core,divisions,contour,contourRelief,terrain,generate}=MapLab;
const revision=process.argv.includes('--classic')?1:2;
let cases=0;
function grid(w,h,draw,rules=[]){
  const land=Uint8Array.from({length:w*h},(_,i)=>+!!draw(i%w,Math.floor(i/w)));
  const surface={w,h,land,locked:land.slice(),z:Uint16Array.from(land,x=>x*850)};
  const c={seed:'試驗 47',terrain:{w,h},contour:{mix:[0,0,100,0,0],relief:68,spread:45,passes:2,
    salts:{ridge:0,river:0,climate:0,plant:0},local:[]}};
  c.contour=contour.withRelief(c.contour,revision);
  return {surface,c,plan:divisions.build(surface,c.seed,rules),inland:core.coastDistance(land,w,h)};
}
function build({c:base,plan,surface,inland},settings={}){
  const {w,h,land}=surface,c={...base,contour:{...base.contour,...settings}};
  const b={w,h,s:Math.min(w,h),contour:contour.runtime(c,plan)};
  const {z,passes}=contourRelief.build(c,b,surface,inland);
  assert(z instanceof Uint16Array&&z.length===w*h&&z!==surface.z);
  assert(z.every((h,i)=>land[i]?h>0&&h<=16640:h===0));
  assert(Array.isArray(passes)&&new Set(passes).size===passes.length);
  const count=new Map();
  for(const i of passes){
    const k=plan.labels[i];
    count.set(k,(count.get(k)||0)+1);
    assert(k&&plan.sizes[k]>=512&&count.get(k)<=c.contour.passes);
    assert(z[i]>=5620&&z[i]<=6500);
  }
  cases++;
  return {z,passes};
}

// 從山口兩端逐格走到原本的低地。兩翼必須有連續山地，不能跨水或繞到下一列。
function verify(d,{z,passes},before){
  const {w,land}=d.surface;
  assert(z.every((v,i)=>v<=before[i]));
  for(const i of passes){
    assert(before[i]>7600);
    function same(a,b){return land[b]&&Math.abs(b%w-a%w)<=1;}
    function ramp(step){
      for(let p=i;;p+=step){
        const j=p+step;
        if(!same(p,j)||z[j]>6500)return false;
        if(before[j]<=6500)return true;
      }
    }
    function wall(step){
      for(let v=1;v<=16;v++){
        const j=i+v*step;
        if(!same(j-step,j)||before[j]<=7100)return false;
        if(v>=3&&z[j]>7100)return true;
      }
      return false;
    }
    assert([1,w].some(step=>{
      const cross=step===1?w:1;
      return ramp(step)&&ramp(-step)&&wall(cross)&&wall(-cross);
    }),'山口沒有打通或兩翼缺山，格號 '+i);
  }
}
function check(d){
  const {plan:{lines,room,zones,labels},c,surface,inland}=d;
  const input=[lines,room,zones,labels,c,surface,inland],saved=structuredClone(input);
  const result=build(d);
  assert.deepEqual(build(d),result);
  verify(d,result,build(d,{passes:0}).z);
  assert.deepEqual(input,saved);
  return result;
}
for(const draw of [()=>false,(x,y)=>x===0&&y===0,(x,y)=>(x+y)%2,(_,y)=>y===13]){
  const r=check(grid(128,64,draw));
  assert(!r.passes.length&&r.z.every(h=>h<2440));
}
const full=check(grid(192,128,()=>true));
assert(full.z.some(h=>h>7100)&&full.z.every(h=>h>0));
const narrow=check(grid(161,96,(x,y)=>x<60||x>100||y===48));
for(let x=60;x<=100;x++)assert(narrow.z[48*161+x]<4650);
const ring=check(grid(160,160,(x,y)=>Math.abs(Math.hypot(x-80,y-80)-55)<15));
assert(ring.z.some(h=>h>7100));

// 同一張橢圓島比較五型、混合比例、山勢與開口。使用地格分界排除無法看出的細小差異。
const oval=grid(256,192,(x,y)=>Math.hypot((x-128)/116,(y-96)/82)<1);
const result=check(oval),{plan:{total},inland}=oval;
const band=h=>h>10300?5:h>7100?4:h>4650?3:h>2440?2:h?1:0;
const styles=[0,1,2,3,4].map(k=>build(oval,{mix:[0,1,2,3,4].map(j=>100*+(j===k))}));
assert.deepEqual(styles[2],result);
styles.push(build(oval,{mix:[0,0,70,30,0]}));
assert.deepEqual(styles[5],build(oval,{mix:[0,0,7,3,0]}));
for(let k=0;k<styles.length;k++)for(let j=0;j<k;j++){
  const delta=styles[k].z.filter((h,i)=>band(h)!==band(styles[j].z[i])).length;
  assert(delta>total*.1,'兩種設定的地格差異不足');
}
assert.notDeepEqual(build(oval,{spread:0}),build(oval,{spread:100}));
const soil=core.groups(result.z.map((h,i)=>+(h>0&&h<=4650&&(h>=900||inland[i]>1))),256,192);
assert(soil.max>total*.55);
assert(result.z.some((h,i)=>inland[i]===1&&h<900)&&result.z.some((h,i)=>inland[i]===1&&h>=900));
for(let k=1;k<=5;k++)assert(result.z.some(h=>band(h)===k));
const flat=build(oval,{relief:0});
assert(!flat.passes.length&&flat.z.every(h=>h<=4650));
assert(build(oval,{relief:100}).z.filter(h=>h>7100).length>result.z.filter(h=>h>7100).length);
const closed=build(oval,{passes:0});
let previous=closed;
for(let passes=1;passes<=5;passes++){
  const next=build(oval,{passes});
  verify(oval,next,closed.z);
  assert.deepEqual(next.passes.slice(0,previous.passes.length),previous.passes);
  assert(next.z.every((v,i)=>v<=previous.z[i]));
  previous=next;
}
assert(result.passes.length===2&&previous.passes.length>2);

// 首格 0、只有一格寬的海峽。重抽、增加區數，甚至移除整個西岸造成標籤重排，
// 東岸的高程與山口仍應逐格一致。
const west=x=>x<128,east=x=>x>128;
const pair=grid(256,128,x=>west(x)||east(x),[{key:0,count:3},{key:129,count:2}]);
const first=check(pair);
const local=layer=>contour.roll(pair.c,layer,0).contour;
assert.deepEqual(first,build(pair,local('river')));
const split=pair.plan.rebuild(pair.c.seed,[{key:0,count:6},{key:129,count:2}]);
for(const after of [build(pair,local('ridge')),build({...pair,plan:split}),
  build(grid(256,128,east,[{key:129,count:2}]))]){
  assert(after.z.some((v,i)=>west(i%256)&&v!==first.z[i]));
  assert(after.z.every((v,i)=>west(i%256)||v===first.z[i]));
  const eastern=i=>east(i%256);
  assert.deepEqual(after.passes.filter(eastern),first.passes.filter(eastern));
}

if(process.argv.includes('--large')){
  for(const [name,draw] of [['全陸',()=>true],['碎島',(x,y)=>(x+y)%2],
    ['長蛇',(x,y)=>!(y%2)||x===(y%4===1?1471:0)],
    ['16 區',(x,y)=>Math.hypot((x-735)/650,(y-415)/380)<1]]){
    const d=grid(1472,832,draw);
    if(name==='16 區')d.plan.set(1,16);
    const start=performance.now(),r=build(d),ms=Math.round(performance.now()-start);
    if(r.passes.length)verify(d,r,build(d,{passes:0}).z);
    if(name==='碎島'||name==='長蛇')assert(!r.passes.length&&r.z.every(h=>h<2440));
    else assert(r.passes.length&&r.z.some(h=>h>10300));
    console.log('G52',name,d.plan.order.length,'塊陸地',r.passes.length,'個山口',ms,'ms');
  }
}
const index=process.argv.indexOf('--samples');
if(index>=0){
  for(const name of ['coast','coast-north','coast-strait','sketch','sketch-filled','sketch-ink',
    'silhouette','silhouette-loop','silhouette-tree'])for(const file of ['settings','custom']){
    const {settings}=JSON.parse(fs.readFileSync(path.join(process.argv[index+1],name,file+'.json')));
    const c=contour.start(settings,revision),{surface,inland}=terrain.resolve(c.terrain);
    c.contour.water=c.contour.release=false;
    const plan=divisions.build(surface,c.seed,c.divisions),d={c,plan,surface,inland};
    const {z,passes}=check(d),{pick}=generate.run(c);
    assert.deepEqual(pick.z,z);
    assert.deepEqual(pick.passes,passes);
    const margin=Math.max(1,Math.min(surface.w,surface.h)*.005);
    assert(pick.types.every((v,i)=>surface.land[i]?v===(inland[i]<=margin&&z[i]<900?3:band(z[i])+3):v<3));
    for(let i=3;i<=8;i++)assert(pick.types.includes(i));
    console.log('G52',name,file,passes.length,'個山口',pick.types.filter(v=>v===8).length,'格山峰');
  }
}
console.log('G52 PASS 山系版本',revision,cases,'次輪廓高程，五型與混合、山口坡道、連片低地及跨陸塊隔離');
