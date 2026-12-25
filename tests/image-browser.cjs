'use strict';
// G47. Known source pixels, real browser decoders and no network or game files.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{createCanvas}=require('@napi-rs/canvas');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');

function image(name,w,h,rectangles){
  const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');
  for(const [color,x,y,width,height] of rectangles){
    if(color){ctx.fillStyle=color;ctx.fillRect(x,y,width,height);}
    else ctx.clearRect(x,y,width,height);
  }
  const mimeType=name.endsWith('.jpg')?'image/jpeg':'image/png';
  return {name,mimeType,buffer:canvas.toBuffer(mimeType,96)};
}
const white=['white',0,0,128,128];
const wide=image('邊界.png',512,288,[['white',0,0,512,288],['black',0,0,224,112],['black',384,232,72,56]]);
const alpha=image('透明.png',128,128,[['white',20,44,72,64],[null,40,60,20,20]]);
const tiny=image('小湖.png',32,32,[white,['black',4,4,24,24],['white',16,16,1,1]]);
const line=image('斷線.png',128,128,[white,['black',24,20,80,72],['white',27,23,74,66],['white',63,20,1,3]]);
// The sea differs deliberately from the default blue swatch.
const color=image('選色.jpg',128,128,[['#8a3750',0,0,128,128],['#55af75',0,0,48,128]]);

