'use strict';
// G74。只用一張圖。兩條直式圖例分開框選，海陸分別驗證 128 個刻度。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright'),{PNG}=require('pngjs');
const land=y=>[18+y,116,45,255],water=y=>[18,60+y,228,255];
const w=128,h=128,width=w+32,pic=new PNG({width,height:h});
for(let y=0;y<h;y++)for(let x=0;x<width;x++){
  const dry=x<w?x<96:x<w+16;
  pic.data.set((dry?land:water)(y),4*(y*width+x));
}
(async()=>{
  const b=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  const p=await b.newPage({serviceWorkers:'block',viewport:{width:1336,height:876},acceptDownloads:true});
  const base='https://example.invalid/WorldBoxMapLab/',workers=[],errors=[];
  p.on('worker',w=>workers.push(w.url()));
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await p.context().route('**/*',route=>{
    const url=route.request().url(),file=url.slice(base.length);
    if(url.startsWith(base)&&!file.includes('..')&&/^[\w./-]+$/.test(file))
      return route.fulfill({path:path.resolve('WorldBox-Map-Lab',file)});
    errors.push(url);return route.abort();
  });
  const shot=async name=>{
    if(process.argv[2])await p.screenshot({path:path.join(process.argv[2],name+'.png')});
  };
  const wait=async()=>{
    await p.locator('#busy').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
  };
  const click=id=>p.click('#'+id);
  const save=async id=>{
    const [file]=await Promise.all([p.waitForEvent('download'),click(id)]);
    return JSON.parse(fs.readFileSync(await file.path()));
  };
  const ready=async()=>{
    await p.locator('#applyImage:enabled,#imageError:visible').first().waitFor();
    assert.equal(await p.innerText('#imageError'),'');
    assert.deepEqual(errors,[]);
  };
  try{
    await p.goto(base+'index.html');await wait();
    await p.evaluate(()=>{
      const render=MapLab.view.render;
      MapLab.view.render=(...args)=>{
        const canvas=render(...args);
        window.actual={v:args[1],canvas};
        return canvas;
      };
    });
    await click('openImage');
    await p.setInputFiles('#imageFile',{name:'ramp.png',mimeType:'image/png',buffer:PNG.sync.write(pic)});
    await ready();await p.fill('#imageWidth','2');await p.fill('#imageHeight','2');
    await p.selectOption('#imageBuild','bands');
    await click('captureLegend');
    for(const [name,value] of Object.entries({X:128,Y:0,W:16,H:128}))
      await p.fill('#legend'+name,String(value));
    assert.match(await p.innerText('#legendResult'),/陸高漸層.*2 色/);
    await p.fill('#rampStart','0');await p.fill('#rampEnd','0');
    assert(await p.isDisabled('#applyLegend'));
    await p.fill('#rampEnd','5080');await click('swapRamp');
    assert.equal(await p.inputValue('#rampStart'),'5080');
    await click('swapRamp');await click('cropToKey');
    await shot('land');await click('applyLegend');
    assert.equal(await p.inputValue('#landStyle'),'ramp');
    assert.equal(await p.inputValue('#waterStyle'),'bands');
    assert.equal(await p.locator('#bandTable .rampPoint').count(),2);
    assert.equal(await p.locator('#bandTable .hi:visible').count(),3);
    await p.setViewportSize({width:360,height:780});
    await click('captureLegend');await p.fill('#legendX','144');
    await p.selectOption('#legendMode','water');
    await p.fill('#rampStart','-1');assert(await p.isDisabled('#applyLegend'));
    await p.fill('#rampStart','100');await p.fill('#rampEnd','1370');
    assert(await p.isChecked('#keepOtherBands'));
    assert(await p.locator('#legendPicker').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth));
    await shot('water');await click('applyLegend');await ready();
    assert.equal(await p.inputValue('#waterStyle'),'ramp');
    assert.match(await p.innerText('#bandDepthNote'),/漸層/);
    assert.match(await p.innerText('#heightCoverage'),/100\.0%/);
    await p.locator('#bandTable').scrollIntoViewIfNeeded();await shot('mobile');
    assert(await p.locator('#imageDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    await p.setViewportSize({width:1336,height:876});
    // 刻意把連續陸高縮成兩色，正中央四排會觸發未辨識警告。復原後須能直接生成。
    await p.selectOption('#landStyle','bands');
    await p.locator('#goToUnknown:visible').waitFor();
    assert(await p.isDisabled('#applyImage'));
    assert.match(await p.innerText('#heightCoverage'),/難分色 384 格/);
    assert.equal(await p.locator('#bandTable .rampPoint').count(),2);
    await click('undoBands');await ready();
    assert(await p.isHidden('#goToUnknown'));
    const rows=p.locator('#bandTable .bandRow');
    assert.equal(await rows.count(),4);
    await rows.nth(2).locator('[data-action=focus]').click();
    await rows.nth(2).locator('[data-action=insert]').click();await ready();
    assert.equal(await rows.count(),5);
    assert.equal(await rows.nth(3).locator('.lo').inputValue(),'2540');
    await click('undoBands');await ready();
    assert.equal(await rows.count(),4);
    await rows.nth(3).locator('.lo').fill('0');
    assert.match(await p.innerText('#imageError'),/遞增|遞減/);
    await rows.nth(3).locator('.lo').fill('5080');await ready();
    await p.selectOption('#altUnit','relative');await p.selectOption('#altUnit','m');
    await ready();await p.locator('#bandTable').scrollIntoViewIfNeeded();await shot('table');
    await p.click('#legendLibrary summary');await p.fill('#legendPresetName','兩條漸層');
    await click('legendPresetSave');
    const bundle=await save('legendPresetExport');
    assert.equal(bundle.version,2);
    const ramps={land:true,water:true};
    assert.deepEqual(bundle.items[0].payload.ramps,ramps);
    const set=async bundle=>p.setInputFiles('#legendPresetFile',{name:'a.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(bundle))});
    const bad=structuredClone(bundle);bad.items[0].payload.rows[0].max=400;
    await set(bad);await p.locator('#legendPresetStatus[data-error=true]').waitFor();
    await set(bundle);await p.locator('#legendPresetList option').nth(1).waitFor({state:'attached'});
    await click('standardBands');await click('legendPresetLoad');await ready();
    assert.equal(await p.inputValue('#landStyle'),'ramp');
    assert.equal(await p.inputValue('#waterStyle'),'ramp');
    await p.selectOption('#bandMode','bounded');
    assert.match(await p.innerText('#bandHint'),/漸層高度固定/);
    await click('applyImage');await p.locator('#imageDialog').waitFor({state:'hidden'});await wait();
    await p.click('[data-contour-tab=heightTerrain]');
    const saved=await save('saveConfig'),e=saved.settings.elevation;
    assert.equal(saved.stages.elevation,2);assert.equal(e.version,2);
    assert.deepEqual(e.config.ramps,ramps);
    assert.equal(Buffer.from(e.positions,'base64').length,2*w*h);
    await p.click('[data-height-view=evidence]');
    await p.evaluate(()=>{
      const {v,canvas}=window.actual;
      const image=canvas.getContext('2d').getImageData(0,0,128,128).data;
      const {heights,lower,upper}=v.terrain.alt;
      for(let y=0;y<128;y++)for(let x=0;x<128;x++){
        const i=(127-y)*128+x,p=(y*128+x)*4,dry=x<96;
        const target=dry?40*y:-(100+10*y);
        if(Math.abs(heights[i]-target)>.05||v.land[i]!==+dry||
           dry&&(heights[i]!==lower[i]||heights[i]!==upper[i]))throw Error('高度偏差 '+i);
        const c=dry?[18+y,116,45]:[18,60+y,228];
        if(c.some((a,k)=>image[p+k]!==a))throw Error('原始色階錯誤 '+i);
      }
    });
    await p.click('#bandEdit summary');
    const end=p.locator('#heightRanges .bandRow').nth(3).locator('.lo');
    await end.fill('2540');await p.check('#tuneConfirmed');
    await click('submitMap');await wait();
    const adjusted=(await save('saveConfig')).settings.elevation;
    assert.equal(adjusted.positions,e.positions);
    assert.equal(adjusted.config.estimated,undefined);
    assert.equal(await p.evaluate(()=>window.actual.v.terrain.alt.heights[0]),2540);
    assert(workers.includes(base+'js/image.js'));
    assert.deepEqual(errors,[]);
    console.log('G74 PASS 分別框選、混合色帶、窄螢幕、漸層範本、Worker、16,384 格高度與原始色階、固定高度和重校');
  }catch(e){await shot('error');console.error(errors);throw e;}
  finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
