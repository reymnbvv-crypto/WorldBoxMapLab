'use strict';
MapLab.world = (() => {
  const {names,check,crc32,inflate,deflate,utf,dec,pack,unpack}=MapLab.archive;
  const markers=[[3,7,'sand'],[25,9,'soil_low'],[8,31,'mountains']];
  const sizes=[[6,6],[6,4],[23,13]];
  const ocean=new Set(['shallow_waters','close_ocean','deep_ocean']);
  const equal=(a,b)=>a.length===b.length && a.every((x,i)=>x===b[i]);
  const sameRows=(a,b)=>a.length===b.length && a.every((row,i)=>equal(row,b[i]));
  function parse(text,label){
    try { return JSON.parse(text); }
    catch { throw new Error(label+' 不是有效的 JSON。'); }
  }
  function measure(w,h,map,tiles){
    const counts=new Uint32Array(map.length);
    for(const t of tiles) counts[t]++;
    let water=0;
    const stats=map.map((name,i)=>{
      if(ocean.has(name.split(':')[0])) water+=counts[i];
      return {name,id:i,count:counts[i]};
    }).filter(t=>t.count).sort((a,b)=>b.count-a.count);
    return {w,h,map,tiles,stats,water};
  }
  function decode(obj){
    const {width,height,saveVersion,tileMap:map,tileArray:rows,tileAmounts:runs}=obj;
    check([16,17].includes(saveVersion),'目前只支援存檔版本 16 與 17。');
    check([width,height].every(n=>Number.isInteger(n)&&n>0&&n<=128) && width*height<=2048,
      '地圖尺寸超過本工具上限（單邊 128 區塊、合計 2,048 區塊），或尺寸無效。');
    const w=width*64,h=height*64;
    check(Array.isArray(map)&&map.length>0&&map.length<=65536&&map.every(s=>typeof s==='string'&&s.length>0&&s.length<=256),'地格字串表無效。');
    check([rows,runs].every(r=>Array.isArray(r)&&r.length===h),'地形列數與地圖高度不同。');
    const tiles=new Uint16Array(w*h);
    let segments=0;
    for(let y=0;y<h;y++){
      const ids=rows[y],lens=runs[y],err='地形列 y = '+y+' 的';
      check(Array.isArray(ids)&&Array.isArray(lens)&&ids.length===lens.length&&ids.length<=w,err+'索引與段數不符。');
      let x=0;
      for(let j=0;j<ids.length;j++){
        const id=ids[j],len=lens[j];
        check(Number.isInteger(id)&&id>=0&&id<map.length,err+'地格索引超出範圍。');
        check(Number.isInteger(len)&&len>0&&x+len<=w,err+'段長不合法。');
        tiles.fill(id,y*w+x,y*w+x+len);
        x+=len;
      }
      check(x===w,err+'格數不符。');
      segments+=ids.length;
    }
    const ice=obj.frozen_tiles??[];
    check(Array.isArray(ice)&&ice.length<=w*h&&ice.every(i=>Number.isInteger(i)&&i>=0&&i<w*h),'凍結地格索引超出範圍。');
    return {...measure(w,h,map,tiles),version:saveVersion,segments,ice:new Set(ice)};
  }
  function encode({w,h,tiles}){
    const tileArray=[],tileAmounts=[];
    for(let y=0;y<h;y++){
      const ids=[],lens=[];
      for(let x=0;x<w;){
        const start=x,t=tiles[y*w+x++];
        while(x<w && tiles[y*w+x]===t)x++;
        ids.push(t); lens.push(x-start);
      }
      tileArray.push(ids); tileAmounts.push(lens);
    }
    return {tileArray,tileAmounts};
  }
  // 只替換指定的頂層欄位，保留其餘 JSON 原文，避免重寫大型整數和小數。
  function replaceFields(text,updates) {
    const tokens=/"(?:[^"\\]|\\.)*"|[{}\[\],:]/g;
    const wanted=new Set(Object.keys(updates));
    let level=0,start=-1,key=null,last=0,out='',token;
    while((token=tokens.exec(text))){
      const t=token[0];
      if(level===1 && (t===',' || t==='}')){
        if(start>=0 && wanted.has(key)){
          out+=text.slice(last,start)+JSON.stringify(updates[key]);
          last=token.index; wanted.delete(key);
        }
        key=null; start=-1;
      }
      if(t==='['||t==='{')level++;
      else if(t===']'||t==='}')level--;
      else if(level===1 && t[0]==='"' && key===null)key=JSON.parse(t);
      else if(level===1 && t===':')start=tokens.lastIndex;
    }
    check(wanted.size===0,'存檔缺少必要欄位 '+[...wanted].join('、'));
    return out+text.slice(last);
  }
  function cleanTemplate(obj,world,db) {
    if(world.version!==17 || world.water!==world.tiles.length || world.stats.length!==1 ||
       world.stats[0].name!=='deep_ocean' || !db || db.length!==3366912 || crc32(db)!==592699911) return false;
    const allow=new Set(['tileMap','tileArray','tileAmounts']);
    return ['actors_data','buildings','cities','kingdoms'].every(k=>Array.isArray(obj[k])) &&
      Object.keys(obj).every(k=>allow.has(k)||!Array.isArray(obj[k])||obj[k].length===0) &&
      ['camera_pos_x','camera_pos_y','camera_zoom'].every(k=>Number.isFinite(obj[k]));
  }
  async function pngSize(bytes,w,h) {
    check(bytes.length>=24 && equal(bytes.subarray(0,8),[137,80,78,71,13,10,26,10]),'預覽檔不是有效 PNG。');
    const head=new DataView(bytes.buffer,bytes.byteOffset,24);
    check(head.getUint32(16)===w && head.getUint32(20)===h,'預覽圖尺寸與存檔不符。');
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    bitmap.close();
  }
  async function load(files) {
    const raw=dec.decode(await inflate(files['map.wbox']));
    const obj=parse(raw,'map.wbox');
    const world=decode(obj);
    const missing=names.filter(n=>!files[n]);
    const meta=files['map.meta'] ? parse(dec.decode(files['map.meta']),'map.meta') : null;
    if(files['map.meta']){
      check(meta && ['width','height','saveVersion'].every(k=>obj[k]===meta[k]),'map.meta 版本或尺寸與主檔不同，請確認選到同一個存檔。');
      if(world.version===17)check(obj.mapStats?.name===meta.mapStats?.name,'主檔與摘要的世界名稱不同。');
    }
    const db=files['map_stats.s3db'];
    if(db)check(db.length>=100 && dec.decode(db.subarray(0,16))==='SQLite format 3\0','統計資料庫檔頭異常。');
    if(files['preview.png'])await pngSize(files['preview.png'],world.w,world.h);
    if(files['preview_small.png'])await pngSize(files['preview_small.png'],32,32);
    const rebuilt=encode(world);
    const canonical=sameRows(rebuilt.tileArray,obj.tileArray)&&sameRows(rebuilt.tileAmounts,obj.tileAmounts);
    const writable=world.version===17 && !missing.length && canonical && !!obj.mapStats && !!meta?.mapStats;
    // 大型文明資料只保留壓縮檔，匯出時才重新解壓。
    if(Array.isArray(obj.buildings)&&MapLab.ecology)world.plantPositions=MapLab.ecology.positions(obj.buildings,world.w,world.h);
    return Object.assign(world,{files,missing,canonical,writable,template:writable&&cleanTemplate(obj,world,db),
      name:String(obj.mapStats?.name||'未命名世界'),meta});
  }
  function testWorld(source,kind,size) {
    check(source.template,'修改測試需要完整的版本 17 全深海空白範本。');
    check(['B','blank'].includes(kind)&&sizes.some(s=>equal(s,size)),'測試設定無效。');
    const w=size[0]*64,h=size[1]*64,tiles=new Uint16Array(w*h),map=['deep_ocean'];
    if(kind==='B') for(const [x,y,id] of markers) tiles[y*w+x]=map.push(id)-1;
    return {...measure(w,h,map,tiles),version:17,ice:new Set(),marked:kind==='B',
      name:'WB-'+(kind==='B'?'B':'Blank')+'-'+size.join('x')};
  }
  function exportInfo(generated,name,slot=null){
    check(typeof name==='string' && name.trim() && name.trim().length<=64 &&
      !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name),'請輸入 1 至 64 字的世界名稱，避免控制字元。');
    name=name.trim();
    const prefix=MapLab.archive.folder(slot);
    const safe=name.replace(/[\\/:*?"<>|]+/g,'_').replace(/[. ]+$/g,'')||'World';
    const filename='WorldBox-'+safe+'-'+generated.w+'x'+generated.h+(prefix?'-save'+slot:'')+'.zip';
    return {name,slot,prefix,filename};
  }
  async function build(source,kind,size,generated,options={}) {
    check(source.writable,'請載入完整、符合格式的版本 17 存檔。');
    const files={...source.files}, raw=dec.decode(await inflate(files['map.wbox']));
    if(kind==='terrain')check(source.template && generated?.generated && generated.version===17 &&
      generated.w%64===0 && generated.h%64===0 && generated.tiles.length===generated.w*generated.h,
      '生成地圖需要完整的版本 17 空白範本與有效尺寸。');
    const info=kind==='terrain'?exportInfo(generated,options.name??generated.name,options.slot):null;
    const target=kind==='A'?source:info?{...generated,name:info.name}:testWorld(source,kind,size);
    if(kind==='terrain')MapLab.ecology.validateTiles(target,MapLab.generate.codes);
    const updates=encode(target);
    if(kind!=='A'){
      const obj=parse(raw,'map.wbox');
      const meta={...source.meta,width:target.w/64,height:target.h/64,
        timestamp:Date.now()/1000,mapStats:{...obj.mapStats,name:target.name,
          description:'',player_name:'',player_mood:'',custom_data:{}}};
      if(kind==='terrain'&&target.plants){
        updates.frozen_tiles=[...target.ice];
        updates.buildings=MapLab.ecology.buildings(target);
        const count=updates.buildings.length;
        if(count){
          meta.mapStats.id_building=updates.buildings.at(-1).id+1;
          meta.vegetation=meta.structures=count;
        }
      }
      Object.assign(updates,{width:meta.width,height:meta.height,mapStats:meta.mapStats,tileMap:target.map,
        camera_pos_x:target.w/2,camera_pos_y:target.h/2});
      files['map.meta']=utf.encode(JSON.stringify(meta));
      const img=MapLab.palette.render(target);
      files['preview.png']=await MapLab.palette.png(img);
      files['preview_small.png']=await MapLab.palette.png(img,32);
    }
    const modified=replaceFields(raw,updates);
    if(kind==='A'){
      // 原樣模式驗證重編的 RLE，封裝時保留已核對的原始數字格式。
      const checkRows=parse(modified,'map.wbox');
      check(sameRows(checkRows.tileArray,updates.tileArray)&&sameRows(checkRows.tileAmounts,updates.tileAmounts),'原樣重編驗證失敗。');
    }
    files['map.wbox']=await deflate(utf.encode(modified));
    const zip=pack(files,info?.slot);
    const reread=await load(await unpack(zip));
    check(reread.writable && reread.w===target.w && reread.h===target.h && reread.name===target.name &&
      equal(target.map,reread.map) && equal(target.tiles,reread.tiles),'匯出後的地格或摘要與目標不同。');
    check(dec.decode(await inflate(reread.files['map.wbox']))===modified,'主檔往返內容不同。');
    for(const name of names.slice(1))check(equal(reread.files[name],files[name]),name+' 往返資料不符。');
    if(kind!=='A'){
      check(equal([...reread.ice],[...target.ice]),'匯出後的凍結索引有誤。');
      if(target.plants)check((reread.meta.vegetation||0)===target.plantCount&&
        (reread.meta.structures||0)===target.plantCount&&MapLab.ecology.compare(target,reread).changed===0,'植被位置或統計不符。');
      check(reread.water===(kind==='terrain'?target.water:target.tiles.length-(kind==='B'?3:0)),'測試地格數量錯誤。');
      const result=await MapLab.palette.compare(reread);
      check(result===0,'測試預覽圖與地格不符。');
    }
    return {zip,world:reread,filename:info?.filename??'WorldBox-'+kind+'-'+target.w+'x'+target.h+'.zip'};
  }
  // 不同世界的 tileMap 可能以不同順序編號。只比較同座標的完整字串與凍結狀態。
  function compare(a,b){
    check(a.w===b.w&&a.h===b.h,'尺寸不同，無法逐格比對。另一份存檔是 '+b.w+' × '+b.h+'。');
    let changed=0,ice=0;
    const examples=[];
    for(let i=0;i<a.tiles.length;i++){
      const left=a.map[a.tiles[i]],right=b.map[b.tiles[i]];
      const frozen=a.ice.has(i)!==b.ice.has(i);
      if(left!==right)changed++;
      if(frozen)ice++;
      if(examples.length<8&&(left!==right||frozen)){
        examples.push('('+i%a.w+', '+Math.floor(i/a.w)+') '+left+' → '+right+(frozen?' [凍結改變]':''));
      }
    }
    return {changed,ice,examples};
  }
  return {load,measure,decode,encode,compare,build,exportInfo,testWorld,markers,sizes,replaceFields};
})();
