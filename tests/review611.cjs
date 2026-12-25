'use strict';
// Use the application renderer for both versions. The new PNG must also
// match the preview from the actual offline browser ZIP.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {PNG}=require('pngjs'),{generate,styles}=require('./terrain66.cjs'),{render}=require('./traffic68.cjs');
const {spurs,version,prior,out}=require('./coast611.cjs');
const {createHash}=require('node:crypto');
const reference=require('../fixtures/replays.json')[version];
fs.mkdirSync(out,{recursive:true});
const file=name=>path.join(out,name);
const write=(name,data)=>fs.writeFileSync(file(name),data);
const cases=[
  ['遠島134大圖','巨型島 · 16 × 9','沿巨型島南方的大陸北岸向東看，再比較右側大陸的西岸。留意成排、等寬的水平及垂直沙地。'],
  ['巨型離島','巨型島 · 6 × 4','與第一組使用相同的種子。小圖的岸線退縮較淺，請同時比較岬角與海峽。'],
  ['比例6','適中島 · 9 × 6','比較西側大陸南岸的形狀，以及島上土壤和山脊。'],
  ['雙島共圍','雙島與內海','比較外海的兩座島和內海出口。兩個出口的通航寬度另列於下方。'],
  ['四島','四座島嶼','多座島會共用所屬大陸的預算。留意海岸與島嶼之間的距離。'],
  ['無規劃大島','關閉大島','對照組。沒有規劃大島時兩版遊戲地格應完全一致。']
];
function compare([name,title,note]){
  const snap=reference[name].snapshot,c=snap.settings;
  assert.equal(c.version,version);assert.equal(snap.variant,'natural');
  const images=[];
  const sides=[prior,version].map(id=>{
    const r=generate.run({...c,version:id}),v=r.list[0],png=render(r,v);
    const label=id===version?name:'v0610-'+name;
    assert(!v.reasons.length);
    const pixels=PNG.sync.read(png).data;
    if(id===version)assert.equal(createHash('sha256').update(pixels).digest('hex'),reference[name].rgba,name);
    write(label+'.png',png);
    write(label+'.json',JSON.stringify(generate.snapshot(r,v),null,2)+'\n');
    images.push(pixels);
    const t=spurs(v.land,r.b,v.types);
    return {id,label,spurs:t.count,longest:t.longest,tiles:t.tiles,land:(100*v.ratio).toFixed(2),
      area:v.t.big.reduce((s,f)=>s+f.area,0),mouths:v.t.inland?.exits.map(e=>e.width)};
  });
  if(!c.islandCount)assert(images[0].equals(images[1]));
  console.log(name,sides.map(x=>[x.spurs,x.longest,x.area,x.land]));
  return {title,note,seed:c.seed,style:styles.labels[styles.lead(c.style)],sides};
}
const entries=cases.map(compare);
write('遊戲地格對照.html',`<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>大島與海岸 · 遊戲地格對照</title><style>
*{box-sizing:border-box}body{margin:0 auto;padding:22px 18px 42px;max-width:1080px;background:#0f1924;color:#eef6fa;font:16px/1.55 system-ui,sans-serif}
header,nav,.controls,article div{display:flex;align-items:center;justify-content:space-between;gap:9px;flex-wrap:wrap}
header,a{color:#80ead1;font-size:14px}a{text-underline-offset:4px}h1{font-size:clamp(25px,4vw,34px);margin:20px 0 4px}
p,footer{color:#b8cbdc;font-size:15px;margin:4px 0 15px}nav{justify-content:start;margin:12px 0}
button{font:inherit;font-size:14px;cursor:pointer;color:inherit;background:#1b3042;border:1px solid #3c5567;border-radius:6px;padding:6px 10px}
button[aria-pressed=true],button:hover{color:#0e242a;background:#7be2c6}strong{font-size:17px}#meta{color:#bbd1e1;font-size:14px}
#compare{position:relative;overflow:hidden;margin-top:10px;background:#1e3042;--bar:50%}
img{display:block;width:100%;image-rendering:pixelated}#new{position:absolute;inset:0;clip-path:inset(0 0 0 var(--bar))}
#line{position:absolute;top:0;bottom:0;left:var(--bar);width:2px;background:#fff;box-shadow:0 0 5px #112537;pointer-events:none}
.controls{margin:10px 0 16px;flex-wrap:nowrap}input{min-width:20px;flex:1;accent-color:#72dcbc;cursor:ew-resize}
main{display:grid;grid-template-columns:1fr 1fr;gap:12px}article{padding:14px;background:#19293a;border-radius:9px;font-size:15px}
article div{margin-bottom:5px}article a{white-space:nowrap}footer{margin:14px 0 0;font-size:14px}
@media(max-width:660px){main{grid-template-columns:1fr}body{padding:16px 10px}button{padding:5px 7px}nav{gap:6px}}
</style></head><body>
<header>WORLDBOX　／　地圖工坊　v0.6.11<a href="../../WorldBox-Map-Lab/index.html">開啟工坊 ↗</a></header>
<h1>大島與海岸 <span id="meta"></span></h1>
<nav aria-label="比較案例"></nav><p id="note"></p>
<div id="compare"><img id="old" alt="v0.6.10 遊戲地格"><img id="new" alt="v0.6.11 遊戲地格"><div id="line"></div></div>
<div class="controls"><button id="before">全看舊版</button><input aria-label="左右比較" type="range" value="50"><button id="after">全看新版</button></div>
<main></main>
<footer>左側為 v0.6.10，右側為 v0.6.11。拖動滑桿可比較同一位置。直線細刺指河湖形成前寬 1 格、長至少 3 格、兩側皆為水的水平或垂直突出物。下載設定後可在工坊載入同一方案。</footer>
<script>
const entries=${JSON.stringify(entries)},get=id=>document.getElementById(id),range=document.querySelector('input');
function slide(x){range.value=x;get('compare').style.setProperty('--bar',x+'%');get('line').hidden=+x===0||+x===100}
range.oninput=()=>slide(range.value);get('before').onclick=()=>slide(100);get('after').onclick=()=>slide(0);
function show(i){
  const row=entries[i];get('meta').textContent=row.style+'型　'+row.seed;
  get('note').textContent=row.note;
  document.querySelectorAll('nav button').forEach((b,k)=>b.setAttribute('aria-pressed',i===k));
  get('old').src=row.sides[0].label+'.png';get('new').src=row.sides[1].label+'.png';slide(50);
  document.querySelector('main').innerHTML=row.sides.map(s=>'<article><div><strong>v'+s.id+'</strong><a href="'+s.label+'.png">開啟原圖</a><a download href="'+s.label+'.json">下載設定 ↓</a></div>直線細刺 '+s.spurs+' 條 · 最長 '+s.longest+' 格<br>規劃大島合計 '+s.area.toLocaleString('zh-Hant')+' 格 · 陸地率 '+s.land+'%'+(s.mouths?'<br>出口寬度 '+s.mouths.join('、')+' 格':'')+'</article>').join('');
}
entries.forEach((e,i)=>{const btn=document.createElement('button');btn.textContent=e.title;btn.onclick=()=>show(i);document.querySelector('nav').append(btn)});show(0);
</script></body></html>`);
console.log('PASS',entries.length,'offline pairs');
