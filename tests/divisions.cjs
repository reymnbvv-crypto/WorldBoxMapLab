'use strict';
// G49。直接在海陸格上驗證分區，不依賴圖片、瀏覽器或存檔。
const assert=require('node:assert/strict');
require('./terrain66.cjs');
const {core,divisions}=MapLab;
const seed='海角 241';
const grid=(w,h,draw)=>({w,h,land:Uint8Array.from({length:w*h},(_,i)=>+draw(i%w,Math.floor(i/w),i))});
const split=count=>[{key:0,count}];
const streams=['ridge','river','climate','plant'];
let cases=0;

// 以陸塊標籤和區內編號同時限制搜尋。從每個中心出發，檢查每一格
// 恰好走訪一次。即使兩岸同為第 1 區，也不能跨水或從行尾繞到行首。
function check(source,overrides=[],worldSeed=seed){
  const {w,h,land}=source,n=w*h,initial=land.slice(),rules=structuredClone(overrides);
  const plan=overrides.length?divisions.build(source,worldSeed,overrides):divisions.build(source,worldSeed);
  const {labels,zones,sizes}=plan;
  assert.equal(plan.w,w);
  assert.equal(plan.h,h);
  assert(labels instanceof Int32Array);
  assert(zones instanceof Uint8Array);
  assert.equal(zones.length,n);
  const reference=core.groups(initial,w,h);
  assert.deepEqual(labels,reference.labels);
  assert.deepEqual(Array.from(sizes),reference.sizes);
  assert.deepEqual(plan.counts,reference.counts);
  const first=new Int32Array(sizes.length).fill(-1);
  for(let i=0;i<n;i++){
    const label=labels[i];
    if(!label)assert.equal(zones[i],0,'海格不得分區');
    else if(first[label]<0)first[label]=i;
  }
  const counts=new Map(rules.map(({key,count})=>[key,count]));
  const queue=new Int32Array(n),visited=new Uint8Array(n),ids=new Set();
  for(let label=1;label<sizes.length;label++){
    const {key,size,max,auto,count,regions}=plan.get(label);
    assert.equal(key,first[label]);
    assert.equal(size,sizes[label]);
    assert.equal(max,Math.min(16,size));
    assert(Number.isInteger(auto)&&auto>=1&&auto<=max);
    assert.equal(count,counts.get(key)??auto);
    assert.equal(regions.length,count);
    const contacts=regions.map(()=>new Uint32Array(count));
    let total=0;
    for(let zone=1;zone<=count;zone++){
      const {id,center,size:area,seeds}=regions[zone-1];
      assert(typeof id==='string'&&id.length&&!ids.has(id),'分區識別碼缺漏或重複');
      ids.add(id);
      for(const key of streams)assert(seeds?.[key]!=null,'缺少子種子 '+key);
      assert(Number.isInteger(center)&&labels[center]===label&&zones[center]===zone,'中心不在本區');
      let tail=0;
      function visit(i){
        if(labels[i]!==label||zones[i]!==zone||visited[i])return;
        visited[i]=1;
        queue[tail++]=i;
      }
      visit(center);
      for(let head=0;head<tail;head++){
        const i=queue[head],x=i%w;
        for(const j of [x?i-1:-1,x<w-1?i+1:-1,i-w,i+w]){
          if(labels[j]===label&&zones[j]!==zone)contacts[zone-1][zones[j]-1]++;
        }
        if(x>0)visit(i-1);
        if(x<w-1)visit(i+1);
        if(i>=w)visit(i-w);
        if(i+w<n)visit(i+w);
      }
      assert.equal(tail,area,'四向相連格數不符，陸塊 '+key+' 的第 '+zone+' 區');
      const neighbors=regions.map((r,b)=>({id:r.id,length:contacts[zone-1][b]})).filter(link=>link.length);
      assert.deepEqual(regions[zone-1].neighbors,neighbors);
      total+=area;
    }
    assert.equal(total,size,'陸塊有未分配的地格');
  }
  assert.equal(plan.totalZones,ids.size);
  assert.deepEqual(visited,initial);
  assert.deepEqual(source,{w,h,land:initial},'輸入遮罩被修改');
  assert.deepEqual(overrides,rules,'自訂規則被修改');
  cases++;
  return plan;
}

