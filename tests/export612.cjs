'use strict';
// G39: file:// only. No game directory, sample saves, or prior test output required.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {inflateSync,deflateSync}=require('node:zlib'),{pathToFileURL}=require('node:url');
const JSZip=require('jszip'),{chromium}=require('playwright'),{createHash}=require('node:crypto');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const channel=process.argv[2]&&!process.argv[2].startsWith('-')?process.argv[2]:process.env.MAPLAB_BROWSER||'chromium',stage=process.argv.includes('--stage');
const dir=path.resolve('驗證輸出','v0.6.12-驗證');
const file=(buffer,name='template.zip')=>({name,mimeType:'application/zip',buffer});
const read=files=>JSON.parse(inflateSync(files['map.wbox']));
const marker='ZZ-private-test-field';
(async()=>{
  if(stage)fs.mkdirSync(dir,{recursive:true});
  const browser=await chromium.launch({channel:channel==='chromium'?undefined:channel,executablePath:process.env.CHROMIUM_PATH,headless:true});
  try{
    const p=await browser.newPage({viewport:{width:1366,height:768},offline:true,acceptDownloads:true});
    p.setDefaultTimeout(30000);
    const errors=[],downloads=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    p.on('download',d=>downloads.push(d.suggestedFilename()));
    const wait=()=>p.locator('#busy').waitFor({state:'hidden'});
    const download=async selector=>{
      const pending=p.waitForEvent('download');
      await p.click(selector);await wait();
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
      const d=await pending;
      return fs.readFileSync(await d.path());
    };
    const open=async()=>{
      await p.click('#generatorExport');
      assert.equal(await p.inputValue('#saveTemplate'),'builtin');
      assert.equal(await p.inputValue('#saveLayout'),'folder');
      assert.equal(await p.inputValue('#worldName'),target.name);
      assert.equal(await p.inputValue('#saveSlot'),'');
      assert(await p.isDisabled('#confirmExport'));
    };
    const shot=async name=>{
      if(stage)await p.screenshot({path:path.join(dir,name+'.png')});
    };
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);await wait();
    assert.equal(await p.textContent('.brand small'),'v0.16.0');
    assert.equal(await p.inputValue('#view'),'terrain');
    const snap=JSON.parse(await download('#saveConfig'));
    assert.equal(snap.settings.version,'0.6.11');
    const target=generate.restore(snap).selected.data;
    await open();
    const invalid=['-1','2.5','1e3','+52',' 52','052','../52','52/','52\\','save52','５２','9007199254740992'];
    for(const slot of invalid){
      await p.fill('#saveSlot',slot);
      assert(await p.isDisabled('#confirmExport'),slot);
    }
    await p.fill('#saveSlot','52');await p.fill('#worldName','  ');
    assert(await p.isDisabled('#confirmExport'));
    await p.fill('#worldName','晨光群島');
    await shot('匯出設定');
    const folder=await download('#confirmExport');
    assert.equal(downloads.at(-1),'WorldBox-晨光群島-384x256-save52.zip');
    const saved=await check(folder,{...target,name:'晨光群島'},'save52/');
    assert.equal(createHash('sha256').update(JSON.stringify(read(saved).worldLaws)).digest('hex'),
      'b00e5be42bc15854d0939525fbd1796759ef41272254a5e7000a60f0bef7a7ac');
    assert.match(await p.textContent('#content'),/save52\//);
    await shot('匯出報告');
    if(stage){
      fs.writeFileSync(path.join(dir,'遊戲地格.png'),saved['preview.png']);
      fs.writeFileSync(path.join(dir,downloads.at(-1)),folder);
      fs.writeFileSync(path.join(dir,'晨光群島.json'),JSON.stringify(snap,null,2)+'\n');
    }
    assert(folder.equals(await download('#saveAgain')));
    await p.click('#close');
    assert.deepEqual(JSON.parse(await download('#saveConfig')),snap);
    await p.setInputFiles('#files',file(folder));await wait();
    assert.equal(await p.textContent('#title'),'晨光群島');
    assert.equal(await p.textContent('#ready'),'可匯出');
    await p.click('#returnStudio');
    await open();
    await p.selectOption('#saveLayout','flat');
    assert(await p.isHidden('#saveSlot'));
    const unusual='海 / 島 : <b>晨曦</b> "🌊"';
    await p.fill('#worldName',unusual);
    const flat=await download('#confirmExport');
    assert.doesNotMatch(downloads.at(-1),/[\\/:*?"<>|]/);
    assert.equal(await p.locator('#downloadedFile b').count(),0);
    const plain=await check(flat,{...target,name:unusual});
    assert(plain['preview.png'].equals(saved['preview.png']));
    await p.click('#close');

    // Build a synthetic, personalized blank ZIP without touching real player data.
    const fixture=await p.evaluate(async()=>{
      const {files}=await MapLab.blankV17(),a=MapLab.archive;
      const obj=JSON.parse(a.dec.decode(await a.inflate(files['map.wbox'])));
      return {obj,meta:JSON.parse(a.dec.decode(files['map.meta'])),
        previews:await Promise.all(['preview.png','preview_small.png'].map(key=>new Promise(resolve=>{
          const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(new Blob([files[key]]));
        })))};
    });
    const {obj,meta,previews}=fixture;
    Object.assign(obj.mapStats,{name:marker,player_name:marker,player_mood:marker,description:marker,custom_data:{marker}});
    obj.hotkey_tabs_data={marker};obj.extra=marker;obj.camera_zoom=234;
    obj.worldLaws.list[0].boolVal=false;
    meta.mapStats=obj.mapStats;meta.modsActive=[marker];meta.extra=marker;
    const manual=new JSZip();
    manual.file('save51/map.wbox',deflateSync(JSON.stringify(obj)));
    manual.file('save51/map.meta',JSON.stringify(meta));
    manual.file('save51/map_stats.s3db',saved['map_stats.s3db']);
    for(const [i,k] of ['preview.png','preview_small.png'].entries())manual.file('save51/'+k,Buffer.from(previews[i],'base64'));
    const zip=async()=>manual.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
    const custom=await zip();
    await p.setInputFiles('#files',file(custom));await wait();
    assert.equal(await p.textContent('#title'),marker);
    await p.click('#returnStudio');
    await p.setViewportSize({width:390,height:844});
    await open();await p.fill('#saveSlot','53');await p.selectOption('#saveTemplate','local');
    assert(await p.isDisabled('#confirmExport'));
    await p.setInputFiles('#templateZip',file(custom));
    assert(await p.locator('#modal').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    await shot('窄螢幕匯出');
    const chosen=await check(await download('#confirmExport'),target,'save53/');
    assert.equal(read(chosen).camera_zoom,234);
    assert.equal(read(chosen).worldLaws.list[0].boolVal,false);
    assert(!inflateSync(chosen['map.wbox']).includes(marker)&&!chosen['map.meta'].includes(marker));
    await p.click('#close');
    await open();await p.fill('#saveSlot','55');
    const fresh=await check(await download('#confirmExport'),target,'save55/');
    assert.equal(read(fresh).camera_zoom,300);
    assert.deepEqual(read(fresh).worldLaws,read(saved).worldLaws);
    await p.click('#close');
    const count=downloads.length;
    async function reject(bytes,reason){
      await open();await p.fill('#saveSlot','52');await p.selectOption('#saveTemplate','local');
      await p.setInputFiles('#templateZip',file(bytes));await p.click('#confirmExport');await wait();
      assert.match(await p.textContent('#errorMessage'),reason);
      assert.equal(downloads.length,count);await p.click('#close');
    }
    await reject(folder,/全深海/);
    manual.remove('save51/map.meta');
    await reject(await zip(),/全深海/);
    manual.file('save50/map.meta',JSON.stringify(meta));
    await reject(await zip(),/一個存檔/);
    const damaged=Buffer.from(custom);damaged[damaged.indexOf(Buffer.from('save51/map.wbox'))+25]^=1;
    await reject(damaged,/壓縮|校驗/);
    assert.deepEqual(errors,[]);
    const report={browser:browser.version(),terrain:snap.settings.version,tiles:target.tiles.length,
      downloads,invalidSlots:invalid,invalidTemplates:['nonempty','incomplete','mixed','damaged'],
      customProfileRemoved:true,settingsUnchanged:true,networkRequests:0};
    if(stage)fs.writeFileSync(path.join(dir,'G39.json'),JSON.stringify(report,null,2)+'\n');
    console.log(channel,browser.version(),'G39 PASS folder, flat, reimport, privacy, malformed inputs, offline');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
