'use strict';
// G45. Small, hand-built RGBA buffers in source image order. No canvas or DOM.
const assert=require('node:assert/strict');
global.MapLab={};
require('../WorldBox-Map-Lab/js/segment.js');
const {read}=MapLab.segment;
const defaults={mode:'color',target:'dark',threshold:128,color:[10,20,30],tolerance:45,
  denoise:0,gap:0,holes:'keep',holeArea:32};
const image=(width,pixels)=>({width,height:pixels.length/width,data:new Uint8ClampedArray(pixels.flat())});
const gray=(v,a=255)=>[v,v,v,a];
const ink=rows=>image(rows[0].length,[...rows.join('')].map(c=>gray(c==='#'?0:255)));
const strip=pixels=>image(pixels.length,pixels);
function run(input,extra={}){
  const before=input.data.slice(),out=read(input,{...defaults,...extra});
  assert.deepEqual(input.data,before,'source changed');
  for(const key of ['land','coverage','confidence']){
    assert(out[key] instanceof Uint8Array);
    assert.equal(out[key].length,input.width*input.height);
  }
  assert(out.land.every((v,i)=>v===+(out.coverage[i]>=128)));
  assert(out.confidence.every(v=>v<=100));
  const {removed,repaired,filled}=out;
  assert.equal(out.land.reduce((n,a)=>n+a,0),
    read(input,{...defaults,...extra,denoise:0,gap:0,holes:'keep'}).land.reduce((n,a)=>n+a,0)-removed+repaired+filled);
  return out;
}
const check=(out,rows)=>assert.deepEqual(out.land,Uint8Array.from(rows.join(''),c=>+(c==='#')));
const row=values=>strip(values.map(v=>gray(v)));

// Threshold ties and BT.601 (green is brighter than red).
const shades=[0,1,110,127,128,145,254,255],gradient=row(shades);
const dark=run(gradient),light=run(gradient,{target:'light'});
check(dark,['####....']);
assert.deepEqual(dark.coverage,light.coverage.map(x=>255-x));
assert.equal(light.coverage[3],127);
assert.equal(light.coverage[4],128);
assert.deepEqual([...light.confidence],[100,100,100,0,0,100,100,100]);
check(run(strip([[255,0,0,255],[0,255,0,255],[0,0,255,255]])),['#.#']);
check(run(gradient,{threshold:0}),['........']);
check(run(gradient,{threshold:255,target:'light'}),['.......#']);

const alpha=strip(shades.map(v=>gray(255,v)));
const a=run(alpha,{mode:'alpha'});
assert.deepEqual([...a.coverage],shades);
check(a,['....####']);
check(run(alpha,{mode:'alpha',threshold:0}),['.#######']);
check(run(alpha,{mode:'alpha',threshold:255}),['.......#']);
check(run(alpha,{target:'light'}),['....####']);
check(run(strip([gray(0,0),gray(0,127),gray(0,128)])),['..#']);

// Reference colour, RMS distance 10, just over 10, just under 10, and
// transparent pixels whose hidden RGB must never be mistaken for land.
const colors=strip([[10,20,30,255],[20,30,40,255],[28,20,30,255],[27,20,30,255],
  [10,20,30,0],[204,250,164,0]]);
for(const mode of ['color','line']){
  check(run(colors,{mode,target:'land',tolerance:10}),['##.#..']);
  check(run(colors,{mode,target:'sea',tolerance:10}),['..#...']);
  const exact=run(colors,{mode,target:'land',tolerance:0});
  assert.deepEqual([...exact.coverage],[255,0,0,0,0,0]);
  check(run(colors,{mode,target:'sea',tolerance:255}),['......']);
  check(run(colors,{mode,target:'land',tolerance:255}),['####..']);
}

// Land touches three sides, the central sea lane exits at both ends, and
// the right-hand land bridge and island are only one pixel wide.
const coast=['##.##......','##.##......','##.#####...','##....##..#','##....##...'];
const untouched=run(ink(coast));
check(untouched,coast);
assert.deepEqual([untouched.removed,untouched.repaired,untouched.filled],[0,0,0]);
check(run(ink(coast),{holes:'all',denoise:3}),coast);

