'use strict';
// 水深是最後一層。分類只寫回海格，不能因一次重抽影響河湖、氣候、評分或植被。
MapLab.waterMap=(()=>{
  const {ocean,core,world}=MapLab;
  const type=d=>d>2000?0:d>200?1:2;
  const nominal=[3000,1000,100];
  function field(c,v,options){
    const {land,z,terrain:{depth,alt}}=v;
    // 圖例的水深與原始可信度來自取樣。新增的海格沒有可沿用的原圖水深。
    const known=alt?.quality||(depth&&c.terrain?.layers.depth?
      land.map((t,i)=>+(!t&&!v.sourceLand?.[i])):undefined);
    return ocean.build({w:c.width*64,h:c.height*64,land,z,depth,known,
      seed:core.seed({seed:c.seed},'ocean')},options);
  }
  function paint(c,v,options,codes){
    const {w,h}=v.data,{land,terrain:base,seaEdit}=v;
    // 重塑未指定海洋模式的舊圖時，只重新推算變動海岸附近的水深。
    if(!options&&!seaEdit)return v;
    const depth=field(c,v,options||ocean.defaults());
    const types=v.types.slice(),tiles=v.data.tiles.slice(),map=v.data.map.slice();
    const ids=codes.slice(0,3).map(s=>map.indexOf(s));
    const terrain={...base,depth};
    const alt=base.alt?terrain.alt={...base.alt,heights:base.alt.heights.slice()}:null;
    const scale=alt&&c.elevation.config.unit!=='m'?6000:1;
    const counts=[0,0,0];
    for(let i=0;i<land.length;i++)if(!land[i]){
      if(!options&&!seaEdit[i]||v.fixed?.[i]){
        depth[i]=v.fixedDepth?.[i]??base.depth?.[i]??nominal[v.types[i]];
      }
      const t=types[i]=type(depth[i]);
      if(ids[t]===-1)ids[t]=map.push(codes[t])-1;
      tiles[i]=ids[t];counts[t]++;
      if(alt&&depth[i]!==base.depth[i])alt.heights[i]=-depth[i]/scale;
    }
    return {...v,terrain,types,data:{...v.data,...world.measure(w,h,map,tiles)},seaCounts:counts};
  }
  // 只有水深選項變化時可共用已驗證的地形。來源、分區、保護圈或重塑任一
  // 項變動都回到生成入口。永遠從套用水深前的資料計算，混合模式不逐次稀釋。
  function reuse(input,c,cache){
    if(!cache||input.workshop?.version!==2||!input.workshop.sea)return;
    const {workshop:old,...base}=cache.c;
    if(Object.keys(input).length!==Object.keys(base).length+1||
      Object.keys(base).some(k=>input[k]!==base[k]))return;
    const work=input.workshop;
    if(work.linked!==(old?.linked??false)||work.chain!==(old?.chain??false)||
      ['coasts','groups','rolls','reshapes','guards'].some(k=>
        JSON.stringify(work[k])!==JSON.stringify(old?.[k]||[])))return;
    const workshop=MapLab.workshop.validate(c,work);
    const r=cache.beforeOcean||cache;
    const result={...r,c:{...c,workshop},forms:r.forms||[],b:{...r.b,stages:{...r.b.stages,workshop:2}}};
    if(!old&&r.b.w*r.b.h<=262144)result.base=r;
    return result;
  }
  function apply(r,codes){
    const options=r.c.workshop?.sea||r.c.ocean;
    if(!options&&!r.list.some(v=>v.seaEdit))return r;
    const list=r.list.map(v=>paint(r.c,v,options,codes));
    const result={...r,list,pick:list[r.list.indexOf(r.pick)]};
    // 不將渲染後的水深交給高度重校或下一次生成的底圖快取。
    result.beforeOcean=r;
    return result;
  }
  return {apply,reuse,field,type,nominal};
})();
