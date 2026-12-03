// @vitest-environment jsdom
import '../../tools/test-dialog-setup'
import { act, createElement, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import type { ScoreRenderInput } from '../lib/render-score'
import type { ScoreControls } from './ScoreControls'
import { ScoreRenderer } from './ScoreRenderer'
import { ResourceLoadingHost } from './ResourceLoadingDialog'

const mocks = vi.hoisted(() => ({ render: vi.fn(), controls: vi.fn() }))
vi.mock('../lib/render-score', () => ({ renderScoreInto: mocks.render }))
vi.mock('./ScoreControls', () => ({ ScoreControls: (props: unknown) => { mocks.controls(props); return null } }))
vi.mock('../lib/score-zoom', () => ({ attachScoreZoom: () => ({ destroy() {}, reset() {} }) }))
vi.mock('../hooks/usePagedReaderLayout', () => ({ usePagedReaderLayout() {} }))

let host: HTMLDivElement, root: Root
let pending: { input: ScoreRenderInput; finish: (width: number) => void; markupAtStart: string }[]
const controls = () => mocks.controls.mock.lastCall![0] as ComponentProps<typeof ScoreControls>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const storage = new Map<string, string>([['m3n:notation-mode', 'movable']])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
  mocks.controls.mockClear()
  mocks.render.mockReset()
  pending = []
  mocks.render.mockImplementation((paper: HTMLElement, input: ScoreRenderInput) => new Promise(resolve => {
    pending.push({
      input,
      markupAtStart: paper.innerHTML,
      finish: width => {
        if (!input.signal?.aborted) {
          paper.innerHTML = `<svg data-width="${width}"></svg>`
          paper.dataset.selectedWidth = String(width)
        }
        resolve({ width, message: '' })
      },
    })
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function openScore() {
  const { score, interaction } = analyzeM3N('1=C\n4/4\n1 2 3 4 |')
  await act(async () => root.render(createElement(ScoreRenderer, { scoreDocument: score, sourceMap: interaction.sourceMap })))
  await act(async () => pending[0].finish(600))
}

it.each(['movable', 'staff'] as const)('updates a slow font dialog through %s layout until rendering finishes', async notationMode => {
  vi.useFakeTimers()
  const { score, interaction } = analyzeM3N('1=C\n4/4\n1 2 3 4 |')
  await act(async () => root.render(createElement('div', null,
    createElement(ResourceLoadingHost),
    createElement(ScoreRenderer, { scoreDocument: score, sourceMap: interaction.sourceMap, notationMode }))))
  await act(async () => pending[0].input.onPhase?.('loading-fonts'))
  act(() => vi.advanceTimersByTime(350))
  const dialog = document.querySelector('dialog[open]')!
  expect(dialog.textContent).toContain('正在准备乐谱字体')
  await act(async () => pending[0].input.onPhase?.('layout'))
  act(() => vi.advanceTimersByTime(500))
  expect(document.querySelector('dialog[open]')).toBe(dialog)
  expect(dialog.textContent).toContain('正在排版乐谱')
  expect(dialog.textContent).not.toContain('正在准备乐谱字体')
  await act(async () => pending[0].finish(600))
  act(() => vi.advanceTimersByTime(150))
  expect(document.querySelector('dialog')).toBeNull()
})

it('does not open a resource dialog for cached resources followed by long layout', async () => {
  vi.useFakeTimers()
  const { score, interaction } = analyzeM3N('1=C\n4/4\n1 2 3 4 |')
  await act(async () => root.render(createElement('div', null,
    createElement(ResourceLoadingHost),
    createElement(ScoreRenderer, { scoreDocument: score, sourceMap: interaction.sourceMap }))))
  act(() => vi.advanceTimersByTime(100))
  await act(async () => pending[0].input.onPhase?.('layout'))
  act(() => vi.advanceTimersByTime(1000))
  expect(document.querySelector('dialog')).toBeNull()
  await act(async () => pending[0].finish(600))
})

it('clears each previous notation before starting width selection and draws once at the selected width', async () => {
  await openScore()
  const paper = host.querySelector<HTMLElement>('.score-paper')!
  for (const [index, mode, width] of [[1, 'staff', 648], [2, 'movable', 612]] as const) {
    expect(paper.querySelector('svg')).not.toBeNull()
    await act(async () => controls().onNotationModeChange(mode))
    expect(paper.innerHTML).toBe('')
    expect(paper.dataset.selectedWidth).toBeUndefined()
    expect(pending[index].markupAtStart).toBe('')
    expect(pending[index].input).toMatchObject({ autoWidth: true, width: undefined, notationMode: mode })
    await act(async () => pending[index].finish(width))
    expect(paper.querySelector('svg')?.getAttribute('data-width')).toBe(String(width))
    expect(controls().width).toBe(width)
    expect(mocks.render).toHaveBeenCalledTimes(index + 1)
  }
})

it('cancels a pending notation switch so its result cannot restore the discarded drawing or width', async () => {
  await openScore()
  await act(async () => controls().onNotationModeChange('staff'))
  await act(async () => controls().onNotationModeChange('movable'))
  expect(pending[1].input.signal?.aborted).toBe(true)
  await act(async () => pending[1].finish(720))
  const paper = host.querySelector<HTMLElement>('.score-paper')!
  expect(paper.innerHTML).toBe('')
  expect(controls().width).toBe(600)
  await act(async () => pending[2].finish(600))
  expect(controls().width).toBe(600)
  expect(paper.querySelectorAll('svg')).toHaveLength(1)
  expect(mocks.render).toHaveBeenCalledTimes(3)
})

it.each(['movable', 'staff'] as const)('updates diagnostic overlays without re-engraving %s notation', async notationMode => {
  localStorage.setItem('m3n:notation-mode', notationMode)
  const { score, interaction } = analyzeM3N('{1/4}\nN: 1 |||')
  const show = (invalidMeasureIds: string[]) => root.render(createElement(ScoreRenderer, { scoreDocument: score, sourceMap: interaction.sourceMap, invalidMeasureIds }))
  await act(async () => show([]))
  const latest = pending.at(-1)!
  // A diagnostic can arrive while engraving is still pending.
  const calls = mocks.render.mock.calls.length
  await act(async () => show(['m3n-measure-1-1']))
  expect(latest.input.signal?.aborted).toBe(false)
  expect(mocks.render).toHaveBeenCalledTimes(calls)
  const finish = latest.finish
  latest.finish = width => {
    finish(width)
    const paper = host.querySelector('.score-paper')!
    paper.querySelector('svg')!.innerHTML = '<g class="measure" id="m3n-measure-1-1" data-m3n-ink-bounds="0 0 100 40"></g>'
  }
  await act(async () => latest.finish(600))
  const measure = host.querySelector('g.measure')!
  expect(measure.querySelector('.measure-error-highlight')).not.toBeNull()
  await act(async () => show([]))
  expect(measure.querySelector('.measure-error-highlight')).toBeNull()
  expect(mocks.render).toHaveBeenCalledTimes(calls)
})

it.each(['movable', 'staff'] as const)('reselects %s width without lyrics while retaining the source and restores lyrics on demand', async notationMode => {
  localStorage.setItem('m3n:notation-mode', notationMode)
  const analysis = analyzeM3N('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |||\nL: 春风吹来 山花绽放')
  await act(async () => root.render(createElement(ScoreRenderer, {
    scoreDocument: analysis.score, semantics: analysis.semantics, sourceMap: analysis.interaction.sourceMap, fitPagedToViewport: true,
  })))
  await act(async () => pending[0].finish(620))
  await act(async () => controls().onShowLyricsChange!(false))
  expect(pending[1].input.autoWidth).toBe(true)
  expect(pending[1].input.scoreDocument.lyrics).toEqual([])
  expect(pending[1].input.scoreDocument.parts).toBe(analysis.score.parts)
  expect(analysis.score.lyrics).not.toHaveLength(0)
  expect(pending[1].input.semantics).not.toBe(analysis.semantics)
  await act(async () => pending[1].finish(580))
  expect(controls().width).toBe(580)
  await act(async () => controls().onShowLyricsChange!(true))
  expect(pending[2].input.autoWidth).toBe(true)
  expect(pending[2].input.scoreDocument).toBe(analysis.score)
  await act(async () => pending[2].finish(620))
})

it('defaults expression on and persists its toggle without starting another layout', async () => {
  await openScore()
  expect(controls().dynamicsEnabled).toBe(true)
  const count = mocks.render.mock.calls.length
  await act(async () => controls().onDynamicsChange(false))
  expect(controls().dynamicsEnabled).toBe(false)
  expect(localStorage.getItem('m3n:dynamics-enabled')).toBe('0')
  expect(mocks.render).toHaveBeenCalledTimes(count)
  await act(async () => controls().onDynamicsChange(true))
  expect(localStorage.getItem('m3n:dynamics-enabled')).toBe('1')
  expect(mocks.render).toHaveBeenCalledTimes(count)
})
