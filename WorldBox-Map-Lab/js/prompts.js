'use strict';
// 兩個入口共用表單與草稿。圖片提示詞和世界設定分開保存。
(()=>{
  const $=id=>document.getElementById(id);
  const {menus,optional,defaults,validate,ratio,colors,compose}=MapLab.promptText;
  const builder=document.createElement('details');
  builder.id='promptBuilder';
  // 只有固定選項進入 HTML，所有自訂內容均以純文字讀寫。
  function choice(key,label){
    const empty=optional.includes(key)?'<option value="">不指定</option>':'';
    const options=Object.entries(menus[key]).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
    return `<label>${label}<select id="prompt-${key}">${empty+options}</select></label>`;
  }
  const size=(key,label)=>`<label>${label}度 · 區塊<input id="prompt-${key}" type="number" min="2" max="23" required></label>`;
  builder.innerHTML=`
    <summary>AI 圖片提示詞產生器</summary>
    <div class="promptIntro">選擇範本或自由描述地貌，再複製提示詞到繪圖工具。工坊只在本機組合文字。</div>
    <details id="promptLibrary"></details>
    <div class="promptColumns">
      <div id="promptFields">
        <div class="promptPair">
          ${choice('template','情境範本')}
          ${choice('style','地理風格')}
        </div>
        <label id="promptExtraField"><span id="promptExtraTitle">地貌描述</span>
          <textarea id="prompt-extra" rows="3" maxlength="4000" placeholder="例如西北方有一道環山盆地，東岸保留一片寬谷。"></textarea>
        </label>
        <details id="promptOptional">
          <summary>進階地貌條件<span id="promptConditions"></span></summary>
          <div class="promptPair">
            <label>陸地比例 · %<input id="prompt-land" type="number" min="1" max="99" placeholder="不指定"></label>
            ${choice('count','主要大陸數')}${choice('islands','島嶼')}
            ${choice('mountains','山脈')}${choice('plateaus','高原')}${choice('plains','平原')}
          </div>
        </details>
        <div class="promptSize">
          ${size('width','寬')}${size('height','高')}
          <span id="promptRatio"></span>
        </div>
        <div class="promptPair">
          ${choice('format','圖片類型')}${choice('ocean','水深表達')}
        </div>
        ${choice('water','原圖水系')}
        <label id="promptWaterField" hidden>自訂水域
          <textarea id="prompt-waterText" rows="2" maxlength="1000" placeholder="沿西岸保留一座潟湖，北方盆地有兩座內湖。"></textarea>
        </label>
        <p id="promptWaterHint" class="muted"></p>
      </div>
      <div class="promptResult">
        <div class="promptHeading"><span id="promptScaleName"></span><span id="promptScale" aria-hidden="true"></span></div>
        <label>提示詞 · 可直接編輯<textarea id="promptText" rows="9" maxlength="16000" spellcheck="false"></textarea></label>
        <div id="promptError" role="alert"></div>
        <div id="promptStatus" role="status"></div>
        <div class="promptButtons">
          <button type="button" id="promptBuild">重新產生</button>
          <button type="button" id="promptSave">存為範本</button>
          <button type="button" id="promptCopy" class="primary">複製提示詞</button>
        </div>
        <p id="promptImport"></p>
      </div>
    </div>`;
  const get=id=>builder.querySelector('#'+id);
  const field=k=>get('prompt-'+k);
  const output=get('promptText'),copy=get('promptCopy'),build=get('promptBuild'),status=get('promptStatus');
  const library=get('promptLibrary'),advanced=get('promptOptional');
  const initial=defaults('color'),keys=Object.keys(initial);
  let last='',ready=false;
  function getFields(){
    const fields=Object.fromEntries(keys.map(k=>[k,field(k).value]));
    if(fields.water!=='custom')fields.waterText='';
    return fields;
  }
  function setFields(fields){
    for(const key of keys)field(key).value=fields[key];
  }
  function template(){
    const fields=defaults(field('template').value);
    for(const key of ['width','height','extra'])fields[key]=field(key).value;
    setFields(fields);
    advanced.open=false;
  }
  function sync(f){
    const fixed=f.template==='outline',custom=f.template==='custom',gray=f.format==='gray';
    for(const k of ['land','count','islands'])field(k).disabled=fixed;
    field('ocean').parentElement.hidden=gray;
    field('ocean').disabled=gray;
    field('water').disabled=fixed;
    const source=field('water').querySelector('[value="source"]');
    source.disabled=source.hidden=!fixed;
    get('promptWaterField').hidden=f.water!=='custom';
    get('promptWaterHint').textContent={
      workshop:'原圖只畫海洋與陸地。匯入後可在「高度」開啟河湖，原圖已有的水域會保留。',
      lakes:'只保留封閉大湖，河流交由工坊生成。匯入時請核對湖岸。',
      custom:'用水域色畫出的部分會直接成為水格，細長河道可能切開陸塊。',
      source:'請另附輪廓原圖。海岸、島嶼與原有水域依附圖保留。'
    }[f.water];
    get('promptExtraTitle').textContent=custom?'自由描述地貌':'補充描述（選填）';
    field('extra').rows=custom?5:2;
    const settings=[f.land&&f.land+'% 陸地',f.count&&menus.count[f.count],f.islands&&menus.islands[f.islands]];
    const summary=settings.filter(Boolean).join(' · ')||(['mountains','plateaus','plains']
      .filter(k=>f[k]).map(k=>menus[k][f[k]]).join(' · ')||'不指定');
    get('promptConditions').textContent=fixed?'沿用輪廓':summary;
    get('promptRatio').textContent='';
    if(+f.width>0&&+f.height>0)get('promptRatio').textContent=ratio(f)+'　'+f.width*64+' × '+f.height*64+' 格';
  }
  function guide(f){
    const gray=f.format==='gray',single=f.ocean==='single';
    const scale=get('promptScale');
    scale.replaceChildren();
    get('promptScaleName').textContent=gray?'灰階 · 亮處較高':(single?'單色海洋':'三層水深')+' · 七層陸高';
    if(!gray)for(const {color:hex} of colors(f)){
      const chip=document.createElement('i');chip.style.background=hex;chip.title=hex;scale.append(chip);
    }
    get('promptImport').textContent=gray?
      '匯入 PNG 時選「高度圖 · 灰階」，亮處較高，0～6,000 公尺，海陸門檻 8。':
      '匯入 PNG 時選「高度圖 · 分層設色」。水深來源可自動判斷，也可指定「'+
      (single?'單色海洋 · 依距岸生成':'分層水深 · 依圖例還原')+'」。請先檢查海岸與色階。';
  }
  function refresh(replace=false){
    const f=getFields();
    get('promptError').textContent=status.textContent='';
    sync(f);guide(f);
    try{
      if(field('land').validity.badInput)throw Error('陸地比例請填 1 到 99 的整數，或留空。');
      const text=compose(f);
      if(replace||output.value===last){output.value=last=text;output.scrollTop=0;}
      else status.textContent='已保留手動編輯。按「重新產生」會以目前條件取代草稿。';
      build.disabled=false;copy.disabled=!output.value.trim();
    }catch(e){
      get('promptError').textContent=e.message;build.disabled=copy.disabled=true;
    }
  }
  function read(){
    if(build.disabled)throw Error(get('promptError').textContent);
    return {fields:getFields(),draft:output.value===last?null:output.value};
  }
  function validatePreset({fields,draft}){
    validate(fields);
    if(draft!==null&&(typeof draft!=='string'||!draft.trim()||draft.length>output.maxLength))
      throw Error('手動編輯的提示詞不能留空或超過 '+output.maxLength+' 字。');
  }
  function apply(payload){
    validatePreset(payload);
    setFields(payload.fields);
    advanced.open=false;
    refresh(true);
    if(payload.draft!==null){output.value=payload.draft;output.oninput();}
  }
  get('promptFields').oninput=e=>{
    if(e.target===field('template'))template();
    refresh();
  };
  output.oninput=()=>{
    copy.disabled=build.disabled||!output.value.trim();
    status.textContent=output.value===last?'':'手動編輯中。按「重新產生」會取代草稿。';
  };
  build.onclick=()=>refresh(true);
  get('promptSave').onclick=()=>{
    library.open=true;get('presetName').focus();
    library.scrollIntoView({block:'start'});
  };
  copy.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(output.value);
      status.textContent='已複製提示詞。';
    }catch{
      output.focus();output.select();
      status.textContent='瀏覽器無法自動複製，已選取全文。請按 Ctrl+C 或 ⌘C，手機可長按選「複製」。';
    }
  };
  builder.ontoggle=()=>{
    if(builder.open&&builder.parentElement?.id==='aiPrompts')builder.scrollIntoView({block:'start'});
  };
  $('guide').addEventListener('click',()=>{
    builder.open=false;
    $('aiPrompts').append(builder);
    if(!ready){
      setFields(initial);refresh(true);
      MapLab.presetLibrary({kind:'prompts',root:library,read,validate:validatePreset,apply,
        changed:()=>output.value!==last||keys.some(k=>field(k).value!==initial[k])});
      ready=true;
    }
  });
  $('openPrompts').onclick=()=>{
    $('guide').click();
    $('dialogTitle').textContent='AI 圖片提示詞';
    $('content').replaceChildren(builder);
    builder.open=true;
    $('modal').scrollTop=0;
    field('template').focus({preventScroll:true});
  };
})();