// 極小輸入、全海、全陸、貼邊長條、對角相鄰和跨列假連通。
assert.equal(check(grid(19,11,()=>0)).sizes.length,1);
check(grid(1,1,()=>1),split(1));
check(grid(128,128,()=>1));
check(grid(128,128,()=>1),split(16));
check(grid(3,2,()=>1),split(6));
check(grid(1,43,()=>1),split(12));
check(grid(71,13,(_,y)=>y===0),split(16));
const diagonal=grid(8,6,(x,y,i)=>i===7||y===x+1);
assert.equal(check(diagonal).sizes.length-1,6);
const dust=check(grid(128,128,(x,y)=>(x+y)%2===0));
assert.equal(dust.sizes.length-1,8192);

// 凹形海灣、環形陸地和湖心島、兩片腹地之間的一格地峽。
check(grid(31,19,(x,y)=>x<3||x>=28||y<3),split(7));
const ring=check(grid(33,31,(x,y)=>!x||!y||x===32||y===30||(x===16&&y===15)),split(11));
assert.equal(ring.sizes.length-1,2);
assert.equal(ring.get(1).auto,1);
assert.equal(ring.get(2).kind,'微型島嶼');
assert.equal(ring.get(2).axis,undefined);
const neck=grid(129,71,(x,y)=>x<58||x>=71||y===35);
const bridge=check(neck).get(1);
assert.equal(bridge.auto,2);
assert(bridge.cores.every(c=>c.area>0));
assert.equal(bridge.necks.length,1);
assert.equal(bridge.necks[0].center,35*129+64);
for(const count of [1,2,3,8,16])check(neck,split(count));

// 兩岸面積相差 16 倍時，按中心距離生長會越過狹頸，將較大的腹地切掉一角。
// 從一格到十七格都要沿地峽切開。補分、合併與恢復自動後再檢查局部區界。
for(let half=0;half<=8;half++){
  const unequal=grid(195,160,(x,y)=>x<150||x>155&&Math.abs(y-79)<19||Math.abs(y-79)<=half);
  const p=check(unequal),m=p.get(1),prior=p.zones.slice();
  assert.equal(m.auto,2);
  assert.equal(m.regions[0].neighbors[0].length,2*half+1);
  assert.equal(m.necks.length,1);
  assert.equal(m.necks[0].center%195,152);
  const extra=p.set(1,5);
  assert.equal(p.totalZones,5);
  assert(p.zones.every((z,i)=>!z||prior[i]===prior[extra.regions[z-1].center]));
  assert.deepEqual(p.overrides(),split(5));
  p.set(1,1);
  assert.equal(p.totalZones,1);
  assert.deepEqual(p.zones,unequal.land);
  assert.deepEqual(p.set(1,null),m);
  assert.deepEqual(p.zones,prior);
  assert.deepEqual(p.overrides(),[]);
  assert.equal(p.totalZones,2);
}
const channel=check(grid(192,128,x=>x!==78),[{key:0,count:6},{key:79,count:9}]);
assert.equal(channel.sizes.length-1,2);
assert.equal(channel.get(1).major,true);
assert.equal(channel.get(1).clipped,true);

// 十二座島使用相同的局部區號。更改第一座島的分區數，逐格檢查其餘
// 十一座的區界、中心、識別碼及子種子。交換設定順序結果也應相同。
const islands=grid(384,256,(x,y)=>x%96<72&&y<255&&y%85<68);
const rules=[{key:0,count:3},{key:96,count:4},{key:170*384+288,count:6}];
const a=check(islands,rules);
assert.equal(a.sizes.length-1,12);
assert.equal(a.counts[1],0);
assert.equal(a.get(1).kind,'邊界陸塊');
assert.equal(a.get(6).kind,'大型島嶼');
assert.deepEqual(a.overrides(),rules);
const summary=({auto,regions})=>({auto,regions:regions.map(({id,center,size,seeds})=>
  [id,center,size,...streams.map(key=>seeds[key])])});
