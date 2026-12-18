import { analyzeM3N } from '@m3n/notation'
import { scoreCorePageLowerBound, scoreLayoutConfig } from '@m3n/numbered-notation/layout'
import { expect, it, vi } from 'vitest'
import { element, findAll, hasClass, SvgGeometry, xml, type MeasureText } from './layout-svg.js'
import { createStaffMeasureMinimum, planStaffLines } from './line-layout.js'
import { projectStaffDocument } from './staff-document.js'
import { createStaffPreparation } from './staff-engine.js'
import { paginateStaffBlocks, staffRowBlock } from './staff-row-pagination.js'
import { staffSystemLowerBound } from './staff-system-lower-bound.js'
import { engraveStaffSystems, prepareStaffSystems } from './staff-system.js'
import { arrangeStaffSystem } from './system-layout.js'
import { staffLyricPageBound } from './staff-lyric-page-bound.js'
import { STAFF_SCALE } from './line-layout.js'
import { staffSystemWrappedText } from './staff-system-text.js'

const measure: MeasureText = (text, size) => ({ width: text.length * size / 2, left: 0, right: text.length * size / 2, ascent: size * .8, descent: size * .2 })

it('defers cross-row relation lookup until a prepared row completes', () => {
  const doc = projectStaffDocument(analyzeM3N('{4/4}\nN: {lg}1 2 3 4 |{br} 5 6 7 1e{/} |||').score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false, measure, preparation)
  const lines = planStaffLines(doc, 360, false, measure, .8, minimum)
  const location = new Map<string, number>()
  lines.forEach((line, row) => line.measures.forEach(member => member.measure.melody.forEach(event => location.set(event.id, row))))
  const lookup = vi.fn((id: string) => location.get(id))
  const pending = prepareStaffSystems(doc, lines, 360, measure, .8, false, 1, preparation, lookup)
  expect(lookup).not.toHaveBeenCalled()
  const first = pending[0]!.complete()
  expect(lookup).toHaveBeenCalled()
  const calls = lookup.mock.calls.length
  pending.forEach(row => row.complete())
  expect(lookup).toHaveBeenCalledTimes(calls)
  expect(pending[0]!.complete()).toBe(first)
  const eager = engraveStaffSystems(doc, lines, 360, measure, .8, false, 1, createStaffPreparation(doc), undefined, undefined, true, false)
  expect(pending.map(row => xml(row.complete().node))).toEqual(eager.map(row => xml(row.node)))
})

it.each(['Section', '  Section  ', 'Section\nSecond line'])('bounds a standalone frame before music and direction placement (%s)', title => {
  const width = 534, style = scoreLayoutConfig.staff
  const make = () => element('g', { class: 'system' }, [element('g', { class: 'measure', id: 'm1' }, [
    element('g', { class: 'staff' }, [
      element('rect', { class: 'staff-line', x: '0', y: '40', width: '700', height: '40' }),
      element('rect', { class: 'note', x: '80', y: '-30', width: '20', height: '120' }),
    ]),
    staffSystemWrappedText(title, 10, -50, 'reh', width / STAFF_SCALE, measure, true),
    staffSystemWrappedText('above', 80, -50, 'dir', width / STAFF_SCALE, measure),
    // Tempo belongs outside the heading. Its preliminary music anchor must
    // never be used to push the heading above its eventual position.
    element('g', { class: 'tempo' }, [element('text', { x: '80', y: '-50', 'font-size': '120' }, ['T'])]),
  ])])
  const node = make(), headings = new Set(['m1'])
  const bound = staffSystemLowerBound(node, measure, width, headings, style.attachmentGap)
  const plain = staffSystemLowerBound(make(), measure, width, new Set(), style.attachmentGap)
  expect(bound.lowerBoundGeometry!.topInk.length).toBeGreaterThan(plain.lowerBoundGeometry!.topInk.length)
  const actual = arrangeStaffSystem(node, new SvgGeometry(node, measure, true), width, headings, false, false, style.attachmentGap)
  for (const piece of bound.lowerBoundGeometry!.topInk)
    expect(actual.spacingPieces.some(ink => ink.left <= piece.left + 1e-8 && ink.right >= piece.right - 1e-8 && ink.top <= piece.top + 1e-8)).toBe(true)
  expect(bound.lowerBoundGeometry!.top).toBeGreaterThanOrEqual(actual.ink.top - 1e-8)
  // A completed frame must not be framed a second time by a later proof.
  const repeated = staffSystemLowerBound(node, measure, width, headings, style.attachmentGap)
  expect(repeated.lowerBoundGeometry!.top).toBeGreaterThanOrEqual(actual.ink.top - 1e-8)
})

