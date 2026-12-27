import { useState } from 'react'
import { ChartNoAxesColumn, ChevronRight } from 'lucide-react'
import { engine, format } from '../engine'
import { Dialog } from '../Dialogs'
import type { Measured, Stat } from './codec'
import css from './Saves.module.css'

function ratio(n: number, total: number) {
  if (n > 0 && n / total < .001) return '<0.1%'
  if (n < total && n / total > .999) return '>99.9%'
  return (100 * n / total).toFixed(1) + '%'
}

function Rows({ world, rows, full }: { world: Measured, rows: Stat[], full?: boolean }) {
  return rows.map(({ id, name, count }) => {
    const { label, color } = engine.palette.info(name)
    return <div className={css.stat} key={id} title={name}>
      <i style={{ backgroundColor: world.colors?.[id] ?? color }}/>
      <span>{label}{full && <small>{name}</small>}</span>
      <span>{format(count)}</span><span>{ratio(count, world.tiles.length)}</span>
    </div>
  })
}

export function Overview({ world, more }: { world: Measured, more: () => void }) {
  const n = world.tiles.length
  return <section>
    <div className={css.heading}><h2><ChartNoAxesColumn/>世界概覽</h2>
      <span>{world.demo ? '示意資料' : world.w / 64 + ' × ' + world.h / 64 + ' 區塊'}</span>
    </div>
    <div className={css.dimensions}>
      <span>地圖尺寸<strong id="save-dims">{world.w} × {world.h}</strong></span>
      <span>地格總數<strong id="save-total">{format(n)}</strong></span>
    </div>
    <div title="水域按深海、近海與淺水基底計算，包含其覆冰格。">
      <div className={css.balance}><span>陸地與其他 {ratio(n - world.water, n)}</span>
        <span>水域 {ratio(world.water, n)}</span></div>
      <div className={css.bar}><i style={{ width: 100 * (n - world.water) / n + '%' }}/></div>
    </div>
    <div className={css.heading}><h3>地格分布</h3>
      <button id="save-all" onClick={more}>全部 {world.stats.length} 種 <ChevronRight size={15}/></button>
    </div>
    <div id="save-shortList"><Rows world={world} rows={world.stats.slice(0, 6)}/></div>
  </section>
}

export function Distribution({ world, close }: { world: Measured, close: () => void }) {
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const rows = world.stats.filter(t => (engine.palette.info(t.name).label + ' ' + t.name).toLowerCase().includes(query))
  return <Dialog title={'地格分布 · ' + world.stats.length + ' 種'} close={close}>
    <div className={css.stack}>
      <p>{world.name}　·　{format(world.tiles.length)} 格</p>
      <input id="save-search" type="search" aria-label="搜尋地格" placeholder="搜尋名稱或地格代碼" autoFocus
        value={search} onChange={e => setSearch(e.target.value)}/>
      <div id="save-list" className={css.list}>
        <Rows world={world} rows={rows.slice(0, 256)} full/>
        {!rows.length && <p>找不到地格。</p>}
        {rows.length > 256 && <p>僅顯示前 256 項，請輸入關鍵字縮小範圍。</p>}
      </div>
    </div>
  </Dialog>
}
