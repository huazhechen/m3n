import {test, expect} from './fixtures'
import {waitForEditor} from './editor-state'

test('plain text measures support native folding without exposing the score graphics',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.addInitScript(() => {
    const source = '{title="Accessible score"}{key=C}{4/4}\nN: ' + Array.from({ length: 22 }, (_, index) =>
      `${index === 15 ? '{key=D}' : ''}1 2 3 4${index === 21 ? ' |||' : ' |'}`).join(' ') + '\nL1: 春夏秋冬\nL2: 春夏秋冬'
    localStorage.setItem('m3n:local-scores', JSON.stringify([{ id: 'local-accessibility', source, createdAt: '2026-11-16T00:00:00Z' }]))
  })
  await page.goto('/scores/local-accessibility', { waitUntil: 'domcontentloaded' })
  await waitForEditor(page)
  const reading=page.getByRole('region',{name:'Accessible score，无障碍读谱',exact:true})
  const entry=reading.getByText('无障碍读谱',{exact:true})
  await expect(reading.locator('.score-accessible-measure > summary').first()).not.toBeVisible()
  await entry.focus()
  await page.keyboard.press('Enter')
  const measures=reading.locator('.score-accessible-measure')
  await expect(measures).toHaveCount(22)
  const twentieth=measures.nth(19)
  await twentieth.locator('summary').click()
  await expect(twentieth.locator('p').first()).toBeVisible()
  await expect(measures.first().locator('p').first()).not.toBeVisible()
  // The next native keyboard stop is the next measure, with notes remaining text.
  await page.keyboard.press('Tab')
  await expect(measures.nth(20).locator('summary')).toBeFocused()
  const snapshot=await reading.ariaSnapshot()
  expect(snapshot).toContain('paragraph: 第1拍')
  expect(snapshot).not.toMatch(/img|图像/)
  await expect(page.locator('.score-paper')).toHaveAttribute('aria-hidden','true')
  expect(await page.locator('.score-paper').ariaSnapshot()).toBe('')
  await expect(reading.locator('select, button:not(.score-accessible-toggle), svg, [tabindex], [aria-live]')).toHaveCount(0)
})
