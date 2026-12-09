// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { scoreNumberedFontCost } from '@m3n/numbered-notation/layout-quality'
import type { ScoreDocument } from '@m3n/notation'
import { chooseNumberedScoreWidth, chooseStaffScoreWidth, renderScoreInto, renderScoreImage, type RenderPhase } from './render-score'

const { numberedQuality, measuredNumbered, measuredStaff } = vi.hoisted(() => ({ numberedQuality: vi.fn(), measuredNumbered: vi.fn(), measuredStaff: vi.fn() }))
const { prepareFonts, createScore, prepareNumbered } = vi.hoisted(() => ({ prepareFonts: vi.fn(), createScore: vi.fn(), prepareNumbered: vi.fn() }))
const { staffPageCount, staffLayoutInfo, prepareStaffTask, staffTaskUses, prepareStaff } = vi.hoisted(() => ({ staffPageCount: vi.fn(), staffLayoutInfo: vi.fn(), prepareStaffTask: vi.fn(async () => ({})), staffTaskUses: vi.fn(), prepareStaff: vi.fn() }))
vi.mock('@m3n/score-renderer/staff', () => ({
  prepareStaffMeasurementTask: prepareStaffTask,
  prepareStaffScore: prepareStaff,
}))
vi.mock('@m3n/numbered-notation/fonts', () => ({ prepareNumberedNotationFonts: prepareFonts }))
vi.mock('@m3n/numbered-notation', () => ({ prepareNumberedNotationFonts: prepareFonts, NumberedNotationScore: { create: createScore }, PreparedNumberedNotationScore: class { constructor(...args: unknown[]) { return prepareNumbered(...args) } }, NumberedTextMeasurementCache: class {}, NumberedLayoutTask: class {} }))
vi.mock('@m3n/numbered-notation/width-measurement', () => {
  const adapter = {
  measureNumberedWidth: (document: ScoreDocument, width: number, { settings, onPrepared }: { settings: Record<string, unknown>; onPrepared?: (prepared: unknown) => void }) => {
    const quality = numberedQuality(document, { ...settings, width, paged: true, pageMargin: settings.pageMargin ?? 0 })
    const prepared = measuredNumbered(width)
    if (prepared) onPrepared?.(prepared)
    return { candidate: { width, ...quality, rows: 1, outside: [], overlaps: [] } }
  },
  }
  return { ...adapter, prepareNumberedWidth: (document: ScoreDocument, width: number, options: Parameters<typeof adapter.measureNumberedWidth>[2]) => ({ rowCount: 1, lowerBound: () => 0, complete: () => adapter.measureNumberedWidth(document, width, options).candidate }) }
})

vi.mock('./score-accessibility', () => ({ describeAccessibleScore: () => '' }))
vi.mock('./score-reading-dom', () => ({ attachScoreReading: vi.fn(), preserveScoreReading: () => () => {} }))

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

