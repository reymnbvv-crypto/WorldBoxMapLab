'use strict';
MapLab.divisionUI=({setView,locate,clearFocus,notify,job,onResize,onSelect})=>{
  const $=id=>document.getElementById(id);
  const {name,color,render,draw}=MapLab.divisionView;
  const mass=$('massSelect'),amount=$('divisionCount'),buttons=document.querySelectorAll('[data-division-view]');
  const fmt=n=>n.toLocaleString('en-US');
  const layer=()=>$('view').value;
  const analysing=mode=>mode==='divisions'||mode==='spine';
  const set=(id,value)=>{$(id).textContent=value;};
  const pct=(n,d)=>n*100<d*.1?'不到 0.1%':n!==d&&n/d>.999?'超過 99.9%':(100*n/d).toFixed(1)+'%';
  let plan,selected=0,active=0,sculpt=false;
  function caption(m){
    return name(m.rank)+' · '+m.kind+' · '+fmt(m.size)+' 格'+(m.custom?' · 指定 '+m.count+' 區':'');
  }
  function load(next,focus,generated=false){
    if(!next&&!plan)return;
    plan=next;sculpt=generated;
    selected=plan?.sizes[focus]?focus:plan?.order[0]||0;active=0;
    $('map').removeAttribute('aria-describedby');
    $('divisionViews').disabled=$('divisionViews').hidden=$('divisionDock').hidden=!plan;
    $('sourceReport').open=false;
    mass.replaceChildren();amount.replaceChildren();
    $('zoneList').replaceChildren();$('spineReading').replaceChildren();
    if(!plan)return;
    set('massTotal',fmt(plan.order.length));set('majorTotal',fmt(plan.counts[1]));
    $('divisionControls').hidden=!selected;
    // 巨量微型離島保留在地圖上供點選，避免將數十萬格塞進原生選單。
    for(const k of plan.order.subarray(0,200))mass.add(new Option(caption(plan.get(k)),k));
    $('scrollArea').scrollTop=0;
    update();
  }
  function update(){
    set('zoneTotal',fmt(plan.totalZones));
    if(!selected)return;
    const m=plan.get(selected);
    if(mass.length>200)mass.remove(200);
    if(m.rank>200)mass.add(new Option(caption(m),selected));
    else mass.options[m.rank-1].text=caption(m);
    mass.value=String(selected);
    set('massNote','占陸地 '+pct(m.size,plan.total)+(m.clipped?' · 接觸圖框':'')+
      (plan.order.length>200?'。清單列出前 200 塊，其餘請點地圖。':''));
    amount.replaceChildren(new Option('自動 · '+m.auto+' 區','auto'));
    const max=Math.min(m.max,plan.sourceSize?.(selected)??m.max);
    for(let n=1;n<=max;n++)amount.add(new Option('指定 '+n+' 區',n));
    amount.value=m.custom?String(m.count):'auto';
    amount.disabled=max<=1;
    $('divisionLess').disabled=m.count===1;
    $('divisionMore').disabled=m.count>=max;
    $('divisionAuto').disabled=!m.custom;
    set('divisionStatus',!max?'新增島嶼使用自動分區，可到「地圖調整」重算。':max===1?'這塊陸地只有一格，保留為一區。':
      (m.custom?'自動建議 '+m.auto+' 區。':'')+(sculpt?'調整區數會重新生成這塊陸地，其他陸塊保持不變。':'分區隨設定儲存，遊戲地格不變。'));
    const rows=$('zoneList');
    rows.replaceChildren();
    m.regions.forEach((r,index)=>{
      const z=index+1,b=document.createElement('button');
      const tag=name(m.rank)+z;
      b.title='定位 '+tag+' 中心 · '+fmt(r.size)+' 格';
      b.setAttribute('aria-pressed',active===z);
      b.style.setProperty('--region','rgb('+color(m.rank,z).join(',')+')');
      b.innerHTML='<i></i><b>'+tag+'</b><span>'+fmt(r.size)+' 格</span>';
      b.onclick=()=>{active=z;update();setView('divisions');locate(r.center);};
      rows.append(b);
    });
    const list=$('spineReading');
    list.replaceChildren();
    function feature(key,text,indices,stat){
      const b=document.createElement('button');
      b.className=key;
      b.disabled=!indices.length;
      b.innerHTML='<i></i>'+text+'<b>'+(stat??fmt(indices.length))+'</b>';
      b.title=indices.length?'點選定位，重複點選可依序查看':'此陸塊未偵測到'+text;
      let at=0;
      b.onclick=()=>{
        if(layer()!=='spine')setView('spine');
        locate(indices[at]);
        if(indices.length>1)notify(text+' '+(at+1)+' / '+indices.length+'，再點可查看下一處');
        at=(at+1)%indices.length;
      };
      list.append(b);
    }
    const a=m.axis;
    feature('axis','主軸',a?[a.from,a.to]:[],a?fmt(a.length)+' 格':'—');
    feature('heart','腹地',m.cores.filter(c=>c.area).map(c=>c.center));
    feature('neck','地峽候選',m.necks.map(c=>c.center));
    feature('cape','半島候選',a?.tips||[]);
  }

  function sync(mode){
    if(!plan)return;
    const spine=mode==='spine',regional=analysing(mode);
    if(regional){
      clearFocus();
      $('map').setAttribute('aria-describedby','divisionGuide divisionKey');
    }else $('map').removeAttribute('aria-describedby');
    for(const b of buttons)b.setAttribute('aria-pressed',b.dataset.divisionView===mode);
    $('divisionJump').firstChild.nodeValue=mode==='divisions'?'查看骨架 ':'查看分區 ';
    $('zoneList').hidden=spine;
    $('spineReading').hidden=!spine;
    set('divisionGuide',!selected?'全圖為水域，沒有可分區的陸地。':
      spine&&!plan.axes.has(selected)?'陸塊未滿 32 格，保留分區並略過骨架分析。':
      spine?'點陸塊查看骨架。按下方項目依序定位。':
      regional?'點地圖選陸塊，按清單裡的分區編號定位中心。':
      '按「查看分區」選取陸塊，或直接調整下方的分區數量。');
    const legend=$('divisionKey');
    if(!selected)legend.textContent='全圖為水域';
    else if(spine)legend.innerHTML='<b class="axis">━ 主軸</b>　<b class="cape">━ 分支</b>　<b class="heart">● 腹地</b>　<b class="neck">◆ 地峽</b>　<b class="cape">▲ 半島</b>';
    else if(regional)legend.textContent='陸塊 '+name(plan.rank[selected])+' · '+plan.get(selected).count+' 區　點選陸地切換';
    else legend.textContent='切換圖層，檢查分區與地形';
  }
  function choose(k,zone=0){
    selected=k;active=zone;
    update();
    const mode=sculpt&&onSelect();
    setView(mode||(analysing(layer())?layer():'divisions'));
  }
  function featureAt(i){
    const m=plan.describe(plan.labels[i]),a=m.axis;
    if(m.necks.some(c=>c.center===i))return '地峽候選';
    if(m.cores.some(c=>c.area&&c.center===i))return '腹地中心';
    if(plan.lines[i]===3)return '半島候選';
    if(a&&(i===a.from||i===a.to))return '主軸端點';
    return '';
  }
  function resize(count){
    if(!selected)return;
    const k=selected,source=plan;
    if(sculpt){
      const m=plan.get(k);
      amount.value=m.custom?String(m.count):'auto';
      return onResize(m,count);
    }
    const apply=()=>{
      if(source!==plan||k!==selected)return;
      plan.setSource?.(k,count);
      plan.set(k,count);
      active=0;update();setView('divisions');
    };
    if(plan.sizes[k]>180000)job('正在重新劃分選取的陸塊…',apply);
    else apply();
  }
  for(const b of buttons)b.onclick=()=>setView(b.dataset.divisionView);
  $('divisionJump').onclick=()=>setView(layer()==='divisions'?'spine':'divisions');
  mass.onchange=()=>{
    choose(+mass.value);
    clearFocus(plan.get(selected).regions[0].center);
  };
  amount.onchange=()=>resize(amount.value==='auto'?null:+amount.value);
  $('divisionAuto').onclick=()=>resize(null);
  $('divisionLess').onclick=()=>resize(plan.get(selected).count-1);
  $('divisionMore').onclick=()=>resize(plan.get(selected).count+1);
  $('massLocate').onclick=()=>{
    if(!analysing(layer()))setView('divisions');
    locate(plan.get(selected).regions[0].center);
  };
  return {
    load,sync,analysing,get selected(){return selected;},
    marker(i){
      if(!plan||!selected||plan.labels[i]!==selected)return 0;
      if(layer()==='spine'&&featureAt(i))return 21;
      if(layer()==='divisions'&&plan.get(selected).regions[plan.zones[i]-1].center===i)
        return 30+9*name(plan.rank[selected]).length+(plan.zones[i]>=10?8:0);
      return 0;
    },
    canvas:mode=>render(plan,mode,selected,active),
    overlay(ctx,x,y,s){
      if(selected&&analysing(layer()))draw(ctx,x,y,s,plan,layer(),selected,active);
    },
    detail(i){
      const k=plan.labels[i];
      if(!k)return '水域';
      const id=name(plan.rank[k])+plan.zones[i];
      if(layer()==='spine'){
        const feature=featureAt(i)||['','分支','主軸'][plan.lines[i]]||(plan.coreMask[i]?'腹地':'陸地');
        return id+' · '+feature+' · 半徑約 '+plan.room[i].toFixed(1)+' 格';
      }
      return id+' · 陸塊 '+name(plan.rank[k])+' 第 '+plan.zones[i]+' 區';
    },
    place(pt){
      if(!pt||!plan||!analysing(layer()))return false;
      const i=pt.y*plan.w+pt.x,k=plan.labels[i];
      if(!k)return false;
      choose(k,plan.zones[i]);
      return true;
    }
  };
};