const initialZones=a.zones.slice();
const original=Array.from(a.sizes,(_,label)=>label?summary(a.get(label)):null);
const modified=[{key:0,count:15},...rules.slice(1)];
for(const next of [rules,rules.slice().reverse(),modified]){
  const other=check(islands,next),changed=next===modified;
  for(let i=0;i<initialZones.length;i++){
    if(changed&&a.labels[i]===1)continue;
    assert.equal(other.zones[i],initialZones[i]);
  }
  for(let label=changed?2:1;label<a.sizes.length;label++)
    assert.deepEqual(summary(other.get(label)),original[label]);
}
const another=check(islands,rules,'海角 242');
for(const key of streams){
  const values=p=>p.get(1).regions.map(r=>r.seeds[key]);
  assert.notDeepEqual(values(another),values(a),'更換世界種子後仍沿用 '+key+' 子種子');
}

// 固定亂數序列。包含低陸地率的破碎島群和多洞大陸，各自指定最大陸塊的區數。
const random=core.random(109045);
for(let test=0;test<32;test++){
  const w=5+Math.floor(random()*47),h=5+Math.floor(random()*33);
  const source=grid(w,h,()=>random()<(test+1)/33);
  const g=core.groups(source.land,w,h);
  const key=g.labels.indexOf(g.sizes.indexOf(g.max));
  const count=1+Math.floor(random()*Math.min(16,g.max));
  check(source,g.total?[{key,count}]:[],'亂數分區 '+test);
}

// 索引 0 是有效的陸塊識別碼。海格、非首格和重複指定都不能誤套到該陸塊。
const tiny=grid(6,4,(x,y)=>x<4||x===5&&y===0);
for(const bad of [null,{}, {...tiny,w:0},{...tiny,h:1.5},{...tiny,land:[]},
  {...tiny,land:new Uint16Array(24)},{...tiny,land:tiny.land.subarray(1)},
  {...tiny,land:new Uint8Array(24).fill(2)}])
  assert.throws(()=>divisions.build(bad,seed));
for(const bad of ['',null,123])assert.throws(()=>divisions.build(tiny,bad));
for(const bad of [null,{},[null],[{}],[{key:0}],[{count:1}],split(0),split(17),split(1.5),split('2'),
  [{key:5,count:2}],[...split(1),...split(2)],
  ...[-1,1,4,24,0.5,'0'].map(key=>[{key,count:1}])])
  assert.throws(()=>divisions.build(tiny,seed,bad));

// README 雙岸範例。西岸 4 區、東岸 3 區，還原西岸後仍保留東岸的中心、種子及區界。
const demo=require('../docs/strait-divisions.json');
const {result,selected}=MapLab.generate.restore(demo);
assert.deepEqual(MapLab.generate.snapshot(result,selected),demo);
const d=result.divisions,[west,east]=d.order,eastern=d.get(east),prior=d.zones.slice();
assert.deepEqual([d.order.length,d.counts[1],d.totalZones],[84,2,89]);
assert.deepEqual([d.get(west).count,eastern.count],[4,3]);
d.set(west,2);
assert.equal(d.totalZones,87);
assert.equal(d.set(west,null).count,3);
assert.equal(d.totalZones,88);
assert.deepEqual(d.overrides(),[{key:eastern.key,count:3}]);
assert.deepEqual(d.get(east),eastern);
assert(d.zones.every((z,i)=>d.labels[i]===west?z===d.natural[i]:z===prior[i]));

if(process.argv.includes('--large')){
  const big=grid(23*64,13*64,x=>x!==735);
  const plan=check(big,[{key:0,count:16},{key:736,count:16}]);
  assert.equal(plan.sizes.length-1,2);
  console.log('G49 PASS 23 × 13 區塊，共 '+big.land.length+' 格、兩塊陸地各 16 區');
}
console.log('G49 PASS '+cases+' 組分區，四向連通、覆蓋、子種子、陸塊隔離與輸入檢查');