describe('font and layout progress', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    prepareFonts.mockReset()
    createScore.mockReset()
  })

  it('finishes fonts and gives the layout message a paint before starting synchronous work', async () => {
    const fonts = deferred()
    const layout = deferred()
    prepareFonts.mockImplementation((_score, options) => { options.onLoading(); return fonts.promise })
    let paint: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { paint = callback; return 1 })
    const phases: RenderPhase[] = []
    const stop = new Error('stop before DOM rendering')
    createScore.mockImplementation(() => { throw stop })
    const result = renderScoreInto({} as HTMLElement, {
      scoreDocument: {} as ScoreDocument, paged: false,
      onPhase: phase => { phases.push(phase); if (phase === 'layout') layout.resolve() },
    })
    const rejected = expect(result).rejects.toBe(stop)
    await vi.waitFor(() => expect(phases.at(-1)).toBe('loading-fonts'))
    expect(createScore).not.toHaveBeenCalled()
    fonts.resolve()
    await layout.promise
    expect(phases).toEqual(['loading-library', 'loading-fonts', 'layout'])
    expect(createScore).not.toHaveBeenCalled()
    paint!(0)
    expect(createScore).not.toHaveBeenCalled()
    paint!(16)
    // requestAnimationFrame runs before paint; calculation must also wait for the next task.
    expect(createScore).not.toHaveBeenCalled()
    await rejected
    expect(createScore).toHaveBeenCalledOnce()
  })

  it('skips the font phase when preloaded fonts are already ready', async () => {
    prepareFonts.mockResolvedValue(undefined)
    const phases: RenderPhase[] = []
    const stop = new Error('stop before DOM rendering')
    createScore.mockImplementation(() => { throw stop })
    await expect(renderScoreInto({} as HTMLElement, {
      scoreDocument: {} as ScoreDocument, paged: false,
      onPhase: phase => phases.push(phase),
    })).rejects.toBe(stop)
    expect(phases).toEqual(['loading-library', 'layout'])
  })

  it('does not lay out a previous song when navigation aborts during the paint wait', async () => {
    const layout = deferred()
    const controller = new AbortController()
    let paint: FrameRequestCallback | undefined
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { paint = callback; return 1 })
    const result = renderScoreInto({} as HTMLElement, {
      scoreDocument: {} as ScoreDocument, paged: false, signal: controller.signal,
      onPhase: phase => { if (phase === 'layout') layout.resolve() },
    })
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' })
    await layout.promise
    controller.abort()
    paint!(0)
    expect(createScore).not.toHaveBeenCalled()
    paint!(16)
    await rejected
    expect(createScore).not.toHaveBeenCalled()
  })
})
vi.mock('@m3n/score-renderer/staff-measurement', () => {
  const adapter = {
  measureStaffWidth: async (_document: ScoreDocument, width: number, _settings: unknown, _signal: unknown, { task, candidatePolicy, onPrepared }: { task?: unknown; candidatePolicy?:unknown; onPrepared?: (render: unknown) => void } = {}) => {
    staffTaskUses(task,candidatePolicy)
    const prepared = measuredStaff(width)
    if (prepared) onPrepared?.(prepared)
    const info = staffLayoutInfo(width)
    const densities = info.lines.map((line: { minimum: number }) => line.minimum / info.availableWidth)
    const mean = densities.reduce((a: number, b: number) => a + b, 0) / densities.length
    const lineDensityVariation = Math.sqrt(densities.reduce((sum: number, density: number) => sum + (density - mean) ** 2, 0) / densities.length) / mean
    return { width, totalCost: info.totalCost, pageCount: staffPageCount(true, width), rows: info.lines.length, outside: [], overlaps: [], lineDensityVariation,
      lastLineSlack: 1 - info.lines.at(-1).target / info.availableWidth }
  },
  }
  return { ...adapter, prepareStaffWidth: async (document: ScoreDocument, width: number, settings: unknown, signal: unknown, options: Parameters<typeof adapter.measureStaffWidth>[4]) => ({ rowCount: 1, lowerBound: () => 0,
    complete: (candidatePolicy: unknown) => adapter.measureStaffWidth(document, width, settings, signal, { ...options, candidatePolicy }) }) }
})

