import { useState } from 'react'
import { Dialog } from '../Dialogs'
import { Section } from '../settings/Fields'
import { Action, show, type Apply } from './controls'
import { api, restoreCoast, restoreHeight, type Model } from './model'
import shared from '../settings/Settings.module.css'

export function Restore({m, apply, original}: {
  m: Model; apply: Apply; original: (layer: string) => void
}) {
  const {c,work,forms,origin,combine} = m
  const [confirm,ask] = useState<'恢復初始地圖' | '清除手動島嶼'>()
  function restore() {
    ask(undefined)
    if (confirm === '恢復初始地圖') apply(() => api.workshop.initial(c,origin),'初始地圖')
    else apply(() => {
      const base = {...c}
      if (base.adjust) base.adjust = {...base.adjust,islands:[]}
      const anchors = new Set(forms.map(f => f.body[0]))
      return combine({groups:[],rolls:work.rolls.filter(row => !anchors.has(row.at))},base)
    },'清除手動島嶼')
  }
  return <div id="workRestore">
    <Section title="初始地圖">
      <p className={shared.hint} id="workOriginNote">以「{origin.seed}」建立的{c.terrain?'圖片地圖':'隨機世界'}為基準。</p>
      <div className={shared.row}>
        <Action id="showOrigin" onClick={() => original('workOrigin')}>查看初始圖</Action>
        <Action id="diffOrigin" onClick={() => original('workCompare')}>比較差異</Action>
      </div>
      <Action id="showCurrent" onClick={() => show('terrain')}>查看目前地圖</Action>
    </Section>
    <Section title="選擇要恢復的內容">
      <div className={shared.grid}>
        <Action id="restoreCoast" onClick={() => apply(() => restoreCoast(m),'原始海岸')}>恢復原始海岸</Action>
        <Action id="restoreRelief" onClick={() => apply(() => restoreHeight(m),'原始高度')}>恢復原始高度</Action>
        <Action id="restoreWorkOcean" disabled={!work.sea} onClick={() => apply(() => combine({sea:null}),'原始水深')}>恢復原始水深</Action>
        <Action id="restoreShape" disabled={!work.reshapes?.length} onClick={() => apply(() => combine({reshapes:[],chain:false}),'移除進階重塑')}>移除進階重塑</Action>
        <Action id="removeIslands" disabled={!work.groups.length && !c.adjust?.islands.length} onClick={() => ask('清除手動島嶼')}>清除手動島嶼</Action>
        <Action id="restoreWorld" onClick={() => ask('恢復初始地圖')}>恢復初始地圖</Action>
      </div>
      <p className={shared.hint}>恢復海岸會移除自然化、近岸伴島與海岸重塑。恢復水深會依目前海岸套用初始水深設定。完整恢復會清除全部調整，含已鎖定的島嶼。</p>
    </Section>
    {confirm && <Dialog title={confirm} close={() => ask(undefined)}>
      <p>{confirm === '恢復初始地圖' ? '將移除初始地圖之後的所有調整' : '將移除全部手動島嶼和群島'}，包含已鎖定的島嶼。可復原上一步。</p>
      <div className={shared.row}>
        <Action onClick={() => ask(undefined)}>取消</Action>
        <Action primary id="confirmRestore" onClick={restore}>確認{confirm}</Action>
      </div>
    </Dialog>}
  </div>
}
