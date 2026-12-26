'use strict';
// G62。實際離線頁面，僅替代系統剪貼簿，避免讀寫開發者的個人內容。
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const site=process.argv[2]||'WorldBox-Map-Lab';
const fs=require('node:fs');
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,hasTouch:true,viewport:{width:1366,height:768}});
    p.setDefaultNavigationTimeout(90000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    await p.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){
        if(window.denyCopy)throw new DOMException('blocked','NotAllowedError');
        window.copied=text;
      }}});
    });
    await p.goto(pathToFileURL(path.resolve(site,'index.html')).href);
    await p.locator('#busy').waitFor({state:'hidden'});
    const text=()=>p.inputValue('#promptText');
    const select=(key,value)=>p.selectOption('#prompt-'+key,value);
    const shot=async name=>{
      if(process.argv[3])await p.screenshot({path:path.join(process.argv[3],name+'.png')});
    };
    const fit=async()=>{
      for(const id of ['modal','promptBuilder','promptFields','promptText','promptCopy'])
        assert(await p.locator('#'+id).evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1),id+' 水平溢出');
    };
    await p.click('#openPrompts');
    assert(await p.isVisible('#promptText'));
    await fit();
    await shot('prompts');
    assert.equal(await p.locator('#prompt-template option').count(),7);
    assert.equal(await p.inputValue('#prompt-ocean'),'single');
    assert.equal(await p.inputValue('#prompt-water'),'workshop');
    const color=await text();
    const hex=await p.evaluate(()=>MapLab.altimetry.standard().map(row=>row.color.toUpperCase()));
    assert.equal(hex.length,10);
    assert.deepEqual(color.match(/#[0-9A-F]{6}/g),[hex[0],...hex.slice(3)]);
    assert.match(color,/海面從岸邊到外海完全同色/);
    assert.match(color,/水域色只用於海洋/);
    await select('ocean','bands');
    assert.deepEqual((await text()).match(/#[0-9A-F]{6}/g),hex);
    assert.match(await p.innerText('#promptImport'),/分層水深/);
    assert.match(color,/純色/);assert.match(color,/無陰影/);assert.match(color,/不要畫圖例、文字/);
    await select('template','gray');
    const gray=await text();
    assert.match(gray,/純黑 #000000/);assert.match(gray,/0～6,000 公尺/);
    assert.match(gray,/9～255/);assert.doesNotMatch(gray,/分層設色/);
    assert.match(await p.textContent('#promptImport'),/海陸門檻 8/);
    await select('template','many');assert.match(await text(),/4 塊主要大陸/);
    await select('template','islands');assert.match(await text(),/以群島為主/);
    await p.click('#promptOptional summary');
    await select('islands','0');assert(await p.isDisabled('#promptCopy'));
    await select('template','high');assert.match(await text(),/廣闊而平坦的高原/);
    assert.match(await text(),/全圖共用一次/);
    await select('template','outline');
    assert.equal(await p.inputValue('#prompt-water'),'source');
    assert(await p.isDisabled('#prompt-water'));
    assert.match(await text(),/附圖已經標明的水域/);
    for(const key of ['land','count','islands'])assert(await p.isDisabled('#prompt-'+key));
    assert.match(await text(),/保留原海岸/);assert.doesNotMatch(await text(),/陸地約占/);
    await select('format','gray');assert.match(await text(),/灰階高度圖/);
    await select('template','color');assert.equal(await text(),color);
    await p.fill('#prompt-width','23');await p.fill('#prompt-height','14');
    assert.match(await p.innerText('#promptError'),/299/);
    assert(await p.isDisabled('#promptCopy'));
    await p.fill('#prompt-width','12');await p.fill('#prompt-height','8');
    assert.match(await text(),/3∶2（對應 12 × 8 區塊）/);
    await p.click('#promptOptional summary');
    await p.fill('#prompt-land','62');await select('count','3');await select('style','地中海');
    await select('islands','0');await select('mountains','1');await select('plateaus','0');await select('plains','3');
    assert.match(await text(),/62%，有 3 塊主要大陸，不另加島嶼/);
    assert.match(await text(),/地中海型.*少數短山脈，不設高原，寬廣連續的低地平原/);
    const extra='西北方有一道谷地。<b id="promptTest">不要加字</b>';
    await p.fill('#prompt-extra',extra);
    assert((await text()).includes(extra));assert.equal(await p.locator('#promptTest').count(),0);
    const edit='手動調整過的提示詞';
    await p.fill('#promptText',edit);await select('format','gray');assert.equal(await text(),edit);
    await p.click('#promptCopy');
    assert.equal(await p.evaluate(()=>window.copied),edit);
    await p.keyboard.press('Escape');await p.click('#open');await p.click('#close');
    await p.click('#guide');await p.click('#promptBuilder summary');
    assert.equal(await text(),edit);
    await p.click('#promptBuild');
    assert.match(await text(),/純黑/);assert((await text()).includes(extra));
    // 自由描述不夾帶先前範本的風格、比例或地形條件。
    await select('template','custom');
    await p.fill('#prompt-extra','島嶼呈馬蹄形，開口朝東南。');
    assert.equal(await p.inputValue('#prompt-style'),'none');
    assert.match(await text(),/馬蹄形/);
    assert.doesNotMatch(await text(),/型地貌|主要大陸|另加島嶼|陸地約占|主脈|西高東低/);
    for(const k of ['count','land','islands','mountains','plateaus','plains'])
      assert.equal(await p.inputValue('#prompt-'+k),'');
    await select('water','lakes');
    assert.match(await text(),/封閉湖泊/);assert.doesNotMatch(await text(),/水域色只用於海洋/);
    await select('water','custom');assert(await p.isDisabled('#promptCopy'));
    await p.fill('#prompt-waterText','東北角的內湖。');
    assert.match(await text(),/東北角的內湖/);
    await select('format','gray');
    assert(await p.isHidden('#prompt-ocean'));assert.doesNotMatch(await text(),/單色海洋|分層水深/);
    await select('format','color');await p.click('#promptOptional summary');
    await select('count','2');await select('style','東亞');
    assert.match(await text(),/避免鏡像.*上下複製/);
    assert.match(await text(),/西部高地只在主大陸/);
    await select('style','none');assert.doesNotMatch(await text(),/東亞型/);
    await p.click('#promptOptional summary');
    await shot('custom');
    const manual=await text()+'\n備註 <i id="draftTest">純文字</i>';
    await p.fill('#promptText',manual);await p.click('#promptSave');
    await p.fill('#presetName','試用 <b>島</b>');await p.click('#presetSave');
    assert.equal(await p.locator('#presetList option').count(),1);
    assert.equal(await p.locator('#promptLibrary b,#draftTest').count(),0);
    assert.equal(await p.inputValue('#presetList'),'試用 <b>島</b>');
    await shot('library');
    await p.click('#presetCopy');
    assert.equal(await p.locator('#presetList option').count(),2);
    const dl=p.waitForEvent('download');await p.click('#presetExport');
    const data=JSON.parse(fs.readFileSync(await (await dl).path()));
    assert.equal(data.items[0].payload.draft,manual);
    assert.equal(data.items[0].payload.fields.style,'none');
    const upload=d=>p.setInputFiles('#presetFile',{name:'prompts.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(d))});
    const bad=structuredClone(data);
    bad.items[1].payload.fields.width='99';
    await upload(bad);await p.waitForSelector('#presetStatus[data-error=true]');
    assert.equal(await p.locator('#presetList option').count(),2);
    await upload(data);await p.waitForFunction(()=>document.querySelector('#presetList').options.length===4);
    assert.equal(new Set(await p.locator('#presetList option').allTextContents()).size,4);
    assert.equal(await text(),manual);
    await p.fill('#promptText','新草稿');
    p.once('dialog',d=>d.dismiss());await p.click('#presetLoad');
    assert.equal(await text(),'新草稿');
    p.once('dialog',d=>d.accept());await p.click('#presetLoad');
    assert.equal(await text(),manual);
    await p.click('#promptLibrary summary');
    await p.click('#close');
    for(const width of [961,806,701,360,320]){
      await p.setViewportSize({width,height:640});
      assert(await p.locator('header').evaluate(header=>
        header.scrollWidth<=innerWidth&&Array.from(header.querySelectorAll('button')).every(b=>
          b.scrollWidth<=b.clientWidth+1&&b.getBoundingClientRect().right<=innerWidth&&b.offsetHeight<=44
        )),width+' 像素寬的頂部按鈕被擠壓');
      if(width>360)continue;
      await p.tap('#openPrompts');await fit();
      await p.click('#promptLibrary summary');await fit();
      assert(await p.locator('#promptLibrary').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      if(width===320)await shot('mobile');
      await p.click('#promptLibrary summary');
      await select('template','color');await fit();
      await p.evaluate(()=>{window.denyCopy=true;});
      await p.tap('#promptCopy');
      assert.match(await p.textContent('#promptStatus'),/已選取全文/);
      assert(await p.locator('#promptText').evaluate(t=>document.activeElement===t&&
        t.selectionStart===0&&t.selectionEnd===t.value.length));
      await fit();await p.tap('#close');
    }
    assert.deepEqual(errors,[]);
    console.log('G62 PASS 離線提示詞、七種範本、自訂與匯入匯出、海洋和水系、標準色票、尺寸限制、保留草稿、複製與手動備援、320/360 窄螢幕');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