describe('numbered automatic width margins', () => {
  it.each([['movable', 660]] as const)('searches using the selected %s notation', async (notationMode, expected) => {
    numberedQuality.mockReset()
    numberedQuality.mockImplementation((_document, { width }) => ({ pageCount: 1, totalCost: 100 + ((width - 660) / 10) ** 2 }))
    expect(await chooseNumberedScoreWidth({} as ScoreDocument, { notationMode })).toBe(expected)
  })

  it.each([undefined, 0, 32])('uses the display margin %s for every layout pass', async margin => {
    numberedQuality.mockReset()
    numberedQuality.mockImplementation((_document, { width, pageMargin }) => ({ pageCount: width >= (pageMargin === 32 ? 620 : 600) ? 2 : 3, totalCost: scoreNumberedFontCost(width) }))

    const selected = await chooseNumberedScoreWidth({} as ScoreDocument, { pageMargin: margin })

    expect(selected).toBe(margin === 32 ? 620 : 600)
    expect(numberedQuality.mock.calls.every(([, options]) => options.pageMargin === (margin ?? 0))).toBe(true)
    expect(numberedQuality.mock.calls.every(([, options]) => options.paged === true)).toBe(true)
    expect(new Set(numberedQuality.mock.calls.map(([, options]) => options.textMeasurementCache)).size).toBe(1)
    expect(new Set(numberedQuality.mock.calls.map(([, options]) => options.layoutTask)).size).toBe(1)
  })

  it('finds a better 5px break outside the best coarse width neighbourhood', async () => {
    numberedQuality.mockReset()
    numberedQuality.mockImplementation((_document, { width }) => ({ pageCount: 1,
      totalCost: width === 665 ? 2 : width === 700 ? 2.3
        : 4 + 4 * ((width - 540) / 240) ** 2 }))

    const selected = await chooseNumberedScoreWidth({} as ScoreDocument, {})

    expect(selected).toBe(665)
    expect(numberedQuality.mock.calls.some(([, options]) => options.width === 665)).toBe(true)
  })

  it('starts every independent selection with fresh preparation', async () => {
    numberedQuality.mockReset()
    numberedQuality.mockReturnValue({ pageCount: 1, totalCost: 0 })
    const score = {} as ScoreDocument
    await chooseNumberedScoreWidth(score, {})
    const first = numberedQuality.mock.calls.map(([, options]) => options.layoutTask)
    numberedQuality.mockClear()
    await chooseNumberedScoreWidth(score, {})
    const second = numberedQuality.mock.calls.map(([, options]) => options.layoutTask)
    expect(first.every(task => task === first[0])).toBe(true)
    expect(second.every(task => task === second[0])).toBe(true)
    expect(second[0]).not.toBe(first[0])
  })

  it('keeps the automatic width at least level 1 (540px) when narrower layouts fit', async () => {
    numberedQuality.mockReset()
    numberedQuality.mockReturnValue({ pageCount: 2, totalCost: 0 })

    const selected = await chooseNumberedScoreWidth({} as ScoreDocument, {})

    expect(selected).toBe(540)
    expect(numberedQuality.mock.calls.every(([, options]) => options.width >= 540 && options.width <= 720)).toBe(true)
  })

  it('prefers balanced three-row spacing over a short, uneven last row', async () => {
    numberedQuality.mockReset()
    numberedQuality.mockImplementation((_document, { width }) => width < 570
      ? { pageCount: 1, totalCost: scoreNumberedFontCost(width) + .5 }
      : width <= 580
        ? { pageCount: 1, totalCost: scoreNumberedFontCost(width) + .1 }
        : { pageCount: 1, totalCost: scoreNumberedFontCost(width) + .1 })

    const selected = await chooseNumberedScoreWidth({} as ScoreDocument, {})

    expect(selected).toBe(570)
  })

  it('never trades a page for a higher balance score', async () => {
    numberedQuality.mockReset()
    numberedQuality.mockImplementation((_document, { width }) => ({ pageCount: width < 600 ? 1 : 2, totalCost: scoreNumberedFontCost(width) }))

    const selected = await chooseNumberedScoreWidth({} as ScoreDocument, {})

    expect(selected).toBe(540)
  })

  it.each([[1.2, 540], [.2, 570]])('balances spacing and page cost with single-page spacing cost %s', async (spacingCost, expectedWidth) => {
    numberedQuality.mockReset()
    numberedQuality.mockImplementation((_document, { width }) => ({ pageCount: width < 570 ? 2 : 1, totalCost: scoreNumberedFontCost(width) + (width < 570 ? 0 : spacingCost) }))

    const selected = await chooseNumberedScoreWidth({} as ScoreDocument, {})

    expect(selected).toBe(expectedWidth)
  })
})