it.each([[false, false], [false, true], [true, false], [true, true]])('bounds invariant music and lyrics without engraving attachments (equal=%s, lyrics=%s)', (equal, lyrics) => {
  const source = '{4/4}\nN: ' + '1d/ 3/ ((5 6 7)) 1e 2ee | 0 2 3 4 | '.repeat(8)
    + (lyrics ? '\nL1: ' + '(春夏) 天 地 风 云 星 月 山 川 花 开 '.repeat(8)
      + '\nL2: ' + 'Blue twin-kle bright sun % _ morn-ing light sky '.repeat(8) : '')
  const document = projectStaffDocument(analyzeM3N(source).score)
  document.score.equalMeasures = equal
  const preparation = createStaffPreparation(document), minimum = createStaffMeasureMinimum(false, measure, preparation)
  for (const width of [528, 618, 720]) for (const spacing of [.8, 1.6, 2.4]) {
    const lines = planStaffLines(document, width, equal, measure, spacing, minimum)
    const bounds = lines.map(line => staffLyricPageBound(line, width, measure, spacing, equal, preparation)!)
    const systems = engraveStaffSystems(document, lines, width, measure, spacing, false, 1, preparation, undefined, undefined, true, false)
    bounds.forEach((bound, index) => {
      const actual = systems[index]!, lower = bound.lowerBoundGeometry!
      expect(lower.top).toBeGreaterThanOrEqual(actual.ink.top - 1e-8)
      expect(lower.bottom).toBeLessThanOrEqual(actual.ink.bottom + 1e-8)
      expect(bound.core).toEqual(actual.core)
      for (const [pieces, field] of [[lower.topInk, 'top'], [lower.bottomInk, 'bottom']] as const)
        for (const piece of pieces) expect(actual.spacingPieces.some(ink => ink.left <= piece.left + 1e-8 && ink.right >= piece.right - 1e-8
          && (field === 'top' ? ink.top <= piece.top + 1e-8 : ink.bottom >= piece.bottom - 1e-8))).toBe(true)
    })
    for (const pageHeight of [300, 500, 800]) {
      const options = { pageHeight, margin: 10, gap: 15, headerGap: 12, directional: true }
      const exact = paginateStaffBlocks(systems.map((system, index) => staffRowBlock(system, index, 15)), pageHeight, 15, true)
      expect(scoreCorePageLowerBound(bounds, options)).toBeLessThanOrEqual(exact.heights.length)
    }
  }
})

it.each([false, true])('uses fixed clefs only for scalar direction height, with attachments %s', attachment => {
  const make = (clef: boolean) => element('g', { class: 'system' }, [element('g', { class: 'measure' }, [
    element('g', { class: 'staff' }, [
      element('rect', { class: 'staff-line', width: '1000', height: '30' }),
      ...(clef ? [element('g', { class: 'staff-clef' }, [element('rect', { x: '10', y: '-40', width: '20', height: '100' })])] : []),
    ]),
    ...(attachment ? [element('g', { class: 'dir' }, [element('text', { x: '10', y: '0', 'font-size': '20' }, ['slow'])])] : []),
  ])])
  const row = make(true), lower = staffSystemLowerBound(row, measure, 600, new Set(), 12)
  const original = staffSystemLowerBound(make(false), measure, 600, new Set(), 12)
  expect(lower.lowerBoundGeometry).toEqual(original.lowerBoundGeometry)
  expect(lower.core).toEqual(original.core)
  expect(lower.invariantHeightLowerBound).toBeGreaterThan(original.invariantHeightLowerBound)
  const exact = arrangeStaffSystem(row, new SvgGeometry(row, measure, true), 600, new Set(), false, false, 12)
  expect(lower.invariantHeightLowerBound).toBeLessThanOrEqual(exact.ink.bottom - exact.ink.top + 1e-8)
})

