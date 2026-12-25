'use strict';
// G51。使用 G48 這輪產出的九份設定，另存分區畫面與手動設定。可選擇對照前一版的 G48。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright'),{PNG}=require('pngjs');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const [source,site='WorldBox-Map-Lab',previous]=process.argv.slice(2);
assert(source,'node tests/division-samples.cjs <本輪 G48 目錄> [網站目錄] [先前 G48 目錄]');
const read=file=>JSON.parse(fs.readFileSync(file));
const write=(file,bytes)=>fs.writeFileSync(file,bytes,{flag:'wx'});
const rows=read(path.join(source,'results.json'));
assert.equal(rows.length,9);
if(previous)assert.deepEqual(rows,read(path.join(previous,'results.json')));
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:940}});
    const errors=[],summary=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    const wait=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    async function download(id){
      const [file]=await Promise.all([p.waitForEvent('download'),p.click(id)]);
      await wait();
      return fs.readFileSync(await file.path());
    }
    async function picture(mode){
      await p.click('[data-division-view="'+mode+'"]');await wait();
      assert.equal(await p.inputValue('#view'),mode);
      const url=await p.locator('#map').evaluate(async canvas=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return canvas.toDataURL();
      });
      return Buffer.from(url.split(',')[1],'base64');
    }
    await p.goto(pathToFileURL(path.resolve(site,'index.html')).href);await wait();
    for(const {name} of rows){
      const dir=path.join(source,name);
      const local=file=>path.join(dir,file);
      const original=read(local('settings.json')),{result,selected}=generate.restore(original);
      const plan=result.divisions,{order,labels,w,h,natural}=plan;
      assert.deepEqual(original.settings.divisions,[]);
      if(previous){
        const old=read(path.join(previous,name,'settings.json'));
        const {settings:{divisions,...settings},stages:{divisions:revision,...stages},variant}=original;
        assert.equal(revision,1);assert.deepEqual({settings,stages,variant},old);
        for(const file of ['land.png','height.png','tiles.png','preview.png']){
          const png=dir=>PNG.sync.read(fs.readFileSync(path.join(dir,name,file)));
          assert.deepEqual(png(source).data,png(previous).data,name+' '+file);
        }
      }
      for(const k of order){
        const m=plan.get(k);
        for(const c of m.necks){
          const i=c.center;
          assert.equal(labels[i],k);
          const adj=[i%w?i-1:-1,i%w<w-1?i+1:-1,i-w,i+w];
          assert(adj.some(j=>labels[j]===k&&natural[i]!==natural[j]),name+' 地峽應位於自然分界');
        }
      }
      await p.setInputFiles('#configFile',local('settings.json'));await wait();
      const value=async id=>Number((await p.textContent('#'+id)).replaceAll(',',''));
      assert.equal(await value('massTotal'),order.length);
      assert.equal(await value('majorTotal'),plan.counts[1]);
      assert.equal(await value('zoneTotal'),plan.totalZones);
      write(local('auto.png'),await picture('divisions'));
      write(local('spine.png'),await picture('spine'));
      const a=plan.get(order[0]),b=order.length>1?plan.get(order[1]):null;
      const extra=b&&b.size>=32?(b.auto===2?3:2):0;
      await p.selectOption('#divisionCount','4');await wait();
      if(extra){
        await p.selectOption('#massSelect',String(b.label));
        await p.selectOption('#divisionCount',String(extra));await wait();
        await p.selectOption('#massSelect',String(a.label));
      }
      const before=await picture('divisions');
      write(local('divisions.png'),before);
      const bytes=await download('#saveConfig'),snap=JSON.parse(bytes);
      const restored=generate.restore(snap),edited=restored.result.divisions;
      assert.deepEqual(restored.selected.data.tiles,selected.data.tiles);
      assert.deepEqual(edited.labels,labels);assert.deepEqual(edited.natural,natural);
      assert.deepEqual(edited.lines,plan.lines);
      assert.equal(edited.get(a.label).count,4);
      if(extra)assert.equal(edited.get(b.label).count,extra);
      assert.equal(edited.totalZones,plan.totalZones+4-a.auto+(extra?extra-b.auto:0));
      assert.equal(await value('zoneTotal'),edited.totalZones);
      assert(edited.zones.every((z,i)=>labels[i]===a.label||extra&&labels[i]===b.label||z===natural[i]));
      write(local('custom.json'),bytes);
      await p.setInputFiles('#configFile',local('custom.json'));await wait();
      assert.deepEqual(await picture('divisions'),before);
      assert.deepEqual(JSON.parse(await download('#saveConfig')),snap);
      await p.click('#generatorExport');await p.fill('#saveSlot','52');
      const files=await check(await download('#confirmExport'),selected.data,'save52/');
      assert.deepEqual(PNG.sync.read(files['preview.png']).data,PNG.sync.read(fs.readFileSync(local('tiles.png'))).data);
      await p.click('#close');
      const record={name,w,h,masses:order.length,major:plan.counts[1],automatic:plan.totalZones,
        custom:edited.totalZones,first:a.auto,second:extra,axis:a.axis?.length||0,
        cores:a.cores.filter(c=>c.area).length,necks:a.necks.length,tips:a.axis?.tips.length||0};
      summary.push(record);console.log('G51 PASS',name,record.masses,record.automatic,record.custom);
    }
    assert.deepEqual(errors,[]);
    write(path.join(source,'division-results.json'),JSON.stringify(summary,null,2)+'\n');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