describe('staff automatic width range', () => {
  afterEach(() => { prepareStaffTask.mockClear(); staffTaskUses.mockClear() })
  it.each([510, 590, 640])('refines the ten levels at 5px steps when the required width is %s', async requiredWidth => {
    staffPageCount.mockReset()
    staffPageCount.mockImplementation((_paged, width) => width >= requiredWidth ? 2 : 3)
    staffLayoutInfo.mockImplementation(width => ({ pageCount: width >= requiredWidth ? 2 : 3, totalCost: scoreNumberedFontCost(width), availableWidth: width,
      lines: [{ minimum: width * 0.6, target: width }, { minimum: width * 0.7, target: width }] }))

    const selected = await chooseStaffScoreWidth({} as ScoreDocument, {})

    expect(selected).toBe(Math.max(540, Math.ceil(requiredWidth / 5) * 5))
    expect(prepareStaffTask).toHaveBeenCalledOnce()
    const task = await prepareStaffTask.mock.results[0]!.value
    expect(staffTaskUses.mock.calls.length).toBeGreaterThan(1)
    expect(staffTaskUses.mock.lastCall![1]).toEqual({widthBound:{width:selected,quality:expect.any(Number)}})
    expect(staffTaskUses.mock.calls.every(([used]) => used === task)).toBe(true)
    expect(staffPageCount.mock.calls.every(([paged, width]) => paged && width >= 540 && width <= 720)).toBe(true)
  })

  it('finds a staff break outside the best coarse neighbourhood on the full grid', async () => {
    staffPageCount.mockReset()
    staffPageCount.mockReturnValue(2)
    staffLayoutInfo.mockImplementation(width => ({ availableWidth: width,
      totalCost: width === 665 ? 2.1 : width === 700 ? 3.1 : 5,
      lines: [{ minimum: width * 0.6, target: width }] }))
    expect(await chooseStaffScoreWidth({} as ScoreDocument, {})).toBe(665)
    const visited=staffPageCount.mock.calls.map(([,width])=>width)
    expect(visited).toContain(665)
    expect(visited).toContain(720)
    expect(visited.filter(width => width === 665)).toHaveLength(1)
    expect(visited.every(width=>width>=540 && width<=720 && (width-540)%5===0)).toBe(true)
    expect(staffTaskUses.mock.lastCall![1]).toEqual({widthBound:{width:665,quality:expect.any(Number)}})
  })

  it('creates a fresh measurement task for every selection', async () => {
    staffPageCount.mockReturnValue(1)
    staffLayoutInfo.mockImplementation(width => ({ pageCount: 1, totalCost: scoreNumberedFontCost(width), availableWidth: width,
      lines: [{ minimum: width * 0.6, target: width }] }))
    const document = {} as ScoreDocument
    await chooseStaffScoreWidth(document, {})
    const firstCount=staffTaskUses.mock.calls.length
    expect(staffTaskUses.mock.lastCall![1]).toEqual({})
    await chooseStaffScoreWidth(document, {})
    expect(prepareStaffTask).toHaveBeenCalledTimes(2)
    const first = await prepareStaffTask.mock.results[0]!.value, second = await prepareStaffTask.mock.results[1]!.value
    expect(first).not.toBe(second)
    expect(firstCount).toBe(1)
    expect(staffTaskUses.mock.calls.length).toBeGreaterThan(firstCount)
    expect(staffTaskUses.mock.calls.slice(0,firstCount).every(([task]) => task === first)).toBe(true)
    expect(staffTaskUses.mock.calls.slice(firstCount).every(([task]) => task === second)).toBe(true)
    expect(staffTaskUses.mock.lastCall![1]).toEqual({})
  })

  it('uses the same additive font and spacing cost as numbered notation', async () => {
    staffPageCount.mockReset(); staffLayoutInfo.mockReset()
    staffPageCount.mockReturnValue(1)
    staffLayoutInfo.mockImplementation(width => ({ pageCount: 1, totalCost: scoreNumberedFontCost(width) + (width < 570 ? .5 : .1), availableWidth: width,
      lines: width < 570
        ? [{ minimum: width * 0.88, target: width }, { minimum: width * 0.69, target: width }, { minimum: width * 0.4, target: width * 0.58 }]
        : width < 590
          ? [{ minimum: width * 0.55, target: width }, { minimum: width * 0.73, target: width }, { minimum: width * 0.59, target: width }]
          : [{ minimum: width * 0.99, target: width }, { minimum: width * 0.81, target: width }],
    }))
    expect(await chooseStaffScoreWidth({} as ScoreDocument, {})).toBe(570)
  })
})


describe('automatic width cancellation', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([chooseNumberedScoreWidth, chooseStaffScoreWidth])('stops before measuring when aborted during the browser yield (%#)', async chooseWidth => {
    numberedQuality.mockClear()
    staffTaskUses.mockClear()
    const controller = new AbortController()
    let resume: (() => void) | undefined
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => { resume = callback; return 1 })
    const result = chooseWidth({} as ScoreDocument, {}, controller.signal)
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(resume).toBeDefined())
    controller.abort()
    resume!()
    await rejected
    expect(numberedQuality).not.toHaveBeenCalled()
    expect(staffTaskUses).not.toHaveBeenCalled()
  })
})

