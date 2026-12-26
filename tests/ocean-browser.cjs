'use strict';
// G81。單張 128 × 128 合成圖。藍色沒有深淺差，只有手選圖例後才提供固定水深。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs');
const w=128,h=128,image=new PNG({width:w,height:h});
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const land=(x-17)**2+(y-75)**2<42**2||(x-73)**2+(y-81)**2<10**2||(x-87)**2+(y-55)**2<6**2;
  image.data.writeUInt32BE(land?0x3f9142ff:0x174a8bff,4*((h-1-y)*w+x));
}
const file={name:'水深.png',mimeType:'image/png',buffer:PNG.sync.write(image)};
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1280,height:880}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  const click=id=>p.click('#'+id),select=(id,v)=>p.selectOption('#'+id,v);
  const shot=async name=>{
    if(process.argv[2])await p.screenshot({path:path.join(process.argv[2],name+'.png'),animations:'disabled'});
  };
  async function wait(){
    await p.locator('#busy').waitFor({state:'hidden'});
    if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    assert.deepEqual(errors,[]);
  }
  async function save(){
    const [d]=await Promise.all([p.waitForEvent('download'),click('saveConfig')]);
    return JSON.parse(fs.readFileSync(await d.path()));
  }
  async function preview(){
    await p.locator('#imageDepthKey:visible').waitFor();
    await p.locator('#imageCanvas:not([aria-busy])').waitFor();
    assert.equal(await p.getAttribute('[data-preview=ocean]','aria-pressed'),'true');
    assert.deepEqual(errors,[]);
    return p.locator('#imageCanvas').evaluate(c=>{
      // 將實際畫布還原為遊戲的格序和三類水域，未知顏色也會讓比對失敗。
      const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
      const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
      ctx.drawImage(c,0,0,128,128);
      const rgba=ctx.getImageData(0,0,128,128).data,colors=[0x3370cc,0x4084e2,0x55aef0,0x72dea9];
      let result='';
      for(let y=127;y>=0;y--)for(let x=0;x<128;x++){
        const i=4*(y*128+x);
        result+=colors.indexOf((rgba[i]<<16)|(rgba[i+1]<<8)|rgba[i+2]);
      }
      return result;
    });
  }
  async function apply(before){
    await click('applyImage');await wait();
    const snap=await save(),v=generate.restore(snap).selected;
    assert.deepEqual(snap.settings.ocean,snap.settings.imageImport.ocean);
    assert.equal(snap.stages.ocean,1);
    for(let i=0;i<w*h;i++)assert.equal(v.land[i]?3:v.types[i],+before[i],'水深預覽與遊戲地格不符 '+i);
    return snap;
  }
  try{
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    await click('openImage');await p.setInputFiles('#imageFile',file);await p.locator('#applyImage:enabled').waitFor();
    await p.fill('#imageWidth','2');await p.fill('#imageHeight','2');
    assert.equal(await p.inputValue('#importSeaMode'),'auto');
    await p.click('[data-preview=ocean]');const initial=await preview();
    assert.deepEqual([...new Set(initial)].sort(),['0','1','2','3']);
    await select('importSeaMode','natural');assert.equal(await preview(),initial);
    await select('importSeaPreset','shelf');const wide=await preview();
    await select('importSeaPreset','steep');assert.notEqual(await preview(),wide);
    await select('importSeaPreset','islands');await select('importSeaPreset','complex');
    await p.click('#importSeaAdvanced summary');
    await p.fill('#importSeaOffshore','0');
    assert.equal(await p.inputValue('#importSeaPreset'),'custom');
    await p.fill('#importSeaSeed','4294967296');
    assert(await p.isVisible('#importSeaError'));assert(await p.isDisabled('#applyImage'));
    await click('importSeaReroll');
    assert(await p.isHidden('#importSeaError'));assert(await p.isEnabled('#applyImage'));
    await p.fill('#importSeaSeed','304');
    const first=await preview();
    await shot('depth-controls');
    const snap=await apply(first);
    assert.equal(snap.settings.ocean.offshore,0);
    assert.equal(snap.settings.ocean.seed,304);
    await click('returnImport');assert.equal(await preview(),first);
    await select('importSeaMode','legacy');
    assert(await p.isDisabled('#importSeaPreset'));assert(await p.isHidden('#importSeaAdvanced'));
    assert.notEqual(await preview(),first);
    await click('restoreImport');assert.equal(await preview(),first);
    await p.setViewportSize({width:360,height:780});
    await select('imageBuild','bands');await p.locator('#applyImage:enabled').waitFor();
    await select('importSeaMode','auto');
    assert.match(await p.innerText('#bandDepthNote'),/只標示水域/);
    const fallback=await preview();assert.equal(new Set(fallback).size,4);
    assert.match(await p.innerText('#imageHint'),/未提供可用水深/);
    await select('bandDepth','legend');const measured=await preview();
    assert.deepEqual([...new Set(measured)].sort(),['0','3']);
    assert.match(await p.innerText('#imageHint'),/全部取自原圖/);
    await select('importSeaMode','mixed');
    await preview();await select('importSeaMode','faithful');
    assert.equal(await preview(),measured);
    assert(await p.locator('#imageDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth));
    await p.locator('#importSeaMode').scrollIntoViewIfNeeded();await shot('depth-mobile');
    const calibrated=await apply(measured);
    const old=structuredClone(calibrated);
    delete old.settings.ocean;delete old.stages.ocean;delete old.settings.imageImport.ocean;
    old.settings.imageImport.preview='overlay';
    await p.setInputFiles('#configFile',{name:'舊版.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(old))});
    await wait();assert.deepEqual(await save(),old);
    await click('returnImport');await p.locator('#applyImage:enabled').waitFor();
    assert.equal(await p.inputValue('#importSeaMode'),'faithful');
    await p.click('[data-preview=ocean]');assert.equal(await preview(),measured);
    await click('closeImage');assert.deepEqual(errors,[]);
    console.log('G81 PASS 離線海洋水深預覽、五種模式與預設、種子、原圖水深與單色回退、逐格對照、返回匯入、舊設定及窄螢幕');
  }catch(e){console.error(errors);await shot('depth-error');throw e;}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
