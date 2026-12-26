// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { SCALE_DEGREE_COLORS } from './scale-degree-colors'
import { downloadScorePng } from './score-png'
import { parseM3NDocument } from '@m3n/notation'
const mocks = vi.hoisted(() => ({ render: vi.fn(), frame: vi.fn(), canvas: vi.fn(), download: vi.fn() }))
vi.mock('./render-score', () => ({ renderScoreImage: mocks.render }))
vi.mock('@m3n/score-renderer/view', async original => ({
  encodeScorePng: (await original<typeof import('@m3n/score-renderer/view')>()).encodeScorePng,
  downloadBlob: mocks.download, renderScoreCanvas: mocks.canvas, frameScoreImage: mocks.frame, scoreFileName: (title: string) => title,
}))
afterEach(() => vi.resetAllMocks())
const score = () => parseM3NDocument('{title="图片"}{4/4}\nN: 1 2 3 4 |||')
const settings = { width: 600, paged: true }

it('downloads one continuous PNG directly with the displayed settings', async () => {
  const doc = score(), signal = new AbortController().signal, pages = [{}]
  const framed = { viewBox: { baseVal: { width: 672 } } }, blob = new Blob(['png'], { type: 'image/png' })
  mocks.render.mockResolvedValue(pages); mocks.frame.mockReturnValue(framed)
  mocks.canvas.mockResolvedValue({ toBlob: (callback: (blob: Blob) => void) => callback(blob) })
  await downloadScorePng(doc, '图片', 'https://example.com/', settings, signal)
  expect(mocks.canvas).toHaveBeenCalledExactlyOnceWith(framed, 672, 4, signal)
  expect(mocks.render).toHaveBeenCalledExactlyOnceWith(doc, settings, signal)
  expect(mocks.frame).toHaveBeenCalledExactlyOnceWith(pages, .06, 'https://example.com/')
  expect(mocks.download).toHaveBeenCalledExactlyOnceWith(blob, '图片.png')
})

it.each([true, false])('exports numbered digits and staff noteheads with degree colors set to %s', async degreeColors => {
  const framed = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  Object.defineProperty(framed, 'viewBox', { value: { baseVal: { width: 672 } } })
  framed.innerHTML = '<text data-m3n-degree="1" fill="#000">1</text><g data-m3n-degree="5"><text fill="#000">♪</text></g><text fill="#000">0</text>'
  mocks.render.mockResolvedValue([{}])
  mocks.frame.mockReturnValue(framed)
  mocks.canvas.mockResolvedValue({ toBlob: (callback: (blob: Blob) => void) => callback(new Blob()) })
  await downloadScorePng(score(), '图片', '', { ...settings, degreeColors }, new AbortController().signal)
  expect([...framed.querySelectorAll('text')].map(node => node.getAttribute('fill'))).toEqual([
    degreeColors ? SCALE_DEGREE_COLORS[1] : '#000',
    degreeColors ? SCALE_DEGREE_COLORS[5] : '#000',
    '#000',
  ])
})

it('never downloads an image after navigation cancels the task', async () => {
  const controller = new AbortController()
  mocks.render.mockResolvedValue([{}]); mocks.frame.mockReturnValue({ viewBox: { baseVal: { width: 600 } } })
  mocks.canvas.mockImplementation(async () => { controller.abort(); return {} })
  await expect(downloadScorePng(score(), '图片', '', settings, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(mocks.download).not.toHaveBeenCalled()
})