describe('first render at the selected width', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(['movable', 'staff'] as const)('mounts only the optimal-width %s score', async notationMode => {
    numberedQuality.mockClear()
    prepareStaffTask.mockClear()
    prepareStaff.mockClear()
    const host = document.createElement('div')
    const render = vi.fn((_settings: unknown) => notationMode === 'staff'
      ? [document.createElementNS('http://www.w3.org/2000/svg', 'svg')]
      : ['<svg></svg>'])
    prepareStaff.mockImplementation(async (_document, settings) => {
      expect(settings.width).toBe(600)
      return render
    })
    createScore.mockReturnValue({ renderResult: (settings: unknown) => ({ pages: render(settings), diagnostics: [] }) })
    prepareFonts.mockResolvedValue(undefined)
    numberedQuality.mockImplementation((_document, { width }) => ({ pageCount: width < 600 ? 2 : 1, totalCost: scoreNumberedFontCost(width) }))
    staffPageCount.mockImplementation((_paged, width) => width < 600 ? 2 : 1)
    staffLayoutInfo.mockImplementation(width => ({ totalCost: scoreNumberedFontCost(width), availableWidth: width, lines: [{ minimum: width * 0.6, target: width }] }))
    const paints: string[] = []
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      expect(render).not.toHaveBeenCalled()
      paints.push(host.innerHTML)
      callback()
      return 1
    })

    const result = await renderScoreInto(host, {
      scoreDocument: {} as ScoreDocument, fontScope: 'works', width: 720, autoWidth: true, paged: true, notationMode,
    })

    expect(result.width).toBe(600)
    expect(host.dataset.selectedWidth).toBe('600')
    expect(host.querySelectorAll('svg')).toHaveLength(1)
    expect(host.querySelector('svg')?.dataset.m3nFontScope).toBe('works')
    expect(prepareFonts).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ fontScope: 'works' }))
    expect(paints.length).toBeGreaterThan(0)
    expect(paints.every(markup => markup === '')).toBe(true)
    expect(render).toHaveBeenCalledOnce()
    if (notationMode !== 'staff') {
      const settings = render.mock.calls[0][0]
      expect(settings).toMatchObject({ width: 600 })
      const measured = numberedQuality.mock.calls[0][1]
      expect(settings).toMatchObject({ layoutTask: measured.layoutTask, textMeasurementCache: measured.textMeasurementCache })
      expect(measured.layoutTask).toBeDefined()
    } else {
      expect(prepareStaffTask).toHaveBeenCalledOnce()
      const task = await prepareStaffTask.mock.results[0]!.value
      expect(prepareStaff.mock.lastCall![3]).toBe(task)
    }
  })

  it('cancels automatic width selection before mounting a score', async () => {
    const controller = new AbortController()
    const host = document.createElement('div')
    createScore.mockClear()
    prepareFonts.mockResolvedValue(undefined)
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      controller.abort()
      callback()
      return 1
    })
    await expect(renderScoreInto(host, {
      scoreDocument: {} as ScoreDocument, autoWidth: true, paged: true, signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(host.innerHTML).toBe('')
    expect(createScore).not.toHaveBeenCalled()
  })
})


describe('numbered PNG notation', () => {
  afterEach(() => { prepareNumbered.mockReset(); prepareFonts.mockReset() })
  it.each(['movable'] as const)('derives %s display and export from the same mode', async notationMode => {
    const continuous = vi.fn(() => ['<svg data-page="continuous"></svg>'])
    prepareFonts.mockResolvedValue(undefined)
    prepareNumbered.mockReturnValue({ renderContinuous: continuous })
    const score = {} as ScoreDocument
    const pages = await renderScoreImage(score, { fontScope: 'works', width: 600, paged: true, notationMode }, new AbortController().signal)
    expect(prepareNumbered).toHaveBeenCalledExactlyOnceWith(score, expect.objectContaining({ width: 600, systemCjk: true }))
    expect(pages[0]?.dataset.page).toBe('continuous')
    expect(prepareFonts).toHaveBeenCalledWith(score, { systemCjk: true })
    expect(prepareNumbered).toHaveBeenCalledOnce()
  })
})

it.each(['movable', 'staff'] as const)('keeps continuous %s PNG spacing consistent with screen defaults', async notationMode => {
  const continuous = vi.fn(() => ['<svg></svg>'])
  createScore.mockReturnValue({ render: continuous })
  prepareFonts.mockResolvedValue(undefined)
  prepareNumbered.mockReset().mockReturnValue({ renderContinuous: continuous })
  prepareStaff.mockReset().mockReturnValue(() => [document.createElementNS('http://www.w3.org/2000/svg', 'svg')])
  const score = {} as ScoreDocument
  await renderScoreImage(score, { width: 640, paged: false, notationMode }, new AbortController().signal)
  if (notationMode === 'staff') {
    expect(prepareStaff).toHaveBeenCalledWith(score, expect.objectContaining({ paged: false, coreGap: 22.5 }), expect.any(AbortSignal))
  } else {
    expect(continuous).toHaveBeenCalledWith(expect.objectContaining({ paged: false, coreGap: 27 }))
  }
})


