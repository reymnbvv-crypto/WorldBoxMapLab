'use strict'
// 在初始世界測試控制項連動與重新評分，切換草稿不重跑生成器。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { chromium } = require('playwright')
const url = process.env.STUDIO_URL || 'http://127.0.0.1:4173/studio/'

async function run() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: process.env.MAPLAB_BROWSER || undefined })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    const panel = page.locator('#randomSettings')
    const field = label => panel.getByLabel(label, { exact: true })
    const button = name => panel.getByRole('button', { name, exact: true })
    const tab = name => page.click('#tool-' + name)
    const select = (name, value) => field(name).selectOption(value)
    const value = name => field(name).inputValue()
    async function snapshot() {
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#saveConfig')])
      return JSON.parse(fs.readFileSync(await file.path(), 'utf8'))
    }

    await page.goto(url)
    await page.locator('#map').waitFor()
    await page.locator('#busy').waitFor({ state: 'hidden' })
    const original = await snapshot()
    const settings = original.settings
    assert.equal(await value('世界種子'), settings.seed)
    await field('寬度').fill('23')
    await field('高度').fill('14')
    await panel.getByText(/最多 299 區塊/).waitFor()
    await page.click('#reset')
    assert.equal(await value('寬度'), String(settings.width))
    assert.equal(await value('高度'), String(settings.height))

    await select('地理風格', 'E')
    await panel.getByText('邊界與進階設定', { exact: true }).click()
    assert.equal(await value('交通偏好'), 'natural')
    await select('邊界形態', 'custom')
    await select('北側', 'sea')
    await select('西側', 'mixed')
    await select('區域關係', 'split')
    const continents = panel.getByRole('group', { name: '主要大陸數量' })
    await continents.getByText('3', { exact: true }).click()
    await select('地理風格', 'mix')
    await tab('geology')
    await select('指定區域', '2')
    await select('規劃數量', '0')
    assert(await field('相對規模').isDisabled())
    await select('規劃數量', '-1')
    assert(await field('相對規模').isEnabled())
    await select('水域格局', 'double')
    await tab('world')
    assert.equal(await value('北側'), 'sea')
    assert.equal(await value('西側'), 'mixed')
    await continents.getByText('1', { exact: true }).click()
    await tab('style')
    assert.equal(await value('自然型'), '70')
    assert.equal(await value('地中海型'), '30')
    await select('主構圖', 'D')
    await tab('geology')
    assert.equal(await value('指定區域'), '1')
    assert.equal(await value('水域格局'), 'inner')
    assert(await field('水域格局').isDisabled())

    await tab('environment')
    await panel.getByText('群系面積與植被', { exact: true }).click()
    const report = panel.getByRole('table')
    assert(await report.locator('tbody tr').count() > 0)
    await select('分布模式', 'ratio')
    await button('在地圖上指定中心').click()
    await button('取消放置').click()
    await panel.getByText('設定群系比例', { exact: true }).click()
    await button('清除').click()
    await panel.getByRole('status').filter({ hasText: '請至少啟用一種群系' }).waitFor()
    await button('全選').click()
    await select('分布模式', 'natural')
    assert.equal(await button('在地圖上指定中心').count(), 0)

    await tab('style')
    await panel.getByText('演算法版本', { exact: true }).click()
    await select('地形演算法', '0.3.0')
    await tab('world')
    assert.equal(await field('目標陸地率').getAttribute('max'), '70')
    assert.equal(await field('近岸島群').count(), 0)
    await page.click('#reset')
    assert.equal(await field('目標陸地率').getAttribute('max'), '95')
    assert.deepEqual(await snapshot(), original)

    await tab('style')
    await field('陸路交通').fill('53')
    await button('重新評分').click()
    const ranked = await snapshot()
    assert.deepEqual(ranked, {
      ...original,
      settings: { ...settings, style: { ...settings.style, weights: [25, 53, 10, 20, 20] } },
    })
    assert.deepEqual(errors, [])
    console.log('Studio PASS 世界、山川、環境、地理風格、舊版切換、權重與設定保存')
  } finally {
    await browser.close()
  }
}
run().catch(err => { console.error(err); process.exitCode = 1 })