(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,hasTouch:true,acceptDownloads:true}),errors=[];
    const rejectNetwork=r=>{if(/^https?:/.test(r.url()))errors.push(r.url());};
    p.on('request',rejectNetwork);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const download=async id=>{
      const [file]=await Promise.all([p.waitForEvent('download'),p.click(id)]);
      await wait();
      return fs.readFileSync(await file.path());
    };
    const ready=async()=>{
      await p.locator('#applyImage:enabled, #imageError:visible').first().waitFor();
      if(await p.isVisible('#imageError'))throw Error(await p.textContent('#imageError'));
    };
    const open=async(file,width=2,height=2)=>{
      await p.click('#openImage');
      await p.setInputFiles('#imageFile',file);await ready();
      await p.fill('#imageWidth',String(width));
      await p.fill('#imageHeight',String(height));
      await p.selectOption('#imageFit','fit');
      await p.selectOption('#imagePad','sea');
      await ready();
    };
    const apply=async()=>{
      await ready();
      await p.click('#applyImage');await wait();
      await p.locator('#imageDialog').waitFor({state:'hidden'});
      assert(await p.isVisible('#terrainInfo'));
      const bytes=await download('#saveConfig'),snap=JSON.parse(bytes);
      const {selected:v}=generate.restore(snap),{land,confidence,locked}=v.terrain;
      assert(confidence.some(Boolean)&&locked.some(Boolean));
      assert(land.every((t,i)=>t===+(v.types[i]>=3)),'Locked land must survive the conversion to game tiles');
      return {bytes,land};
    };
    const root=path.resolve('WorldBox-Map-Lab');
    await p.goto(pathToFileURL(path.join(root,'index.html')).href);await wait();
    const original=await download('#saveConfig');
    await p.evaluate(bytes=>{
      const dataTransfer=new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)],'邊界.png',{type:'image/png'}));
      window.dispatchEvent(new DragEvent('drop',{dataTransfer}));
    },Array.from(wide.buffer));
    await ready();
    await p.click('#closeImage');
    assert(original.equals(await download('#saveConfig')));
    await open(wide,8,5);
    await p.press('#imageZoom','ArrowRight');
    await p.selectOption('#imageFit','crop');
    assert.equal(await p.inputValue('#imageZoom'),'100');
    await p.selectOption('#imageFit','fit');
    await p.selectOption('#imageMode','color');
    await p.selectOption('#imageTarget','dark');
    const {bytes,land}=await apply();
    // The 512 × 288 image fits at 1:1. World coordinates start in the southwest.
    assert.equal(land.length,512*320);
    for(let i=0;i<land.length;i++){
      const x=i%512,y=Math.floor(i/512);
      const expected=x<224&&y>=192&&y<304||x>=384&&x<456&&y>=16&&y<72;
      if(land[i]!==+expected)assert.fail('Wrong coast or padding at ('+x+', '+y+')');
    }

    // A failed replacement must invalidate the previous preview, not the live map.
    await open(alpha);
    assert.equal(await p.inputValue('#imageMode'),'alpha');
    await p.setInputFiles('#imageFile',{...alpha,buffer:alpha.buffer.subarray(0,12)});
    await p.locator('#imageError').waitFor();
    assert.match(await p.textContent('#imageError'),/圖片|PNG/);
    assert(await p.isDisabled('#applyImage'));
    const oversized=Buffer.from(alpha.buffer);
    oversized.writeUInt32BE(8193,16);
    await p.setInputFiles('#imageFile',{...alpha,buffer:oversized});
    await p.locator('#imageError').waitFor();
    assert.match(await p.textContent('#imageError'),/8,192/);
    await p.click('#closeImage');
    assert(bytes.equals(await download('#saveConfig')));

    // One source pixel represents sixteen game cells, exceeding the default cap.
    await open(tiny);
    await p.selectOption('#imageHoles','small');
    await ready();
    assert.doesNotMatch(await p.textContent('#imageStatus'),/填補/);
    await p.fill('#imageArea','16');
    await ready();
    assert.match(await p.textContent('#imageStatus'),/填補 1 px/);
    // Keep the panned area in view as we zoom back out.
    await p.fill('#imageZoom','400');
    for(let i=0;i<13;i++)await p.press('#imageCanvas','Shift+ArrowRight');
    await p.fill('#imageZoom','100');
    await ready();
    assert.match(await p.textContent('#imageStatus'),/填補 1 px/);
    await p.click('#imageCenter');
    await ready();
    assert.equal(await p.textContent('#imageMetrics'),'陸地 56.3%');
    await p.click('#closeImage');

    await open(alpha);
    await p.selectOption('#imageHoles','keep');
    const mask=(await apply()).land;
    assert.deepEqual([mask[48*128+24],mask[55*128+50],mask[110*128+24]],[1,0,0]);
    await open(line);
    await p.selectOption('#imageMode','line');
    await p.selectOption('#imageGap','1');
    await p.selectOption('#imageHoles','all');
    const filled=(await apply()).land;
    assert.deepEqual([filled[65*128+64],filled[65*128+16]],[1,0]);

    await p.setViewportSize({width:390,height:844});
    await open(color);
    await p.selectOption('#imageMode','color');
    await p.click('#pickSea');
    const box=await p.locator('#imageCanvas').boundingBox();
    await p.locator('#imageCanvas').tap({position:{x:box.width*.75,y:box.height*.5}});
    assert.equal(await p.inputValue('#imageTarget'),'sea');
    assert(await p.locator('#imageDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth));
    const picked=(await apply()).land;
    assert.deepEqual([picked[64*128],picked[64*128+32],picked[64*128+100]],[1,1,0]);
    await p.setInputFiles('#configFile',{name:'replay.json',mimeType:'application/json',buffer:bytes});await wait();
    assert(bytes.equals(await download('#saveConfig')));
    await p.click('#generatorExport');await p.fill('#saveSlot','52');
    await check(await download('#confirmExport'),generate.restore(JSON.parse(bytes)).selected.data,'save52/');

    // A static subpath should produce the same mask in a worker without fallback.
    const base='https://example.invalid/WorldBoxMapLab/';
    p.off('request',rejectNetwork);
    await p.context().route('**/*',route=>{
      const url=route.request().url(),file=url.slice(base.length);
      if(url.startsWith(base)&&/^(?:js\/)?[\w-]+\.(html|css|js|svg)$/.test(file))
        return route.fulfill({path:path.join(root,file)});
      errors.push(url);return route.abort();
    });
    await p.context().setOffline(false);
    await p.goto(base+'index.html');await wait();
    await p.evaluate(()=>{MapLab.segment.read=()=>{throw Error('Unexpected main-thread fallback');};});
    await open(wide,8,5);
    assert(p.workers().some(worker=>worker.url()===base+'js/image.js'));
    await p.selectOption('#imageFit','stretch');
    await p.selectOption('#imageFit','fit');
    assert.deepEqual((await apply()).land,land);
    assert.deepEqual(errors,[]);
    console.log('G47 PASS offline PNG, JPEG, padding, alpha, open outline, mobile picker, replay, ZIP and worker');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
