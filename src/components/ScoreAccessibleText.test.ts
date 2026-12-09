// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { describeAccessibleScore } from '../lib/score-accessibility'
import { ScoreAccessibleText } from './ScoreAccessibleText'

describe('accessible reading structure', () => {
  it('opens and closes the reading text through its accessible toggle', () => {
    const host = document.createElement('div')
    const root: Root = createRoot(host)
    act(() => root.render(createElement(ScoreAccessibleText, {
      text: describeAccessibleScore(parseM3NDocument('{2/4}\nN: 1 |||')),
    })))
    const toggle = host.querySelector<HTMLButtonElement>('.score-accessible-toggle')!
    const content = host.querySelector<HTMLElement>(`#${toggle.getAttribute('aria-controls')}`)!
    expect(content.childElementCount).toBe(1)
    act(() => toggle.click())
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(content.hidden).toBe(false)
    expect(content.querySelector('.score-accessible-measure p')?.textContent).toContain('音级1')
    act(() => toggle.click())
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(content.hidden).toBe(true)
    act(() => root.unmount())
  })

  it('offers expandable reading and escaped text without live announcements or per-note tab stops', () => {
    const html = renderToStaticMarkup(createElement(ScoreAccessibleText, {
      text: describeAccessibleScore(parseM3NDocument('{title="曲谱 <示例>"}{2/4}\nN: 1 2 |||\nL: 春天')),
    }))
    expect(html).toContain('class="score-accessible-text"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('>无障碍读谱</button>')
    expect(html).not.toContain('<details')
    expect(html).not.toContain('<ol>')
    expect(html).toContain('曲谱 &lt;示例&gt;')
    expect(html).not.toMatch(/aria-hidden|aria-live|tabindex|display:none|role="img"|<select|<svg|<details open/)
  })
  it('keeps incomplete editor input from breaking the reader', () => {
    const score = parseM3NDocument('{title="尚未写完"}\nN: (')
    const html = renderToStaticMarkup(createElement(ScoreAccessibleText, { text: describeAccessibleScore(score) }))
    expect(html).toContain('尚未写完，无障碍读谱')
    expect(html).not.toContain('<li>')
  })
})
