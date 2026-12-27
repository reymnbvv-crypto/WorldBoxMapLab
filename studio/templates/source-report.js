export function sourceReport(result,v,$,count,pct) {
  const line=(name,value)=>'<div class="row line"><span>'+name+'</span><b>'+value+'</b></div>';
  const {layers}=result.c.terrain,{t,data}=v;
  const height=v.remodelStats?'進階重塑':result.c.heightPlan?.limits?'高度約束生成':result.c.elevation?'忠實高度還原':result.c.contour?'依輪廓生成':layers.z?'指定高度':layers.minZ?'距岸坡度與高度區間':'距岸坡度';
  const ocean=result.c.workshop?.sea||result.c.ocean;
  const depth=ocean?({auto:'自動判斷',natural:'自然生成',mixed:'混合生成',legacy:'傳統距岸',faithful:'忠實還原'})[ocean.mode]:
    v.seaEdit?'局部自然生成':result.c.elevation?.config.depth==='coast'?'依距岸推估':
    result.c.elevation?'圖例／標尺或距岸':layers.depth?'指定水深':'距岸距離';
  $('terrainSummary').innerHTML=line('地圖尺寸',data.w+' × '+data.h+' 格')+
    line('來源陸地',count(t.landTotal)+' 格')+line('成圖陸地率',pct(v.ratio))+
    line('高度來源',height)+line('水深來源',depth)+
    line('最大可達陸地',pct(t.reach))+line('通外海水域',pct(t.open))+
    line('植被',count(data.plantCount)+' 株')+line('凍結',count(data.ice.size)+' 格');
}