it('reuses proof geometry for completion while observing added ink and edited local inputs', () => {
  const make = () => element('g', { class: 'system' }, [element('g', { class: 'measure' }, [
    element('g', { class: 'staff' }, [
      element('rect', { class: 'staff-line', width: '1000', height: '30' }),
      element('g', { class: 'verse', id: 'verse-v1' }, [element('text', { x: '10', y: '30' }, ['春'])]),
    ]),
    element('g', { class: 'dir' }, [element('text', { x: '10', y: '0' }, ['slow'])]),
  ])])
  const node = make(), fresh = make(), geometry = new SvgGeometry(node, measure, true)
  expect(staffSystemLowerBound(node, measure, 600, new Set(), 12, false, undefined, geometry))
    .toEqual(staffSystemLowerBound(fresh, measure, 600, new Set(), 12))
  for (const root of [node, fresh]) {
    const direction = findAll(root, n => hasClass(n, 'dir'))[0]!
    const text = direction.children[0] as typeof node
    text.children = ['slower']; text.attributes.x = '12'; text.attributes['text-anchor'] = 'middle'
    direction.attributes.transform = 'translate(3.125 -2.25)'
    root.children.push(element('path', { class: 'slur', d: 'M10 0 Q30 -10 50 0', stroke: '#000', 'stroke-width': '1', fill: 'none' }))
  }
  const actual = arrangeStaffSystem(node, geometry, 600, new Set())
  const expected = arrangeStaffSystem(fresh, new SvgGeometry(fresh, measure, true), 600, new Set())
  expect(xml(actual.node)).toEqual(xml(expected.node))
  expect(actual.pieces).toEqual(expected.pieces)
  expect(actual.spacingPieces).toEqual(expected.spacingPieces)
  expect(actual.core).toEqual(expected.core)
})

it('uses the actual trimmed inline heading displacement for proof spans', () => {
  for (const title of ['ABC', '  ABC  ', '\tABC\n']) {
    const row = element('g', { class: 'system' }, [element('g', { class: 'measure', id: 'm1' }, [
      element('g', { class: 'staff' }, [element('rect', { class: 'staff-line', x: '0', y: '0', width: '1000', height: '80' })]),
      element('g', { class: 'reh' }, [element('text', { x: '0', y: '0', 'font-size': '30' }, [title])]),
      element('g', { class: 'dir' }, [element('text', { x: '10', y: '0', 'font-size': '30' }, ['D'])]),
    ])])
    const lower = staffSystemLowerBound(row, measure, 600, new Set(), 12).lowerBoundGeometry!
    const exact = arrangeStaffSystem(row, new SvgGeometry(row, measure, true), 600, new Set(), false, false, 12)
    for (const [pieces, edge] of [[lower.topInk, 'top'], [lower.bottomInk, 'bottom']] as const)
      for (const piece of pieces) expect(exact.spacingPieces.some(actual => actual.left <= piece.left && actual.right >= piece.right
        && (edge === 'top' ? actual.top <= piece.top : actual.bottom >= piece.bottom)), `${title}: ${JSON.stringify(piece)}`).toBe(true)
  }
})

