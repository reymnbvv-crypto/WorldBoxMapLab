'use strict';
// G83。同一個世界分別編輯海底、重塑和保護區，檢查取消、復原、設定及遊戲匯出。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1360,height:860}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
      assert.deepEqual(errors,[]);
    };
    const click=async s=>{await p.click(s);await wait();};
    const download=async s=>{
      const [file]=await Promise.all([p.waitForEvent('download'),click(s)]);
      return fs.readFileSync(await file.path());
    };
    const save=async()=>JSON.parse(await download('#saveConfig'));
    const tab=key=>click('[data-work-tab="'+key+'"]');
    const view=()=>p.inputValue('#view');
    const dir=process.argv.includes('--stage')&&path.resolve('驗證輸出','v0.16.0');
    if(dir)fs.mkdirSync(dir,{recursive:true});
    const shot=async name=>{if(dir)await p.screenshot({path:path.join(dir,name+'.png')});};
    const fits=async()=>assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth&&
      document.getElementById('scrollArea').scrollWidth<=document.getElementById('scrollArea').clientWidth+1));
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    const original=await save();
    assert.equal(original.variant,'natural');
    await click('#openWorkshop');await tab('workOcean');
    await click('#seeSea');assert.equal(await view(),'ocean');
    await p.selectOption('#workSeaMode','natural');await p.selectOption('#workSeaPreset','islands');
    await click('#workSeaAdvanced summary');
    await p.fill('#workSeaSeed','-1');assert(await p.isDisabled('#tryOcean'));
    await p.fill('#workSeaSeed','731');await fits();await shot('sea');
    await click('#tryOcean');assert.equal(await view(),'workSeaView');
    assert(await p.locator('#generatorExport').evaluate(e=>e.inert));
    await click('#previewTiles');assert.equal(await view(),'workPreview');await shot('water-tiles');
    await click('#previewDelta');assert.equal(await view(),'workDiff');
    await click('#cancelCoast');assert.deepEqual(await save(),original);
    await click('#tryOcean');await click('#commitCoast');
    const ocean=await save(),sea=ocean.settings.workshop.sea;
    assert.equal(ocean.stages.ocean,1);assert.equal(sea.seed,731);assert.equal(sea.link,95);
    await tab('workRestore');await click('#restoreOcean');assert.deepEqual(await save(),original);
    await click('#workUndo');assert.deepEqual(await save(),ocean);
    await tab('workRemodel');await fits();await shot('remodel-desktop');
    await click('#shapeSeeds summary');
    await p.fill('#shapeCoastSeed','4294967296');assert(await p.isDisabled('#tryShape'));
    await p.fill('#shapeCoastSeed','731');await p.fill('#shapeLandSeed','732');
    await p.fill('#keepCoast','16');await p.fill('#keepHeight','22');
    await p.selectOption('#shapeStyle','E');await click('#shapeSeeds summary');
    await click('#shapeGuards summary');await p.fill('#guardRadius','17');await click('#placeGuard');
    const box=await p.locator('#map').boundingBox();
    await p.mouse.click(box.x+box.width*.5,box.y+box.height*.5);
    assert.equal(await p.locator('#guardList .row').count(),1);
    await p.keyboard.press('Escape');assert.equal(await p.getAttribute('#placeGuard','aria-pressed'),'false');
    await shot('guard');await click('#tryShape');assert.equal(await view(),'workPreview');
    await shot('remodel-trial');await click('#previewSea');assert.equal(await view(),'workSeaView');
    await click('#commitCoast');await shot('remodel-applied');
    const changed=await save(),work=changed.settings.workshop;
    assert.equal(changed.stages.workshop,2);assert.deepEqual(work.sea,sea);
    assert.equal(work.reshapes[0].coast,84);assert.equal(work.reshapes[0].interior,78);
    assert.equal(work.guards[0].r,17);
    const {selected:v}=generate.restore(changed);
    assert(v.remodelStats.added&&v.remodelStats.removed&&v.remodelStats.raised&&v.remodelStats.changedWater);
    await click('#workChanges');assert.equal(await view(),'workDiff');
    await click('#workUndo');assert.deepEqual(await save(),ocean);
    await p.setInputFiles('#configFile',{name:'重塑.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(changed))});
    await wait();assert.deepEqual(await save(),changed);
    await click('#generatorExport');await p.fill('#saveSlot','52');
    const files=await check(await download('#confirmExport'),v.data,'save52/');
    await click('#close');
    if(dir){
      fs.writeFileSync(path.join(dir,'remodel.png'),files['preview.png']);
      fs.writeFileSync(path.join(dir,'remodel.json'),JSON.stringify(changed,null,2)+'\n');
    }
    await click('#openWorkshop');await tab('workRestore');await click('#restoreShape');
    const reset=await save();assert.deepEqual(reset.settings.workshop.reshapes,[]);
    assert.deepEqual(reset.settings.workshop.sea,sea);
    await click('#restoreWorld');await click('#confirmRestore');assert.deepEqual(await save(),original);
    await p.setViewportSize({width:360,height:780});
    for(const panel of ['workRemodel','workOcean']){
      await tab(panel);await fits();
      await p.locator('#'+panel).evaluate(e=>e.scrollIntoView({block:'start'}));
      await shot(panel+'-mobile');
    }
    assert.deepEqual(errors,[]);
    console.log('G83 PASS 兩種預覽、保護區、復原、水深與重塑還原、離線重播、ZIP、360 px',v.remodelStats);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
