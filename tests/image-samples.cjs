'use strict';
// G48, optional. Use a local set of nine named PNG samples. No network,
// account, game directory or image-generation service is needed to replay.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');

const [source,output,site='WorldBox-Map-Lab']=process.argv.slice(2);
assert(source&&output,'node tests/image-samples.cjs <原圖目錄> <新輸出目錄> [網站目錄]');
const samples=[
  ['coast',8,5,'color'],['coast-north',6,6,'color'],['coast-strait',4,6,'color'],
  ['sketch',6,4,'line'],['sketch-filled',6,4,'line'],['sketch-ink',6,6,'line'],
  ['silhouette',6,4,'alpha'],['silhouette-loop',6,6,'alpha'],['silhouette-tree',6,7,'alpha']
];
for(const [name] of samples)assert(fs.existsSync(path.join(source,name+'.png')),name);
fs.mkdirSync(output);
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1400,height:900}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const ready=async()=>{
      await p.locator('#applyImage:enabled, #imageError:visible').first().waitFor();
      if(await p.isVisible('#imageError'))throw Error(await p.textContent('#imageError'));
    };
    const download=async id=>{
      const [file]=await Promise.all([p.waitForEvent('download'),p.click(id)]);
      await wait();return fs.readFileSync(await file.path());
    };
    await p.goto(pathToFileURL(path.resolve(site,'index.html')).href);await wait();
    await p.evaluate(()=>{
      const render=MapLab.view.render;
      MapLab.view.render=(r,v,mode)=>{
        const canvas=render(r,v,mode);
        window.rendered=canvas.toDataURL();
        return canvas;
      };
    });
    const rows=[];
    for(const [name,width,height,mode] of samples){
      const dir=path.join(output,name);
      fs.mkdirSync(dir);
      const save=(key,bytes)=>fs.writeFileSync(path.join(dir,key),bytes);
      await p.click('#openImage');
      await p.setInputFiles('#imageFile',path.join(source,name+'.png'));await ready();
      await p.fill('#imageWidth',String(width));await p.fill('#imageHeight',String(height));
      if(mode==='line')await p.selectOption('#imageMode',mode);
      if(mode==='color')await p.selectOption('#imageIslands','preserve');
      if(name==='sketch-ink'){
        await p.selectOption('#imageGap','6');await p.selectOption('#imageDenoise','1');
        await p.locator('#imageThreshold').fill('160');
      }
      await ready();
      assert.equal(await p.inputValue('#imageMode'),mode);
      const info=await p.textContent('#imageStatus');
      const layer=await p.inputValue('#imageTarget');
      await p.locator('#imageDialog').screenshot({path:path.join(dir,'overlay.png')});
      await p.click('[data-preview=land]');
      const mask=PNG.sync.read(Buffer.from(await p.evaluate(()=>document.getElementById('imageCanvas').toDataURL().split(',')[1]),'base64'));
      await p.click('#applyImage');await wait();
      const bytes=await download('#saveConfig'),snapshot=JSON.parse(bytes);
      const {selected:v}=generate.restore(snapshot),{w,h,land}=v.terrain;
      assert.equal(w,width*64);assert.equal(h,height*64);
      assert(land.every((bit,i)=>bit===+(v.types[i]>=3)));
      assert(v.t.landTotal>land.length*.08&&v.t.landTotal<land.length*.92,'Inspect '+name);
      const scale=mask.width/w;
      assert(Number.isInteger(scale)&&mask.height===h*scale);
      // Compare every displayed bin with the serialized grid, including y flip.
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const green=mask.data[4*scale*(y*mask.width+x)+1];
        assert.equal(green,land[(h-1-y)*w+x]?222:82);
      }
      save('settings.json',bytes);
      const get=async()=>Buffer.from(await p.evaluate(()=>window.rendered.split(',')[1]),'base64');
      const tiles=await get();
      save('tiles.png',tiles);
      for(const key of ['land','height','terrain']){
        await p.selectOption('#view',key);
        if(key!=='terrain')save(key+'.png',await get());
      }
      await p.click('#generatorExport');await p.fill('#saveSlot','52');
      const files=await check(await download('#confirmExport'),v.data,'save52/');
      assert.deepEqual(PNG.sync.read(tiles).data,PNG.sync.read(files['preview.png']).data);
      save('preview.png',files['preview.png']);
      await p.click('#close');
      rows.push({name,width,height,mode,target:mode==='alpha'?null:layer,info,land:v.t.landTotal,
        cells:w*h,plants:v.data.plantCount,frozen:v.data.ice.size});
      console.log('G48 PASS',name,info,v.t.landTotal,'/',w*h);
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(rows,null,2)+'\n');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
