// 分區、輪廓、環境表單供圖片工作區使用。
// 實際畫布、歷史、檔案與生成排程都由 Studio 提供。
import { js, read, template } from './core.mjs'
import { writeFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Crosshair, Layers, Map, Minus, Plus, ChevronRight } from 'lucide-react'

const write = (name,body) => writeFileSync(new URL('../src/generated/terrain.'+name,import.meta.url),body)
const icons={target:Crosshair,map:Map,layers:Layers,minus:Minus,plus:Plus,right:ChevronRight}
const env=template('environment.html')
const envIds=[...env.matchAll(/\bid="([\w-]+)"/g)].map(m=>m[1])
const panels=template('terrain.html').replace('<!-- environment -->',env.replaceAll('id="','id="source-'))
write('html',panels.replace(/<i data-icon="(\w+)"><\/i>/g,
  (_,key)=>renderToStaticMarkup(createElement(icons[key],{'aria-hidden':true,size:16}))))

// 元件查詢限制在自己的根節點。移除由 React 管理的按鈕、圖層選單與地圖屬性的直接操作。
function local(name) {
  return js(name)
    .replace("'use strict';",'')
    .replace('MapLab.'+({environment:'environmentUI',contour:'contourUI',division:'divisionUI'})[name.split('-')[0]]+'=', 'const create=')
    .replace('const $=id=>document.getElementById(id);','')
    .replace('const $=id=>document.getElementById(id),','const ')
    .replaceAll('document.querySelector','root.querySelector')
    .replaceAll("$('view').value",'layerId()')
    .replaceAll("$('stage').scrollIntoView({block:'nearest'});",'')
}
const division=local('division-ui')
  .replaceAll(/ *\$\('map'\)\.(?:remove|set)Attribute\(.+?\);/g,'')
  .replace(/\}else\s*\n    for\(const b of buttons\)/,'}\n    for(const b of buttons)')
  .replace("$('divisionViews').disabled=$('divisionViews').hidden=",'')
  .replace('plan.set(k,count);','plan.set(k,count);remember();')
const contour=local('contour-ui')
  .replace("    $('generatorExport').disabled=$('saveConfig').disabled=dirty;",'')
  .replace("    $('contourDiff').hidden=$('contourDiff').disabled=!difference;",'')
  .replace(/    for\(const \[id,active\] of \[\['sourceDeviation'[\s\S]+?\n    \}/,
    `    for(const [key,active] of [['deviation',c.heightPlan?.limits],['heightDelta',difference?.delta]])
      root.querySelector('[data-height-view="'+key+'"]').hidden=!active;`)
  .replaceAll(/(job\([^\n]+?,)\(\)=>\{/g,'$1async()=>{')
  .replaceAll('generate.run(', 'await generateWorld(')
  .replaceAll('generate.restore(', 'await restoreWorld(')
if ((contour.match(/async\(\)=>/g)||[]).length!==4 || /\$\('(view|map|stage)'\)/.test(division+contour))
  throw Error('請確認圖片編輯器的非同步與畫布介面')
const ui=(name,source,args='')=>`
export function ${name}({root,$,layerId,${args}}){
  ${source}
  return create
}`
write('js',[
  "import MapLab from './engine.js'",js('division-view'),
  'export const envIds = new Set('+JSON.stringify(envIds)+')',
  ui('divisionUI',division,'remember'),
  ui('contourUI',contour,'generateWorld,restoreWorld'),
  ui('environmentUI',local('environment-ui')),
  template('source-report.js'),
].join('\n'))
const css=['divisions','environment','height','height-distribution','contour'].map(file=>read(file+'.css')).join('\n')
write('css',':where(#sourcePanel){\n'+css.replace(/#([\w-]+)/g,(m,id)=>envIds.includes(id)?'#source-'+id:m)+'\n}')
