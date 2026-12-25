'use strict';
// G42. Exercise the actual file:// fallback and a hosted subpath (including
// the worker's importScripts) with all HTTP responses supplied locally.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const root=path.resolve('WorldBox-Map-Lab'),base='https://example.invalid/WorldBoxMapLab/';
const stage=process.argv.includes('--stage'),out=path.resolve('驗證輸出','v0.7.0-驗證');
const shot=async (p,name)=>{
  if(!stage)return;
  await p.locator('#toast').waitFor({state:'hidden'});
  await p.screenshot({path:path.join(out,name+'.png')});
};
const wait=async p=>{
  await p.locator('#busy').waitFor({state:'hidden'});
  if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
};
const click=async(p,sel)=>{await p.click(sel);await wait(p);};
async function download(p,sel){
  const pending=p.waitForEvent('download');
  await click(p,sel);
  return fs.readFileSync(await (await pending).path());
}
const save=async p=>JSON.parse(await download(p,'#saveConfig'));
async function restore(p,snap){
  await p.setInputFiles('#configFile',{name:'world.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snap))});
  await wait(p);
}
async function point(p,x,y){
  const box=await p.locator('#map').boundingBox(),s=Math.min(box.width/384,box.height/256);
  await p.mouse.click(box.x+box.width/2+s*(x-192+.5),box.y+box.height/2+s*(128-y-.5));
}
async function edit(p){
  await click(p,'[data-tab=adjustments]');
  await click(p,'[data-index="1"]');
  const original=await save(p);
  await shot(p,'before');
  await click(p,'#addIsland');
  await point(p,103,135);
  assert(await p.isDisabled('#confirmIsland'));
  assert.match(await p.textContent('#islandStatus'),/陸地|保護/);
  await point(p,222,193);
  await p.fill('#islandRadius','22');
  await click(p,'#islandAgain');
  await shot(p,'placing');
  await click(p,'#cancelIsland');
  assert.deepEqual(await save(p),original);

  // Replay the same contour in a real browser regardless of OS randomness.
  const fixed=MapLab.adjust.add(generate.restore(original).result,{x:222,y:193,r:25,seed:234});
  const r=generate.run(fixed),snap=generate.snapshot(r,r.list[1]);
  await restore(p,snap);
  await shot(p,'island');
  assert.deepEqual(await save(p),snap);
  await click(p,'#generatorExport');await p.fill('#saveSlot','52');
  const files=await check(await download(p,'#confirmExport'),r.list[1].data,'save52/');
  assert.deepEqual(PNG.sync.read(files['preview.png']).data,PNG.sync.read(fs.readFileSync('docs/island-edit.png')).data);
  if(stage)fs.writeFileSync(path.join(out,'preview.png'),files['preview.png']);
  await click(p,'#close');
  await click(p,'#addIsland');
  await p.fill('#islandRadius','10');await point(p,238,114);
  assert(!await p.isDisabled('#confirmIsland'));
  await click(p,'#confirmIsland');
  const two=await save(p);
  assert.equal(two.variant,'bridge');
  assert.equal(two.settings.adjust.islands.length,2);
  const island=two.settings.adjust.islands[1];
  assert.deepEqual([island.x,island.y,island.r],[238,114,10]);
  await click(p,'[data-part=river]');
  const river=await save(p);
  assert.equal(river.variant,'bridge');assert(river.settings.adjust.riverSeed);
  assert.deepEqual(river.settings.adjust.islands,two.settings.adjust.islands);
  await restore(p,river);
  assert.deepEqual(await save(p),river);
  await click(p,'[data-part=plant]');
  assert.equal(await p.inputValue('#view'),'plants');
  await click(p,'#undoAdjust');
  assert.deepEqual(await save(p),river);
  await click(p,'#submitMap');
  assert(await p.isVisible('#confirmWorld'));
  await click(p,'#close');
  assert.deepEqual(await save(p),river);
  await click(p,'#submitMap');await click(p,'#confirmWorld');
  const fresh=await save(p);
  assert.notEqual(fresh.settings.seed,river.settings.seed);
  assert(!fresh.settings.adjust);
  await restore(p,original);
  await p.setViewportSize({width:390,height:844});
  await click(p,'#addIsland');
  await point(p,222,193);
  await click(p,'#confirmIsland');
  assert.equal((await save(p)).settings.adjust.islands.length,1);
  assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await click(p,'#undoAdjust');assert.deepEqual(await save(p),original);
}
async function batch(p,hosted){
  await click(p,'#openBatch');
  await p.selectOption('#batchCount','2');
  await p.click('#generateBatch');
  await p.click('#stopBatch');
  assert.match(await p.textContent('#batchStatus'),/已停止/);
  await p.selectOption('#batchCount',hosted?'2':'6');
  await p.click('#generateBatch');
  await p.locator('#stopBatch').waitFor({state:'hidden'});
  const count=hosted?2:6,rows=p.locator('#batchGrid h3');
  assert.equal(await rows.count(),count,await p.textContent('#batchGrid'));
  const titles=await rows.allTextContents(),seeds=titles.map(s=>s.split('　')[1]);
  assert.equal(new Set(seeds).size,count);
  assert(await p.locator('#batch').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  if(!hosted){
    await shot(p,'mobile');
    await p.setViewportSize({width:1440,height:940});
    await shot(p,'candidates');
  }
  await p.selectOption('#batchSort','total');
  const scores=await p.locator('#batchGrid .rating').evaluateAll(nodes=>nodes.map(
    n=>Number(n.textContent.match(/([0-9.]+) 分$/)?.[1]??-1)));
  assert.deepEqual(scores,scores.slice().sort((a,b)=>b-a));
  await p.selectOption('#batchSort','index');
  const thumb=await p.locator('#batchGrid [data-index="1"] canvas').evaluate(c=>c.toDataURL());
  await p.selectOption('#batchLayer','biomes');
  await p.click('#batchGrid .enlarge');
  assert.equal(await p.locator('#batchGrid .zoomed').count(),1);
  await p.click('#batchGrid .zoomed .enlarge');
  await p.click('#batchGrid [data-index="1"] .keep');
  await p.selectOption('#batchCount','2');
  await p.click('#generateBatch');
  await p.locator('#stopBatch').waitFor({state:'hidden'});
  assert.equal(await rows.count(),2);
  assert.equal(await rows.nth(1).textContent(),titles[1]);
  assert.notEqual(await rows.first().textContent(),titles[0]);
  await p.selectOption('#batchSort','total');
  await p.click('#batchGrid .kept .choose');
  await wait(p);
  const snap=await save(p);
  assert.equal(snap.settings.seed,seeds[1]);
  assert.equal(generate.restore(snap).result.pick.id,snap.variant);
  const replay=await p.evaluate(snapshot=>{
    const {selected}=MapLab.generate.restore(snapshot);
    return MapLab.palette.render(selected.data).toDataURL();
  },snap);
  // These 384 x 256 previews fit in the thumbnail without resampling.
  assert(thumb===replay,'Selected world must match its original terrain preview');
  assert.equal(await p.locator('#variants button').count(),3);
  await click(p,'#openBatch');
  assert.equal(await p.locator('#batchGrid .kept').count(),1);
  await p.click('#closeBatch');
}
(async()=>{
  if(stage)fs.mkdirSync(out,{recursive:true});
  const b=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    for(const hosted of [false,true]){
      const p=await b.newPage({offline:!hosted,viewport:{width:1366,height:815},acceptDownloads:true});
      p.setDefaultTimeout(60000);
      const errors=[],workers=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
      p.on('worker',w=>workers.push(w.url()));
      if(hosted){
        await p.context().route('**/*',async route=>{
          const url=route.request().url(),file=url.slice(base.length)||'index.html';
          if(!url.startsWith(base)||!/^([\w-]+\/)?[\w-]+\.(html|css|js|svg)$/.test(file)){
            errors.push(url);return route.abort();
          }
          await route.fulfill({path:path.join(root,file)});
        });
      }else p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
      await p.goto(hosted?base:pathToFileURL(path.join(root,'index.html')).href);
      if(!hosted)await edit(p);
      // A silent worker fallback must be visible to this test.
      if(hosted)await p.evaluate(()=>{
        const run=MapLab.generate.run;
        window.runs=0;
        MapLab.generate.run=(...args)=>{window.runs++;return run(...args);};
      });
      await batch(p,hosted);
      if(hosted){
        assert(workers.includes(base+'js/batch.js'));
        assert.equal(await p.evaluate(()=>window.runs),0);
      }
      assert.deepEqual(errors,[]);
      await p.close();
      console.log('G42 PASS',hosted?'subpath worker':'offline island, ZIP, replay, undo, mobile and 6 candidates');
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
