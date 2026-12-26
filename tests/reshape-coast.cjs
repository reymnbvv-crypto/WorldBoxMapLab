'use strict';
// G80。平直岸線、大陸與離島、保護區及局部範圍。輸入為開河前海陸遮罩。
const assert=require('node:assert/strict');
global.MapLab={};
for(const mod of ['core','insular','naturalize'])require('../WorldBox-Map-Lab/js/'+mod+'.js');
const {run,reshape}=MapLab.naturalize,{groups,coastDistance}=MapLab.core;
const w=256,h=192,n=w*h;
const mask=f=>Uint8Array.from({length:n},(_,i)=>+f(i%w,Math.floor(i/w)));
const plain=mask((x,y)=>Math.hypot((x-126)/85,(y-88)/61)<1);
const island=(x,y)=>x>210&&x<=222&&y>=45&&y<54;
const lake=(x,y)=>x>=15&&x<32&&y>=64&&y<76;
const linked=mask((x,y)=>x<53&&y>=16&&y<=133&&!lake(x,y)||
  x>=53&&x<72&&y>=61&&y<=63||x>=72&&x<115&&y>=12&&y<=149||
  x>=117&&x<189&&y>=18&&y<181||island(x,y));
const options={w,h,seed:731,keepIslands:true,strength:100};
const mark=(x,y)=>y*w+x;
const water=a=>a.map(v=>1-v);
const count=a=>groups(a,w,h).sizes.length-1;
function check(land,settings={}){
  const before=land.slice();
  const result=reshape({...options,land,...settings}),after=result.land;
  assert.deepEqual(land,before);
  assert.notEqual(after,land);
  assert.equal(count(land),count(after),'陸塊合併或斷開');
  assert.equal(count(water(land)),count(water(after)),'水域合併或斷開');
  let plus=0,minus=0;
  for(let i=0;i<n;i++)if(land[i]!==after[i]){
    if(after[i])plus++;else minus++;
    const x=i%w,y=Math.floor(i/w);
    assert(x>=3&&x<w-3&&y>=3&&y<h-3,'改動圖框');
    assert(!settings.protect?.[i]&&(!settings.scope||settings.scope[i]),'越過指定範圍');
  }
  assert.deepEqual([result.added,result.removed],[plus,minus]);
  return result;
}

// 固定種子比較 4D 與 4F，確認擴及灣岬尺度，保留腹地。
const basic=run({...options,land:plain}),soft=check(plain,{strength:25}),strong=check(plain);
assert.deepEqual(check(plain,{strength:0}).land,plain);
assert.deepEqual(reshape({...options,land:plain}),strong);
assert.notDeepEqual(reshape({...options,land:plain,seed:732}).land,strong.land);
const total=r=>r.added+r.removed;
assert(total(soft)>0&&total(strong)>2*total(soft));
assert(total(strong)>2*total(basic));
const inner=coastDistance(plain,w,h),outer=coastDistance(water(plain),w,h);
function reach(r){
  let max=0;
  for(let i=0;i<n;i++)if(r.land[i]!==plain[i])max=Math.max(max,inner[i],outer[i]);
  return max;
}
assert(reach(strong)>2*reach(basic));
for(let i=0;i<n;i++)if(inner[i]>=40)assert.equal(strong.land[i],1,'大陸核心消失');

// 橫向三格地峽、縱向兩格海峽，兩側岸格也不移動。
const edited=check(linked),dry=groups(edited.land,w,h),wet=groups(water(edited.land),w,h);
assert(edited.added&&edited.removed);
assert.equal(dry.labels[mark(21,48)],dry.labels[mark(90,65)]);
assert.notEqual(dry.labels[mark(90,65)],dry.labels[mark(155,77)]);
assert.equal(wet.labels[mark(115,12)],wet.labels[mark(115,158)]);
assert.equal(dry.sizes[dry.labels[mark(215,49)]],108);
assert.equal(wet.sizes[wet.labels[mark(20,70)]],204);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if(x>=53&&x<72&&y>=60&&y<=64||x>=114&&x<=117&&y>=18&&y<=149||island(x,y)||lake(x,y)){
    assert.equal(edited.land[mark(x,y)],linked[mark(x,y)],'改動島湖或狹窄通道 '+[x,y]);
  }
}

// 圓形保護區跨過東岸，另外選取小島時可以解除原有島嶼輪廓限制。
const scope=mask(x=>x>116),protect=mask((x,y)=>Math.hypot(x-187,y-86)<=32);
const regional=check(linked,{scope,protect}),small={scope:mask(x=>x>200)};
assert(total(regional)>0);
assert.equal(total(check(linked,small)),0);
assert(total(check(linked,{...small,keepIslands:false}))>0);
for(const a of [new Uint8Array(n),new Uint8Array(n).fill(1)])assert.equal(total(check(a)),0);
assert.throws(()=>reshape({...options,land:plain,protect:new Uint8Array(2)}),/尺寸/);
assert.throws(()=>reshape({...options,land:plain,strength:-1}),/強度/);
console.log('G80 PASS 灣岬重塑、腹地、狹窄通道、島湖和局部保護，4D / 4F 改動',total(basic),total(strong),'格');