// Eight-connected ink. Strength 1 removes just the isolated dot, strength
// 2 also removes the diagonal pair, and strength 3 removes the six-pixel patch.
const specks=ink(['#.............','...#...#..###.','........#.###.','..............']);
for(const [level,count] of [[1,1],[2,3],[3,9]]){
  const out=run(specks,{mode:'line',denoise:level});
  assert.equal(out.removed,count);
  assert.equal(out.land[0],1);
  assert.equal(out.confidence[0],100);
  assert.equal(out.confidence[17],0);
  assert.equal(out.coverage[17],0);
}

// An orthogonal outlet keeps water open. A diagonal contact with exterior
// water does not. Selective filling measures the whole enclosed area.
const lakes=['.#######.','#.##..##.','####..##.','########.','#######..'];
const small=run(ink(lakes),{holes:'small',holeArea:3});
check(small,[lakes[0],'####..##.',...lakes.slice(2)]);
assert.equal(small.filled,1);
assert.equal(small.coverage[10],255);
assert.equal(small.confidence[10],0);
const full=run(ink(lakes),{holes:'small',holeArea:4});
assert.equal(full.filled,5);
assert.deepEqual(full,run(ink(lakes),{holes:'all'}));
const open=ink(['..####.##..','..#.....#..','..#.....#..','..#.....#..','..#######..']);
assert.equal(run(open,{mode:'line',holes:'all'}).filled,0);
const repaired=run(open,{mode:'line',gap:1,holes:'all'});
check(repaired,Array(5).fill('..#######..'));
assert.equal(repaired.repaired,1);
assert.equal(repaired.filled,15);
assert.equal(repaired.confidence[6],0);
assert.equal(repaired.confidence[5],100);

// A diagonal pencil break remains after an ordinary square closing. Filling
// between dilation and erosion must be limited to explicitly sealed line art.
const pencil=ink(['.#####.....','.#.....###.','.#.......#.','.#.......#.','.#.......#.','.#.......#.','.#########.']);
assert.equal(run(pencil,{mode:'line',holes:'all'}).filled,0);
assert.equal(run(pencil,{mode:'color',gap:1,holes:'all'}).filled,0);
assert.equal(run(pencil,{mode:'line',gap:1,holes:'keep'}).land[38],0);
const sealed=run(pencil,{mode:'line',gap:1,holes:'all'});
assert.equal(sealed.filled,33);
assert.equal(sealed.land[38],1);
assert.equal(sealed.confidence[38],0);

// A square closing is extensive even at image corners. Check both axes
// and both sides of the exact gap width cutoff, including one-pixel strips.
for(const gap of [1,2,3,6])for(const width of [gap*2,gap*2+1]){
  const line='#'+'.'.repeat(width)+'#';
  for(const rows of [[line],[...line]]){
    const result=run(ink(rows),{gap});
    assert.equal(result.repaired,width===gap*2?width:0);
    check(result,width===gap*2?['#'.repeat(line.length)]:[line]);
  }
}
const isolated=['.....','..#..','.....'];
check(run(ink(isolated),{gap:3}),isolated);
const combined=run(ink(isolated),{denoise:1,gap:3,holes:'all'});
check(combined,['.....','.....','.....']);
assert.deepEqual([combined.removed,combined.repaired,combined.filled],[1,0,0]);
for(const mask of [['#'],['.'],['##','##'],['..','..']])
  check(run(ink(mask),{denoise:3,gap:3,holes:'all'}),mask);

for(const bad of [null,{}, {...gradient,width:0},{...gradient,height:.5},{...gradient,width:8193},
  {...gradient,width:4096,height:4097},{...gradient,data:new Uint8Array(32)},
  {...gradient,data:gradient.data.subarray(4)}])
  assert.throws(()=>read(bad,defaults),/原圖|像素/);
for(const option of [{mode:'rgb'},{target:'mixed'},{color:null},{color:[1,2]},{color:new Array(3)},
  {color:[1,2,300]},{tolerance:256},{threshold:-1},{threshold:1.2},{denoise:4},{gap:-1},
  {gap:1.5},{holes:'none'},{holeArea:0},{holeArea:NaN}])
  assert.throws(()=>read(gradient,{...defaults,...option}),/辨識|補洞/);
console.log('G45 PASS RGB, luma, alpha, coverage, noise, closing, connected water and boundaries');
