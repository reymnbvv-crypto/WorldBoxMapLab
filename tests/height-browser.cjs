'use strict';
// G63。匯入原圖和預期海拔分開建立。可傳入解壓後的網站目錄，無須網路或遊戲。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const site=path.resolve(process.argv[2]||'WorldBox-Map-Lab'),w=128,h=128;
function png(name,sample){
  const image=new PNG({width:w,height:h});
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const rgb=sample(x,y);
    image.data.writeUInt32BE(rgb*256+255,4*((h-1-y)*w+x));
  }
  return {name:name+'.png',mimeType:'image/png',buffer:PNG.sync.write(image)};
}
// 西岸高原與窄脊同高，中間有 5 格寬水道，最東一格剛好是門檻。
const level=(x,y)=>x<38||x===67?200:x>=99&&x<104?(x-98)*2:11+Math.floor(y/4);
const inverse=png('反向灰階測試',(x,y)=>(255-level(x,y))*0x010101);
const ramp=png('相對高度測試',(x,y)=>(x+(y%2)*128)*0x010101);
const row=x=>x<11?1:x<22?2:x<32?3:x<44?4:x<72?5:x<96?6:x<112?11:x<120?7:10;
const colors=[0,0x174a8b,0x3288c8,0x80d4e8,0x3f9142,0x94c95b,0xf2df72,0xeaa34c,0,0,0xf5f5f5,0xd135e0];
const bands=png('彩色分層測試',x=>colors[row(x)]);
const at=(x,y)=>y*w+x;
const replay=snap=>generate.restore(snap).selected;

