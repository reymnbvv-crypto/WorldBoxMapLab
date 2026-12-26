'use strict';
// 匯入與地圖調整共用水深參數。預設只改形態，保留水深來源與種子。
MapLab.oceanUI=(root,prefix,onChange)=>{
  const {ocean}=MapLab,defaults=ocean.defaults();
  const field=key=>root.querySelector('#'+prefix+key);
  const presets=[
    ['balanced','自然均衡',{}],
    ['shelf','寬廣大陸棚',{shallow:62,shelf:75,link:75,relief:45}],
    ['steep','陡峭深海岸',{shallow:35,shelf:30,link:30,relief:88}],
    ['islands','群島淺海',{shallow:57,shelf:65,link:95,complexity:60,offshore:25}],
    ['complex','複雜海底地形',{variation:90,relief:75,complexity:90,offshore:35}]
  ];
  const modes=[
    ['auto','自動判斷','保留有資料的水深，缺少水深的區域依地勢自然生成。'],
    ['natural','自然生成','依海岸和陸地地勢重建全部水深，保留原有海陸。'],
    ['faithful','忠實還原','保留有資料的水深，缺少水深的區域依傳統距岸方式推估。'],
    ['mixed','混合生成','原圖水深占七成，自然生成占三成。缺少水深的區域全部自然生成。'],
    ['legacy','傳統距岸','全部水域依四向距岸格數，分成淺水、近海和深海。']
  ];
  const ranges=[['Shallow','淺海寬度'],['Shelf','大陸棚寬度'],['Variation','自然化強度'],
    ['Relief','陸地地勢影響'],['Link','島群連結程度'],['Complexity','海底複雜度'],['Offshore','遠洋地形頻率']];
  const options=list=>list.map(([value,label])=>`<option value="${value}">${label}</option>`).join('');
  root.classList.add('oceanControls');
  root.innerHTML=`
    <div class="seaChoices">
      <label>海洋水深<select id="${prefix}Mode" aria-describedby="${prefix}Note">${options(modes)}</select></label>
      <label>海底地形<select id="${prefix}Preset">${options(presets)}<option value="custom" disabled>自訂</option></select></label>
    </div>
    <p class="muted" id="${prefix}Note"></p>
    <details id="${prefix}Advanced">
      <summary>水深微調與種子</summary>
      <div class="seaSeed">
        <label>水深種子<input id="${prefix}Seed" type="number" min="0" max="4294967295" step="1" required inputmode="numeric" aria-describedby="${prefix}Error"></label>
        <button type="button" id="${prefix}Reroll">重抽水深</button>
      </div>
      <p class="seaError" id="${prefix}Error" role="alert" hidden>請輸入 0 至 4,294,967,295 的整數。</p>
      ${ranges.map(([name,label])=>`<label class="seaRange">${label}<input id="${prefix+name}" type="range" min="0" max="100"><output for="${prefix+name}"></output></label>`).join('')}
      <p class="muted">島群連結會加寬島間淺水區，島嶼仍彼此分開。遠洋地形頻率設為 0 可關閉遠洋地形。</p>
    </details>`;
  const mode=field('Mode'),preset=field('Preset'),seed=field('Seed'),advanced=field('Advanced');
  const inputs=ranges.map(([name])=>[name.toLowerCase(),field(name)]);
  const valid=()=>seed.validity.valid;
  function read(){
    const o={...defaults,mode:mode.value,seed:seed.valueAsNumber};
    for(const [k,input] of inputs)o[k]=+input.value;
    return ocean.validate(o);
  }
  function sync(){
    const fixed=mode.value==='faithful'||mode.value==='legacy';
    advanced.hidden=preset.disabled=fixed;
    field('Note').textContent=modes.find(row=>row[0]===mode.value)[2];
    // 切換至固定水深時，不要讓隱藏且無法修正的種子擋住使用者。
    if(fixed&&!valid())seed.value=defaults.seed;
    seed.setAttribute('aria-invalid',String(!valid()));
    field('Error').hidden=valid();
    for(const [k,input] of inputs){
      input.nextElementSibling.value=k==='offshore'&&!+input.value?'關閉':input.value+'%';
    }
    preset.value=presets.find(([, ,p])=>inputs.every(([k,input])=>+input.value===(p[k]??defaults[k])))?.[0]||'custom';
  }
  function populate(options=defaults){
    const o=ocean.validate(options);
    mode.value=o.mode;seed.value=o.seed;
    for(const [k,input] of inputs)input.value=o[k];
    sync();
  }
  root.oninput=e=>{
    if(e.target===preset){
      const p=presets.find(([id])=>id===preset.value)?.[2];
      if(p)for(const [k,input] of inputs)input.value=p[k]??defaults[k];
    }
    sync();onChange();
  };
  field('Reroll').onclick=()=>{
    seed.value=crypto.getRandomValues(new Uint32Array(1))[0];
    sync();onChange(true);
  };
  populate();
  return {read,populate,valid};
};