it('keeps directional constraints within exact row ink across widths and spacing', () => {
  const source = "{4/4}\nN: " + '1 2 3 4 | '.repeat(8) + '\nL: ' + '春 天 花 开 '.repeat(8)
  const doc = projectStaffDocument(analyzeM3N(source).score)
  expect(doc.hasBass).toBe(false)
  const preparation = createStaffPreparation(doc)
  const minimum = createStaffMeasureMinimum(false, measure, preparation)
  for (const width of [528, 618, 720]) for (const spacing of [.6, 1.2, 1.8]) {
    const lines = planStaffLines(doc, width, false, measure, spacing, minimum)
    const staged = prepareStaffSystems(doc, lines, width, measure, spacing, false, 1, preparation)
    const bounds = staged.map(row => row.lowerBound)
    const systems = engraveStaffSystems(doc, lines, width, measure, spacing, false, 1, preparation, undefined, undefined, true, false)
    // Suspended rows must own their anchors: another prepared width may reuse
    // the engine's private placement workspace before these rows resume.
    const otherLines = planStaffLines(doc, width + 137, false, measure, spacing + .17, minimum)
    prepareStaffSystems(doc, otherLines, width + 137, measure, spacing + .17, false, 1, preparation)
    bounds.forEach((block, row) => {
      const exact = systems[row]!, lower = block.lowerBoundGeometry!
      const scalar = (block as ReturnType<typeof staffSystemLowerBound>).invariantHeightLowerBound
      expect(scalar, `height row ${row}`).toBeLessThanOrEqual(exact.ink.bottom - exact.ink.top + 1e-10)
      const resumed = staged[row]!.complete()
      expect(staged[row]!.complete()).toBe(resumed)
      expect(resumed.pieces).toEqual(exact.pieces)
      expect(resumed.core).toEqual(exact.core)
      expect(xml(resumed.node)).toBe(xml(exact.node))
      expect(lower.top, `top row ${row}`).toBeGreaterThanOrEqual(exact.ink.top - 1e-8)
      expect(lower.bottom, `bottom row ${row}`).toBeLessThanOrEqual(exact.ink.bottom + 1e-8)
      for (const [channel, field, compare] of [
        [lower.topInk, 'top', (actual: number, bound: number) => actual <= bound + 1e-8],
        [lower.bottomInk, 'bottom', (actual: number, bound: number) => actual >= bound - 1e-8],
      ] as const) for (const piece of channel) {
        expect(exact.spacingPieces.some(actual => actual.left <= piece.left + 1e-8 && actual.right >= piece.right - 1e-8
          && compare(actual[field], piece[field])), `${field} row ${row}: ${JSON.stringify(piece)}`).toBe(true)
      }
    })
  }
})

it.each([false, true])('single-staff attachment bounds fit within exact geometry (below=%s)', below => {
  for (const kind of ['dir', 'harm', 'fing', 'dynam', 'tempo', 'repeatMark', 'octave']) {
    const raw = element('g', { class: 'system' }, [element('g', { class: 'measure' }, [
      element('g', { class: 'staff' }, [element('rect', { class: 'staff-line', x: '0', y: '0', width: '1000', height: '80' })]),
      ...[10, 15, 70].map(x => element('g', { class: kind, 'data-m3n-below': String(below) }, [
        element('text', { x: String(x), y: '0', 'font-size': '30' }, ['ABC']),
      ])),
    ])])
    const bound = staffSystemLowerBound(raw, measure, 600, new Set(), 12).lowerBoundGeometry!
    const actual = arrangeStaffSystem(raw, new SvgGeometry(raw, measure, true), 600, new Set(), false)
    expect(bound.top).toBeGreaterThanOrEqual(actual.ink.top - 1e-8)
    expect(bound.bottom).toBeLessThanOrEqual(actual.ink.bottom + 1e-8)
    // Confirm the test actually exercises movement rather than empty ink.
    expect(findAll(raw, n => hasClass(n, kind)).some(n => n.attributes.transform)).toBe(true)
  }
})

