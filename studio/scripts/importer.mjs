// 將 v0.16.0 的完整取景、圖例和提示詞表單接到 Studio，產物只供瀏覽器載入。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ArrowRight, Image, Pipette, Scan, X } from 'lucide-react'

const source = new URL('../../WorldBox-Map-Lab/', import.meta.url)
const output = new URL('../src/generated/', import.meta.url)
const read = path => readFileSync(new URL(path, source), 'utf8')
const write = (file, data) => writeFileSync(new URL(file, output), data)
const js = name => read('js/' + name + '.js')
mkdirSync(output, {recursive: true})
function replace(text, pattern, value) {
  const positions = [...text.matchAll(new RegExp(pattern.source, 'g'))]
  if (positions.length !== 1) throw Error('請核對圖片模組介面 ' + pattern)
  return text.replace(pattern, () => value)
}

// 快速面板和完整表單會同時存在，連同 label 和 ARIA 關聯一起改名。
const shared = [
  'imageFile', 'chooseImage', 'applyImage', 'imageError', 'imageResolution', 'imageMetrics',
  'imageWidth', 'imageHeight', 'imageFit', 'imagePad', 'imageZoom', 'imageMode', 'imageTarget',
  'imageColor', 'imageThreshold', 'imageTolerance', 'imageDenoise', 'imageGap', 'imageHoles',
  'imageArea', 'imageIslands', 'imageBuild', 'imageLock',
]
const names = new Set(shared)
const id = key => names.has(key) ? 'advanced-' + key : key
const icons = {image: Image, sample: Pipette, fit: Scan, right: ArrowRight, close: X}
const dialogs = ['imageDialog', 'legendPicker'].map(name => {
  const match = read('index.html').match(new RegExp('<dialog id="' + name + '"[\\s\\S]*?</dialog>', 'g'))
  if (match?.length !== 1) throw Error('找不到完整表單 ' + name)
  return match[0]
}).join('\n')
for (const key of shared) {
  if (!dialogs.includes('id="' + key + '"')) throw Error('請核對完整表單欄位 ' + key)
}
write('importer.html', dialogs
  .replace('<label>寬度<input', '<label>圖例寬度<input')
  .replace('<label>高度<input', '<label>圖例高度<input')
  .replace(/\b(id|for|aria-controls|aria-labelledby|aria-describedby)="([^"]+)"/g,
    (_, attr, keys) => attr + '="' + keys.split(' ').map(id).join(' ') + '"')
  .replace(/<i data-icon="(\w+)"><\/i>/g,
    (_, key) => renderToStaticMarkup(createElement(icons[key], {size: 18, 'aria-hidden': true}))))

// 視窗開啟時才觀察畫布大小，關閉或卸載時斷開。
function observe(text, callback) {
  text = replace(text, /new ResizeObserver\(\w+\)\.observe\(stage\);/,
    'const observer=new ResizeObserver(' + callback + ');')
  text = replace(text, /dialog.showModal\(\);/, 'dialog.showModal();observer.observe(stage);')
  return replace(text, /dialog.onclose=\(\)=>\{/, 'dialog.onclose=()=>{if(dialog.open)return;observer.disconnect();')
}
function controls(text) {
  return replace(text, /const \$=id=>document.getElementById\(id\);/, 'const $=importField;')
}
let image = observe(controls(js('image-ui')), 'resize')
image = replace(image, /\$\('openImage'\).onclick=\(\)=>open\(\);/, '')
image = replace(image, /return \{drop:load,reopen\};/, `return {open,drop:load,reopen,
    dispose(){ observer.disconnect();dialog.onclose=null;dialog.close();clear(); }
  };`)
// 保持原本的設定組裝、種子及鎖定資料。舊介面在主執行緒呼叫 run，
// Studio 已有共用的 Worker，完成前不寫入最近確認的壓縮原圖。
image = replace(image, /\{job,accept,notify,size\}/, '{accept,notify,size,cache}')
image = replace(image, /let committed,pending;/, 'let pending;')
image = replace(image, /apply.onclick=\(\)=>\{/, 'apply.onclick=async()=>{')
image = replace(image, /dialog.close\(\);\s*job\(limits\?[^\n]+/, 'try{')
image = replace(image, /const result=generate.run\(/, 'const settings=(')
image = replace(image, /accept\(result\);[\s\S]*?\n    \}\);/, `dialog.close();
      if(await accept(settings))committed=original;
    }catch(e){
      if(dialog.open)message(e.message);
      else notify(e.message,true);
    }`)
image = image.replace(/\bcommitted\b/g, 'cache.current')

// 提示詞直接掛到 Studio 的原生 dialog。保留原控制邏輯、手改草稿和範本資料格式。
let prompts = replace(js('prompts'), /\(\(\)=>\{\s*const \$=id=>document.getElementById\(id\);/,
  'MapLab.promptUI=dialog=>{')
prompts = replace(prompts, /builder.ontoggle=[\s\S]*?if\(!ready\)\{/, `dialog.querySelector('#promptContent').append(builder);
  return ()=>{
    if(!ready){`)
prompts = replace(prompts, /ready=true;[\s\S]*?field\('template'\).focus\(\{preventScroll:true\}\);\s*\};\s*\}\)\(\);/,
  `ready=true;
    }
    builder.open=true;
    dialog.showModal();
    dialog.scrollTop=0;
    field('template').focus({preventScroll:true});
  };
};`)
write('importer.js', [
  "import MapLab from './engine.js'",
  'const shared=new Set(' + JSON.stringify(shared) + ')',
  "const importField=id=>document.getElementById(shared.has(id)?'advanced-'+id:id)",
  js('prompt-library'), js('ramp-ui'), observe(js('legend-picker'), 'paint'), js('legend-editor'),
  js('height-distribution'), controls(js('height-ui')), js('ocean-ui'), image, js('prompt-text'), prompts,
].join('\n;\n'))

// 限制舊控制樣式的範圍，不覆寫主畫面或生成後的高度編輯器。
const css = ['image', 'prompts', 'height', 'height-distribution', 'legend', 'ocean']
  .map(file => read(file + '.css')).join('\n')
  .replace(/#([\w-]+)/g, (_, key) => '#' + id(key))
  .replaceAll('#modal', '#promptDialog').replaceAll('#content', '#promptContent')
write('importer.css', ':where(#studioImporter){\n' + css + '\n}\n')
