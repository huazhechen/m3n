import { waitForMount } from './page-ready'
import { expect, test } from './fixtures'

test.describe('touch guide', () => {
  test.use({ hasTouch: true, isMobile: true })

  test('unified guide plays examples, keeps notation and resolves legacy reference links', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('m3n:playback-tone', 'synth'))
    await page.setViewportSize({ width: 320, height: 844 })
    const fontRequests: string[] = []
    page.on('request', request => { if (/\.(woff2?|ttf|otf)(?:[?#]|$)/.test(request.url())) fontRequests.push(request.url()) })
    await page.goto('/editor/docs?doc=guide', { waitUntil: 'domcontentloaded' })
    await waitForMount(page, '.doc-toc-toggle')
    const toggle = page.getByRole('button', { name: '目录', exact: true })
    const toggleBounds = (await toggle.boundingBox())!
    const icon = (await toggle.locator('svg').boundingBox())!
    expect(Math.abs(icon.x + icon.width / 2 - toggleBounds.x - toggleBounds.width / 2)).toBeLessThan(.5)
    expect(Math.abs(icon.y + icon.height / 2 - toggleBounds.y - toggleBounds.height / 2)).toBeLessThan(.5)
    await toggle.click()
    await expect(page.locator('#docs-toc')).toBeVisible()
    await toggle.click()
    const selector = page.getByRole('group', { name: '文档示例谱式', exact: true })
    const header = page.locator('.top-nav')
    await expect(header.getByRole('group', { name: '文档示例谱式', exact: true })).toBeVisible()
    await expect(header.getByRole('link', { name: '指南', exact: true })).toHaveCount(0)
    await expect(header.getByRole('button')).toHaveCount(3)
    await expect(page.locator('.markdown-panel .document-notation-selector')).toHaveCount(0)
    const headerBounds = (await header.boundingBox())!
    const selectorBounds = (await selector.boundingBox())!
    expect(selectorBounds.x).toBeGreaterThanOrEqual(headerBounds.x)
    expect(selectorBounds.x + selectorBounds.width).toBeLessThanOrEqual(headerBounds.x + headerBounds.width)
    for (const choice of await selector.getByRole('button').all()) {
      const bounds = (await choice.boundingBox())!
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
    }
    expect(await page.locator('.markdown-panel').evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16)
    const example = page.locator('.document-example').first()
    await example.scrollIntoViewIfNeeded()
    await waitForMount(page, '.document-example .score-paper svg')
    await expect(example.locator('.score-paper svg').first()).toBeVisible()
    await expect(page.locator('.document-example .score-paper svg').first()).toHaveAttribute('viewBox', /^0 0 600 /)
    await expect(example.locator('.control-transport')).toHaveCount(0)
    await expect(selector.getByRole('button', { name: '首调', exact: true })).toHaveAttribute('aria-pressed', 'true')
    const play = example.getByRole('button', { name: '播放', exact: true })
    expect(await play.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(23, 110, 110)')
    const score = (await example.locator('.score-renderer').boundingBox())!
    const button = (await play.boundingBox())!
    expect(button.x).toBeGreaterThanOrEqual(score.x)
    expect(button.x + button.width).toBeLessThanOrEqual(score.x + score.width + 1)
    await play.click()
    const pause = example.getByRole('button', { name: '暂停', exact: true })
    await expect(pause).toBeVisible()
    const source = await example.getByLabel('M3N source').textContent()
    await selector.getByRole('button', { name: '五线谱', exact: true }).click()
    const papers = page.locator('.document-example .score-paper')
    await expect.poll(() => papers.evaluateAll(elements => elements.length > 0 && elements.every(element => (element as HTMLElement).dataset.notation === 'staff')), { intervals: [20, 40, 80] }).toBe(true)
    await expect(example.locator('g.staff').first()).toBeAttached()
    await expect(page.locator('.document-example .score-paper svg').first()).toHaveAttribute('viewBox', /^0 0 600 /)
    expect(await example.getByLabel('M3N source').textContent()).toBe(source)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('link', { name: '完整语法参考', exact: true }).first().click()
    await expect(page).not.toHaveURL(/doc=/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    await expect(page.getByRole('heading', { name: '完整语法参考', exact: true })).toBeVisible()
    await expect(selector.getByRole('button', { name: '五线谱', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(example.locator('g.staff').first()).toBeAttached()
    await expect(example.locator('.control-transport')).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('m3n:document-notation-mode'))).toBe('staff')
    const lastExample = page.locator('.document-example').last()
    await lastExample.scrollIntoViewIfNeeded()
    await expect(lastExample.locator('.score-paper g.staff').first()).toBeAttached()
    await expect(lastExample.getByLabel('M3N source')).toBeAttached()
    await expect(selector).toBeInViewport()
    await toggle.click()
    const toc = page.locator('#docs-toc')
    await expect(toc.locator('.toc-root')).toHaveCount(1)
    await toc.getByRole('button', { name: '完整语法参考', exact: true }).click()
    await toggle.click()
    await expect(toc.getByRole('button', { name: '测试规则', exact: true })).toBeVisible()
    await toc.getByRole('button', { name: '测试规则', exact: true }).click()
    await toggle.click()
    await toc.getByRole('button', { name: '规则细节', exact: true }).click()
    await expect(toc).toBeHidden()
    await expect(page.locator('h4#规则细节')).toBeVisible()
    expect(fontRequests).toEqual([expect.stringMatching(/NotoSansSC-Regular-.*\.woff2$/)])
    fontRequests.length = 0
    await page.goto('/editor/docs?doc=manual#规则细节', { waitUntil: 'domcontentloaded' })
    await expect(page).not.toHaveURL(/doc=/)
    await expect(page.locator('h4#规则细节')).toBeVisible()
    await expect(selector.getByRole('button', { name: '五线谱', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(async () => {
      const heading = (await page.locator('h4#规则细节').boundingBox())!
      const header = (await page.locator('.top-nav').boundingBox())!
      expect(heading.y).toBeGreaterThanOrEqual(header.y + header.height)
    }).toPass()
    expect(fontRequests).toEqual([expect.stringMatching(/NotoSansSC-Regular-.*\.woff2$/)])
  })

})

for (const notation of ['movable', 'staff']) {
  test(`native printing includes deferred ${notation} examples before the print snapshot`, async ({ page }) => {
    await page.addInitScript(notation => {
      localStorage.setItem('m3n:document-notation-mode', notation)
      const Observer = window.IntersectionObserver
      window.IntersectionObserver = class extends Observer {
        observe(target: Element) {
          if (target.matches('.document-example') && document.querySelector('.document-example') !== target) return
          super.observe(target)
        }
      }
    }, notation)
    await page.goto('/editor/docs?doc=manual', { waitUntil: 'networkidle' })
    await expect(page.locator('.document-example .score-paper svg')).toHaveCount(1)
    await expect(page.locator('.document-example .score-paper svg').first()).toHaveAttribute('viewBox', /^0 0 600 /)
    const measure = page.locator('.document-example .score-paper svg .measure').first()
    const frame = page.locator('.document-example .score-paper svg').first()
    expect((await measure.boundingBox())!.width).toBeLessThan((await frame.boundingBox())!.width / 2)
    await page.evaluate(() => {
      window.addEventListener('beforeprint', () => {
        const scores = [...document.querySelectorAll('.document-example-print svg')]
        document.documentElement.dataset.printWidth = String(scores.every(svg => svg.getAttribute('viewBox')?.startsWith('0 0 600 ')))
        document.documentElement.dataset.printedExamples = String(scores.length)
        document.documentElement.dataset.printOverflow = String(scores.some(svg => {
          const bounds = svg.getBoundingClientRect()
          const parent = svg.parentElement!.getBoundingClientRect()
          const measure = svg.querySelector('.measure')!.getBoundingClientRect()
          return bounds.width > parent.width + 1 || measure.width >= bounds.width / 2
        }))
      })
    })
    await page.emulateMedia({ media: 'print' })
    await page.pdf()
    await expect(page.locator('html')).toHaveAttribute('data-print-width', 'true')
    expect(await page.locator('html').getAttribute('data-printed-examples')).toBe(String(await page.locator('.document-example').count()))
    await expect(page.locator('html')).toHaveAttribute('data-print-overflow', 'false')
    await expect(page.locator('.document-example-print')).toHaveCount(0)
    await expect(page.locator('.document-example .score-paper svg')).toHaveCount(1)
  })
}
