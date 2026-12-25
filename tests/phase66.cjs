'use strict';
// node tests/phase66.cjs chrome [--stage] or node tests/phase66.cjs msedge.
// Only store previews and parameters in the versioned report. Never install a save.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {config:legacy,generate,fixture,custom,metrics}=require('./terrain66.cjs');
const {createHash}=require('node:crypto');
const reference=require('../fixtures/replays.json');
const v612=process.argv.includes('--v612'),p4=v612||process.argv.includes('--v611'),p3=p4||process.argv.includes('--v610'),p2=process.argv.includes('--v69'),p0=process.argv.includes('--v68'),current=p3||p2||p0||process.argv.includes('--v67');
const version=p4?'0.6.11':p3?'0.6.10':p2?'0.6.9':p0?'0.6.8':current?'0.6.7':'0.6.6';
const dir=path.resolve('驗證輸出','v'+(v612?'0.6.12':version)+'-驗證');
const config=(key,opts)=>legacy(key,{...opts,version});
const write=(name,data)=>fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(data,null,2)+'\n');
const check=require('./check-export.cjs'),channel=process.argv[2]&&!process.argv[2].startsWith('-')?process.argv[2]:process.env.MAPLAB_BROWSER||'chromium',stage=process.argv.includes('--stage');
(async()=>{
  const browser=await chromium.launch({channel:channel==='chromium'?undefined:channel,headless:true});
  try{
    console.log(channel,browser.version());
    const p=await browser.newPage({offline:true,viewport:{width:1440,height:940},acceptDownloads:true});
    p.setDefaultTimeout(90000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const click=async sel=>{await p.click(sel);await wait();};
    const tab=key=>click('[data-tab='+key+']');
    const select=(key,v)=>p.selectOption('[name='+key+']',v);
    const restore=async snap=>{
      await p.setInputFiles('#configFile',{name:'map.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snap))});
      await wait();
    };
    const settings=async()=>{
      const download=p.waitForEvent('download');
      await click('#saveConfig');
      return JSON.parse(fs.readFileSync(await (await download).path()));
    };
    const capture=async name=>{
      if(!stage)return;
      await p.locator('#toast').waitFor({state:'hidden'});
      await p.waitForTimeout(100);
      await p.screenshot({path:path.join(dir,name+'.png')});
    };
    if(stage)fs.mkdirSync(dir,{recursive:true});
    await p.goto(pathToFileURL(path.resolve('WorldBox-Map-Lab/index.html')).href);
    await wait();
    assert.equal(await p.inputValue('#view'),'terrain');
    assert.deepEqual((await settings()).settings,generate.defaults);
    if(version!==generate.defaults.version){
      await p.selectOption('#terrainVersion',version);
      await click('#submitMap');
    }
    const first=await settings();
    assert.equal(first.settings.version,version);
    await capture('工坊');
    await click('[data-style=B]');
    assert.equal(await p.inputValue('[name=bay]'),'none');
    await tab('geology');await select('bay','double');await tab('geography');
    await click('[data-style=B]');await click('[data-style=mix]');
    await p.locator('#mix1').fill('88');assert.equal(await p.inputValue('[name=bay]'),'double');
    await click('[data-style=D]');assert(await p.isDisabled('[name=bay]'));
    await click('[data-style=B]');assert.equal(await p.inputValue('[name=bay]'),'double');
    await tab('geology');await select('bay','none');await tab('settings');
    await select('boundary','custom');
    for(const [j,x] of custom.edges.entries())await p.selectOption('#edge'+j,x);
    await click('#submitMap');
    const manual=await settings();
    assert.deepEqual(manual.settings,config('B',custom));
    await capture('邊界');
    const rows=[],history=[];
    const collect=async(label,snap,old=false)=>{
      assert.deepEqual(await settings(),snap,label+' roundtrip');
      assert(!await p.isDisabled('#generatorExport'),label+' '+await p.textContent('#warning'));
      await p.selectOption('#view','terrain');
      const {result,selected}=generate.restore(snap);
      const download=p.waitForEvent('download');
      await click('#generatorExport');
      assert.equal(await p.inputValue('#saveTemplate'),'builtin');
      await p.fill('#saveSlot','52');
      await click('#confirmExport');
      const files=await check(fs.readFileSync(await (await download).path()),selected.data,'save52/');
      if(v612||old){
        const baseline=reference[snap.settings.version][label];
        assert.deepEqual(snap,baseline.snapshot,label+' settings');
        const rgba=PNG.sync.read(files['preview.png']).data;
        assert.equal(createHash('sha256').update(rgba).digest('hex'),baseline.rgba,label+' historical RGBA');
      }
      await click('#close');
      await p.setInputFiles('#other',{name:'map.wbox',mimeType:'application/octet-stream',buffer:files['map.wbox']});
      await wait();
      assert.match(await p.textContent('#counts'),/地格差異 0，凍結差異 0/);
      assert.match(await p.textContent('#plantComparison'),/種類差異 0 格/);await click('#close');
      if(old){
        history.push({label,version:snap.settings.version});
      }else{
        if(stage){
          write(label,snap);
          fs.writeFileSync(path.join(dir,label+'.png'),files['preview.png']);
        }
        rows.push({label,selected:metrics(result,selected),recommended:result.pick.id,big:selected.t.big});
      }
    };
    await collect('自訂邊界',manual);
    await select('count','1');await select('boundary','extend');
    await p.locator('[name=land]').fill('95');
    await tab('geography');await click('[data-style=A]');await click('#submitMap');
    const high=await settings();
    assert.equal(high.settings.land,95);assert.equal(high.settings.boundary,'extend');
    await collect('內陸95',high);
    if(current){
      await click('[data-index="1"]');
      await collect('內陸95陸橋',{...high,variant:'bridge'});
      if(p0||p2||p3){
        await tab('traffic');
        const local=p3?/局部 16 步/:p2?/局部 8 步/:/局部 14 步/;
        assert.match(await p.textContent('#traffic'),local);
        await tab('settings');await select('lock','land');await click('#submitMap');
        await collect('內陸95鎖定',{...high,settings:{...high.settings,lock:'land'},variant:'bridge'});
        assert.match(await p.textContent('#traffic'),local);
        assert.doesNotMatch(await p.textContent('#traffic'),/測點不符/);
        await tab('traffic');await capture('局部水路');
        if(p4){
          const old=reference['0.6.10'];
          for(const name of ['A','B','C','D','E','mix','巨型離島','四島','北方山島','雙島共圍','比例6','無規劃大島']){
            const snap=old[name].snapshot;
            await restore(snap);assert.equal(await p.inputValue('#terrainVersion'),'0.6.10');
            await tab('geology');assert(await p.isVisible('#islandPlan'));
            await tab('environment');assert(await p.isVisible('#latitudeField'));
            await collect(name,snap,true);
          }
        }
        if(p3){
          const old69=reference['0.6.9'];
          for(const name of ['A','B','C','D','E','mix','內陸95鎖定','共圍內海','群峰中原','暖泉東亞']){
            const snap=old69[name].snapshot;
            await restore(snap);assert.equal(await p.inputValue('#terrainVersion'),'0.6.9');
            await tab('geology');assert(await p.isHidden('#islandPlan'));
            await tab('environment');assert(await p.isHidden('#latitudeField'));
            await collect(name,snap,true);
          }
        }
        if(p2||p3){
          const old68=reference['0.6.8'];
          for(const name of ['A','B','C','D','E','mix','內陸95鎖定','北海歐洲陸橋','大潮單陸']){
            const snap=old68[name].snapshot;
            await restore(snap);assert.equal(await p.inputValue('#terrainVersion'),'0.6.8');
            await collect(name,snap,true);
          }
        }
        const prior=reference['0.6.7'];
        for(const label of ['內陸95陸橋','共圍內海','歐洲單大陸','C']){
          const snap=prior[label].snapshot;
          await restore(snap);assert.equal(await p.inputValue('#terrainVersion'),'0.6.7');
          await collect(label,snap,true);
        }
      }
      for(const label of ['內陸95','共圍內海','歐洲單大陸']){
        const snap=reference['0.6.6'][label].snapshot;
        await restore(snap);assert.equal(await p.inputValue('#terrainVersion'),'0.6.6');
        await tab('settings');assert(await p.isVisible('#boundaries'));
        await collect(label,snap,true);
      }
    }
    for(const key of ['A','B','C','D','E','mix']){
      const old=fixture(key);
      await restore(old);assert.equal(await p.inputValue('#terrainVersion'),'0.6.5');
      assert(await p.isHidden('#boundaries'));
      await collect(key,old,true);
      await tab('geography');
      await p.selectOption('#terrainVersion',version);
      assert(await p.isDisabled('#generatorExport'));
      await click('#submitMap');
      const auto=await settings(),snap={...auto,variant:old.variant};
      assert.deepEqual(snap.settings,{...old.settings,...MapLab.atlas.defaults,...(p3?MapLab.insular.defaults:{}),version,
        bay:key==='B'?'none':old.settings.bay});
      if(snap.variant!==auto.variant)await click('[data-index="'+Object.keys(generate.names).indexOf(snap.variant)+'"]');
      await collect(key,snap);
      await restore(snap);assert.deepEqual(await settings(),snap);
    }
    const load=async (name,key,opt)=>{
      const snap={settings:config(key,opt),variant:'natural',stages:first.stages};
      await restore(snap);await collect(name,snap);
    };
    await load('歐洲單大陸','B',{count:1});
    await load('四面環海','B',{count:1,boundary:'ocean'});
    await load('單陸內海','D',{seaLayout:'single'});
    await load('共圍內海','D',{seaLayout:'shared'});
    await tab('traffic');assert.equal(await p.locator('.seaLinks button').count(),2);
    assert.match(await p.textContent('#variants'),/原貌已通航/);
    await capture('內海評分');
    if(p2){
      await p.locator('.line').filter({hasText:'最大河口集水區'}).locator('button').click();
      assert.equal(await p.inputValue('#view'),'terrain');
      await click('#fit');
      await p.locator('.line').filter({hasText:'最長斜向直河段'}).locator('button').click();
      assert.equal(await p.inputValue('#view'),'terrain');
      await capture('河段定位');await click('#fit');
      for(const [key,name,seed] of [['A','群峰中原','群峰 625'],['B','峽谷歐洲','峽谷 4072'],
        ['C','暖泉東亞','暖泉 5011'],['D','落霞內海','落霞 1067'],['E','北海自然','北海 12'],['E','群峰自然','群峰 625']]){
        await load(name,key,{seed});
      }
      await restore({settings:config('D',{seaLayout:'shared'}),variant:'natural',stages:first.stages});
    }
    await p.locator('.seaLinks button').nth(1).click();assert.equal(await p.inputValue('#view'),'regions');
    await p.locator('[data-form]').first().click();assert.equal(await p.inputValue('#view'),'terrain');
    if(p3){
      await click('#fit');
      await load('雙島共圍','D',{seaLayout:'shared',islandCount:2,islandScale:'regular'});
      await tab('traffic');assert.equal(await p.locator('.seaLinks button').count(),2);
      await load('巨型離島','B',{seed:'遠島 134'});await tab('traffic');
      assert.match(await p.textContent('#traffic'),p4?/7\.17%/:/7\.18%/);
      await p.getByRole('button',{name:/島 1 · 巨型/}).click();
      assert.equal(await p.inputValue('#view'),'terrain');
      await capture('大島定位');await click('#fit');
      await p.getByRole('button',{name:/所屬大陸/}).first().click();await click('#fit');
      await tab('geology');await select('islandCount','0');
      assert(await p.isDisabled('[name=islandScale]'));assert(await p.isDisabled('#generatorExport'));
      await select('islandCount','1');await select('islandScale','large');await select('islandRange','far');
      await p.uncheck('[name=islandPlain]');await capture('島嶼設定');
      await tab('environment');await p.selectOption('#latitude','north');await click('#submitMap');
      const north=await settings();
      assert.deepEqual(north.settings,config('B',{seed:'遠島 134',islandCount:1,islandScale:'large',islandRange:'far',islandPlain:false,latitude:'north'}));
      await collect('北方山島',north);
      await load('無規劃大島','C',{islandCount:0});
      for(const [label,islandRange] of [['近岸','near'],['遠洋','remote']])
        await load(label,'C',{islandCount:1,islandScale:'regular',islandRange});
      for(const height of [2,4,6])await load('比例'+height,'B',{width:height*1.5,height,islandCount:1,islandScale:'regular'});
      await load('四島','B',{islandCount:4,islandScale:'regular'});
      if(p4)await load('遠島134大圖','B',{width:16,height:9,seed:'遠島 134'});
      await restore({settings:config('A',{land:95,count:1,islandCount:4,islandScale:'giant'}),variant:'natural',stages:first.stages});
      assert(await p.isDisabled('#generatorExport'));assert.match(await p.textContent('#warning'),/0 \/ 4 座/);
    }
    if(p0){
      await load('大潮單陸','D',{seed:'大潮 119',seaLayout:'single'});
      assert.match(await p.textContent('#traffic'),/岸邊一格/);
      assert.match(await p.textContent('#traffic'),/2874 格/);
      await p.getByRole('button',{name:/岸邊一格/}).click();
      assert.equal(await p.inputValue('#view'),'regions');
      await click('[data-index="1"]');assert(await p.isDisabled('#generatorExport'));
      await click('[data-index="0"]');await click('#fit');
      await tab('geography');await tab('traffic');await capture('內海複核');
      for(const [key,label] of [['B','北海歐洲'],['C','北海東亞']]){
        await load(label+'原貌',key,{seed:'北海 12',count:1});
        await click('[data-index="1"]');
        await collect(label+'陸橋',{settings:config(key,{seed:'北海 12',count:1}),variant:'bridge',stages:first.stages});
        if(key==='B'){
          assert.match(await p.textContent('#traffic'),/P4 原點/);
          assert.match(await p.textContent('#traffic'),/5 條相通/);
          await p.getByRole('button',{name:/共用點 ↗/}).click();
          assert.equal(await p.inputValue('#view'),'regions');
          await click('#fit');await capture('腹地複核');
        }else assert.match(await p.textContent('#traffic'),/2 條相通/);
      }
    }
    await restore({settings:config('D',{count:1,strict:true,seaLayout:'shared'}),stages:first.stages,variant:'natural'});
    assert(await p.isDisabled('#generatorExport'));
    assert.match(await p.textContent('#warning'),/環海/);
    await restore(manual);
    await click('#fit');
    for(const width of [390,1024]){
      await p.setViewportSize({width,height:width===390?844:768});
      for(const key of ['settings','geology','environment','traffic']){
        await tab(key);
        assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),key+' '+width);
        if(width===390&&key==='settings')await capture('窄螢幕');
      }
    }
    await tab('geography');
    await load('大型','E',{width:23,height:13,count:3,seed:'海崖 299'});
    if(v612)assert.deepEqual([rows.length,history.length],[26,44]);
    if(stage)write(v612?'G40':p4?'G38':p3?'G36':p2?'G30':p0?'G27':current?'G23':'G17',{browser:browser.version(),rows,...(p2||p3?{history}:{})});
    assert.deepEqual(errors,[]);
    console.log(v612?'0.6.12':version,'PASS file://',rows.length,'current +',history.length,'historical ZIPs, responsive layout, offline only');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
