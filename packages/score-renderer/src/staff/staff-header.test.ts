// @vitest-environment jsdom
import { parseM3NDocument } from '@m3n/notation'
import { expect, it, vi } from 'vitest'
import { staffHeader } from './staff-header.js'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { SvgGeometry, findAll, textContent, textMeasurer, xml } from './layout-svg.js'

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)

it.each([320, 720])('merges identical lyricist and composer in the staff header at %s px', width => {
  const score = parseM3NDocument('{title="喜欢你"}{singer="陈洁仪"}{lyricist="梁文福"}{composer="梁文福"}\nN: 1 2 3 4 |||')
  const holder = document.createElement('div')
  holder.innerHTML = `<svg>${xml(staffHeader(score, width, textMeasurer()).node)}</svg>`
  const texts = [...holder.querySelectorAll('text')].map(node => node.textContent)
  expect(texts.filter(text => text === '梁文福 词曲')).toHaveLength(1)
  expect(texts).not.toContain('梁文福 作词')
  expect(texts).not.toContain('梁文福 作曲')
  expect(texts).toContain('陈洁仪 演唱')
})

it('repositions shared header blocks with N, reusing text metrics and ignoring S', () => {
  const score = { ...parseM3NDocument('N: 1 2 3 4 |||'), title: 'Title', subtitle: 'Subtitle' }
  const measure = vi.fn((value: string, size: number) => ({ width: value.length * size / 2,
    left: 0, right: value.length * size / 2, ascent: size * .8, descent: size * .2 }))
  const header = staffHeader(score, 720, measure)
  const gapAt = (gap: number) => {
    const { node } = header.atRowGap(gap), geometry = new SvgGeometry(node, measure)
    const title = findAll(node, child => child.tagName === 'text' && textContent(child) === 'Title')[0]!
    const subtitle = findAll(node, child => child.tagName === 'text' && textContent(child) === 'Subtitle')[0]!
    return geometry.ink(subtitle).top - geometry.ink(title).bottom
  }
  for (const gap of [12, 17.125, 24, 32, 36])
    expect(header.heightAtGap(gap)).toBe(header.atRowGap(gap).height)
  expect(gapAt(18)).toBeCloseTo(6)
  expect(gapAt(36)).toBeCloseTo(12)
  const before = measure.mock.calls.length
  header.atRowGap(27)
  expect(measure.mock.calls.length).toBe(before)
  const previous = scoreLayoutConfig.staff.space
  try {
    const original = xml(header.atRowGap(27).node)
    scoreLayoutConfig.staff.space = 9
    expect(xml(header.atRowGap(27).node)).toBe(original)
  } finally { scoreLayoutConfig.staff.space = previous }
})

it.each([12, 24, 36])('reserves the full title band above all credits at gap %i', gap => {
  for (const singer of ['', '{singer="甲"}']) {
    const score = parseM3NDocument('{title="晨光"}' + singer + '{lyricist="乙"}{composer="丙"}\nN: 1 2 3 4 |')
    const measure = textMeasurer()
    const header = staffHeader(score, 640, measure)
    const { node, height } = header.atRowGap(gap)
    expect(header.heightAtGap(gap)).toBe(height)
    const geometry = new SvgGeometry(node, measure)
    const title = geometry.ink(findAll(node, n => n.attributes['data-m3n-role'] === 'title')[0]!)
    const [first, last] = findAll(node, n => n.attributes['text-anchor'] === 'end').map(n => geometry.ink(n))
    expect(first!.top).toBeCloseTo(title.bottom, 3)
    expect(height).toBeCloseTo(last!.bottom, 3)
    expect(last!.top - first!.bottom).toBeCloseTo(gap / 6, 3)
  }
})

it('moves the whole credit block clear of wrapped central text', () => {
  const score = parseM3NDocument('{title="标题标题标题标题标题标题标题标题"}{singer="演唱者演唱者演唱者"}{composer="作曲者作曲者"}{lyricist="作词者作词者"}\nN: 1 2 3 4 |')
  const measure = textMeasurer()
  const { node, height } = staffHeader(score, 180, measure).atRowGap(24)
  const geometry = new SvgGeometry(node, measure)
  const texts = findAll(node, n => n.tagName === 'text')
  const credits = texts.filter(n => n.attributes['text-anchor'] === 'end').map(n => geometry.ink(n))
  const center = texts.filter(n => n.attributes['text-anchor'] === 'middle').map(n => geometry.ink(n))
  expect(center.length).toBeGreaterThan(2)
  expect(credits.length).toBeGreaterThanOrEqual(2)
  for (const row of credits) for (const box of center)
    if (row.left < box.right + 8) expect(row.top).toBeGreaterThanOrEqual(box.bottom + 4 - .001)
  expect(credits.at(-1)!.bottom).toBeCloseTo(height, 3)
})

it.each([12, 24, 36])('clears overlapping title ink without separating credit rows at gap %i', gap => {
  const score = parseM3NDocument('{title="春风吹过山谷"}{lyricist="甲乙丙丁戊己"}{composer="乙"}\nN: 1 2 3 4 |')
  const measure = textMeasurer()
  const header = staffHeader(score, 288, measure)
  const { node, height } = header.atRowGap(gap)
  const geometry = new SvgGeometry(node, measure)
  const title = geometry.ink(findAll(node, n => n.attributes['data-m3n-role'] === 'title')[0]!)
  const [first, last] = findAll(node, n => n.attributes['text-anchor'] === 'end').map(n => geometry.ink(n))
  expect(first!.left).toBeLessThan(title.right)
  expect(first!.top - title.bottom).toBeCloseTo(gap / 3, 3)
  expect(last!.top - first!.bottom).toBeCloseTo(gap / 6, 3)
  expect(header.heightAtGap(gap)).toBe(height)
})
