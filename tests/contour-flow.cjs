'use strict';
// G53。獨立驗證圖片輪廓內的降雨與河湖，不需圖片或存檔。
const assert=require('node:assert/strict');
require('./terrain66.cjs');
const {core,divisions,contourFlow}=MapLab;
let cases=0;

function grid(w,h,draw,height=()=>700,count=0){
  const land=new Uint8Array(w*h),z=new Uint16Array(w*h);
  for(let i=0;i<w*h;i++){
    const x=i%w,y=Math.floor(i/w);
    if(draw(x,y)){land[i]=1;z[i]=height(x,y);}
  }
  const surface={w,h,land,z};
  const rules=count?[{key:land.indexOf(1),count}]:[];
  return {surface,plan:divisions.build(surface,'水脈 925',rules)};
}

function check({surface,plan},options={}){
  const {w,h,land,z}=surface,n=land.length;
  const {wind='W',rainfall=100,shadow=68,roll=0,rainSeed=0,density=55,riverWidth=2,
    lakes=40,water=true,locked=new Uint8Array(n)}=options;
  const c={rainSeed,density,riverWidth,environment:{wind,shadow,rainfall},
    contour:{water,lakes,mix:[0,0,100,0,0],spread:45,relief:68,passes:2}};
  const {cells,start,labels,sizes}=plan;
  // 用首格當識別碼，重抽一塊陸地只改該塊的河湖種子。
  function seed(k,part,zone=0){
    assert.equal(part,'river');
    const key=cells[start[k]];
    assert.equal(labels[key],k);
    return core.seed({seed:'水脈 925'},[key,zone,+(k===roll)]);
  }
  const b={w,h,s:Math.min(w,h),contour:{plan,seed}};
  const input=[land.slice(),z.slice(),locked.slice()];
  const flow=contourFlow.build(c,b,surface,locked);
  assert.deepEqual([land,z,locked],input,'原始海陸、高度與禁入格必須保持不變');
  const {rain,q,wet,filled,down,sequence,threshold,lakeDepth}=flow;
  for(const [field,Type] of [[rain,Float32Array],[q,Float32Array],[wet,Uint8Array],[down,Int32Array]]){
    assert(field instanceof Type);
    assert.equal(field.length,n);
  }
  assert.equal(sequence.length,plan.total);
  assert(Number.isInteger(flow.suppressed)&&flow.suppressed>=0);
  assert.equal(Number.isFinite(threshold),water&&!!density);
  assert.equal(Number.isFinite(lakeDepth),water&&!!lakes);
  // 從出口向上對照排水順序與流量。即使看不見河道，集水仍須守恆。
  const seen=new Uint8Array(n),inputQ=new Float64Array(sizes.length),outputQ=inputQ.slice();
  const rivers=new Uint32Array(sizes.length),ponds=rivers.slice();
  const streams=core.groups(wet,w,h),connected=new Uint8Array(streams.sizes.length);
  for(const i of sequence){
    const j=down[i],k=labels[i],x=i%w;
    assert(land[i]&&!seen[i]&&rain[i]>0&&q[i]>=rain[i]&&Number.isFinite(q[i]));
    assert(filled[i]>=z[i]);
    inputQ[k]+=rain[i];
    if(j===-1){
      const shore=(x&&!land[i-1])||(x+1<w&&!land[i+1])||(i>=w&&!land[i-w])||(i+w<n&&!land[i+w]);
      const frame=!x||x===w-1||i<w||i+w>=n;
      assert(shore||frame&&plan.total===n,'有海的地圖只能從圖內實際岸線流出');
      if(wet[i])connected[streams.labels[i]]=1;
      outputQ[k]+=q[i];
    }else{
      assert(seen[j]&&labels[j]===k&&filled[j]<=filled[i]&&q[j]>=q[i],'流向有環、逆流或跨島');
      const dx=j%w-x,dy=Math.floor(j/w)-Math.floor(i/w);
      assert(Math.abs(dx)<=1&&Math.abs(dy)<=1);
      if(dx&&dy)assert(land[i+dx]||land[j-dx],'不能斜穿兩格海水');
    }
    seen[i]=1;
    assert(wet[i]<=2);
    if(locked[i]||!water)assert(!wet[i]);
    if(wet[i]===1)rivers[k]++;
    if(wet[i]===2){assert(filled[i]-z[i]>lakeDepth);ponds[k]++;}
  }
  assert.deepEqual(seen,land);
  for(let i=0;i<n;i++){
    if(!land[i])assert(!wet[i]&&!rain[i]&&!q[i]&&down[i]===-2);
    if(wet[i]===1)assert(connected[streams.labels[i]],'可見河段要能沿四向水格抵達出口');
  }
  for(let k=1;k<sizes.length;k++){
    assert(Math.abs(inputQ[k]-outputQ[k])<=1e-6*inputQ[k],'每個陸塊各自守恆');
    assert(rivers[k]<=sizes[k]*(density ? .084 : 0),'河網占用過多陸地');
    assert(ponds[k]<=sizes[k]*.00038*lakes,'湖泊占用過多陸地');
  }
  cases++;
  return flow;
}