it.each([
  '{key=F}{3/4}\nN: {lg}([3 4 3:2]){/} 6. (3) | 1 2 3 | 4 5 6 |',
  '{4/4}\nN: 1 2 3 4 | 5 6 7 1\' | 1 2 3 4 | 5 6 7 1\' |',
  '{4/4}\nN: {lg}1 2 3 4 | 5 6 7 1e | 2e 3e 4e 5e{/} |||\nL: 春夏秋冬山川天地春夏秋冬',
])('pre-avoidance bounds never require more pages than complete rows: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false, measure, preparation)
  for (const width of [180, 300, 600]) for (const spacing of [.6, 1.2, 1.8]) {
    const lines = planStaffLines(doc, width, false, measure, spacing, minimum)
    const pending = prepareStaffSystems(doc, lines, width, measure, spacing, false, 1, preparation)
    const lower = pending.map(row => row.lowerBound)
    const systems = engraveStaffSystems(doc, lines, width, measure, spacing, false, 1, preparation, undefined, undefined, true, false)
    expect(pending.map(row => xml(row.complete().node))).toEqual(systems.map(row => xml(row.node)))
    const actual = systems.map((row, index) => staffRowBlock(row, index, 24))
    for (const height of [250, 400, 800]) {
      const pages = paginateStaffBlocks(actual, height, 24, true, 24).heights.length
      expect(scoreCorePageLowerBound(lower, { pageHeight: height, margin: 10, gap: 24, headerGap: 16, directional: true })).toBeLessThanOrEqual(pages)
    }
  }
})

it.each([
  '{2/4}\nN: 1ee ((3 2e 2e 2e)) |',
  '{2/4}\nN: 1d ((5 2e 5 5)) |',
  '{3/4}\nN: 1ee ((7 1e 7 1e)) 1d |\nL: 啊 啊 啊 啊 啊 啊',
])('staged bounds preserve fixed beam directions: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score)
  const preparation = createStaffPreparation(doc), minimum = createStaffMeasureMinimum(false, measure, preparation)
  const lines = planStaffLines(doc, 640, false, measure, .8, minimum)
  const staged = prepareStaffSystems(doc, lines, 640, measure, .8, false, 1, preparation)
  const exact = engraveStaffSystems(doc, lines, 640, measure, .8, false, 1, preparation, undefined, undefined, true, false)
  staged.forEach((row, index) => {
    const result = row.complete(), actual = exact[index]!, lower = row.lowerBound.lowerBoundGeometry!
    expect(xml(result.node)).toBe(xml(actual.node))
    expect(result.pieces).toEqual(actual.pieces)
    expect(result.spacingPieces).toEqual(actual.spacingPieces)
    expect(lower.top).toBeGreaterThanOrEqual(actual.ink.top - 1e-8)
    expect(lower.bottom).toBeLessThanOrEqual(actual.ink.bottom + 1e-8)
    for (const [pieces, field] of [[lower.topInk, 'top'], [lower.bottomInk, 'bottom']] as const)
      for (const piece of pieces) expect(actual.spacingPieces.some(ink => ink.left <= piece.left + 1e-8 && ink.right >= piece.right - 1e-8
        && (field === 'top' ? ink.top <= piece.top + 1e-8 : ink.bottom >= piece.bottom - 1e-8))).toBe(true)
  })
})

