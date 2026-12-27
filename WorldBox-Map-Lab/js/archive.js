'use strict';
window.MapLab = {};
// 單一存檔的 ZIP。只收固定五個檔名，永不從封裝路徑寫檔。
MapLab.archive = (() => {
  const names = ['map.wbox','map.meta','map_stats.s3db','preview.png','preview_small.png'];
  const MiB = 1024 * 1024, limit = 96 * MiB;
  const bounds = [32, 2, 48, 32, 1].map(n => n * MiB);
  const utf = new TextEncoder(), dec = new TextDecoder('utf-8', {fatal:true});
  function check(ok, msg) { if (!ok) throw new Error(msg); }
  const view = u => new DataView(u.buffer, u.byteOffset, u.length);
  const crcTable = Uint32Array.from({length:256}, (_,i) => {
    for (let b=0;b<8;b++) i = (i>>>1) ^ (i&1 ? 0xedb88320 : 0);
    return i;
  });
  function crc32(bytes) {
    let crc = -1;
    for (let i=0;i<bytes.length;i++) crc = crcTable[(crc^bytes[i])&255] ^ (crc>>>8);
    return (~crc)>>>0;
  }
  async function transform(bytes, format, compress, cap) {
    check(window.CompressionStream && window.DecompressionStream, '瀏覽器缺少壓縮功能，請用新版 Chrome 或 Edge 開啟。');
    const Type = compress ? CompressionStream : DecompressionStream;
    const reader = new Blob([bytes]).stream().pipeThrough(new Type(format)).getReader();
    const chunks = [];
    let n=0;
    try {
      for (;;) {
        const {done,value} = await reader.read();
        if(done) break;
        n+=value.length;
        if(n>cap) { await reader.cancel(); throw new RangeError(); }
        chunks.push(value);
      }
    } catch(e) {
      throw new Error(e instanceof RangeError ? '解壓結果超過本版容量限制。' : '壓縮資料不完整或格式有誤，請重新選取原檔。');
    }
    const out = new Uint8Array(n);
    let p=0;
    for(const part of chunks) { out.set(part,p); p+=part.length; }
    return out;
  }
  const inflate = bytes => transform(bytes,'deflate',false,64*MiB);
  const deflate = bytes => transform(bytes,'deflate',true,bounds[0]);

  // ZIP32 store 模式。map.wbox 本身已使用 zlib，PNG 也已壓縮。
  function folder(slot) {
    if(slot===null)return '';
    check(typeof slot==='string' && /^(0|[1-9][0-9]*)$/.test(slot) && Number.isSafeInteger(Number(slot)),
      '請輸入存檔槽號碼，使用半形整數，開頭不補零。');
    return 'save'+slot+'/';
  }
  function pack(files,slot=null) {
    const prefix=folder(slot);
    return bundle(names.map(name=>[prefix+name,files[name]]));
  }
  // 批量下載只包裝通過逐張驗證的結果，遊戲的五檔與固定次序仍由 pack 控制。
  function bundle(entries) {
    check(entries.length>0&&entries.length<65535,'ZIP 檔案數目無效。');
    const parts=[],index=[];
    let offset=0,dirLength=0;
    const now=new Date();
    for (const [name,data] of entries) {
      const key=utf.encode(name);
      const local=new Uint8Array(30+key.length), h=view(local);
      h.setUint32(0,0x04034b50,true);
      h.setUint16(4,20,true);
      h.setUint16(10,(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1),true);
      h.setUint16(12,((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),true);
      h.setUint32(14,crc32(data),true);
      h.setUint32(18,data.length,true); h.setUint32(22,data.length,true);
      h.setUint16(26,key.length,true); local.set(key,30);
      const cd=new Uint8Array(46+key.length), c=view(cd);
      c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true);
      cd.set(local.subarray(4,30),6); c.setUint32(42,offset,true); cd.set(key,46);
      parts.push(local,data); index.push(cd);
      offset+=local.length+data.length; dirLength+=cd.length;
    }
    const end=new Uint8Array(22), v=view(end);
    v.setUint32(0,0x06054b50,true); v.setUint16(8,entries.length,true); v.setUint16(10,entries.length,true);
    v.setUint32(12,dirLength,true); v.setUint32(16,offset,true);
    check(offset+dirLength+22<=limit,'ZIP 超過 96 MiB 限制。');
    return new Blob([...parts,...index,end],{type:'application/zip'});
  }
  async function unpack(blob) {
    check(blob.size<=limit && blob.size>=22,'ZIP 大小不符，支援上限為 96 MiB。');
    const a=new Uint8Array(await blob.arrayBuffer()),v=view(a);
    const u32=i=>v.getUint32(i,true), u16=i=>v.getUint16(i,true);
    const bad='無法讀取 ZIP。請選取單一世界的五個檔案或本工具匯出的 ZIP。';
    let end=a.length-22;
    while(end>=Math.max(0,a.length-65557) && (u32(end)!==0x06054b50 || end+22+u16(end+20)!==a.length)) end--;
    check(end>=0 && u32(end)===0x06054b50 && u32(end+4)===0,bad);
    const count=u16(end+10), out=Object.create(null);
    let i=u32(end+16), total=0, folder;
    check(count<=100 && i+u32(end+12)===end,bad);
    for(let k=0;k<count;k++){
      check(i+46<=end && u32(i)===0x02014b50,bad);
      const length=u16(i+28), path=dec.decode(a.subarray(i+46,i+46+length));
      const method=u16(i+10),crc=u32(i+16),size=u32(i+20),raw=u32(i+24),local=u32(i+42);
      check(!(u16(i+8)&1),'不支援加密的 ZIP。');
      i+=46+length+u16(i+30)+u16(i+32);
      const name=path.split('/').pop(),at=names.indexOf(name);
      if(at<0) continue;
      const prefix=path.slice(0,-name.length);
      check(!out[name] && (folder===undefined||folder===prefix),'請一次選擇一個存檔。');
      folder=prefix;
      check((method===0||method===8) && raw<=bounds[at] && (total+=raw)<=limit,bad);
      check(local+30<=end && u32(local)===0x04034b50 && u16(local+8)===method,bad);
      const start=local+30+u16(local+26)+u16(local+28);
      check(start+size<=u32(end+16) && dec.decode(a.subarray(local+30,local+30+u16(local+26)))===path,bad);
      const compressed=a.subarray(start,start+size);
      const data=method===0?compressed:await transform(compressed,'deflate-raw',false,raw);
      check(data.length===raw && crc32(data)===crc, name+' 校驗失敗。');
      out[name]=data;
    }
    check(i===end && out['map.wbox'],bad);
    return out;
  }
  async function read(list) {
    const files=Array.from(list);
    if(files.length===1 && /\.zip$/i.test(files[0].name)) return unpack(files[0]);
    const out=Object.create(null);
    let folder, n=0;
    for(const f of files){
      const at=names.indexOf(f.name);
      if(at<0) continue;
      const prefix=(f.webkitRelativePath||f.name).slice(0,-f.name.length);
      check(!out[f.name] && (folder===undefined||prefix===folder),'偵測到多個世界，請只選一個存檔資料夾。');
      folder=prefix;
      check(f.size<=bounds[at] && (n+=f.size)<=limit, f.name+' 超過本版容量限制。');
      out[f.name]=new Uint8Array(await f.arrayBuffer());
    }
    check(out['map.wbox'],'找不到 map.wbox，請選取單一存檔內的檔案。');
    return out;
  }
  return {names,check,crc32,read,unpack,pack,bundle,folder,inflate,deflate,utf,dec};
})();
