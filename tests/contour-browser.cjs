'use strict';
// G56。離線圖片匯入、分區、山川、環境、局部重算、測點、重播和存檔驗收。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const original=require('../docs/strait-divisions.json');
const [site='WorldBox-Map-Lab']=process.argv.slice(2).filter(arg=>arg!=='--large');
function islands(){
  const img=new PNG({width:384,height:256});
  for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){
    const land=(x-72)**2+(y-130)**2<102**2||(x-280)**2+(y-120)**2<72**2;
    img.data.writeUInt32BE(land?0x192a30ff:0,4*(y*img.width+x));
  }
  return {name:'兩島.png',mimeType:'image/png',buffer:PNG.sync.write(img)};
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,acceptDownloads:true,hasTouch:true,viewport:{width:1366,height:875}});
    const errors=[],logs=[],rejected=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    p.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const click=async s=>{await p.click(s);await wait();};
    const select=async(s,value)=>{await p.selectOption(s,String(value));await wait();};
    const tab=key=>click('[data-contour-tab="'+key+'"]');
    const download=async s=>{
      const [file]=await Promise.all([p.waitForEvent('download'),click(s)]);
      return fs.readFileSync(await file.path());
    };
    const save=async()=>JSON.parse(await download('#saveConfig'));
    const load=async(snap,invalid=false)=>{
      await p.setInputFiles('#configFile',{name:'輪廓.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snap))});
      if(!invalid)return wait();
      await p.locator('#errorMessage').waitFor();
      rejected.push(await p.textContent('#errorMessage'));
      await click('#again');
    };
    async function exported(snap){
      const {selected}=generate.restore(snap);
      await click('#generatorExport');await p.fill('#saveSlot','52');
      const files=await check(await download('#confirmExport'),selected.data,'save52/');
      await click('#close');
      return files['preview.png'];
    }
    const narrow=async()=>{
      const sizes=await p.evaluate(()=>{
        const pane=document.getElementById('scrollArea');
        return [document.body.scrollWidth-innerWidth,pane.scrollWidth-pane.clientWidth];
      });
      assert(sizes.every(n=>n<=1),'窄螢幕溢出 '+sizes);
    };
    await p.goto(pathToFileURL(path.resolve(site,'index.html')).href);await wait();
    await click('[data-tab=environment]');
    await load(original);
    assert(await p.isVisible('#contourStart')&&await p.isHidden('#environment'));
    await click('#contourStart');
    assert(await p.isVisible('#contourTabs')&&await p.isHidden('#tabs'));
    assert(!await p.isChecked('#contourWater'));
    const locked=await save();
    const {result:r}=generate.restore(locked),[a,b]=r.divisions.order;
    assert.equal(locked.settings.contour.water,false);
    assert.deepEqual(locked.settings.terrain,original.settings.terrain);
    assert.deepEqual(locked.settings.divisions,original.settings.divisions);
    await click('#contourWater');
    assert(await p.isDisabled('#generatorExport')&&await p.isDisabled('#saveConfig'));
    await click('#submitMap');
    const wet=await save();
    assert(wet.settings.contour.water&&wet.settings.contour.release);
    assert.equal(wet.stages.contourRelief,2);
    assert.equal(await p.inputValue('#contourModel'),'2');
    const preview=await exported(wet);

    // 載入上版設定時必須保留原山系。切換版本後應更新高度和匯出，復原須能逐檔重建。
    const classic=require('../docs/strait-contour.json');
    await load(classic);
    assert.equal(await p.inputValue('#contourModel'),'1');
    assert.match(await p.innerText('#contourModelNote'),/多樣山系/);
    assert.deepEqual(await save(),classic);
    const oldPreview=await exported(classic);
    assert(!oldPreview.equals(preview));
    await select('#contourModel',2);
    assert(await p.isDisabled('#saveConfig'));
    await click('#contourUndo');
    assert.equal(await p.inputValue('#contourModel'),'1');
    await select('#contourModel',2);await click('#submitMap');
    assert.deepEqual(await save(),wet);
    assert.deepEqual(await exported(wet),preview);
    await tab('contourAdjust');
    await click('#contourChanges');
    assert.equal(await p.inputValue('#view'),'changes');
    await click('#contourUndo');
    assert.deepEqual(await save(),classic);
    assert.deepEqual(await exported(classic),oldPreview);
    await load(wet);
    await select('#contourModel',1);await click('#submitMap');
    assert.deepEqual(await save(),classic);
    await click('#contourUndo');
    assert.deepEqual(await save(),wet);
    await click('#contourStop');
    assert.deepEqual(await save(),original);
    await click('#contourStart');
    assert.deepEqual(await save(),wet);

    await select('#contourStyle','mix');
    const number=p.locator('#contourMix input');
    await number.nth(2).fill('0');
    assert(await p.isDisabled('#submitMap'));
    assert.match(await p.textContent('#warning'),/權重/);
    await number.nth(1).fill('40');await number.nth(3).fill('80');
    await p.fill('#contourSeed',' ');
    assert(await p.isDisabled('#submitMap'));
    await p.fill('#contourSeed','雙岸 901');
    await p.fill('#ct-riverWidth','3');await p.fill('#ct-passes','4');
    await p.fill('#ct-relief','56');await p.fill('#ct-lakes','27');
    await tab('environment');
    assert(await p.isHidden('#classic'));
    await select('#latitude','north');await select('#wind','N');
    await p.fill('#eco-heat','62');
    await select('#ecoMode','custom');
    assert.match(await p.innerText('#ecoModeHint'),/同一陸塊/);
    await tab('contourAdjust');
    assert(await p.isDisabled('[data-roll=all]'));
    await click('#submitMap');
    const mixed=await save(),c=mixed.settings;
    assert.deepEqual(c.contour.mix,[0,40,0,80,0]);
    assert.deepEqual([c.seed,c.riverWidth,c.contour.passes,c.contour.relief,c.contour.lakes],['雙岸 901',3,4,56,27]);
    assert.deepEqual([c.latitude,c.environment.wind,c.environment.heat,c.environment.mode],['north','N',62,'custom']);
    await click('#contourUndo');assert.deepEqual(await save(),wet);
    await tab('contourTerrain');
    await click('#contourDice');await select('#contourStyle',4);
    await click('#contourUndo');
    assert.equal(await p.inputValue('#contourSeed'),wet.settings.seed);
    assert.deepEqual(await save(),wet);

    await tab('terrainInfo');
    assert.equal(await p.inputValue('#massSelect'),String(a));
    await select('#massSelect',b);
    await click('#divisionMore');
    assert.equal(await p.inputValue('#divisionCount'),'4');
    assert.equal(await p.inputValue('#massSelect'),String(b));
    assert.match(await p.textContent('#divisionStatus'),/重新生成/);
    const custom=await save();
    assert.deepEqual(custom.settings.divisions,[{key:0,count:4},{key:r.divisions.get(b).key,count:4}]);
    await click('#contourUndo');assert.deepEqual(await save(),wet);
    assert.equal(await p.inputValue('#massSelect'),String(b));
    await tab('contourSurvey');
    assert.equal(await p.inputValue('#view'),'routes');
    await select('#massSelect',a);
    assert.equal(await p.inputValue('#view'),'routes');
    assert.match(await p.textContent('#surveyDetails'),/河湖阻隔/);
    await click('[data-probe]');
    await p.locator('#pointerTip:visible').waitFor();
    await click('#fit');
    await tab('contourAdjust');
    assert.equal(await p.inputValue('#massSelect'),String(a));
    await click('[data-roll=all]');
    const rolled=await save();
    const expected=MapLab.contour.roll(wet.settings,'all',0);
    assert.deepEqual(rolled.settings,expected);
    await click('#contourChanges');
    assert.equal(await p.inputValue('#view'),'changes');
    assert.match(await p.textContent('#contourChangeNote'),/地格變化/);
    await click('#contourUndo');
    assert.deepEqual(await save(),wet);
    assert(await p.isDisabled('#contourDiff'));
    await click('[data-scope=global]');
    assert(await p.isHidden('#massSelect'));
    await click('[data-roll=plant]');
    assert.equal((await save()).settings.contour.salts.plant,1);
    await click('#contourReset');
    assert.deepEqual(await save(),wet);
    await click('[data-scope=local]');

    await p.setViewportSize({width:320,height:765});
    for(const id of ['terrainInfo','environment','contourSurvey','contourTerrain','contourAdjust']){
      await tab(id);
      if(id==='contourTerrain')await select('#contourStyle','mix');
      await narrow();
    }
    await select('#massSelect',b);
    for(const layer of ['ridge','river','climate','plant']){
      await click('[data-roll='+layer+']');await narrow();
    }
    const local=await save();
    assert.deepEqual(local.settings,MapLab.contour.roll(wet.settings,'all',r.divisions.get(b).key));
    await click('#contourReset');assert.deepEqual(await save(),wet);
    await load(local);
    assert(await p.isDisabled('#contourUndo'));
    assert.deepEqual(await save(),local);
    const bad=structuredClone(local);bad.settings.contour.local[0].key=1;
    await load(bad,true);
    assert.match(rejected.at(-1),/首格/);
    assert.deepEqual(await save(),local);
    const broken=structuredClone(local);delete broken.stages.contourFlow;
    await load(broken,true);
    assert.match(rejected.at(-1),/版本不相容/);
    assert.deepEqual(await save(),local);
    await load(wet);
    assert.deepEqual(await exported(wet),preview);
    await click('#contourReturn');
    assert(await p.isVisible('#environment')&&await p.isVisible('#classic'));
    assert(await p.isHidden('#contourTabs')&&await p.isHidden('#terrainInfo'));
    assert.equal(await p.locator('#variants button').count(),3);

    await p.setViewportSize({width:1280,height:820});
    await click('#openImage');await p.setInputFiles('#imageFile',islands());
    await p.locator('#applyImage:enabled').waitFor();
    assert.equal(await p.inputValue('#imageBuild'),'faithful');
    assert(await p.isChecked('#imageLock'));
    await select('#imageBuild','contour');
    assert(!await p.isChecked('#imageLock'));
    await click('#resetImage');
    await p.locator('#applyImage:enabled').waitFor();
    assert.equal(await p.inputValue('#imageBuild'),'faithful');
    await select('#imageMode','alpha');await select('#imageBuild','contour');
    await p.locator('#applyImage:enabled').waitFor();
    await click('#applyImage');
    const imported=await save();
    assert.equal(imported.stages.contourRelief,2);
    assert(imported.settings.contour.water&&!imported.settings.contour.release);
    assert(!Object.hasOwn(imported.settings.terrain.layers,'locked'));
    assert.equal(await p.textContent('#massTotal'),'2');
    await exported(imported);
    await tab('contourAdjust');
    await click('[data-division-view=divisions]');
    const map=p.locator('#map'),box=await map.boundingBox(),s=Math.min(box.width/384,box.height/256);
    await map.tap({position:{x:box.width/2+(280-192)*s,y:box.height/2}});
    const right=generate.restore(imported).result.divisions.order[1];
    assert.equal(await p.inputValue('#massSelect'),String(right));
    await click('[data-roll=river]');
    assert.equal((await save()).settings.contour.local[0].river,1);
    await tab('contourTerrain');
    await click('#contourStop');
    assert(!Object.hasOwn((await save()).settings,'contour'));
    await click('#submitMap');
    assert(await p.isHidden('#contourTools'));
    await click('#openImage');await p.setInputFiles('#imageFile',islands());
    await p.locator('#applyImage:enabled').waitFor();
    await select('#imageBuild','contour');await p.check('#imageLock');await click('#applyImage');
    const manual=await save();
    assert.equal(manual.settings.contour.water,false);
    assert.equal(manual.settings.terrain.layers.land,manual.settings.terrain.layers.locked);
    await click('#contourReturn');
    assert(!Object.hasOwn((await save()).settings,'contour'));
    if(process.argv.includes('--large')){
      // 299 區塊和 32 個分區。使用內建空白範本，下載仍只在瀏覽器測試暫存區。
      p.setDefaultTimeout(120000);
      const w=1472,h=832;
      const land=Uint8Array.from({length:w*h},(_,i)=>+(Math.abs(i%w-w/2)>16));
      const c=MapLab.contour.start({...generate.defaults,width:23,height:13,seed:'G56 最大雙岸',
        terrain:MapLab.terrain.pack({w,h,land}),divisions:[{key:0,count:16},{key:w/2+17,count:16}],
        environment:{...generate.defaults.environment,vegetation:100,rainfall:160,snow:82}});
      const large=generate.run(c);
      assert.equal(large.divisions.totalZones,32);
      await load(generate.snapshot(large,large.pick));
      await tab('contourAdjust');await click('[data-roll=plant]');
      const changed=await save();
      const copy=generate.restore(changed).selected;
      assert.deepEqual(copy.data.tiles,large.pick.data.tiles);
      assert(copy.data.plants.every((x,i)=>i%w<w/2||large.pick.data.plants[i]===x));
      assert(copy.data.plantCount<=180000&&copy.data.plantCount>100000);
      await exported(changed);
    }
    assert.deepEqual(errors,[]);
    assert(logs.every(line=>rejected.some(msg=>msg&&line.includes(msg))),logs.join('\n'));
    console.log('G56 PASS 離線匯圖、舊設定切換、手動分區、五層重算、復原、測點、窄螢幕及 ZIP');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