it('bounds sparse lyric rows by local music without retaining their initial baselines', () => {
  let height: number | undefined
  for (const initialY of [-1000, 0, 1000]) {
    const make = () => element('g', { class: 'system' }, [element('g', { class: 'measure' }, [
      element('g', { class: 'staff', 'data-staff': 'melody' }, [
        element('rect', { class: 'staff-line', width: '1000', height: '30' }),
        element('rect', { x: '10', y: '40', width: '50', height: '6' }),
        element('rect', { x: '800', y: '500', width: '10', height: '5' }),
        ...[['first-v2', 10, 15, '春'], ['other-v2', 30, 20, '夏'], ['last-v4', 15, 10, '秋'], ['empty-v1', 0, 40, ' \u200B\u2800']].map(([id, x, size, value]) =>
          element('g', { class: 'verse', id: String(id) }, [element('text', {
            x: String(x), y: String(initialY), 'font-size': String(size),
          }, [String(value)])])),
      ]),
    ])])
    const node = make(), bound = staffSystemLowerBound(node, measure, 600, new Set(), 12)
    const exactNode = make()
    const exact = arrangeStaffSystem(exactNode, new SvgGeometry(exactNode, measure, true), 600, new Set(), false, false, 12)
    const lower = bound.lowerBoundGeometry!
    expect(lower.bottom).toBeLessThanOrEqual(exact.ink.bottom + 1e-8)
    // The isolated low note affects the total row height, but must not put
    // every lyric at y=500. Their local baseline follows the nearby music.
    const lyrics = lower.bottomInk.filter(piece => piece.left > 0 && piece.left < 20 && piece.bottom > 30 && piece.bottom < 200)
    expect(lyrics.length).toBeGreaterThan(1)
    for (const piece of lower.bottomInk) expect(exact.spacingPieces.some(actual => actual.left <= piece.left + 1e-8
      && actual.right >= piece.right - 1e-8 && actual.bottom >= piece.bottom - 1e-8)).toBe(true)
    height ??= bound.invariantHeightLowerBound
    expect(bound.invariantHeightLowerBound).toBeCloseTo(height, 8)
    expect(bound.invariantHeightLowerBound).toBeLessThanOrEqual(exact.ink.bottom - exact.ink.top + 1e-8)
  }
})


it('does not create a lyric row from cached text on an empty verse container', () => {
  const make = (cached: boolean) => element('g', { class: 'system' }, [element('g', { class: 'measure' }, [
    element('g', { class: 'staff' }, [
      element('rect', { class: 'staff-line', width: '1000', height: '30' }),
      { ...element('g', { class: 'verse', id: 'empty-v1' }), ...(cached ? { textValue: 'cached' } : {}) },
      element('g', { class: 'verse', id: 'visible-v2' }, [element('text', { x: '10', 'font-size': '20' }, ['春'])]),
    ]),
  ])])
  const actualNode = make(true), actual = arrangeStaffSystem(actualNode, new SvgGeometry(actualNode, measure, true), 600, new Set())
  const bound = staffSystemLowerBound(make(true), measure, 600, new Set(), 12)
  expect(bound).toEqual(staffSystemLowerBound(make(false), measure, 600, new Set(), 12))
  expect(bound.lowerBoundGeometry!.bottom).toBeLessThanOrEqual(actual.ink.bottom + 1e-8)
})


it('indexes multi-class proof nodes once and preserves depth-first attachment order', () => {
  const make = () => element('g', { class: 'system' }, [element('g', { class: 'measure' }, [
    element('g', { class: 'staff' }, [
      element('rect', { class: 'staff-line', width: '1000', height: '30' }),
      element('g', { class: 'verse', id: 'verse-v1' }, [element('text', { x: '10', y: '30' }, ['春'])]),
      element('g', { class: 'fing' }, [element('text', { x: '10', y: '0' }, ['1'])]),
    ]),
    element('g', { class: 'dir' }, [element('text', { x: '10', y: '0' }, ['slow'])]),
    element('g', { class: 'dynam' }, [element('text', { x: '10', y: '80' }, ['mp'])]),
  ])])
  const node = make(), expected = staffSystemLowerBound(node, measure, 600, new Set(), 12)
  for (const child of findAll(node, n => Boolean(n.attributes.class))) {
    const raw = child.attributes.class!
    child.attributes.class = `extra \t${raw}\n${raw} `
  }
  expect(staffSystemLowerBound(node, measure, 600, new Set(), 12)).toEqual(expected)
  // Reusing nodes after a class edit must observe current tokens.
  findAll(node, n => hasClass(n, 'dynam'))[0]!.attributes.class = 'ignored'
  const plain = make()
  findAll(plain, n => hasClass(n, 'dynam'))[0]!.attributes.class = 'ignored'
  expect(staffSystemLowerBound(node, measure, 600, new Set(), 12)).toEqual(staffSystemLowerBound(plain, measure, 600, new Set(), 12))
})

