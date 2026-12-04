import { gzipSync } from 'node:zlib'
import { expect, test } from './fixtures'

test('song initials sample the displayed order and support click, drag, resize and view changes', async ({ page }) => {
  const scores = Array.from({ length: 52 }, (_, index) => ({
    slug: `index-${index}`, title: `索引练习 ${index + 1}`, titleSortKey: String.fromCharCode(97 + index % 26) + String(index).padStart(2, '0'),
    searchText: `索引练习 ${index + 1}`, sourcePath: `index-${index}.m3n`, diagnosticSeverity: 'none',
    keySignature: 'C', timeSignature: '4/4', tempo: 80, hasLyrics: false, hasBass: false,
    category: { id: `group-${index % 3}`, title: `练习组 ${index % 3 + 1}`, order: index % 3, itemOrder: index },
  }))
  const sources = gzipSync(JSON.stringify(Object.fromEntries(scores.map(score => [score.sourcePath, `{title="${score.title}"}{4/4}\nN: 1 2 3 4 |||`]))))
  await page.route('**/score-catalog.json', route => route.fulfill({ json: { scores, bundles: { sources: { url: '/index-scores.json.gz', bytes: sources.length } } } }))
  await page.route('**/index-scores.json.gz', route => route.fulfill({ body: sources, contentType: 'application/gzip' }))
  await page.addInitScript(() => { localStorage.setItem('m3n:library-view', 'category'); localStorage.removeItem('m3n:local-scores') })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./')
  const rail = page.getByRole('navigation', { name: '乐谱首字母索引' })
  await expect(page.locator('.score-card')).toHaveCount(52)
  await expect(rail).toBeVisible()
  async function verifySampling() {
    const capacity = await rail.evaluate(element => {
      const style = getComputedStyle(element)
      return Math.max(2, Math.floor((element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / 28))
    })
    await expect(rail.locator('button')).toHaveCount(Math.min(capacity, 52))
    const cards = await page.locator('.score-card').evaluateAll(elements => elements.map(node => ({ id: node.id, title: node.querySelector('h3')!.textContent })))
    const buttons = await rail.locator('button').evaluateAll(elements => elements.map(node => ({ target: node.getAttribute('data-target'), label: node.textContent })))
    buttons.forEach((button, index) => {
      const card = cards[Math.round(index * (cards.length - 1) / (buttons.length - 1))]!
      expect(button.target).toBe(card.id)
      const source = scores.find(score => score.title === card.title)!
      expect(button.label).toBe(source.titleSortKey[0]!.toUpperCase())
    })
    return buttons
  }
  const initial = await verifySampling()
  const middle = rail.locator('button').nth(Math.floor(initial.length / 2))
  const target = await middle.getAttribute('data-target')
  await middle.focus(); await page.keyboard.press('Enter')
  await expect(page.locator('#' + target)).toBeInViewport()
  const header = (await page.locator('.library-page-header').boundingBox())!
  expect((await page.locator('#' + target).boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
  const start = (await rail.locator('button').first().boundingBox())!
  const end = (await rail.locator('button').last().boundingBox())!
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 })
  await expect(page.locator('.library-index-preview')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('#' + initial.at(-1)!.target)).toBeInViewport()
  await expect(page.locator('.library-index-preview')).toHaveCount(0)
  await page.setViewportSize({ width: 844, height: 390 })
  const shorter = await verifySampling()
  expect(shorter.length).toBeLessThan(initial.length)
  await page.getByRole('button', { name: '切换曲库展示方式' }).click()
  await expect(page.locator('.library-sort-label')).toHaveText('首字母')
  await verifySampling()
  expect(errors).toEqual([])
})
