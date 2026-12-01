// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { scoreNumberedFontCost } from '@m3n/numbered-notation/layout-quality'
import { buildOnlineScorebook, type ScorebookProgress } from './online-scorebook'

const mocks = vi.hoisted(() => ({
  load: vi.fn(), prepare: vi.fn(), prepared: vi.fn(), solo: vi.fn(), shared: vi.fn(), choose: vi.fn(), quality: vi.fn(), inspect: vi.fn(),
  plan: { title: '测试谱集', contents: { rowHeightEm: 1.25 }, page: { width: 794, height: 1123 },
    sections: [{ id: 'basics', title: '第一章', reorderForSharing: false }],
    entries: [
      { file: 'first.m3n', title: '<第一曲>', section: 'basics', sharePage: true },
      { file: 'second.m3n', title: '第二曲', section: 'basics', sharePage: true },
    ] },
}))
vi.mock('../../config/scorebook/editorial-plan.json', () => ({ default: mocks.plan }))
vi.mock('@m3n/numbered-notation/audit', () => ({ inspectScorePages: mocks.inspect }))
vi.mock('./samples', () => ({
  presetScores: [{ slug: 'second', sourcePath: 'second.m3n', preferredWidth: 680 }, { slug: 'first', sourcePath: 'first.m3n', preferredWidth: 680 }],
  loadPresetScore: mocks.load,
  preparePresetScores: async () => {},
}))
vi.mock('@m3n/numbered-notation', () => ({
  NumberedTextMeasurementCache: class {}, NumberedLayoutTask: class {},
  numberedLayoutQuality: mocks.quality,
  prepareNumberedNotationFonts: mocks.prepare,
  PreparedNumberedNotationScore: class {
    static measure(document: { title: string }, options: { width: number }) { return new this(document, options) }
    pageCount = 1
    systemCount = 1
    title: string
    width: number
    quality: { pageCount: number; totalCost: number }
    constructor(document: { title: string }, options: { width: number }) {
      this.title = document.title; this.width = options.width
      this.quality = mocks.quality(document, options)
      mocks.prepared(document, options)
    }
    continuousHeight() { return 200 }
    renderContinuous() { return [markup] }
    renderPaged() { return mocks.solo(this.title, this.width) }
  },
  renderSharedPreparedNumberedNotationScores: mocks.shared,
}))
const markup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 200" data-engine="m3n"><text data-m3n-role="title" text-anchor="middle">Title</text></svg>'
const textLength = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getComputedTextLength')
beforeAll(() => Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', { configurable: true, value() { return (this.textContent?.length ?? 0) * Number(this.getAttribute('font-size') ?? 1) } }))
afterAll(() => { if (textLength) Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', textLength); else Reflect.deleteProperty(SVGElement.prototype, 'getComputedTextLength') })
const viewBox = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'viewBox')
beforeAll(() => Object.defineProperty(SVGElement.prototype, 'viewBox', { configurable: true, get() {
  const [x, y, width, height] = (this.getAttribute('viewBox') ?? '').split(/\s+/).map(Number)
  return { baseVal: { x, y, width, height } }
} }))
afterAll(() => { if (viewBox) Object.defineProperty(SVGElement.prototype, 'viewBox', viewBox); else Reflect.deleteProperty(SVGElement.prototype, 'viewBox') })
function layouts() {
  mocks.inspect.mockReturnValue({ outside: [], overlaps: [] })
  mocks.quality.mockImplementation((_doc, { width }) => ({ pageCount: 1, totalCost: scoreNumberedFontCost(width) }))
  mocks.choose.mockResolvedValue(600)
  mocks.load.mockImplementation(async (slug: string) => `{title="${slug}"}{4/4}\nN: 1 2 3 4 |||`)
  mocks.shared.mockReturnValue({ markup: [markup, markup], scoreGap: 200 })
  mocks.solo.mockReturnValue([markup])
}
afterEach(() => { vi.resetAllMocks(); mocks.plan.entries[0].sharePage = true; document.body.replaceChildren() })

describe('online scorebook with per-run layout reuse', () => {
  it('uses current automatic and shared widths, sharing complete scores with the same contents page', async () => {
    layouts()
    const result = await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    expect(mocks.prepared).toHaveBeenCalledTimes(44)
    expect(new Set(mocks.prepared.mock.calls.map(call => call[1].width))).toEqual(new Set(Array.from({ length: 21 }, (_, index) => 540 + index * 5)))
    for (const title of ['first', 'second']) {
      const documents = mocks.prepared.mock.calls.map(([score]) => score).filter(score => score.title === title)
      expect(documents.every(score => score === documents[0])).toBe(true)
    }
    expect(new Set(mocks.prepared.mock.calls.map(([, options]) => options.textMeasurementCache)).size).toBe(1)
    expect(new Set(mocks.prepared.mock.calls.filter(([, options]) => options.layoutTask).map(([, options]) => options.layoutTask)).size).toBe(4)
    expect(mocks.shared).toHaveBeenCalledWith([expect.objectContaining({ title: 'first', width: 540 }), expect.objectContaining({ title: 'second', width: 540 })])
    expect(result.scoreCount).toBe(2)
    expect(result.measurementTimings.scores).toHaveLength(2)
    expect(result.measurementTimings.scores.every(score => score.candidates.length === 21)).toBe(true)
    expect(result.measurementTimings.stages.measurementMs).toBeGreaterThan(0)
    expect(result.measurementTimings.totalMs).toBeGreaterThanOrEqual(result.measurementTimings.stages.measurementMs)
    expect(result.sharedPages).toBe(1)
    expect(result.pages).toHaveLength(3)
    expect(result.pages[1].textContent).toBe('目录第一章<第一曲>3第二曲3')
    expect(result.pages[1].querySelector('第一曲')).toBeNull()
    expect([...result.pages[2].querySelectorAll('[data-score-slug]')].map(svg => (svg as SVGSVGElement).dataset.scoreSlug)).toEqual(['first', 'second'])
    expect(result.pages[2].querySelector('a')?.getAttribute('href')).toBe('https://score.cheesefans.com/scores/first')
    const placed = result.pages[2].querySelectorAll(':scope > svg')
    expect(Number(placed[1].getAttribute('y'))).toBeCloseTo((12 + (200 + 200) * 186 / 540) * 96 / 25.4)
    expect(mocks.inspect).not.toHaveBeenCalled()
    expect(document.body.children).toHaveLength(0)
  })

  it('finishes installing all score fonts before measuring the first candidate', async () => {
    layouts()
    const progress: ScorebookProgress[] = []
    mocks.prepared.mockImplementation(() => {
      expect(mocks.load).toHaveBeenCalledTimes(2)
      expect(mocks.prepare).toHaveBeenCalledTimes(3)
      expect(mocks.prepare.mock.calls.slice(1).map(([score]) => score.title)).toEqual(['first', 'second'])
      expect(progress.filter(value => value.phase === 'preparing').at(-1)).toMatchObject({ completed: 2, total: 2 })
    })
    const result = await buildOnlineScorebook(new AbortController().signal, value => progress.push(value), { notationMode: 'movable' })
    expect(progress.filter(value => value.phase === 'preparing').map(value => value.completed)).toEqual([0, 0, 1, 1, 2])
    expect(progress.find(value => value.phase === 'measuring')).toMatchObject({ completed: 0, total: 2, title: '<第一曲>' })
    const measured = progress.filter(value => value.phase === 'measuring')
    expect(measured.every((value, index) => value.completed <= value.total &&
      (index === 0 || value.completed >= measured[index - 1].completed))).toBe(true)
    expect(result.measurementTimings.stages.fontPreparationMs).toBeGreaterThan(0)
  })

  it('honors no-sharing anchors and keeps the automatic solo width', async () => {
    layouts(); mocks.plan.entries[0].sharePage = false
    const result = await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    expect(result.sharedPages).toBe(0)
    expect(result.pages).toHaveLength(4)
    expect(mocks.shared).not.toHaveBeenCalled()
    expect(mocks.solo).toHaveBeenCalledWith('first', 540)
    expect(result.pages[1].textContent).toBe('目录第一章<第一曲>3第二曲4')
  })

  it('applies measure-number preferences to every candidate and shared score', async () => {
    layouts()
    await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable', measureNumbers: true })
    expect(mocks.prepared.mock.calls.every(([, options]) => options.measureNumbers === true)).toBe(true)
    expect(mocks.shared).toHaveBeenCalledOnce()
  })

  it('uses the same quality winner for solo and shared pages, and excludes unsafe candidates', async () => {
    layouts()
    mocks.quality.mockImplementation((_doc, { width }) => ({ pageCount: 1, totalCost: scoreNumberedFontCost(width) + (width === 600 ? 0 : 1) }))
    await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    expect(mocks.shared).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ width: 600 })]))
    mocks.plan.entries[0].sharePage = false
    mocks.solo.mockClear()
    await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    expect(mocks.solo).toHaveBeenLastCalledWith('second', 600)
    mocks.inspect.mockImplementation(() => ({ outside: ['ink'], overlaps: [] }))
    await expect(buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable', auditLayout: true })).rejects.toThrow('排版候选')
  })

  it('measures the full shared grid independently from each solo winner', async () => {
    layouts()
    mocks.quality.mockImplementation((_doc, { width }) => ({ pageCount: 1,
      totalCost: width === 720 ? 1 : width === 605 ? 1.5 : width === 600 ? 2 : 3 }))
    const result = await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    expect(mocks.shared).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ title: 'first', width: 605 }), expect.objectContaining({ title: 'second', width: 605 }),
    ]))
    const requests = result.measurementTimings.scores.flatMap(score => score.candidates.map(candidate => `${score.file}:${candidate.width}`))
    expect(new Set(requests).size).toBe(requests.length)
    mocks.plan.entries[0].sharePage = false
    await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    expect(mocks.solo).toHaveBeenCalledWith('first', 720)
    expect(mocks.solo).toHaveBeenCalledWith('second', 720)
  })

  it('starts from fresh sources and layouts on every export', async () => {
    layouts()
    await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    const result = await buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })
    expect(mocks.load).toHaveBeenCalledTimes(4)
    expect(mocks.prepared).toHaveBeenCalledTimes(88)
    expect(mocks.prepared.mock.calls[0][1].textMeasurementCache).not.toBe(mocks.prepared.mock.calls[44][1].textMeasurementCache)
    expect(mocks.shared).toHaveBeenCalledTimes(2)
    expect(result.pages).toHaveLength(3)
  })

  it('aborts during layout without producing a partial book', async () => {
    layouts()
    const controller = new AbortController()
    mocks.prepared.mockImplementation(() => controller.abort())
    await expect(buildOnlineScorebook(controller.signal, () => {}, { notationMode: 'movable' })).rejects.toMatchObject({ name: 'AbortError' })
    expect(mocks.shared).not.toHaveBeenCalled()
    expect(mocks.solo).not.toHaveBeenCalled()
  })

  it('reports engine errors without returning an incomplete book', async () => {
    layouts()
    mocks.prepared.mockImplementation(() => { throw new Error('单个谱行高于页面') })
    await expect(buildOnlineScorebook(new AbortController().signal, () => {}, { notationMode: 'movable' })).rejects.toThrow('《<第一曲>》生成失败：没有可用的排版候选。')
    expect(mocks.shared).not.toHaveBeenCalled()
  })
})
