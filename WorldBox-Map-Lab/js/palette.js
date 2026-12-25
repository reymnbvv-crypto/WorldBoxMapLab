'use strict';
MapLab.palette=(()=>{
  // 樣本未遮蔽區的代表色。一般預覽可能還有植被、建築和冰雪。
  const base={
    deep_ocean:['深海','3370cc'],close_ocean:['近海','4084e2'],shallow_waters:['淺水','55aef0'],
    soil_low:['低土','e2934b'],soil_high:['高土','b66f3a'],sand:['沙地','f7e898'],
    hills:['丘陵','5b5e5c'],mountains:['山地','414545'],summit:['山峰','333333'],
    pit_deep_ocean:['深海坑','898989'],pit_close_ocean:['近海坑','a0a0a0'],pit_shallow_waters:['淺水坑','c1c1c1'],
    lava0:['熔岩 0','f62d14'],lava1:['熔岩 1','ff6700'],lava2:['熔岩 2','ffac00'],lava3:['熔岩 3','ffde00']
  };
  const biomes={
    grass:['草原','7eaf46','5f833c'],savanna:['稀樹草原','f0b121','cf931b'],jungle:['叢林','46a052','1f7020'],
    desert:['沙漠','e8c76e','e1ba5a'],lemon:['檸檬','d1e771','8acf55'],permafrost:['永凍土','99bcdb','b4cfe5'],
    swamp:['沼澤','4d483e','453e34'],crystal:['水晶','68eade','5fd6cb'],enchanted:['魔法森林','8cdc6a','76b153'],
    corrupted:['腐化','6f556c','533f51'],infernal:['地獄','9c3626','68372d'],candy:['糖果','ff96b0','fb87a4'],
    mushroom:['蘑菇','677642','556338'],wasteland:['荒地','849371','6c7759'],birch:['樺木林','93cf3a','76ac2b'],
    maple:['楓林','b57f22','a75924'],rocklands:['岩地','8d8d8d','7a7a7a'],garlic:['大蒜','aca979','8c8e65'],
    flower:['花原','54cc3a','39a334'],celestial:['天界','b573da','7f5da2'],clover:['三葉草','49ab87','3e8c7b'],
    singularity:['奇點','623079','502263'],paradox:['悖論','896955','745844']
  };
  const special={ice:['冰','a7d6f4'],snow_block:['積雪','fcfdfd'],snow_sand:['雪沙','aff5f1'],snow_hills:['雪丘','e2edec'],
    field:['農田','a8663a'],frozen_low:['冰凍低土','bad5d3'],frozen_high:['冰凍高土','d3e4e3']};
  function info(tile){
    const [type,surface]=tile.split(':');
    const b=Object.hasOwn(base,type)?base[type]:[type,'aa71bc'];
    let [label,hex]=b;
    if(surface){
      const biome=surface.replace(/_(high|low)$/,'');
      if(Object.hasOwn(biomes,biome)){
        const data=biomes[biome];
        label=data[0]+' · '+b[0]; hex=data[surface.endsWith('_high')?2:1];
      }else if(Object.hasOwn(special,surface)){
        const data=special[surface]; label=data[0]+' · '+b[0]; hex=data[1];
      }else label=tile;
    }
    return {label,color:'#'+hex};
  }
  function render(world){
    const {w,h,map,tiles}=world;
    const colors=map.map((s,i)=>parseInt((world.colors?.[i]||info(s).color).slice(1),16));
    const canvas=typeof document==='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d'),img=ctx.createImageData(w,h);
    for(let y=h-1,k=0;y>=0;y--)for(let i=y*w;i<(y+1)*w;i++){
      const c=colors[tiles[i]];
      img.data[k++]=c>>16;img.data[k++]=c>>8&255;img.data[k++]=c&255;img.data[k++]=255;
    }
    // save1、save46 的白色山地與山峰由獨立凍結索引標記。
    if(world.ice?.size)for(const i of world.ice){
      const tile=map[tiles[i]];
      if(tile!=='mountains'&&tile!=='summit')continue;
      const k=((h-1-Math.floor(i/w))*w+i%w)*4;
      img.data[k]=252;img.data[k+1]=253;img.data[k+2]=253;
    }
    ctx.putImageData(img,0,0);
    return canvas;
  }
  async function png(source,side) {
    let img=source;
    if(side){
      img=document.createElement('canvas');img.width=img.height=side;
      const ctx=img.getContext('2d');ctx.imageSmoothingQuality='high';
      ctx.drawImage(source,0,0,side,side);
    }
    const blob=await new Promise(resolve=>img.toBlob(resolve,'image/png'));
    if(!blob)throw new Error('無法產生 PNG。');
    return new Uint8Array(await blob.arrayBuffer());
  }
  function original(world){
    return createImageBitmap(new Blob([world.files['preview.png']],{type:'image/png'}));
  }
  async function compare(world){
    const bitmap=await original(world),canvas=render(world);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const pixels=()=>new Uint32Array(ctx.getImageData(0,0,world.w,world.h).data.buffer);
    const a=pixels();
    ctx.globalCompositeOperation='copy';ctx.drawImage(bitmap,0,0);bitmap.close();
    const b=pixels();
    let count=0;
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])count++;
    return count;
  }
  return {info,render,png,original,compare};
})();
