'use strict';
const {createHash}=require('node:crypto'),assert=require('node:assert/strict'),{inflateSync}=require('node:zlib');
const {PNG}=require('pngjs'),JSZip=require('jszip');
const names=['map.wbox','map.meta','map_stats.s3db','preview.png','preview_small.png'];
async function check(bytes,target,prefix=''){
  const {palette,ecology}=MapLab;
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true}),files={};
  assert.deepEqual(Object.keys(zip.files).sort(),names.map(name=>prefix+name).sort());
  for(const key of names)files[key]=await zip.file(prefix+key).async('nodebuffer');
  assert.equal(createHash('sha256').update(files['map_stats.s3db']).digest('hex'),
    '16bcb15609f70b60ad54e6aafd278ac5f593045b47dc50c13b497bc45e707413');
  const o=JSON.parse(inflateSync(files['map.wbox'])),meta=JSON.parse(files['map.meta']);
  const {w,h}=target,pic=PNG.sync.read(files['preview.png']),thumb=PNG.sync.read(files['preview_small.png']);
  assert.deepEqual([o.saveVersion,meta.saveVersion,o.width*64,o.height*64,meta.width*64,meta.height*64],[17,17,w,h,w,h]);
  assert.deepEqual([pic.width,pic.height,thumb.width,thumb.height],[w,h,32,32]);
  assert.deepEqual(o.mapStats,meta.mapStats);assert.equal(o.mapStats.name,target.name);
  assert.deepEqual([o.mapStats.description,o.mapStats.player_name,o.mapStats.player_mood,o.mapStats.custom_data],['','','',{}]);
  assert.equal(o.worldLaws.list.length,60);
  assert.deepEqual([o.camera_pos_x,o.camera_pos_y],[w/2,h/2]);
  assert.deepEqual(o.frozen_tiles,[...target.ice]);
  assert.deepEqual(o.tileMap,target.map);
  assert.equal(o.tileArray.length,h);assert.equal(o.tileAmounts.length,h);
  const colors=o.tileMap.map(k=>Number.parseInt(palette.info(k).color.slice(1)+'ff',16));
  for(let y=0;y<h;y++){
    let x=0;
    const row=o.tileArray[y],lens=o.tileAmounts[y];
    assert.equal(row.length,lens.length);
    for(let j=0;j<row.length;j++){
      assert(lens[j]>0);
      for(let k=0;k<lens[j];k++,x++){
        const i=y*w+x;
        assert.equal(row[j],target.tiles[i]);
        assert.equal(pic.data.readUInt32BE(4*((h-1-y)*w+x)),target.ice.has(i)?0xfcfdfdff:colors[row[j]]);
      }
    }
    assert.equal(x,w);
  }
  const n=target.plantCount||0;
  assert.equal(o.buildings.length,n);assert.equal(meta.structures||0,n);assert.equal(meta.vegetation||0,n);
  for(const k of ['actors_data','cities','kingdoms','items','armies','clans'])assert.deepEqual(o[k],[]);
  assert.equal(o.mapStats.id_building,n?n+2:undefined);
  const seen=new Set();
  for(const [j,p] of o.buildings.entries()){
    const i=p.mainY*w+p.mainX;assert(!seen.has(i));seen.add(i);
    assert(target.plants[i]&&!target.ice.has(i)&&p.mainX<w&&p.mainX>=0&&p.mainY<h&&p.mainY>=0);
    assert.equal(p.asset_id,ecology.assets.get(target.map[target.tiles[i]]));
    assert.deepEqual([p.id,p.health,p.frameID,p.cityID],[j+2,10,0,undefined]);
  }
  console.log('ZIP PASS',target.name,w*h,'tiles',n,'plants',target.ice.size,'frozen');
  return files;
}
module.exports=check;
