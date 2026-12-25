'use strict';
// G44. Exercise the actual file:// settings and ZIP controls with synthetic data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const stage=process.argv.includes('--stage'),dir=path.resolve('驗證輸出','v0.7.1-驗證');

function sample(){
  // Coordinates start in the southwest. The small island lies southeast of the ridge.
  const w=384,h=256,land=new Uint8Array(w*h),z=new Uint16Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,u=x-143-.3*(y-126);
    const coast=1-Math.hypot(u/112,(y-126)/104)+.06*Math.sin(.11*x+.045*y)+.04*Math.sin(.15*y);
    const island=1-Math.hypot((x-312+.3*(y-57))/39,(y-57)/27);
    const d=Math.max(coast,island);
    if(d<=0)continue;
    const ridge=Math.max(0,1-Math.abs(u-12*Math.sin(.08*y))/35)**2;
    land[i]=1;
    z[i]=Math.round(Math.min(1,d*5)*(380+2500*d+ridge*(10300+1800*Math.cos(.15*y))));
  }
  const terrain=MapLab.terrain.pack({w,h,land,z});
  return generate.run({...generate.defaults,width:6,height:4,seed:'雙島 044',latitude:'world',terrain});
}

(async()=>{
  const r=sample(),snap=generate.snapshot(r,r.pick),target=r.pick.data;
  assert(snap.settings.terrain);
  assert.equal(r.list.length,1);
  assert.equal(snap.variant,'natural');
  assert.equal(snap.stages.terrain,1);
  assert(target.ice.size>0&&target.plantCount>0);
  assert.equal(r.pick.land[57*384+312],1);
  assert.equal(r.pick.land[198*384+312],0);
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,acceptDownloads:true}),errors=[],logs=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    p.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const load=buffer=>p.setInputFiles('#configFile',{name:'terrain.json',mimeType:'application/json',buffer});
    const download=async button=>{
      const [file]=await Promise.all([p.waitForEvent('download'),p.click(button)]);
      await wait();
      return fs.readFileSync(await file.path());
    };
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);
    await wait();
    // A clipped coast must not sample the row above or below the image.
    const [edge,shallow,deep]=await p.evaluate(()=>{
      const {generate,terrain,view}=MapLab,w=128,h=128;
      const land=Uint8Array.from({length:w*h},(_,i)=>+(i%w<64));
      const z=Uint16Array.from(land,t=>t*1720);
      const depth=Uint16Array.from(land,(t,i)=>t?0:i%w<96?100:3500);
      const r=generate.run({...generate.defaults,width:2,height:2,terrain:terrain.pack({w,h,land,z,depth})});
      const ctx=view.render(r,r.pick,'relief').getContext('2d');
      return [12,89,120].map(x=>ctx.getImageData(x,h-1,1,1).data[1]);
    });
    assert(edge>0&&shallow>deep);
    // Capture the same unscaled game tiles the studio sends to the map canvas.
    await p.evaluate(()=>{
      const render=MapLab.view.render;
      MapLab.view.render=(r,v,mode)=>{
        const canvas=render(r,v,mode);
        if(mode==='terrain')window.gameTiles=canvas.toDataURL();
        return canvas;
      };
    });
    await p.click('[data-tab=traffic]');
    await load(Buffer.from(JSON.stringify(snap)));await wait();
    assert(await p.isVisible('#terrainInfo')&&await p.isHidden('#tabs'));
    assert(await p.isDisabled('#openBatch')&&await p.isHidden('#variants'));
    assert.equal(await p.inputValue('#view'),'terrain');
    for(const mode of ['height','land','rain','flow','biomes','terrain'])await p.selectOption('#view',mode);
    const saved=await download('#saveConfig');
    assert(saved.length>65536);
    assert.deepEqual(JSON.parse(saved),snap);
    const capture=async name=>{
      if(!stage)return;
      fs.mkdirSync(dir,{recursive:true});
      await p.locator('#toast').waitFor({state:'hidden'});
      await p.screenshot({path:path.join(dir,name+'.png'),fullPage:true});
    };
    await capture('desktop');
    await p.setViewportSize({width:390,height:844});
    await load(saved);await wait();
    assert.equal(await p.inputValue('#view'),'terrain');
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await capture('mobile');
    const tiles=Buffer.from(await p.evaluate(()=>window.gameTiles.split(',')[1]),'base64');

    await load(Buffer.from(JSON.stringify({...snap,stages:{...snap.stages,terrain:0}})));
    await p.locator('#errorMessage').waitFor();
    const rejection=await p.textContent('#errorMessage');
    assert.match(rejection,/版本|階段|格式/);
    await p.click('#again');
    assert.deepEqual(JSON.parse(await download('#saveConfig')),snap);
    await p.click('#generatorExport');
    await p.fill('#saveSlot','52');
    const files=await check(await download('#confirmExport'),target,'save52/');
    assert.deepEqual(PNG.sync.read(tiles).data,PNG.sync.read(files['preview.png']).data);
    if(stage){
      fs.writeFileSync(path.join(dir,'double-island.json'),saved);
      fs.writeFileSync(path.join(dir,'terrain.png'),tiles);
      fs.writeFileSync(path.join(dir,'preview.png'),files['preview.png']);
    }
    await p.click('#close');
    await p.click('#submitMap');await wait();
    assert.equal(await p.locator('#variants button').count(),3);
    assert(await p.isVisible('#tabs')&&await p.isEnabled('#openBatch'));
    const fresh=JSON.parse(await download('#saveConfig'));
    assert(!Object.hasOwn(fresh.settings,'terrain')&&!Object.hasOwn(fresh.stages,'terrain'));
    assert.deepEqual(errors,[]);
    assert(logs.length===0||logs.length===1&&logs[0].includes(rejection),logs.join('\n'));
    console.log('G44 PASS offline terrain replay, invalid version, narrow ZIP, preview and return to random');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
