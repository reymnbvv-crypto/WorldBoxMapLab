'use strict';
// G64。以三張灰階、三張分層設色原圖，從離線頁面重播兩種河湖設定。
// 原圖供檢查操作和輸出一致性，沒有已知海拔真值。數值驗證見 G61。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const [source,output,site='WorldBox-Map-Lab']=process.argv.slice(2);
assert(source&&output,'node tests/height-samples.cjs <原圖目錄> <新輸出目錄> [網站目錄]');
const samples=['gray1','gray2','gray3','color1','color2','color3'];
const original=name=>path.join(source,name+'.png');
const index=path.resolve(site,'index.html');
for(const name of samples)assert(fs.statSync(original(name)).isFile(),name);
assert(fs.statSync(index).isFile(),index);
fs.mkdirSync(output);

const count=(array,match)=>array.reduce((sum,v,i)=>sum+Number(match(v,i)),0);
// 已知格以地格化後的原碼為準。量化誤差不包括 AI 繪圖或像素取樣誤差。
const scaleCheck={gray:0,sum:0,max:0,bands:0};
function checkScale(source,dry){
  const c=source.config,values=Buffer.from(source.values,'base64');
  const {heights,quality}=dry.terrain.alt;
  for(let i=0;i<values.length;i++)if(dry.land[i]&&quality[i]){
    const value=values[i];
    if(c.kind==='bands'){
      const row=c.palette[value-1];
      assert(row.type==='land'&&heights[i]>=row.min&&heights[i]<=row.max,'陸高超出來源色帶，第 '+i+' 格');
      scaleCheck.bands++;
    }else{
      const meters=c.low+(c.high-c.low)*(c.reverse?255-value:value)/255;
      const error=Math.abs(meters-dry.z[i]*c.ceiling/16640);
      // 預設 0～6000 公尺，半個工作高程刻度，加上 Float32 在此範圍的捨入誤差。
      assert(error<=c.ceiling/16640/2+0.00025,'灰碼換算誤差超過半格刻度，第 '+i+' 格');
      scaleCheck.gray++;scaleCheck.sum+=error;scaleCheck.max=Math.max(scaleCheck.max,error);
    }
  }
}
function inspect(name,snap,dry,wet,estimated){
  const {width,height,seed,elevation:{config:{kind}}}=snap.settings;
  const {w,h,alt:{quality,heights}}=dry.terrain;
  const cells=w*h,land=dry.t.landTotal;
  assert.deepEqual([width,height,w,h],[6,4,384,256]);
  assert(land>0&&land<cells,name+' 海陸辨識異常');
  assert(!dry.wet.some(Boolean)&&dry.land.every((v,i)=>v===+(dry.types[i]>=3)));
  assert.deepEqual(dry.land,wet.land);
  assert.deepEqual(dry.terrain.alt,wet.terrain.alt);
  assert.deepEqual(dry.terrain.depth,wet.terrain.depth);
  assert(heights.every(Number.isFinite));
  checkScale(snap.settings.elevation,dry);
  const zDelta=count(dry.z,(v,i)=>v!==wet.z[i]);
  const waterDelta=count(dry.water,(v,i)=>v!==wet.water[i]);
  const rivers=count(wet.wet,v=>v===1),lakes=count(wet.wet,v=>v===2);
  assert.equal(zDelta,0,name+' 開啟河湖後高度改變');
  assert.equal(waterDelta,rivers+lakes);
  assert(waterDelta>0,name+' 未生成河湖');
  const unknown=count(dry.land,(v,i)=>v===1&&!quality[i]);
  const low=count(dry.land,(v,i)=>v===1&&quality[i]>0&&quality[i]<40);
  assert(unknown<land,name+' 沒有可用陸高');
  assert(estimated||unknown<=.02*land,name+' 大量缺值未經確認');
  const mountains=count(dry.types,v=>v>=7),summits=count(dry.types,v=>v===8);
  const {plantCount:plants,ice:{size:frozen}}=dry.data;
  return {name,kind,width,height,w,h,seed,cells,land,mountains,summits,unknown,low,
    waterDelta,zDelta,rivers,lakes,plants,frozen,estimated};
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}});
    p.setDefaultNavigationTimeout(90000);
    const errors=[],rows=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
      assert.deepEqual(errors,[]);
    };
    const click=async id=>{await p.click(id);await wait();};
    const download=async id=>{
      const [file]=await Promise.all([p.waitForEvent('download'),click(id)]);
      return fs.readFileSync(await file.path());
    };
    const ready=async review=>{
      const selectors='#applyImage:enabled, #imageError:visible'+(review?', #unknownChoice:visible':'');
      await p.locator(selectors).first().waitFor();
      if(await p.isVisible('#imageError'))throw Error(await p.textContent('#imageError'));
    };
    await p.goto(pathToFileURL(index).href);await wait();
    // 只觀察介面要求的完整圖層。從原生地格畫布取像素，不含縮放、游標與測點。
    await p.evaluate(()=>{
      const render=MapLab.view.render;
      MapLab.view.render=(...args)=>{
        const canvas=render(...args);
        window.sampleLayer={canvas,key:args[2],z:args[1].z};
        return canvas;
      };
    });
    const layer=async key=>{
      await p.selectOption('#view',key);await wait();
      const image=await p.evaluate(()=>{
        const {canvas,key}=window.sampleLayer;
        return {key,width:canvas.width,height:canvas.height,data:canvas.toDataURL().split(',')[1]};
      });
      assert.deepEqual([image.key,image.width,image.height],[key,384,256]);
      return Buffer.from(image.data,'base64');
    };
    const compare=(a,b)=>assert.deepEqual(PNG.sync.read(a).data,PNG.sync.read(b).data);
    const exported=async(v,tiles)=>{
      await click('#generatorExport');await p.fill('#saveSlot','52');
      const files=await check(await download('#confirmExport'),v.data,'save52/');
      compare(tiles,files['preview.png']);
      await click('#close');
      return files['preview.png'];
    };
    const replay=async(file,snap,tiles)=>{
      await p.setInputFiles('#configFile',file);await wait();
      assert.deepEqual(JSON.parse(await download('#saveConfig')),snap);
      compare(tiles,await layer('terrain'));
    };

    for(const name of samples){
      const dir=path.join(output,name),gray=name.startsWith('gray'),kind=gray?'gray':'bands';
      fs.mkdirSync(dir);
      const save=(key,bytes)=>fs.writeFileSync(path.join(dir,key),bytes);
      await click('#openImage');
      await p.setInputFiles('#imageFile',original(name));await ready(false);
      await p.selectOption('#imageBuild',kind);
      await p.fill('#imageWidth','6');await p.fill('#imageHeight','4');
      await p.check('#imageLock');await ready(true);
      assert.equal(await p.inputValue('#heightMask'),gray?'threshold':'legend');
      const estimated=await p.isVisible('#unknownChoice');
      if(estimated){
        assert(await p.isDisabled('#applyImage'));
        await p.selectOption('#unknownChoice','estimate');await ready(false);
      }
      const coverage=await p.textContent('#heightCoverage');
      await click('#applyImage');
      const bytes=await download('#saveConfig'),snapshot=JSON.parse(bytes);
      const {selected:dry}=generate.restore(snapshot);
      assert.equal(snapshot.settings.elevation.config.kind,kind);
      assert.equal(snapshot.settings.hydrology.water,false);
      save('settings.json',bytes);
      for(const key of ['evidence','elevation','quality','gradient'])save(key+'.png',await layer(key));
      const tiles=await layer('terrain');
      await p.evaluate(()=>{window.sampleZ=window.sampleLayer.z.slice();});
      save('tiles.png',tiles);
      save('preview.png',await exported(dry,tiles));
      await replay(path.join(dir,'settings.json'),snapshot,tiles);

      await click('[data-contour-tab=heightTerrain]');
      await p.check('#heightWater');
      assert(await p.isDisabled('#saveConfig'));
      await click('#submitMap');
      const next=await download('#saveConfig'),changed=JSON.parse(next);
      assert.equal(changed.settings.hydrology.water,true);
      assert.equal(changed.settings.seed,snapshot.settings.seed);
      assert.deepEqual(changed.settings.elevation,snapshot.settings.elevation);
      const {selected:wet}=generate.restore(changed);
      const row=inspect(name,snapshot,dry,wet,estimated);
      const wetTiles=await layer('terrain');
      assert(await p.evaluate(()=>window.sampleLayer.z.every((v,i)=>v===window.sampleZ[i])));
      save('wet.json',next);save('wet.png',wetTiles);
      save('wet-preview.png',await exported(wet,wetTiles));
      await replay(path.join(dir,'wet.json'),changed,wetTiles);
      rows.push({...row,coverage});
      console.log('G64 PASS',name,'陸地',row.land,'未知',row.unknown,'低可信',row.low,
        '山地與山峰',row.mountains,'河湖',row.waterDelta,'高度差異',row.zDelta);
    }
    assert.deepEqual(errors,[]);
    const {gray,sum,max,bands}=scaleCheck;
    assert.equal(gray+bands,rows.reduce((total,r)=>total+r.land-r.unknown,0));
    console.log('灰階換算',gray,'格，平均絕對誤差',(sum/gray).toFixed(4),'公尺，最大',max.toFixed(4),
      '公尺。分層設色',bands,'格均在原始區間內。');
    fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(rows,null,2)+'\n');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
