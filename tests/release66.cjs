'use strict';
// Package only the static site. --pack creates a new ZIP without replacing an existing release.
// An intercepted HTTPS subpath lets us check relative URLs without publishing or starting a server.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const JSZip=require('jszip'),{chromium}=require('playwright');
const root='WorldBox-Map-Lab',terrainVersion=require('./terrain66.cjs').generate.defaults.version;
const version=fs.readFileSync(root+'/index.html','utf8').match(/<small>v(\d+\.\d+\.\d+)<\/small>/)[1];
const filename=root+'-v'+version+'.zip';
function list(dir){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    const name=dir+'/'+e.name;
    if(e.isDirectory())return list(name);
    assert(e.isFile()&&/\.(js|html|css|svg)$/.test(name),'unexpected file '+name);
    return [name];
  });
}
(async()=>{
  const files=list(root);
  const zip=new JSZip();
  for(const name of files)zip.file(name,fs.readFileSync(name));
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
  const archive=await JSZip.loadAsync(bytes,{checkCRC32:true});
  const keys=Object.keys(archive.files).filter(name=>!archive.files[name].dir);
  assert.deepEqual(keys.sort(),files.sort());
  for(const key of keys)assert(fs.readFileSync(key).equals(await archive.file(key).async('nodebuffer')),key);
  const browser=await chromium.launch({channel:process.env.MAPLAB_BROWSER||undefined,headless:true});
  try{
    const p=await browser.newPage({serviceWorkers:'block'}),errors=[],seen=new Set();
    p.on('pageerror',e=>errors.push(e.message));
    const base='https://example.invalid/project/';
    const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'};
    await p.route('**/*',async route=>{
      const url=route.request().url(),name=root+'/'+url.slice(base.length);
      if(!url.startsWith(base)||!keys.includes(name)){
        errors.push(url);await route.abort();return;
      }
      seen.add(name);
      await route.fulfill({contentType:mime[path.extname(name)],body:await archive.file(name).async('nodebuffer')});
    });
    await p.goto(base+'index.html');
    await p.locator('#view').waitFor();
    await p.locator('#busy').waitFor({state:'hidden'});
    assert.equal(await p.inputValue('#view'),'terrain');
    assert.equal(await p.inputValue('#terrainVersion'),terrainVersion);
    assert.equal(await p.textContent('.brand small'),'v'+version);
    await p.click('#generatorExport');
    await p.fill('#saveSlot','52');
    const dl=p.waitForEvent('download');
    await p.click('#confirmExport');
    const save=await JSZip.loadAsync(fs.readFileSync(await (await dl).path()),{checkCRC32:true});
    assert.deepEqual(Object.keys(save.files).sort(),['map.meta','map.wbox','map_stats.s3db','preview.png','preview_small.png'].map(k=>'save52/'+k));
    assert.match(await p.textContent('#mapHint'),/98,304/);
    assert.deepEqual(errors,[]);
    // The pre-generator example is retained for the historical viewer.
    assert.deepEqual(files.filter(name=>!seen.has(name)&&name!==root+'/js/example.js'),[]);
    const saveZip=process.argv.includes('--pack');
    if(saveZip)fs.writeFileSync(filename,bytes,{flag:'wx'});
    console.log('Static ZIP PASS',saveZip?filename:'in memory',files.length,'files',seen.size,'loaded at startup',bytes.length,'bytes, local subpath routing');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
