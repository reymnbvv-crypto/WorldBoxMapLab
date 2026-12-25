'use strict';
// G50. A local image, per-landmass settings and unchanged WorldBox exports.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{createCanvas}=require('@napi-rs/canvas');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const w=384,h=256,keyA=40*w,keyB=20*w+256,small=7*w+218;
function image(){
  const c=createCanvas(w,h),ctx=c.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h);
  ctx.fillStyle='black';
  // Southwest coordinates. The largest landmass touches the west edge and
  // spans a one-tile isthmus, but is last in scan order after island and B.
  const land=(x,y,width,height)=>ctx.fillRect(x,h-y-height,width,height);
  land(0,40,91,176);land(115,52,79,138);land(91,127,24,1);
  land(256,20,96,144);land(218,7,1,1);
  return {name:'地峽.png',mimeType:'image/png',buffer:c.toBuffer('image/png')};
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,hasTouch:true,acceptDownloads:true,viewport:{width:1366,height:875}});
    const errors=[],logs=[],rejected=[];
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const click=async selector=>{await p.click(selector);await wait();};
    const select=async(id,value)=>{await p.selectOption(id,String(value));await wait();};
    const download=async selector=>{
      const [file]=await Promise.all([p.waitForEvent('download'),click(selector)]);
      return fs.readFileSync(await file.path());
    };
    const save=async()=>JSON.parse(await download('#saveConfig'));
    const load=snap=>p.setInputFiles('#configFile',{name:'分區.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snap))});
    const layer=async name=>{
      await click('[data-division-view="'+name+'"]');
      assert.equal(await p.inputValue('#view'),name);
    };
    const choose=async(x,y,label)=>{
      const map=p.locator('#map'),box=await map.boundingBox(),s=Math.min(box.width/w,box.height/h);
      await map.tap({position:{x:box.width/2+s*(x+.5-w/2),y:box.height/2+s*(h/2-y-.5)}});
      await wait();
      assert.equal(await p.inputValue('#massSelect'),String(label));
    };
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    await click('#openImage');
    await p.setInputFiles('#imageFile',image());
    await p.locator('#applyImage:enabled').waitFor();
    assert(await p.isVisible('#imageModeTip'));
    await p.click('#imageModeLink');
    assert(await p.locator('#imageMode').evaluate(m=>m===document.activeElement));
    await select('#imageMode','color');
    await click('#applyImage');
    assert.equal(await p.inputValue('#view'),'terrain');
    assert(await p.isVisible('#terrainInfo'));
    const original=await save(),{selected:base}=generate.restore(original);
    const {labels,sizes}=MapLab.core.groups(base.land,w,h),a=labels[keyA],b=labels[keyB];
    assert.deepEqual(sizes,[0,1,96*144,91*176+79*138+24]);
    assert.equal(labels[small],1);
    assert.equal(await p.inputValue('#massSelect'),String(a));
    const exported=async()=>{
      await click('#generatorExport');await p.fill('#saveSlot','52');
      const files=await check(await download('#confirmExport'),base.data,'save52/');
      await click('#close');
      // The export timestamp changes even for the same world.
      files['map.meta']=JSON.parse(files['map.meta']);
      delete files['map.meta'].timestamp;
      return files;
    };
    const before=await exported();
    assert.equal(await p.textContent('#massTotal'),'3');
    assert.equal(await p.textContent('#majorTotal'),'2');
    assert.equal(await p.textContent('#zoneTotal'),'4');
    await click('#divisionJump');
    assert.equal(await p.inputValue('#view'),'divisions');
    await click('#divisionJump');
    assert.equal(await p.inputValue('#view'),'spine');
    await click('#spineReading .neck');
    await p.locator('#pointerTip:visible').waitFor();
    assert.match(await p.innerText('#pointerTip'),/地峽候選/);
    await click('#fit');
    await p.locator('#pointerTip').waitFor({state:'hidden'});
    await select('#massSelect',1);
    assert.match(await p.innerText('#divisionGuide'),/未滿 32 格/);
    assert(await p.isDisabled('#divisionCount')&&await p.isDisabled('#divisionMore'));
    await select('#massSelect',a);
    await click('#divisionMore');
    assert.equal(await p.inputValue('#divisionCount'),'3');
    await click('#divisionLess');
    assert.equal(await p.inputValue('#divisionCount'),'2');
    await click('#divisionAuto');
    assert.equal(await p.inputValue('#divisionCount'),'auto');
    assert.deepEqual(await save(),original);
    await layer('divisions');await choose(300,96,b);
    await select('#divisionCount',3);
    await layer('spine');await choose(45,120,a);
    await select('#divisionCount',4);
    const both=await save(),rules=[{key:keyB,count:3},{key:keyA,count:4}];
    assert.equal(both.stages.divisions,1);
    assert.deepEqual([...both.settings.divisions].sort((u,v)=>u.key-v.key),rules);
    const plan=generate.restore(both).result.divisions;
    assert.deepEqual([plan.get(a).count,plan.get(b).count,plan.get(1).count],[4,3,1]);
    await layer('terrain');
    await select('#view','divisions');
    await select('#massSelect',b);
    assert.equal(await p.inputValue('#divisionCount'),'3');
    await select('#divisionCount','auto');
    const local=await save(),reset=generate.restore(local).result.divisions;
    assert.deepEqual(local.settings.divisions,[{key:keyA,count:4}]);
    assert.equal(reset.get(b).count,reset.get(b).auto);
    assert(plan.zones.every((z,i)=>labels[i]===b||z===reset.zones[i]));

    await p.setViewportSize({width:390,height:844});
    await load(both);await wait();
    assert.deepEqual(await save(),both);
    await select('#view','spine');
    await choose(300,96,b);
    assert.equal(await p.inputValue('#divisionCount'),'3');
    await select('#massSelect',a);
    assert.equal(await p.inputValue('#divisionCount'),'4');
    assert.match(await p.locator('#massSelect option:checked').innerText(),/指定 4 區/);
    await click('#full');
    assert(await p.locator('.mapPanel').evaluate(x=>x.clientHeight>innerHeight-50));
    await click('#full');
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert(await p.locator('#terrainInfo').evaluate(s=>s.scrollWidth<=s.clientWidth+1));
    assert.deepEqual(await exported(),before);
    for(const invalid of [
      {...both,settings:{...both.settings,divisions:[{key:small,count:2}]}},
      {...both,stages:{...both.stages,divisions:99}}
    ]){
      await load(invalid);
      await p.locator('#errorMessage').waitFor();
      rejected.push(await p.textContent('#errorMessage'));
      await click('#again');
      assert.deepEqual(await save(),both);
    }
    // 沒有分區資料的舊設定，第一次手動指定才寫入分區版本。
    const old=structuredClone(original);
    delete old.settings.divisions;delete old.stages.divisions;
    await load(old);await wait();
    assert.deepEqual(await save(),old);
    await click('#divisionMore');
    assert.equal((await save()).stages.divisions,1);
    await click('#divisionAuto');
    assert.deepEqual(await save(),old);
    // 全海與大量小島都必須可查看，選取第 200 名以後的島仍能單獨分區。
    const surface=land=>({...original,settings:{...original.settings,terrain:MapLab.terrain.pack({w,h,land})}});
    await load(surface(new Uint8Array(w*h)));await wait();
    await layer('spine');
    assert(await p.isHidden('#divisionControls'));
    assert.match(await p.innerText('#divisionGuide'),/水域/);
    const specks=Uint8Array.from({length:w*h},(_,i)=>+(i%w%12<5&&Math.floor(i/w)%12<5));
    await load(surface(specks));await wait();await layer('divisions');
    assert.equal(await p.locator('#massSelect option').count(),200);
    const label=MapLab.core.groups(specks,w,h).labels[194*w+242];
    assert(label>200);
    await choose(242,194,label);
    await click('#divisionMore');
    assert.deepEqual((await save()).settings.divisions,[{key:192*w+240,count:2}]);
    await click('#submitMap');
    assert(await p.isHidden('#terrainInfo')&&await p.isHidden('#massSelect'));
    assert.equal(await p.locator('#variants button').count(),3);
    const random=await save();
    assert(!Object.hasOwn(random.settings,'divisions')&&!Object.hasOwn(random.stages,'divisions'));
    assert.deepEqual(errors,[]);
    assert(logs.every(line=>rejected.some(msg=>msg&&line.includes(msg))),logs.join('\n'));
    console.log('G50 PASS offline isthmus, landmass selection, local overrides, replay, mobile, ZIP and reset');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
