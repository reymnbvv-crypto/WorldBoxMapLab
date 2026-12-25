'use strict';
// Terrain v1. Tile (0,0) is the southwest corner. A layer is always a complete
// w × h grid, indexed by y*w+x. Missing layers stay absent in the snapshot.
MapLab.terrain=(()=>{
  const {core}=MapLab;
  const version=1;
  // Full 299-block map, all layers: 13 bytes/cell before Base64.
  const fileLimit=24*1024*1024;
  // Heights are in the generator's fixed-point units (10000 = 1.0).
  // Depth is positive metres below sea level. Zero is valid on either side.
  const fields={
    land:[Uint8Array,1],z:[Uint16Array,16640],depth:[Uint16Array,65535],
    minZ:[Uint16Array,16640],maxZ:[Uint16Array,16640],
    locked:[Uint8Array,1],confidence:[Uint8Array,100],
    river:[Uint8Array,1],biome:[Uint8Array,23]
  };
  function size(w,h){
    if(!Number.isInteger(w)||!Number.isInteger(h))throw Error('地形尺寸須以整數格表示。');
    core.checkSize(w/64,h/64);
    return w*h;
  }
  function checkKeys(obj,allowed){
    if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!allowed.includes(k)))
      throw Error('地形資料含未知欄位或格式錯誤。');
  }
  function validate(grid){
    const {w,h,land,z,minZ,maxZ}=grid,n=size(w,h);
    if(!Object.hasOwn(grid,'land'))throw Error('地形缺少海陸遮罩。');
    if(!!minZ!==!!maxZ)throw Error('高度區間須同時指定上下限。');
    for(const [name,[Type,max]] of Object.entries(fields)){
      if(!Object.hasOwn(grid,name))continue;
      const a=grid[name];
      if(!(a instanceof Type)||a.length!==n)throw Error('地形圖層 '+name+' 的型別或格數錯誤。');
      const onLand=['z','minZ','maxZ','river','biome'].includes(name);
      for(let i=0;i<n;i++){
        if(a[i]>max||(a[i]&&((onLand&&!land[i])||(name==='depth'&&land[i]))))
          throw Error('地形圖層 '+name+' 的值超出範圍或與海陸不符（第 '+i+' 格）。');
      }
    }
    if(minZ)for(let i=0;i<n;i++){
      if(minZ[i]>maxZ[i]||z&&(z[i]<minZ[i]||z[i]>maxZ[i]))
        throw Error('地形高度區間矛盾（第 '+i+' 格）。');
    }
  }
  // Fixed-size, little-endian payloads. Never serialize the backing buffer
  // outside the supplied view, or depend on the machine's byte order.
  function encode(a){
    let bytes=a;
    if(a instanceof Uint16Array){
      bytes=new Uint8Array(a.length*2);
      for(let i=0;i<a.length;i++){bytes[2*i]=a[i]&255;bytes[2*i+1]=a[i]>>>8;}
    }
    const parts=[];
    for(let i=0;i<bytes.length;i+=16384)parts.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
    return btoa(parts.join(''));
  }
  function decode(name,text,n){
    const [Type]=fields[name],length=n*Type.BYTES_PER_ELEMENT;
    const invalid=()=>Error('地形圖層 '+name+' 的編碼或長度錯誤。');
    if(typeof text!=='string'||text.length!==4*Math.ceil(length/3))throw invalid();
    let raw;
    try{raw=atob(text);}catch{throw invalid();}
    if(raw.length!==length||btoa(raw)!==text)throw invalid();
    const a=new Type(n);
    if(Type===Uint8Array)for(let i=0;i<n;i++)a[i]=raw.charCodeAt(i);
    else for(let i=0;i<n;i++)a[i]=raw.charCodeAt(2*i)|(raw.charCodeAt(2*i+1)<<8);
    return a;
  }
  const keys=Object.keys(fields);
  function pack(grid){
    checkKeys(grid,['w','h',...keys]);
    validate(grid);
    const layers={};
    for(const k of keys)if(Object.hasOwn(grid,k))layers[k]=encode(grid[k]);
    return {version,w:grid.w,h:grid.h,layers};
  }
  function unpack(source){
    checkKeys(source,['version','w','h','layers']);
    if(source.version!==version)throw Error('不支援此地形資料版本。');
    const {w,h,layers}=source,n=size(w,h),grid={w,h};
    checkKeys(layers,keys);
    if(!Object.hasOwn(layers,'land'))throw Error('地形缺少海陸遮罩。');
    for(const k of keys)if(Object.hasOwn(layers,k))grid[k]=decode(k,layers[k],n);
    validate(grid);
    return grid;
  }
  // Synthetic input without relief gets a gentle coast-to-interior slope.
  // Preserve supplied elevations exactly, including zero-height land.
  function resolve(source){
    const grid=unpack(source);
    const {w,h,land,minZ,maxZ}=grid,inland=core.coastDistance(land,w,h);
    if(grid.z)return {surface:grid,inland};
    const z=new Uint16Array(w*h),s=Math.min(w,h);
    for(let i=0;i<z.length;i++)if(land[i]){
      const base=Math.round(300+2700*Math.min(1,inland[i]/(.25*s)));
      z[i]=minZ?core.clamp(base,minZ[i],maxZ[i]):base;
    }
    return {surface:{...grid,z},inland};
  }
  return {version,fileLimit,pack,unpack,resolve};
})();
