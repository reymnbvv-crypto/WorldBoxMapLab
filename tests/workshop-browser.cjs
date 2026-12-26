'use strict';
// G75。用隨機地形的一組固定海岸與弧形島鏈測試離線預覽、取消、分層重抽、復原與匯出。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const {workshop,islands}=MapLab;
const group={...islands.defaults('arc',234),x:222,y:193,count:3,companions:4,r:6,angle:45};
const coast={at:-1,strength:30,seed:731,shelf:60,shelfSeed:732,keepIslands:true};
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
    };
    const click=async s=>{await p.click(s);await wait();};
    const download=async s=>{
      const [file]=await Promise.all([p.waitForEvent('download'),click(s)]);
      return fs.readFileSync(await file.path());
    };
    const load=async json=>{
      await p.setInputFiles('#configFile',{name:'晨星.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))});
      await wait();
    };
    const save=async()=>JSON.parse(await download('#saveConfig'));
    const tab=key=>click('[data-work-tab="'+key+'"]');
    const view=()=>p.inputValue('#view');
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    const original=await save();
    assert.equal(original.variant,'natural');
    await load({settings:{...original.settings,workshop:{...workshop.defaults(),groups:[group],coasts:[coast]}},
      stages:{...original.stages,workshop:1},variant:original.variant});
    const first=await save();
    await click('#openWorkshop');await tab('workCoast');
    await p.fill('#workStrength','80');await click('#tryCoast');
    assert.equal(await view(),'workDiff');
    assert(await p.locator('#generatorExport').evaluate(e=>e.inert));
    await click('#previewTiles');assert.equal(await view(),'workPreview');
    await click('#previewDelta');assert.equal(await view(),'workDiff');
    await click('#cancelCoast');assert.deepEqual(await save(),first);
    await click('#tryCoast');await click('#commitCoast');
    const changed=await save();
    assert.deepEqual(changed.settings.workshop.coasts,[{...coast,strength:80}]);
    const {selected:v}=generate.restore(changed);
    assert(v.coastStats.islets&&v.coastStats.added&&v.coastStats.removed);
    await tab('workRolls');
    await p.selectOption('#workScope',{index:2});
    await click('[data-work-roll="plant"]');
    const plants=await save();
    assert(plants.settings.workshop.rolls[0].at>=0);
    const rolled=generate.restore(plants).selected;
    assert.deepEqual(rolled.land,v.land);
    assert.deepEqual(rolled.data.tiles,v.data.tiles);
    assert.deepEqual(rolled.data.ice,v.data.ice);
    assert.notDeepEqual(rolled.data.plants,v.data.plants);
    await click('#workChanges');assert.equal(await view(),'workDiff');
    await click('#workUndo');assert.deepEqual(await save(),changed);
    await load(changed);assert.deepEqual(await save(),changed);
    await click('#generatorExport');await p.fill('#saveSlot','52');
    const files=await check(await download('#confirmExport'),v.data,'save52/');
    await click('#close');
    if(process.argv.includes('--stage')){
      const dir=path.resolve('驗證輸出','v0.15.0');
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'workshop.png'),files['preview.png']);
      fs.writeFileSync(path.join(dir,'workshop.json'),JSON.stringify(changed,null,2)+'\n');
    }
    await click('#openWorkshop');await tab('workRestore');
    await click('#showOrigin');assert.equal(await view(),'workOrigin');
    await click('#diffOrigin');assert.equal(await view(),'workCompare');
    await click('#showCurrent');assert.equal(await view(),'terrain');
    await click('#restoreCoast');assert.deepEqual((await save()).settings.workshop.groups,[group]);
    await click('#restoreWorld');await click('#confirmRestore');
    assert.deepEqual(await save(),original);
    await p.setViewportSize({width:360,height:780});
    await tab('workRolls');
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth&&
      document.getElementById('scrollArea').scrollWidth<=document.getElementById('scrollArea').clientWidth+1));
    assert.deepEqual(errors,[]);
    console.log('G75 PASS 離線自然化預覽、保留島鏈、重抽植被、復原、儲存與重載、ZIP 逐格核對、360 px',v.coastStats);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