it.each(['movable', 'staff'] as const)('renders the retained winning %s candidate after later losing candidates', async notationMode => {
  const host = document.createElement('div')
  const rendered: number[] = []
  const draw = (width: number) => {
    rendered.push(width)
    return `<svg data-width="${width}"></svg>`
  }
  measuredNumbered.mockImplementation(width => ({ renderResult: () => ({ pages: [draw(width)], diagnostics: [{ code: 'NUMBERED_TEST', message: '测试诊断' }] }) }))
  measuredStaff.mockImplementation(width => () => {
    const container = document.createElement('div')
    container.innerHTML = draw(width)
    return [container.firstElementChild]
  })
  prepareStaff.mockClear()
  const freshRender = vi.fn()
  createScore.mockClear().mockReturnValue({ renderResult: freshRender })
  prepareFonts.mockResolvedValue(undefined)
  numberedQuality.mockImplementation((_document, { width }) => ({ pageCount: 1, totalCost: width === 570 ? .1 : 4 }))
  staffPageCount.mockReturnValue(1)
  staffLayoutInfo.mockImplementation(width => ({ totalCost: width === 570 ? .1 : 4, availableWidth: width, lines: [{ minimum: width / 2, target: width }] }))
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => { callback(); return 1 })
  try {
    const result = await renderScoreInto(host, { scoreDocument: {} as ScoreDocument, autoWidth: true, paged: true, notationMode })
    expect(result.width).toBe(570)
    expect(host.querySelector('svg')?.getAttribute('data-width')).toBe('570')
    expect(rendered).toEqual([570])
    expect(result.message).toBe(notationMode === 'movable' ? '测试诊断' : '')
    expect(createScore).not.toHaveBeenCalled()
    expect(freshRender).not.toHaveBeenCalled()
    expect(prepareStaff).not.toHaveBeenCalled()
  } finally {
    measuredNumbered.mockReset(); measuredStaff.mockReset(); vi.unstubAllGlobals()
  }
})

it.each(['movable', 'staff'] as const)('omits lyrics from %s PNG geometry without modifying its source', async notationMode => {
  const { parseM3NDocument } = await import('@m3n/notation')
  const score = parseM3NDocument('{4/4}\nN: 1 2 3 4 |||\nL: 春风花开')
  prepareFonts.mockResolvedValue(undefined)
  const render = vi.fn(() => ['<svg></svg>'])
  createScore.mockReset().mockReturnValue({ render })
  prepareStaff.mockReset().mockReturnValue(() => [document.createElementNS('http://www.w3.org/2000/svg', 'svg')])
  await renderScoreImage(score, { width: 640, paged: false, notationMode, showLyrics: false }, new AbortController().signal)
  const displayed = (notationMode === 'staff' ? prepareStaff : createScore).mock.lastCall![0] as ScoreDocument
  expect(displayed.lyrics).toEqual([])
  expect(displayed.parts).toBe(score.parts)
  expect(score.lyrics).toHaveLength(1)
})


describe('automatic width scheduling', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([chooseNumberedScoreWidth, chooseStaffScoreWidth])('batches a complete fast search (%#)', async chooseWidth => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    const schedule = vi.fn((callback: () => void) => { queueMicrotask(callback); return 1 })
    vi.stubGlobal('requestIdleCallback', schedule)
    numberedQuality.mockReset().mockReturnValue({ pageCount: 1, totalCost: 100 })
    staffLayoutInfo.mockReset().mockImplementation((width: number) => ({ totalCost: 100, availableWidth: width, lines: [{ minimum: width / 2, target: width }] }))
    staffPageCount.mockReset().mockReturnValue(1)
    staffTaskUses.mockClear()
    expect(await chooseWidth({} as ScoreDocument, {})).toBe(540)
    const measured = chooseWidth === chooseNumberedScoreWidth ? numberedQuality : staffTaskUses
    expect(measured).toHaveBeenCalledTimes(37)
    expect(schedule).toHaveBeenCalledOnce()
  })
})