(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,hasTouch:true,acceptDownloads:true,viewport:{width:1366,height:875}});
    p.setDefaultNavigationTimeout(90000);
    const errors=[],logs=[],rejected=[];
    const rejectNetwork=r=>{if(/^https?:/.test(r.url()))errors.push(r.url());};
    p.on('request',rejectNetwork);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
    // 讀取真正送到主預覽的整張圖層，避免把縮放或格線當作原始地格。
    await p.addInitScript(()=>{
      const prototype=CanvasRenderingContext2D.prototype,draw=prototype.drawImage;
      prototype.drawImage=function(source,...args){
        if(this.canvas.id==='map'&&args.length===4)window.paintedLayer=source;
        return draw.call(this,source,...args);
      };
    });
    async function painted(){
      const url=await p.evaluate(async()=>{
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
        return window.paintedLayer.toDataURL();
      });
      const pic=PNG.sync.read(Buffer.from(url.split(',')[1],'base64'));
      assert.deepEqual([pic.width,pic.height],[w,h]);
      return pic.data;
    }
    async function wait(){
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
      assert.deepEqual(errors,[]);
    }
    async function click(id){await p.click(id);await wait();}
    async function download(id){
      const [file]=await Promise.all([p.waitForEvent('download'),click(id)]);
      return fs.readFileSync(await file.path());
    }
    async function save(){
      const buffer=await download('#saveConfig');
      assert(!buffer.includes('測試.png'));
      const snap=JSON.parse(buffer);
      assert.equal(snap.stages.elevation,1);
      assert.equal(snap.stages.altitudeFlow,1);
      assert.equal(snap.settings.contour,undefined);
      return snap;
    }
    async function load(snap,invalid=false){
      await p.setInputFiles('#configFile',{name:'高度設定.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snap))});
      if(invalid){
        await p.locator('#errorMessage').waitFor();
        rejected.push(await p.textContent('#errorMessage'));
        assert.match(rejected.at(-1),/版本/);
        await click('#again');
      }
      await wait();
    }
    async function exported(snap){
      await p.selectOption('#view','terrain');
      const map=await painted();
      await click('#generatorExport');await p.fill('#saveSlot','52');
      const files=await check(await download('#confirmExport'),replay(snap).data,'save52/');
      await click('#close');
      assert(map.equals(PNG.sync.read(files['preview.png']).data),'遊戲地格與 ZIP 預覽不同');
      return map;
    }
    async function ready(){
      await p.locator('#applyImage:enabled, #imageError:visible').first().waitFor();
      if(await p.isVisible('#imageError'))throw Error(await p.textContent('#imageError'));
      assert.deepEqual(errors,[]);
    }
    async function open(file,mode){
      await click('#openImage');
      await p.setInputFiles('#imageFile',file);await ready();
      await p.fill('#imageWidth','2');await p.fill('#imageHeight','2');
      await p.selectOption('#imageBuild',mode);
      assert(await p.isChecked('#imageLock'));
    }
    async function apply(){
      await ready();await click('#applyImage');
      await p.locator('#imageDialog').waitFor({state:'hidden'});
      await click('[data-contour-tab=heightTerrain]');
      assert(await p.isVisible('#heightTerrain'));
      return save();
    }
    async function grayWorld(){
      await open(inverse,'gray');
      assert.equal(await p.inputValue('#heightMask'),'threshold');
      await p.fill('#altHigh','0');
      await p.locator('#imageError').waitFor();
      assert.match(await p.textContent('#imageError'),/高度|灰階/);
      assert(await p.isDisabled('#applyImage'));
      await p.fill('#altLow','-200');await p.fill('#altHigh','4900');await p.fill('#altCeiling','5100');
      await click('#zeroSea');assert.equal(await p.inputValue('#graySea'),'10');await p.selectOption('#altDirection','dark');await ready();
      assert.match(await p.innerText('#heightMaskNote'),/245/);
      await click('[data-preview=quality]');await click('[data-preview=evidence]');
      return apply();
    }
    async function colorWorld(){
      await open(bands,'bands');
      assert.equal(await p.inputValue('#heightMask'),'legend');
      await p.fill('#bandTolerance','0');
      await p.locator('#unknownPolicy').waitFor();
      assert.match(await p.innerText('#heightCoverage'),/12\.5%/);
      assert(await p.isDisabled('#applyImage'));
      await click('#goToUnknown');
      assert(await p.locator('#unknownChoice').evaluate(el=>el===document.activeElement));
      await p.selectOption('#unknownChoice','estimate');await ready();
      await p.selectOption('#unknownChoice','review');await p.locator('#unknownPolicy').waitFor();
      assert(await p.isDisabled('#applyImage'));
      await click('#findColors');
      assert.equal(await p.locator('#mainColors [title="#D135E0"]').count(),1);
      await click('#sampleBand');
      const canvas=p.locator('#imageCanvas'),box=await canvas.boundingBox();
      await canvas.tap({position:{x:box.width*104/w,y:box.height/2}});
      const added=p.locator('#bandTable .bandRow').nth(10);
      assert.equal(await added.locator('[type=color]').inputValue(),'#d135e0');
      assert(await p.isVisible('#altOverlap'));
      await added.locator('.lo').fill('2500');
      assert(await p.isDisabled('#applyImage'));
      assert.match(await p.textContent('#imageError'),/色票/);
      await added.locator('.hi').fill('2800');await ready();
      await p.selectOption('#imageBuild','gray');await ready();
      await p.selectOption('#imageBuild','bands');await ready();
      assert.equal(await added.locator('.hi').inputValue(),'2800');
      assert(await p.isVisible('#imageCenter'));
      assert(await p.isHidden('#unknownPolicy'));
      assert.match(await p.innerText('#heightCoverage'),/100\.0%/);
      await added.locator('[data-action=focus]').click();
      assert.match(await p.innerText('#imageHint'),/11/);
      assert(await p.locator('#imageDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth));
      return apply();
    }

    await p.goto(pathToFileURL(path.join(site,'index.html')).href);await wait();
    const gray=await grayWorld(),v=replay(gray),config=gray.settings.elevation.config;
    assert.deepEqual([config.kind,config.reverse,config.low,config.high,config.ceiling],['gray',true,-200,4900,5100]);
    assert.equal(config.landform,2);assert.equal(gray.stages.landform,2);
    assert.equal(await p.inputValue('#heightLandform'),'2');
    const {landform,...priorStages}=gray.stages;
    assert.throws(()=>generate.restore({...gray,stages:priorStages}),/階段版本/);
    assert.throws(()=>generate.restore({...gray,stages:{...priorStages,landform:landform+1}}),/階段版本/);
    assert(!gray.settings.hydrology.water&&!v.wet.some(Boolean));
    for(let i=0;i<w*h;i++){
      const g=level(i%w,Math.floor(i/w)),m=g*20-200;
      assert.equal(v.terrain.alt.values[i],255-g);
      assert.equal(v.land[i],+(g>10));
      assert.equal(v.terrain.alt.heights[i],m);
      assert.equal(v.z[i],Math.round(Math.max(0,m)/5100*16640));
      assert.equal(v.terrain.depth[i],Math.max(0,-m));
    }
    const plateau=at(12,64),peak=at(67,64);
    assert(v.walk[plateau]&&!v.walk[peak]);
    assert.equal(v.z[plateau],v.z[peak]);
    const views=new Set();
    for(const layer of ['evidence','elevation','gradient','quality','mountains']){
      await click('[data-height-view='+layer+']');
      assert.equal(await p.inputValue('#view'),layer);
      assert.equal(await p.getAttribute('[data-height-view='+layer+']','aria-pressed'),'true');
      assert(await p.isVisible('#legend'));
      assert.doesNotMatch(await p.innerText('#legend'),/undefined/);
      views.add((await painted()).toString('base64'));
    }
    assert.equal(views.size,5);
    const mountains=await painted();
    for(let i=0;i<w*h;i++){
      const offset=((h-1-Math.floor(i/w))*w+i%w)*4;
      assert.equal(mountains[offset]>200,v.types[i]>=7,'山地圖層與地格不符');
    }
    await click('[data-height-view=terrain]');
    assert.equal(await p.inputValue('#view'),'terrain');
    const original=await exported(gray);
    await click('[data-contour-tab=contourAdjust]');
    assert(await p.isDisabled('[data-roll=ridge]'));
    assert(await p.isEnabled('[data-roll=river]'));
    await click('[data-contour-tab=heightTerrain]');
    await p.fill('#heightPlateau','0');
    assert(await p.isDisabled('#saveConfig')&&await p.isDisabled('#generatorExport'));
    await click('#submitMap');
    const rugged=await save(),r=replay(rugged);
    assert.equal(rugged.settings.elevation.config.plateau,0);
    assert.deepEqual(r.z,v.z);assert.deepEqual(r.land,v.land);
    assert(!r.walk[plateau]&&!r.walk[peak]);
    assert(!original.equals(await exported(rugged)));
    await click('#contourUndo');assert.deepEqual(await save(),gray);

    // 舊設定未記錄判定版本。讀回及取消草稿都須保留原格式，套用後才啟用新版。
    const classic=structuredClone(gray);
    delete classic.settings.elevation.config.landform;delete classic.stages.landform;
    assert.throws(()=>generate.restore({...classic,stages:gray.stages}),/階段版本/);
    await load(classic);
    assert.equal(await p.inputValue('#heightLandform'),'1');
    await p.selectOption('#heightLandform','2');
    assert(await p.isDisabled('#saveConfig')&&await p.isDisabled('#generatorExport'));
    await click('#contourUndo');
    assert.equal(await p.inputValue('#heightLandform'),'1');
    assert.deepEqual(await save(),classic);
    await p.selectOption('#heightLandform','2');await click('#submitMap');
    assert.deepEqual(await save(),gray);
    assert(original.equals(await painted()));

    await p.check('#heightWater');await p.fill('#heightDensity','100');await click('#submitMap');
    const wet=await save(),flow=replay(wet);
    assert(wet.settings.hydrology.water&&flow.wet.some(Boolean));
    assert.deepEqual(flow.z,v.z);assert.deepEqual(flow.land,v.land);
    await load(gray);
    assert.deepEqual(await save(),gray);
    assert(original.equals(await exported(gray)));
    const broken=structuredClone(gray);broken.stages.elevation++;
    await load(broken,true);
    assert.deepEqual(await save(),gray);

    await open(ramp,'gray');
    await p.selectOption('#heightMask','all');await p.selectOption('#altUnit','relative');
    const relative=await apply(),plain=replay(relative);
    assert.equal(relative.settings.elevation.config.unit,'relative');
    assert(plain.land.every(Boolean)&&plain.terrain.alt.quality.every(q=>q===100));
    assert.equal(plain.terrain.alt.heights[0],0);
    assert.equal(plain.terrain.alt.heights[255],1);

    await p.setViewportSize({width:360,height:820});
    const color=await colorWorld(),b=replay(color);
    assert.equal(color.settings.elevation.config.landform,2);assert.equal(color.stages.landform,2);
    assert.equal(color.settings.elevation.config.palette.length,11);
    assert.equal(color.settings.elevation.config.palette[10].color.toUpperCase(),'#D135E0');
    assert(b.land.every((t,i)=>t===+(i%w>=32)));
    assert(b.terrain.alt.values.every((v,i)=>v===row(i%w)));
    assert.deepEqual([b.types[5],b.types[16],b.types[26]],[0,1,2]);
    assert(b.terrain.alt.heights[44]<b.terrain.alt.heights[71]);
    assert(await p.locator('#scrollArea').evaluate(s=>s.scrollWidth<=s.clientWidth+1&&document.body.scrollWidth<=innerWidth+1));
    await click('#bandEdit summary');
    await p.fill('#heightRanges .bandRow:last-child .hi','3150');
    await p.fill('#heightRanges .bandRow:last-child .lo','3000');
    await click('#submitMap');
    const tuned=await save(),after=replay(tuned);
    assert.equal(tuned.settings.elevation.values,color.settings.elevation.values);
    assert.equal(tuned.settings.elevation.quality,color.settings.elevation.quality);
    assert.deepEqual(after.land,b.land);
    assert(after.terrain.alt.heights[104]>=3000&&b.terrain.alt.heights[104]<=2800);
    await load(tuned);assert.deepEqual(await save(),tuned);
    await exported(tuned);

    // 在同一張窄螢幕彩圖上切換約束，驗證草稿、兩種高度比較與重算紀錄。
    await p.selectOption('#tuneMode','bounded');
    await p.fill('#tuneError','-1');
    assert(await p.isDisabled('#submitMap')&&await p.isDisabled('#saveConfig'));
    await p.click('#tunePresets button[value="0"]');
    await click('#submitMap');
    const bounded=await save();
    assert.equal(bounded.settings.heightPlan.limits.error,0);
    assert.deepEqual(bounded.settings.elevation,tuned.settings.elevation);
    await click('[data-height-view=deviation]');
    assert.equal(await p.inputValue('#view'),'deviation');
    const initialDeviation=await painted();
    await click('[data-contour-tab=contourAdjust]');
    await click('[data-scope=local]');
    await click('[data-roll=ridge]');
    const rolled=await save();
    assert.deepEqual(rolled.settings.heightPlan.local,[{key:32,ridge:1,river:0,climate:0,plant:0}]);
    await click('#compareHeights');
    assert.equal(await p.inputValue('#view'),'heightDelta');
    assert(!(await painted()).equals(initialDeviation));
    assert(await p.locator('#scrollArea').evaluate(s=>s.scrollWidth<=s.clientWidth+1));
    await click('#contourUndo');
    assert.deepEqual(await save(),bounded);
    await click('[data-contour-tab=heightTerrain]');
    await p.selectOption('#tuneMode','faithful');
    await click('#submitMap');
    assert.deepEqual(await save(),tuned);
    assert(await p.isHidden('[data-height-view=deviation]'));

    // 僅攔截網站子路徑的靜態資源。禁用主執行緒高度辨識以揭露靜默回退。
    const base='https://example.invalid/WorldBoxMapLab/';
    p.off('request',rejectNetwork);
    await p.context().route('**/*',route=>{
      const url=route.request().url(),file=url.slice(base.length);
      if(url.startsWith(base)&&/^(?:js\/)?[\w-]+\.(html|css|js|svg)$/.test(file))
        return route.fulfill({path:path.join(site,file)});
      errors.push(url);return route.abort();
    });
    await p.context().setOffline(false);await p.setViewportSize({width:1280,height:840});
    await p.goto(base+'index.html');await wait();
    const workers=[];
    p.on('worker',worker=>workers.push(worker.url()));
    await p.evaluate(()=>{MapLab.altimetry.read=()=>{throw Error('Unexpected main-thread fallback');};});
    assert.deepEqual(await grayWorld(),gray);
    assert.deepEqual(await colorWorld(),color);
    assert(workers.filter(url=>url===base+'js/image.js').length>=2);
    assert.deepEqual(errors,[]);
    assert(logs.every(line=>rejected.some(msg=>msg&&line.includes(msg))),logs.join('\n'));
    console.log('G63 PASS 離線灰階、反向、全陸、圖例取色、缺值、高度圖層、微調、復原、高度約束與重抽、窄螢幕、設定、五檔 ZIP 和 Worker');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
