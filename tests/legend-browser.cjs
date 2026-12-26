'use strict';
// G70。一張帶右側色條的已知高度圖。從原圖裁切後，每格應取回原本的色票。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const w=128,h=128;
const palette=[0x195091,0x3086C5,0x80D3E9,0x3E9343,0x95C85B,
  0xF1DF71,0xECA14D,0xB97742,0x784633,0xF4F6F5];
const band=(x,y)=>Math.min(9,Math.floor((x+Math.floor(y/16))/13));
const pic=new PNG({width:160,height:h});
for(let y=0;y<h;y++)for(let x=0;x<160;x++){
  const rgb=x<w?palette[band(x,y)]:x>=136&&x<152&&y>=4&&y<124?palette[Math.floor((y-4)/12)]:0xffffff;
  pic.data.writeUInt32BE(rgb*256+255,(y*160+x)*4);
}
(async()=>{
  const b=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  const p=await b.newPage({offline:true,viewport:{width:1280,height:820},hasTouch:true});
  const logs=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  const shot=async name=>{if(process.argv[2])await p.screenshot({path:path.join(process.argv[2],name+'.png')});};
  const click=id=>p.click('#'+id);
  async function ready(){
    await p.locator('#applyImage:enabled,#imageError:visible').first().waitFor();
    assert.equal(await p.innerText('#imageError'),'');
    assert.deepEqual(errors,[]);
  }
  async function download(id){
    const [file]=await Promise.all([p.waitForEvent('download'),click(id)]);
    return JSON.parse(fs.readFileSync(await file.path()));
  }
  const wait=async()=>p.locator('#busy').waitFor({state:'hidden'});
  const fit=async id=>assert(await p.locator('#'+id).evaluate(d=>
    d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth),id+' 水平溢出');
  try{
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    await click('openImage');
    await p.setInputFiles('#imageFile',{name:'legend.png',mimeType:'image/png',buffer:PNG.sync.write(pic)});
    await ready();
    await p.fill('#imageWidth','2');await p.fill('#imageHeight','2');await p.selectOption('#imageBuild','bands');
    await click('captureLegend');
    const canvas=p.locator('#legendCanvas'),rect=await canvas.boundingBox();
    const place=(x,y)=>p.mouse.move(rect.x+x*rect.width/160,rect.y+y*rect.height/h);
    await place(136,4);await p.mouse.down();await place(152,124);await p.mouse.up();
    assert.match(await p.innerText('#legendResult'),/縱向.*10 色/);
    await click('cropToKey');await p.fill('#legendW','128');
    await shot('key');await click('applyLegend');await ready();
    assert.match(await p.innerText('#imageSize'),/128 × 128/);
    assert(await p.isVisible('#estimatedBands'));
    assert.match(await p.innerText('#heightCoverage'),/100\.0%/);
    await click('uncropImage');assert.match(await p.innerText('#imageSize'),/160 × 128/);
    await click('undoBands');await ready();
    assert.match(await p.innerText('#imageSize'),/128 × 128/);
    await click('confirmBands');assert(await p.isHidden('#estimatedBands'));
    await click('undoBands');await ready();assert(await p.isVisible('#estimatedBands'));
    const rows=p.locator('#bandTable .bandRow'),swatch=i=>rows.nth(i).locator('[type=color]');
    assert.equal(await swatch(0).inputValue(),'#195091');
    await click('reverseHeights');
    assert.equal(await rows.nth(3).locator('.hi').inputValue(),'6000');
    await click('undoBands');
    assert.equal(await rows.nth(3).locator('.hi').inputValue(),'200');
    await p.selectOption('#bandMetric','oklab');
    const focus=i=>rows.nth(i).locator('[data-action=focus]');
    await focus(3).click();
    const tol=i=>rows.nth(i).locator('.rowTolerance');
    await tol(3).fill('256');assert.match(await p.innerText('#imageError'),/容差/);
    await tol(3).fill('0');await ready();
    await rows.nth(3).locator('[data-action=down]').click();
    assert.equal(await tol(4).inputValue(),'0');
    await click('undoBands');await ready();
    await focus(3).dragTo(focus(4));
    assert.equal(await tol(4).inputValue(),'0');
    assert.equal(await swatch(3).inputValue(),'#95c85b');
    await click('undoBands');await ready();
    await focus(3).click();await shot('rows');
    await p.selectOption('#altUnit','relative');await p.selectOption('#altUnit','m');
    assert.equal(await tol(3).inputValue(),'0');
    await click('addBand');
    await swatch(10).fill('#96c95b');
    assert(await p.isVisible('#similarBands'));await p.click('#similarBands button');
    assert.equal(await rows.count(),10);
    await click('undoBands');assert.equal(await rows.count(),11);
    await rows.last().locator('[data-action=remove]').click();await ready();

    await p.click('#legendLibrary summary');
    await p.fill('#legendPresetName','圖例一');await click('legendPresetSave');
    const bundle=await download('legendPresetExport');
    assert.equal(bundle.format,'WorldBoxMapLab.legends');
    assert.equal(bundle.items[0].payload.rows[3].tolerance,0);
    const upload=data=>p.setInputFiles('#legendPresetFile',{name:'legend.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(data))});
    const bad=structuredClone(bundle);bad.items[0].payload.rows[1].tolerance=280;
    await upload(bad);await p.locator('#legendPresetStatus[data-error=true]').waitFor();
    assert.equal(await p.locator('#legendPresetList option').count(),1);
    await upload(bundle);await p.locator('#legendPresetList option').nth(1).waitFor({state:'attached'});
    await click('standardBands');await click('legendPresetLoad');await ready();
    assert.equal(await p.inputValue('#bandMetric'),'oklab');assert.equal(await tol(3).inputValue(),'0');
    await p.setViewportSize({width:360,height:825});
    await fit('imageDialog');await shot('library');
    await click('estimateBands');await fit('legendPicker');await shot('estimate');
    assert(await canvas.evaluate(el=>el.width===el.height));
    await click('applyLegend');await ready();assert.equal(await rows.count(),10);
    await click('undoBands');await click('captureLegend');await fit('legendPicker');
    await shot('touch');await click('cancelLegend');
    await p.selectOption('#imageBuild','gray');await p.selectOption('#imageBuild','bands');await ready();
    assert.equal(await tol(3).inputValue(),'0');
    await click('applyImage');await p.locator('#imageDialog').waitFor({state:'hidden'});await wait();
    await p.click('[data-contour-tab=heightTerrain]');
    await p.click('#heightDistribution summary');
    assert.match(await p.innerText('#heightSource'),/推估/);
    assert(await p.isVisible('#tuneConfirm'));
    await fit('scrollArea');await p.locator('#heightBins').scrollIntoViewIfNeeded();await shot('distribution');
    const saved=await download('saveConfig'),e=saved.settings.elevation;
    assert(e.config.estimated);assert.equal(e.config.palette.length,10);
    const bytes=Buffer.from(e.values,'base64');
    let land=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      assert.equal(bytes[(h-1-y)*w+x],band(x,y)+1);
      land+=band(x,y)>=3;
    }
    assert((await p.innerText('#heightBins caption')).includes(land.toLocaleString('en-US')));
    assert.equal(await p.locator('#heightBins tbody td:first-of-type').evaluateAll(cells=>
      cells.reduce((n,c)=>n+Number(c.textContent.replaceAll(',','')),0)),land);
    assert.deepEqual(errors,[]);assert.deepEqual(logs,[]);
    console.log('G70 PASS 框選與裁切、反轉、近色、容差、圖例範本、無圖例推估、窄螢幕、高度分布及 16,384 格色票');
  }catch(e){await shot('error');console.error(errors,logs);throw e;}
  finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
