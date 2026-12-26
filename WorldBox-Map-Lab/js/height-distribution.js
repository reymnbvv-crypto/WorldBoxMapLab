'use strict';
// 以原圖陸格為母數，依生成後的實際高度分組。工作高程會截斷負值和超高值。
MapLab.heightDistribution=(()=>{
  const num=n=>n.toLocaleString('en-US');
  function summarize({land,terrain:{alt:{heights,quality}}},{unit,ceiling},limits){
    const relative=unit==='relative';
    const edges=relative?[0,20,40,60,80]:[0,200,500,1000,2000,4000];
    const cuts=relative?edges.map(p=>ceiling*p/100):edges;
    const counts=new Uint32Array(edges.length+1);
    // 起伏強度為零時沿用忠實高度，低可信陸格不會重新補值。
    const threshold=limits?.low&&limits.strength?40:1;
    let total=0,estimated=0,over=0;
    for(let i=0;i<land.length;i++)if(land[i]){
      total++;
      const value=heights[i];
      if(quality[i]<threshold)estimated++;
      if(value>ceiling)over++;
      let j=0;
      while(j<cuts.length&&value>=cuts[j])j++;
      counts[j]++;
    }
    const bins=[];
    for(let i=counts[0]?0:1;i<counts.length;i++){
      const label=!i?'低於 0':i===edges.length?'≥ '+num(edges[i-1]):num(edges[i-1])+'–'+num(edges[i]);
      const share=total?100*counts[i]/total:0;
      bins.push({label:label+(relative?'%':''),count:counts[i],share});
    }
    return {bins,total,estimated,over};
  }
  function render(root,v,config,limits){
    const {bins,total,estimated,over}=summarize(v,config,limits);
    if(!total){root.textContent='沒有可統計的陸地。';return;}
    const heading=config.unit==='m'?'海拔（m）':'高度／上限';
    const rows=bins.map(({label,count,share})=>{
      const percent=share>0&&share<.1?'&lt;0.1':share>99.9&&share<100?'&gt;99.9':share.toFixed(1);
      return '<tr><th scope="row">'+label+'</th><td>'+num(count)+'</td>'+
        '<td><div class="heightBar" aria-hidden="true">'+(count?'<i style="width:'+share+'%"></i>':'')+'</div>'+
        '<b>'+percent+'%</b></td></tr>';
    }).join('');
    root.innerHTML='<table><caption>原圖陸地 '+num(total)+' 格'+(estimated?' · 含補值 '+num(estimated)+' 格':'')+'</caption>'+
      '<thead><tr><th scope="col">'+heading+'</th><th scope="col">格數</th><th scope="col">占陸地</th></tr></thead>'+
      '<tbody>'+rows+'</tbody></table>'+
      '<p>依生成後的高度統計，分界值歸入較高一組。'+(over?'其中 '+num(over)+' 格高於換算上限。':'')+'</p>';
  }
  return {summarize,render};
})();