it.each([
  '{4/4}\nN: {lg}1d ([2# 3e 4:2]) 5 6 | {br}7 1e 2e 3e{/} |||\nL: 春 天 花 开 山 川 天 地 风 云',
  '{4/4}\n===练习{br}\nN: {text="慢"}1{tip} 2{hold} {lg}3 4 | {br}5 6{/} {cresc}7 1e{/} |||',
])('rebuilds overwritten staged anchors and keeps completed output stable: %s', source => {
  const doc = projectStaffDocument(analyzeM3N(source).score), preparation = createStaffPreparation(doc)
  const minimum = createStaffMeasureMinimum(false, measure, preparation)
  const lines = planStaffLines(doc, 360, false, measure, .8, minimum)
  const pending = prepareStaffSystems(doc, lines, 360, measure, .8, true, 1, preparation)
  const bounds = structuredClone(pending.map(row => row.lowerBound))
  const otherLines = planStaffLines(doc, 620, false, measure, 1.6, minimum)
  const other = prepareStaffSystems(doc, otherLines, 620, measure, 1.6, false, 1, preparation)
  const expected = engraveStaffSystems(doc, lines, 360, measure, .8, true, 1, createStaffPreparation(doc), undefined, undefined, true, false)
  const actual = Array<ReturnType<typeof engraveStaffSystems>[number]>(pending.length)
  // Resume in reverse order after another width has overwritten the shared
  // workspace, including cross-row and child-note relation anchors.
  for (let index = pending.length - 1; index >= 0; index--) actual[index] = pending[index]!.complete()
  const markup = actual.map(row => xml(row!.node))
  expect(markup).toEqual(expected.map(row => xml(row.node)))
  expect(actual.map(row => row!.pieces)).toEqual(expected.map(row => row.pieces))
  other.forEach(row => row.complete())
  expect(pending.map(row => row.lowerBound)).toEqual(bounds)
  expect(actual.map(row => xml(row!.node))).toEqual(markup)
  pending.forEach((row, index) => expect(row.complete()).toBe(actual[index]))
})

it('indexes each attachment once while preserving mixed-class traversal order', () => {
  const make = (mixed: boolean) => {
    const className = (name: string) => mixed ? `fixture\t${name} ${name}\nextra` : name
    return element('g', { class: 'system' }, [element('g', { class: 'measure', id: 'm1' }, [
      element('g', { class: className('staff') }, [
        element('rect', { class: className('staff-line'), width: '1000', height: '30' }),
        element('g', { class: className('staff-clef') }, [element('rect', { x: '10', y: '-20', width: '20', height: '60' })]),
      ]),
      ...['dir', 'dynam', 'harm', 'tempo'].map((name, index) => element('g', {
        class: mixed && name === 'dir' ? `${className(name)} harm` : className(name),
      }, [element('text', { x: String(20 + index * 100), y: '0', 'font-size': String(12 + index) }, [`mark${index}`])])),
    ])])
  }
  const expected = staffSystemLowerBound(make(false), measure, 600, new Set(), 12)
  const row = make(true)
  expect(staffSystemLowerBound(row, measure, 600, new Set(), 12)).toEqual(expected)
  const direction = findAll(row, child => hasClass(child, 'dir'))[0]!
  direction.attributes.class = 'fixture dynam dynam'
  const fresh = make(false)
  findAll(fresh, child => hasClass(child, 'dir'))[0]!.attributes.class = 'dynam'
  expect(staffSystemLowerBound(row, measure, 600, new Set(), 12))
    .toEqual(staffSystemLowerBound(fresh, measure, 600, new Set(), 12))
})