const storm={density:100,riverWidth:5,lakes:100,rainfall:200};
check(grid(128,128,()=>false));
check(grid(1,1,()=>true));
check(grid(128,1,()=>true));
check(grid(1,128,()=>true));
check(grid(37,48,(x,y)=>(x+y)%2));
const flat=check(grid(128,128,()=>true));
assert(flat.wet.includes(1),'全陸平原仍有流往圖外的水系');

// 僅南側有海。凹谷跨過多個自訂區域，主河和支流應能匯合，局部窪地形成湖泊。
const valley=grid(192,128,(_,y)=>y>0,(x,y)=>
  (x-64)**2+(y-80)**2<36?100:700+18*y+36*Math.abs(x-96)+Math.round(83*Math.sin(x*.16+y*.07)),6);
const base=check(valley);
assert.deepEqual(check(valley),base,'相同參數逐格重現');
assert(base.wet.includes(1)&&base.wet.includes(2));
const joins=new Uint8Array(base.wet.length);
let crossing=false;
for(const i of base.sequence){
  const j=base.down[i];
  if(j<0||!base.wet[i]||!base.wet[j]||base.q[i]<base.threshold)continue;
  joins[j]++;
  if(valley.plan.zones[i]!==valley.plan.zones[j])crossing=true;
}
assert(crossing&&joins.some(n=>n>=2),'同一流域的支流可跨區匯流');
assert(!check(valley,{water:false}).wet.some(Boolean));
assert(!check(valley,{locked:valley.surface.land}).wet.some(Boolean));
const lake=check(valley,{density:0}),river=check(valley,{lakes:0});
assert(lake.wet.includes(2)&&!lake.wet.includes(1));
assert(river.wet.includes(1)&&!river.wet.includes(2));
const bowl=grid(128,128,()=>true,(x,y)=>Math.min(10000,500+40*((x-64)**2+(y-64)**2)));
const still=check(bowl,{density:0}),refill=check(bowl,{density:0,roll:1});
assert(still.wet.includes(2)&&refill.wet.includes(2));
assert.notDeepEqual(still.wet,refill.wet,'只開啟湖泊也可以重抽蓄水量');
assert.deepEqual(still.filled,refill.filled);
const barrier=valley.surface.land.map((v,i)=>+(v&&Math.floor(i/192)===15));
const reduced=check(valley,{...storm,locked:barrier});
assert(reduced.suppressed>0);
const rerolled=check(valley,{roll:1});
assert.notDeepEqual(base.wet,rerolled.wet);
assert.notDeepEqual(base.rain,check(valley,{rainSeed:17}).rain);
assert.notDeepEqual(base.rain,check(valley,{shadow:0}).rain);
assert.deepEqual(base.rain,check(valley,{density:0,lakes:0}).rain);

// 兩大片陸地之間只有一格寬的地峽。即使是最寬的河也不能吞沒。
const bridge=grid(192,128,(x,y)=>x<80||x>=112||y===64,(x,y)=>500+Math.abs(y-64)*35);
const narrow=check(bridge,storm);
for(let x=79;x<=112;x++)assert.equal(narrow.wet[64*192+x],0);

// 斜角接觸、大陸間的狹窄海峽，以及共用同一條迎風帶。
const islands=grid(256,160,(x,y)=>x<127||x>128||x===127&&y<80||x===128&&y>=80,
  (x,y)=>500+Math.abs(y-80)*21+Math.round(1310*Math.abs(Math.sin(x*.071+y*.035))));
assert.equal(islands.plan.sizes.length,3);
const {surface,plan}=islands;
const raised={plan,surface:{...surface,z:surface.z.map((z,i)=>
  plan.labels[i]===1&&(i%256-70)**2+(Math.floor(i/256)-80)**2<1600?z+6500:z)}};
for(const wind of ['W','E','N','S']){
  const opts={...storm,wind},before=check(islands,opts);
  for(const changed of [check(islands,{...opts,roll:1}),check(raised,opts)]){
    assert.notDeepEqual(before.rain,changed.rain);
    for(let i=0;i<surface.land.length;i++)if(plan.labels[i]===2){
      for(const key of ['rain','q','down','filled','wet'])assert.equal(before[key][i],changed[key][i],key+' 受到隔壁陸塊影響');
    }
  }
}

if(process.argv.includes('--large')){
  const huge=grid(1472,832,(x,y)=>x>8||y<250,(x,y)=>500+Math.round(x*2+3800*Math.abs(Math.sin(y*.018+x*.009))));
  const flow=check(huge,storm);
  assert(flow.wet.includes(1));
}
console.log('G53 輪廓水系通過 '+cases+' 組。');
