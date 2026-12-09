// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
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

it('never downloads an image after navigation cancels the task', async () => {
  const controller = new AbortController()
  mocks.render.mockResolvedValue([{}]); mocks.frame.mockReturnValue({ viewBox: { baseVal: { width: 600 } } })
  mocks.canvas.mockImplementation(async () => { controller.abort(); return {} })
  await expect(downloadScorePng(score(), '图片', '', settings, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(mocks.download).not.toHaveBeenCalled()
})
