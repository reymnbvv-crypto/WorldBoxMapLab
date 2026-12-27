'use strict';
// Repository checks that run without a browser, save slots or earlier reports.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createHash}=require('node:crypto'),{PNG}=require('pngjs');
const read=file=>fs.readFileSync(file,'utf8');
const root='WorldBox-Map-Lab';
const index=read(root+'/index.html');
const pkg=require('../package.json'),lock=require('../package-lock.json');
const studio=require('../studio/package.json'),studioLock=require('../studio/package-lock.json');
assert(index.includes('<small>v0.16.0</small>'),'歷史測試用網站版本應固定在 v0.16.0');
assert.equal(pkg.version,studio.version);
assert.equal(studio.version,studioLock.packages[''].version);
assert.equal(studio.version,studioLock.version);
assert.equal(pkg.version,lock.version);
assert.deepEqual(studio.dependencies,studioLock.packages[''].dependencies);
assert.deepEqual(studio.devDependencies,studioLock.packages[''].devDependencies);
assert.equal(pkg.version,lock.packages[''].version);
assert.deepEqual(pkg.devDependencies,lock.packages[''].devDependencies);
for(const folder of [root+'/js','tests']){
  for(const name of fs.readdirSync(folder).filter(name=>/\.c?js$/.test(name))){
    const filename=folder+'/'+name;
    new vm.Script(read(filename),{filename});
  }
}

// Validate exact spelling on Windows as well as case-sensitive hosts.
function target(file,ref){
  const [relative,id]=ref.split('#');
  const dest=relative?path.posix.join(path.posix.dirname(file),relative).replace(/\/$/,''):file;
  assert(!dest.startsWith('..')&&!dest.startsWith('/'),ref);
  let dir='.';
  for(const part of dest.split('/')){
    assert(fs.readdirSync(dir).includes(part),file+' → '+ref);
    dir=path.join(dir,part);
  }
  if(id){
    const md=read(dest);
    assert(md.includes('id="'+id+'"')||md.includes('name="'+id+'"'),file+' → '+ref);
  }
}
for(const m of index.matchAll(/(?:src|href)="([^"]+)"/g))target(root+'/index.html',m[1]);
const ids=new Set();
for(const [,id] of index.matchAll(/\sid="([^"]+)"/g)){
  assert(!ids.has(id),'duplicate element id '+id);
  ids.add(id);
}
let links=0;
for(const file of ['README.md','AGENTS.md','PLAN.md','TECHNICAL.md']){
  for(const m of read(file).matchAll(/\[[^\]]+\]\(([^)]+)\)/g)){
    if(/^https?:\/\//.test(m[1]))continue;
    target(file,m[1]);links++;
  }
}
const refs=require('../fixtures/replays.json'),geo=require('../fixtures/geography.json');
let total=0;
for(const [version,cases] of Object.entries(refs)){
  for(const {snapshot,rgba} of Object.values(cases)){
    assert.equal(snapshot.settings.version,version);
    assert.match(rgba,/^[a-f0-9]{64}$/);
    total++;
  }
}
assert.equal(total,70);
assert.deepEqual([geo.seeds.length,geo.crossings.length,geo.seas.length],[20,160,180]);
for(const [file,label,preview] of [['coast','遠島134大圖','coast'],['east-asia','C','terrain']]){
  const reference=refs['0.6.11'][label];
  assert.deepEqual(JSON.parse(read('docs/'+file+'.json')),reference.snapshot);
  const img=PNG.sync.read(fs.readFileSync('docs/'+preview+'.png'));
  assert.equal(createHash('sha256').update(img.data).digest('hex'),reference.rgba);
}
console.log('PASS scripts, static paths,',links,'local links,',total,'snapshots and both examples');
