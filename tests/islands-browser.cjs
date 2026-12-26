'use strict';
// G76. Use a small blank sea so every island in the preview can be accounted for.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const {generate}=require('./terrain66.cjs');
const {terrain,islands}=MapLab;
const w=128,h=128;
const source=terrain.pack({w,h,land:new Uint8Array(w*h)});
const base=generate.run({...generate.defaults,width:2,height:2,terrain:source});
const groups=snapshot=>snapshot.settings.workshop.groups;
const forms=snapshot=>islands.build({w,h},groups(snapshot));
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,viewport:{width:1360,height:960}}),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const click=async selector=>{await p.click(selector);await wait();};
    const fill=(key,n)=>p.fill('#is'+key,String(n));
    async function save(){
      const [file]=await Promise.all([p.waitForEvent('download'),click('#saveConfig')]);
      return JSON.parse(fs.readFileSync(await file.path()));
    }
    async function load(snapshot){
      await p.setInputFiles('#configFile',{name:'sea.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot))});
      await wait();
      if(await p.isHidden('#workshop'))await click('#openWorkshop');
      await click('[data-work-tab="islandStudio"]');
    }
    async function mapPoint(x,y){
      const box=await p.locator('#map').boundingBox(),s=Math.min(box.width/w,box.height/h);
      await p.mouse.click(box.x+box.width/2+(x+.5-w/2)*s,box.y+box.height/2+(h/2-y-.5)*s);
    }
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    await load(generate.snapshot(base,base.pick));
    await click('#isGroup');
    assert(await p.isDisabled('#isApply'));
    assert(await p.evaluate(()=>document.querySelector('#saveConfig').inert&&document.querySelector('#generatorExport').inert));
    await click('#isTuning summary');
    await fill('Seed',234);await fill('CompanionSeed',123);await fill('Count',3);await fill('Companions',4);
    await click('#isAxis');await mapPoint(48,48);await mapPoint(80,80);
    assert.equal(await p.inputValue('#isAngle'),'45');
    assert.equal(await p.inputValue('#isX'),'64');
    assert.equal(await p.inputValue('#isY'),'64');
    await fill('R',7);await click('#isApply');
    const first=await save(),cluster=forms(first);
    assert.equal(cluster.length,7);
    assert.equal(groups(first)[0].type,'arc');
    assert.equal(generate.restore(first).selected.t.landTotal,cluster.reduce((n,f)=>n+f.body.length,0));
    await click('#isEdit');await click('#isCompanionsAgain');
    // Fix the new seed so layout checks do not depend on the browser's random values.
    await click('#isTuning summary');await fill('CompanionSeed',456);await click('#isApply');
    const rerolled=await save();
    assert.deepEqual(forms(rerolled).slice(0,3),cluster.slice(0,3));
    assert.notDeepEqual(forms(rerolled).slice(3),cluster.slice(3));
    await click('#isLock');assert(await p.isDisabled('#isEdit'));assert(await p.isDisabled('#isDelete'));
    await click('#isNew');await fill('X',64);await fill('Y',64);await fill('R',6);
    assert(await p.isDisabled('#isApply'));assert.match(await p.textContent('#isStatus'),/島嶼/);
    await click('#isCancel');
    const locked=await save();assert(groups(locked)[0].locked);
    await p.setViewportSize({width:360,height:844});
    await load(locked);assert.deepEqual(await save(),locked);assert(await p.isDisabled('#isEdit'));
    await click('#isNew');await fill('X',21);await fill('Y',95);
    await click('#isByArea');await fill('Area',210);
    await p.selectOption('#isTerrain','mountain');await p.selectOption('#isShape','long');
    await click('#isTuning summary');await fill('Seed',4567);await fill('Angle',90);
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await click('#isApply');
    const both=await save();assert.equal(groups(both).length,2);
    assert.equal(forms(both).at(-1).body.length,210);
    assert.deepEqual(forms(both).slice(0,7),forms(locked));
    await p.selectOption('#isList','1');await click('#isEdit');await fill('X',26);await click('#isApply');
    const moved=await save();
    assert.deepEqual(forms(moved).at(-1).body,forms(both).at(-1).body.map(i=>i+5));
    await p.selectOption('#isList','1');await click('#isDelete');
    assert.deepEqual(groups(await save()),groups(locked));
    await click('#isLock');assert(await p.isEnabled('#isEdit'));
    assert.deepEqual(errors,[]);
    console.log('G76 PASS offline island editor, two-point axis, reroll companions, locks, conflicts, replay, move/delete and 360px');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
