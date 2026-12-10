import { gzipSync } from 'node:zlib'
import { expect, test } from './fixtures'
import { waitForMount } from './page-ready'

test('shared index keeps complete letters, samples categories compactly and fully exposes jump targets', async ({ page }) => {
  const scores = Array.from({ length: 52 }, (_, index) => ({
    slug: `index-${index}`, title: `索引练习 ${index + 1}`, titleSortKey: String.fromCharCode(97 + index % 26) + String(index).padStart(2, '0'),
    searchText: `索引练习 ${index + 1}${index < 11 ? ' 门槛练习' : ''}`, sourcePath: `index-${index}.m3n`, diagnosticSeverity: 'none',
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
  await waitForMount(page, '.score-card')
  const rail = page.getByRole('navigation', { name: '乐谱首字母索引' })
  await expect(page.locator('.score-card')).toHaveCount(52)
  await expect(rail).toBeVisible()
  async function verifySampling() {
    const capacity = await rail.evaluate(element => {
      const style = getComputedStyle(element)
      return Math.max(2, Math.floor((element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / 18))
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
  async function verifyWholeCard(button: import('@playwright/test').Locator) {
    const target = await button.getAttribute('data-target')
    await button.focus()
    await page.keyboard.press('Enter')
    await expect.poll(async () => page.evaluate(id => {
      const card = document.getElementById(id!)!
      const heading = card.closest('.library-group')!.querySelector('.library-group-heading')!
      const bounds = card.getBoundingClientRect()
      const header = document.querySelector('.library-page-header')!.getBoundingClientRect()
      return bounds.top >= Math.max(header.bottom, heading.getBoundingClientRect().bottom) - 1 && bounds.bottom <= innerHeight + 1
    }, target), { intervals: [20, 40, 80] }).toBe(true)
  }
  const initial = await verifySampling()
  for (const index of [0, Math.floor(initial.length / 2), initial.length - 1]) {
    await verifyWholeCard(rail.locator('button').nth(index))
  }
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
  for (const index of [0, Math.floor(shorter.length / 2), shorter.length - 1]) {
    await verifyWholeCard(rail.locator('button').nth(index))
  }
  await page.getByRole('button', { name: '切换曲库展示方式' }).click()
  await expect(page.locator('.library-sort-label')).toHaveText('首字母')
  await expect(rail.locator('button')).toHaveCount(26)
  await expect(rail.locator('button')).toHaveText([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'])
  // A favorite keeps both its leading destination and its original letter.
  await page.locator('.score-card-favorite').first().click()
  await expect(page.locator('.score-card')).toHaveCount(53)
  const favoriteCopies = page.getByRole('button', { name: '收藏《索引练习 1》', exact: true })
  await expect(favoriteCopies).toHaveCount(2)
  for (const copy of await favoriteCopies.all()) await expect(copy).toHaveAttribute('aria-pressed', 'true')
  await expect(rail.locator('button')).toHaveCount(27)
  await expect(rail.locator('button').first()).toHaveText('★')
  for (const height of [844, 640, 390]) {
    await page.setViewportSize({ width: 390, height })
    await expect(rail.locator('button')).toHaveCount(27)
    // ResizeObserver updates the compact rail on a later frame. Wait for its
    // geometry, since the unchanged button count does not indicate completion.
    await page.waitForFunction(height => {
      const cells = [...document.querySelectorAll('.library-letter-index button')]
      return cells.length === 27 && cells.every(node => {
        const bounds = node.getBoundingClientRect()
        return bounds.height <= 18.1 && bounds.bottom <= height
      })
    }, height)
    const cells = await rail.locator('button').evaluateAll(nodes => nodes.map(node => {
      const bounds = node.getBoundingClientRect()
      return { top: bounds.top, bottom: bounds.bottom, height: bounds.height }
    }))
    expect(cells.every(cell => cell.height <= 18.1 && cell.bottom <= height)).toBe(true)
    for (const index of [0, 13, 26]) {
      const button = rail.locator('button').nth(index)
      const destination = await button.getAttribute('data-target')
      await button.focus()
      await page.keyboard.press('Enter')
      await expect.poll(async () => page.evaluate(target => {
        const group = document.getElementById(target!)!
        const heading = group.querySelector('.library-group-heading')!
        const header = document.querySelector('.library-page-header')!
        return Math.abs(heading.getBoundingClientRect().top - header.getBoundingClientRect().bottom)
      }, destination), { intervals: [20, 40, 80, 100] }).toBeLessThan(1)
    }
  }
  // Drag the complete alphabet on a short touchscreen-sized viewport.
  const first = (await rail.locator('button').first().boundingBox())!
  const last = (await rail.locator('button').last().boundingBox())!
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
  await page.mouse.down()
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 12 })
  await expect(page.locator('.library-index-preview')).toHaveText('Z')
  await page.mouse.up()
  await expect(rail.locator('button').last()).toHaveAttribute('aria-current', 'location')
  await page.getByRole('button', { name: '切换曲库展示方式' }).click()
  await expect(rail.locator('button').first()).toHaveText('★')
  await expect(favoriteCopies).toHaveCount(2)
  await page.getByRole('searchbox').fill('门槛练习')
  await expect(favoriteCopies).toHaveCount(2)
  await expect(rail).toHaveCount(0) // Eleven unique matches, despite twelve cards.
  await favoriteCopies.last().click()
  await expect(favoriteCopies).toHaveCount(1)
  await expect(favoriteCopies).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-library-initial="★"]')).toHaveCount(0)
  await page.getByRole('searchbox').fill('索引练习 52')
  await expect(page.locator('.score-card')).toHaveCount(1)
  await expect(rail).toHaveCount(0)
  expect(errors).toEqual([])
})
