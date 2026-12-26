'use strict';
// G62。實際離線頁面，僅替代系統剪貼簿，避免讀寫開發者的個人內容。
const assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const site=process.argv[2]||'WorldBox-Map-Lab';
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
    const fit=async()=>{
      for(const id of ['modal','promptBuilder','promptFields','promptText','promptCopy'])
        assert(await p.locator('#'+id).evaluate(el=>el.clientWidth>0&&el.scrollWidth<=el.clientWidth+1),id+' 水平溢出');
    };
    await p.click('#openPrompts');
    assert(await p.isVisible('#promptText'));
    await fit();
    assert.equal(await p.locator('#prompt-template option').count(),6);
    const color=await text();
    const hex=await p.evaluate(()=>MapLab.altimetry.standard().map(row=>row.color.toUpperCase()));
    assert.equal(hex.length,10);
    assert.deepEqual(color.match(/#[0-9A-F]{6}/g),hex);
    assert.match(color,/純色/);assert.match(color,/無陰影/);assert.match(color,/不要畫圖例、文字/);
    await select('template','gray');
    const gray=await text();
    assert.match(gray,/純黑 #000000/);assert.match(gray,/0～6,000 公尺/);
    assert.match(gray,/9～255/);assert.doesNotMatch(gray,/分層設色/);
    assert.match(await p.textContent('#promptImport'),/海陸門檻 8/);
    await select('template','many');assert.match(await text(),/4 塊主要大陸/);
    await select('template','islands');assert.match(await text(),/以群島為主/);
    await select('islands','0');assert(await p.isDisabled('#promptCopy'));
    await select('template','high');assert.match(await text(),/廣闊而平坦的高原/);
    await select('template','outline');
    for(const key of ['land','count','islands'])assert(await p.isDisabled('#prompt-'+key));
    assert.match(await text(),/保留原海岸/);assert.doesNotMatch(await text(),/陸地約占/);
    await select('format','gray');assert.match(await text(),/灰階高度圖/);
    await select('template','color');assert.equal(await text(),color);
    await p.fill('#prompt-width','23');await p.fill('#prompt-height','14');
    assert.match(await p.innerText('#promptError'),/299/);
    assert(await p.isDisabled('#promptCopy'));
    await p.fill('#prompt-width','12');await p.fill('#prompt-height','8');
    assert.match(await text(),/3∶2（對應 12 × 8 區塊）/);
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
    await p.click('#close');
    for(const width of [961,806,701,360,320]){
      await p.setViewportSize({width,height:640});
      assert(await p.locator('header').evaluate(header=>
        header.scrollWidth<=innerWidth&&Array.from(header.querySelectorAll('button')).every(b=>
          b.scrollWidth<=b.clientWidth+1&&b.getBoundingClientRect().right<=innerWidth&&b.offsetHeight<=44
        )),width+' 像素寬的頂部按鈕被擠壓');
      if(width>360)continue;
      await p.tap('#openPrompts');await fit();
      await select('template','color');await fit();
      await p.evaluate(()=>{window.denyCopy=true;});
      await p.tap('#promptCopy');
      assert.match(await p.textContent('#promptStatus'),/已選取全文/);
      assert(await p.locator('#promptText').evaluate(t=>document.activeElement===t&&
        t.selectionStart===0&&t.selectionEnd===t.value.length));
      await fit();await p.tap('#close');
    }
    assert.deepEqual(errors,[]);
    console.log('G62 PASS 離線提示詞、六種範本、標準色票、尺寸限制、保留草稿、複製與手動備援、320/360 窄螢幕');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
