'use strict';
// 提示詞和圖例共用本機範本管理，格式、儲存鍵及內容驗證分開。
MapLab.presetLibrary=({kind,root,read,validate,apply,changed})=>{
  const legends=kind==='legends',prefix=legends?'legendPreset':'preset',subject=legends?'圖例':'提示詞';
  const format='WorldBoxMapLab.'+kind,version=legends?2:1,key=format+'.v'+version,maxBytes=2*1024*1024;
  root.innerHTML=`
    <summary>我的${legends?'圖例':''}範本</summary>
    <div class="libraryGrid">
      <div class="libraryRow">
        <label>新範本名稱<input id="${prefix}Name" type="text" autocomplete="off" placeholder="例如西嶺與東海"></label>
        <button type="button" id="${prefix}Save">儲存為新範本</button>
      </div>
      <div class="libraryRow">
        <label>已存範本<select id="${prefix}List"></select></label>
        <button type="button" id="${prefix}Load">載入</button>
      </div>
      <div class="libraryActions">
        <button type="button" id="${prefix}Update">以目前內容更新</button>
        <button type="button" id="${prefix}Copy">複製</button>
        <button type="button" id="${prefix}Rename">重新命名</button>
        <button type="button" id="${prefix}Delete">刪除</button>
      </div>
      <div class="libraryActions">
        <button type="button" id="${prefix}Export">匯出全部</button>
        <button type="button" id="${prefix}Import">匯入 JSON</button>
        <input id="${prefix}File" type="file" accept=".json,application/json" hidden>
      </div>
      <div id="${prefix}Status" role="status" aria-live="polite"></div>
      <p class="muted">${legends?'包含色票、漸層、標尺、水深來源和色差設定。不含圖檔與裁切範圍。':'儲存時會包含手動編輯的文字。'}範本留在目前瀏覽器，換裝置或切換線上與離線版前請先匯出備份。</p>
    </div>`;
  const get=id=>root.querySelector('#'+prefix+id);
  const input=get('Name'),list=get('List'),file=get('File'),status=get('Status');
  let items=[],snapshot=null,warning='';
  function report(text='',error=false){
    status.textContent=text+warning;
    status.dataset.error=String(error||!!warning);
  }
  function render(index=0){
    list.replaceChildren(...items.map(({name})=>new Option(name,name)));
    if(!items.length)list.add(new Option('尚無範本',''));
    list.selectedIndex=Math.min(index,list.length-1);
    list.disabled=!items.length;
    for(const id of ['Load','Update','Copy','Rename','Delete','Export'])get(id).disabled=!items.length;
  }
  function nameOf(value){
    const name=typeof value==='string'?value.trim().normalize():'';
    if(!name||[...name].length>48||/[\x00-\x1F\x7F]/.test(name))
      throw Error('範本名稱請輸入 1 至 48 個字，不可換行。');
    return name;
  }
  function available(value){
    const name=nameOf(value);
    if(items.some(item=>item.name===name))throw Error('已有同名範本，請更換名稱或更新已存範本。');
    return name;
  }
  function unique(name,existing,copy=false){
    for(let i=1;;i++){
      const suffix=copy?(i===1?'（副本）':'（副本 '+i+'）'):(i===1?'':'（'+i+'）');
      const candidate=[...name].slice(0,48-suffix.length).join('')+suffix;
      if(!existing.has(candidate))return candidate;
    }
  }
  function object(x,keys){
    return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
  }
  function parse(text){
    let data;
    try{data=JSON.parse(text);}catch{throw Error('無法解析 JSON，請選擇完整的範本檔。');}
    if(!object(data,['format','version','items'])||data.format!==format||![1,version].includes(data.version)||
       !Array.isArray(data.items)||data.items.length>100)throw Error('不支援這個範本檔的格式、版本或數量。');
    const names=new Set();
    return data.items.map((item,i)=>{
      if(!object(item,['name','payload'])||(!legends&&!object(item.payload,['fields','draft'])))throw Error('第 '+(i+1)+' 筆範本格式錯誤。');
      const name=nameOf(item.name);
      if(names.has(name))throw Error('範本檔內有重複的名稱。');
      names.add(name);
      if(legends&&data.version===1&&item.payload?.ramps)throw Error('舊版圖例範本不支援漸層設定。');
      validate(item.payload);
      return {name,payload:item.payload};
    });
  }
  const serialize=items=>JSON.stringify({format,version,items});
  const temporary='變更僅暫存在本頁，請在重新整理前匯出。';
  function save(next,index,message){
    if(next.length>100)throw Error('最多保留 100 個範本，請先整理已存範本。');
    const text=serialize(next);
    if(new Blob([text]).size>maxBytes)throw Error('範本合計超過 2 MiB，請先縮減內容。');
    // 不覆蓋損壞的資料，也不以本頁舊清單覆蓋其他分頁的更新。
    if(!warning)try{
      if(localStorage.getItem(key)!==snapshot)warning='其他分頁已修改範本。'+temporary;
      else{localStorage.setItem(key,text);snapshot=text;}
    }catch{warning='瀏覽器無法寫入儲存空間。'+temporary;}
    items=next;
    render(index);report(message);
  }
  try{
    snapshot=localStorage.getItem(key);
    // 首次開啟新版時沿用舊圖例，直到玩家主動儲存才寫入新版儲存鍵。
    const stored=legends&&snapshot===null?localStorage.getItem(format+'.v1'):snapshot;
    if(stored!==null){
      if(new Blob([stored]).size>maxBytes)throw Error();
      items=parse(stored);
    }
  }catch{warning='無法讀取本機範本。'+temporary;}
  render();report();
  list.onchange=()=>report();
  input.oninput=()=>report();
  function action(id,run,event='onclick'){
    get(id)[event]=async()=>{
      report();
      try{await run(items[list.selectedIndex],list.selectedIndex);}
      catch(e){report(e.message||'無法完成範本操作。',true);}
    };
  }
  function current(){
    const payload=read();
    validate(payload);
    return structuredClone(payload);
  }
  function unsaved(){
    try{
      if(changed&&!changed())return false;
      const text=JSON.stringify(read());
      return !items.some(item=>JSON.stringify(item.payload)===text);
    }catch{return true;}
  }
  action('Save',()=>{
    const name=available(input.value);
    save([...items,{name,payload:current()}],items.length,'已新增「'+name+'」。');
    input.value='';
  });
  action('Load',({name,payload})=>{
    if(unsaved()&&!confirm('載入「'+name+'」會取代尚未儲存的內容，確定載入？'))return;
    apply(structuredClone(payload));
    report('已載入「'+name+'」。');
  });
  action('Update',({name},i)=>{
    const payload=current();
    if(!confirm('確定以目前的'+subject+'設定更新「'+name+'」？'))return;
    const next=items.slice();next[i]={name,payload};
    save(next,i,'已更新「'+name+'」。');
  });
  action('Rename',(item,i)=>{
    const value=prompt('輸入新的範本名稱',item.name);
    if(value===null||value.trim()===item.name)return;
    const name=available(value),next=items.slice();
    next[i]={...item,name};
    save(next,i,'已重新命名為「'+name+'」。');
  });
  action('Copy',item=>{
    const name=unique(item.name,new Set(items.map(i=>i.name)),true);
    save([...items,{...item,name}],items.length,'已複製已存範本為「'+name+'」。');
  });
  action('Delete',({name},i)=>{
    if(confirm('確定刪除「'+name+'」？此操作無法復原。'))
      save(items.filter((_,j)=>j!==i),i,'已刪除「'+name+'」。目前的'+subject+'仍保留。');
  });
  action('Export',()=>{
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([serialize(items)],{type:'application/json'}));
    link.download='WorldBox-Map-Lab-'+kind+'.json';
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    report('已匯出 '+items.length+' 個已存範本。');
  });
  action('Import',()=>file.click());
  action('File',async()=>{
    const source=file.files[0];file.value='';
    if(!source)return;
    if(source.size>maxBytes)throw Error('範本檔超過 2 MiB，請選擇較小的檔案。');
    const incoming=parse(await source.text());
    if(!incoming.length)throw Error('檔案內沒有範本。');
    const names=new Set(items.map(i=>i.name));
    let renamed=0;
    for(const item of incoming){
      if(names.has(item.name)){item.name=unique(item.name,names);renamed++;}
      names.add(item.name);
    }
    save(items.concat(incoming),items.length,'已匯入 '+incoming.length+' 個範本。'+
      (renamed?'其中 '+renamed+' 個同名範本已另加編號。':'')+'按「載入」套用。');
  },'onchange');
};
