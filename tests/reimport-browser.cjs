'use strict';
// G78。離線重開原圖、取消草稿、重載後核對來源。兩種模式共用一張含雙漸層的合成圖。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const width=160,height=128,pic=new PNG({width,height});
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const dry=x<96||x>=128&&x<144;
  pic.data.set(dry?[18+y,116,45,255]:[18,60+y,228,255],4*(y*width+x));
}
const file={name:'私人原圖.png',mimeType:'image/png',buffer:PNG.sync.write(pic)};
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1280,height:880}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  const wait=async()=>{
    await p.locator('#busy').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    if(await p.isVisible('#errorMessage'))throw Error(await p.innerText('#errorMessage'));
  };
  const click=id=>p.click('#'+id);
  async function save(){
    const [download]=await Promise.all([p.waitForEvent('download'),click('saveConfig')]);
    const bytes=fs.readFileSync(await download.path());
    assert(!bytes.includes(file.name));
    assert(!bytes.includes('data:image/'));
    return JSON.parse(bytes);
  }
  const ready=async()=>{
    await p.locator('#applyImage:enabled,#imageError:visible,#goToUnknown:visible').first().waitFor();
    assert.equal(await p.innerText('#imageError'),'');
    assert(await p.isEnabled('#applyImage'),await p.innerText('#heightCoverage'));
    assert.deepEqual(errors,[]);
  };
  const apply=async()=>{
    await ready();await click('applyImage');await wait();
    return save();
  };
  const resume=async()=>{
    if(!await p.isVisible('#returnImport'))await click('openWorkshop');
    await click('returnImport');
    await p.locator('#imageDialog').waitFor();
  };
  const open=async()=>{
    await click('openImage');
    await p.setInputFiles('#imageFile',file);
    await ready();await p.fill('#imageWidth','2');await p.fill('#imageHeight','2');
  };
  try{
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    await open();
    await p.selectOption('#imageBuild','contour');
    await p.selectOption('#imageMode','color');
    await p.selectOption('#imageTarget','sea');
    await p.fill('#imageColor','#1286e4');
    await p.fill('#imageTolerance','105');
    await p.selectOption('#imageHoles','small');
    await p.fill('#imageArea','9');
    await p.selectOption('#imagePad','extend');
    await p.fill('#imageZoom','122');
    await p.press('#imageCanvas','Shift+ArrowDown');
    await p.click('[data-preview=confidence]');
    const original=await apply(),recipe=original.settings.imageImport;
    assert.equal(recipe.dy,10/128);
    assert.equal(recipe.color,'#1286e4');
    assert.equal(recipe.area,9);
    assert.equal(recipe.lock,false);
    await resume();await ready();
    assert.equal(await p.inputValue('#imageZoom'),'122');
    assert.equal(await p.inputValue('#imageTolerance'),'105');
    assert.equal(await p.getAttribute('[data-preview=confidence]','aria-pressed'),'true');
    await p.click('#resetImage');await p.fill('#imageWidth','3');
    await click('restoreImport');await ready();
    assert.equal(await p.inputValue('#imageWidth'),'2');
    assert.deepEqual(await apply(),original);
    // 有調整紀錄時，取消重匯須同時保留當前世界與初始匯入設定。
    await click('openWorkshop');
    await p.click('[data-work-roll="plant"]');await wait();
    const edited=await save();
    assert.deepEqual(edited.settings.imageImport,recipe);
    assert(edited.settings.workshop.rolls[0].plant>0);
    await resume();await ready();await p.fill('#imageWidth','3');
    await p.keyboard.press('Escape');
    assert.deepEqual(await save(),edited);
    // 放棄另一張圖片的草稿不應中斷已確認的原圖。
    pic.data[0]++;
    const other={...file,buffer:PNG.sync.write(pic)};
    await click('openImage');await p.setInputFiles('#imageFile',other);await ready();
    await click('closeImage');await resume();await ready();
    assert.equal(await p.inputValue('#imageWidth'),'2');
    await p.fill('#imageWidth','3');assert.equal((await apply()).settings.width,3);
    await open();
    await p.selectOption('#imageBuild','gray');
    await p.fill('#graySea','62');
    await p.fill('#altLow','-2026');
    await p.selectOption('#imageBuild','bands');
    await click('captureLegend');
    for(const [k,n] of Object.entries({X:128,Y:0,W:16,H:128}))await p.fill('#legend'+k,String(n));
    await p.fill('#rampStart','0');await p.fill('#rampEnd','5080');
    await click('cropToKey');await click('applyLegend');
    await click('captureLegend');await p.fill('#legendX','144');
    await p.selectOption('#legendMode','water');await p.fill('#rampStart','100');await p.fill('#rampEnd','1370');
    await click('applyLegend');await ready();
    await p.selectOption('#bandMetric','oklab');
    await p.locator('#bandTable [data-action=focus]').first().click();
    await p.locator('.rowTolerance').first().fill('22');
    await p.selectOption('#bandMode','bounded');await p.fill('#bandError','155');
    const ramp=await apply();
    assert.equal(ramp.settings.imageImport.selection.map.w,128);
    assert.equal(ramp.settings.imageImport.drafts.bands.match.tolerances[0],22);
    await p.reload();await wait();
    await p.setInputFiles('#configFile',{name:'map.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(ramp))});
    await wait();await resume();
    assert.match(await p.innerText('#imageStart'),/重新選取 160 × 128/);
    await p.setInputFiles('#imageFile',other);await p.locator('#imageError').waitFor();
    assert.match(await p.innerText('#imageError'),/不符/);
    assert(await p.isDisabled('#applyImage'));
    await p.setViewportSize({width:360,height:780});
    await p.setInputFiles('#imageFile',{...file,name:'重新命名.png'});await ready();
    assert(await p.locator('#imageDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth));
    assert.match(await p.textContent('#imageSize'),/128 × 128/);
    assert.equal(await p.inputValue('#bandError'),'155');
    assert.equal(await p.inputValue('#bandMetric'),'oklab');
    assert.equal(await p.inputValue('#waterStyle'),'ramp');
    assert.equal(await p.locator('.rowTolerance').first().inputValue(),'22');
    await click('uncropImage');
    await p.selectOption('#imageBuild','gray');
    assert.equal(await p.inputValue('#altLow'),'-2026');
    assert.equal(await p.inputValue('#graySea'),'62');
    await click('restoreImport');await ready();
    assert.deepEqual(await apply(),ramp);
    const invalid=await p.evaluate(r=>{
      const cases=[{...r,selection:{...r.selection,map:{x:0,y:0,w:1600,h:128}}},
        {...r,source:{...r.source,path:'不應保存'}},{...r,dx:Infinity},
        {...r,drafts:{...r.drafts,bands:{...r.drafts.bands,mask:'threshold'}}}];
      return cases.map(c=>{
        try{MapLab.imageRecipe.validate(c,2,2);return false;}catch{return true;}
      });
    },ramp.settings.imageImport);
    assert(invalid.every(Boolean));
    assert.deepEqual(errors,[]);
    console.log('G78 PASS 返回匯入、原始取景和裁切、雙漸層及灰階草稿、重載核對原檔、取消與重新生成、360px 畫面');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
