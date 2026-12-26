'use strict';
// G59。觀察實際畫到 #map 的範圍，以滑鼠、鍵盤與觸控驗證地格定位。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const {generate}=require('./terrain66.cjs'),check=require('./check-export.cjs');
const sample=require('../docs/peninsula.json'),site=process.argv[2]||'WorldBox-Map-Lab';
const near=(a,b)=>assert(Math.abs(a-b)<.001,a+' ≠ '+b);
(async()=>{
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined});
  try{
    const p=await browser.newPage({offline:true,hasTouch:true,deviceScaleFactor:1.5,viewport:{width:1654,height:990}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
    await p.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage;
      proto.drawImage=function(image,...args){
        if(this.canvas.id==='map'&&args.length===4){
          const [x,y,W,H]=args;
          window.frameBounds={x,y,W,H,w:image.width,h:image.height};
        }
        return draw.call(this,image,...args);
      };
    });
    const map=p.locator('#map'),ready=async()=>{
      await p.locator('#busy').waitFor({state:'hidden'});
      if(await p.isVisible('#errorMessage'))throw Error(await p.textContent('#errorMessage'));
    };
    const frame=async()=>{
      await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
      const rect=await map.boundingBox(),b=await p.evaluate(()=>window.frameBounds);
      const s=b.W/b.w;
      near(s,b.H/b.h);
      return {...rect,s,...b,left:rect.x,top:rect.y,cx:(rect.width/2-b.x)/s,cy:(rect.height/2-b.y)/s};
    };
    const centered=async(x,y)=>{
      const b=await frame();
      near(b.cx,x+.5);near(b.cy,b.h-y-.5);
    };
    const fit=async(id='#fit')=>{
      if(id==='0')await map.press(id);else await p.click(id);
      const b=await frame();
      near(b.cx,b.w/2);near(b.cy,b.h/2);near(b.s,Math.min(b.width/b.w,b.height/b.h));
      assert.equal(await p.innerText('#scale'),'100%');
      return b;
    };
    const wheel=async(delta,expected)=>{
      await p.mouse.wheel(0,delta);
      await p.waitForFunction(label=>document.getElementById('scale').textContent===label,expected);
    };
    const download=async selector=>{
      const [file]=await Promise.all([p.waitForEvent('download'),p.click(selector)]);
      await ready();return fs.readFileSync(await file.path());
    };
    async function corners(steps){
      for(const [u,v] of [[1,1],[-1,1],[-1,-1],[1,-1]]){
        const b=await fit();
        const X=b.left+b.width/2,Y=b.top+b.height/2;
        if(steps<0){
          await p.click('#minus');await p.mouse.move(X,Y);await wheel(-100,'86%');
        }else for(let i=0;i<steps;i++)await p.click('#plus');
        const {w,h,W,H}=await frame();
        const repeats=Math.ceil(Math.max(W/b.width,H/b.height)/1.2);
        for(let j=0;j<repeats;j++){
          await p.mouse.move(X-u*b.width*.32,Y-v*b.height*.32);
          await p.mouse.down();
          await p.mouse.move(X+u*b.width*.32,Y+v*b.height*.32,{steps:3});
          await p.mouse.up();
        }
        const x=u>0?0:w-1,y=v>0?h-1:0;
        await centered(x,y);
        await p.mouse.move(Math.round(X),Math.round(Y));
        await p.locator('#coords').getByText('X '+x+' Y '+y,{exact:true}).waitFor({timeout:3000});
      }
    }
    await p.goto(pathToFileURL(path.resolve(site,'index.html')).href);await ready();
    await corners(0); // 隨機世界
    await p.setInputFiles('#configFile',path.resolve('docs/peninsula.json'));await ready();
    const a=await fit();
    assert.deepEqual([a.w,a.h],[384,256]);
    // 原本從 100% 放大時，左上角會被強制貼齊視窗，游標落到第 24 格。
    const X=Math.round(a.left+a.x+a.s/2),Y=Math.round(a.top+a.y+a.s/2);
    await p.mouse.move(X,Y);
    for(const [delta,label] of [[-100,'120%'],[100,'100%']]){
      await wheel(delta,label);
      const b=await frame();
      near((X-a.left-a.x)/a.s,(X-b.left-b.x)/b.s);
      near((Y-a.top-a.y)/a.s,(Y-b.top-b.y)/b.s);
      assert.match(await p.innerText('#coords'),/^X 0\s+Y 255$/);
    }
    for(const step of [-1,0,2,4])await corners(step);
    // 左下格已置中，繼續往右拖到上限後，往回 12 像素應立即移動。
    const corner=await frame(),mx=Math.round(corner.left+corner.width/2),my=Math.round(corner.top+corner.height/2);
    await p.mouse.move(mx,my);await p.mouse.down();
    await p.mouse.move(mx+80,my);await p.mouse.move(mx+68,my);
    near((await frame()).x,corner.x-12);
    await p.mouse.move(mx+81,my);await p.mouse.up();
    await p.click('#grid');await p.selectOption('#view','height');await centered(0,0);
    await p.click('#full');await centered(0,0);
    await p.click('#full');await centered(0,0);
    await p.click('#grid');await p.selectOption('#view','terrain');
    await map.press('ArrowRight');await centered(1,0);
    await map.press('ArrowLeft');await centered(0,0);
    await map.press('Escape');await fit('0');
    await p.setViewportSize({width:360,height:800});
    const phone=await fit('#scale');
    const session=await p.context().newCDPSession(p);
    const touch=(type,x,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y}]});
    await touch('touchStart',phone.left+phone.width*.17,phone.top+phone.height*.17);
    await touch('touchMove',phone.left+phone.width*.85,phone.top+phone.height*.85);
    await touch('touchEnd');
    await centered(0,255);
    await p.click('#plus');await centered(0,255);
    await p.setViewportSize({width:1366,height:900});await centered(0,255);
    const b=await frame();
    await p.mouse.click(b.left+b.width*.25,b.top+b.height*.25);
    await p.locator('#pointerTip').waitFor({state:'hidden'});
    assert.deepEqual(JSON.parse(await download('#saveConfig')),sample);
    await p.click('#generatorExport');await p.fill('#saveSlot','52');
    const bytes=await download('#confirmExport');
    await check(bytes,generate.restore(sample).selected.data,'save52/');
    await p.click('#close');
    await p.setInputFiles('#files',{name:'地圖.zip',mimeType:'application/zip',buffer:bytes});await ready();
    await p.click('#preview');await corners(2);await p.click('#terrain');await centered(0,0);
    assert.deepEqual(errors,[]);
    console.log('G59 PASS 四角拖曳、游標縮放、方向鍵、觸控、切換圖層與視窗、重設及完整地圖往返');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
