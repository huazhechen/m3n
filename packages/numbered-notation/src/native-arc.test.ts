import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { nativeStyle } from './native-style.js'
import { nativeArcSlice, nativeRibbonClearance, nativeRibbonRange } from './native-curve.js'
import { nativeTiePortTop } from './native-note-metrics.js'
import { cacheNativeArcObstacles, releaseNativeArcObstacles, nativeArcGeometry, nativeArcPath } from './native-arc.js'
import { layoutNativeScore } from './native-layout.js'
import { NativeNumberedNotationScore } from './native-score.js'
import { DefaultTextMeasurer } from './native-measure.js'

const options = { width: 800, paged: false }
describe('native musical arc geometry', () => {
  it.each([{ width: 320, paged: false }, { width: 1000, paged: true }])('uses independent phrase heights at $width, paged=$paged', ({ width, paged }) => {
    const layout = layoutNativeScore(parseM3NDocument('{5/4}\nN: {lg}(1 2){/} {lg}3 (4 5) 6 7{/} |||'), { width, paged })
    let checked = 0
    for (const system of layout.systems) for (const relation of system.relations) {
      if (relation.kind !== 'slur') continue
      const members = system.measures.flatMap(measure => measure.columns.flatMap(column => column.glyphs))
      if (!members.includes(relation.first) || !members.includes(relation.last)) continue
      const ratio = Math.min(1, Math.abs(relation.last.naturalX! - relation.first.naturalX!) / (nativeStyle.music * 2.3))
      expect(nativeArcGeometry(relation, system).height).toBeCloseTo(nativeStyle.music * .5 * ratio * (2 - ratio), 8)
      checked++
    }
    expect(checked).toBeGreaterThan(0)
    if (width === 320) {
      const system = layout.systems[0]!, [short, long] = system.relations.filter(relation => relation.kind === 'slur')
      expect(nativeArcGeometry(short!, system).height).toBeLessThan(nativeArcGeometry(long!, system).height)
    }
  })

  it.each([
    '{lg}1 2{/} {lg}3 4{/} | {br} {lg}5 6{/} {lg}7 1e{/} |',
    '(1~ 1) (2~ 2) 3 4 | {br} (5~ 5) (6~ 6) 7 1e |',
  ])('preserves every grouped bow when sharing row height preparation: %s', music => {
    const layout=layoutNativeScore(parseM3NDocument('{4/4}\nN: '+music),options)
    for(const system of layout.systems) {
      const arcs=system.relations.filter(r=>r.kind==='tie' || r.kind==='slur')
      const expected=arcs.map(relation=>nativeArcGeometry(relation,system))
      cacheNativeArcObstacles(system)
      try { expect(arcs.map(relation=>nativeArcGeometry(relation,system))).toEqual(expected) }
      finally { releaseNativeArcObstacles(system) }
    }
  })
  it.each([
    '{4/4}\nN: {lg}1 (2 3){/} 4 5 |||',
    '{4/4}\nN: (1~ 1) 2 3 4 |||',
    '{4/4}\nN: 1 2 {lg}3 4 | {br}5 (6){/} (7) 1e 2e |||',
    '{4/4}\nN: 1 2 3^~ | {br}3 4 5 6 |||',
  ])('keeps intrinsic arc height and profile independent of justification: %s', source => {
    const layouts = [320, 800].map(width => layoutNativeScore(parseM3NDocument(source), {
      width, paged: false, pageMargin: 0,
    }))
    expect(layouts.map(layout => layout.systems.length)).toEqual(source.includes('{br}') ? [2, 2] : [1, 1])
    const profiles = layouts.map(layout => layout.systems.flatMap(system => system.relations
      .filter(relation => relation.kind === 'tie' || relation.kind === 'slur').map(relation => {
        const arc = nativeArcGeometry(relation, system), start = arc.commands[0]!
        if (start.op !== 'M') throw new Error('expected ribbon start')
        return { height: arc.height, width: arc.right - arc.left, ys: arc.commands.flatMap(command =>
          command.op === 'Z' ? [] : command.op === 'C'
            ? [command.y - start.y, command.cy1 - start.y, command.cy2 - start.y] : [command.y - start.y]) }
      })))
    for (let index = 0; index < profiles[0]!.length; index++) {
      const first = profiles[0]![index]!, second = profiles[1]![index]!
      expect(second.height).toBeCloseTo(first.height, 10)
      expect(second.ys).toHaveLength(first.ys.length)
      second.ys.forEach((y, at) => expect(y).toBeCloseTo(first.ys[at]!, 10))
    }
    expect(profiles[0]!.some((profile, index) => Math.abs(profile.width - profiles[1]![index]!.width) > 1)).toBe(true)
  })

  it('uses a tapered ribbon whose measured height equals its cubic extremum', () => {
    const layout = layoutNativeScore(parseM3NDocument('{2/4}\nN: {lg}1e 2e{/} |||'), options)
    const relation = layout.relations[0]!, system = layout.systems[0]!
    const arc = nativeArcGeometry(relation, system)
    const [start, outer, inner, close] = arc.commands
    if (start?.op !== 'M' || outer?.op !== 'C' || inner?.op !== 'C') throw new Error('expected a closed cubic ribbon')
    expect(close?.op).toBe('Z')
    expect(start.x).toBe(relation.first.x)
    expect(outer.x).toBe(relation.last.x)
    expect(inner.x).toBe(start.x)
    expect(inner.y).toBe(start.y)
    const topAtMidpoint = (start.y + outer.y + 3 * outer.cy1 + 3 * outer.cy2) / 8
    const innerAtMidpoint = (outer.y + inner.y + 3 * inner.cy1 + 3 * inner.cy2) / 8
    expect(-topAtMidpoint).toBeCloseTo(arc.top)
    expect(innerAtMidpoint - topAtMidpoint).toBeCloseTo(24 * 0.09)
    expect(system.lanes[0]!.top).toBeCloseTo(arc.top)
  })

  it('fits cross-system slurs to local spans while retaining open continuation edges', () => {
    const layout = layoutNativeScore(parseM3NDocument('{2/4}\nN: {lg}1 2 | {br}3 4 | {br}5 6{/} |||'), options)
    expect(layout.systems).toHaveLength(3)
    const relation = layout.relations[0]!
    const arcs = layout.systems.map(system => nativeArcGeometry(relation, system))
    for (const [index, arc] of arcs.entries()) {
      const left = nativeArcSlice(arc.commands, arc.left)!
      const right = nativeArcSlice(arc.commands, arc.right)!
      const middle = nativeArcSlice(arc.commands, (arc.left + arc.right) / 2)!
      if (index === 0) expect(left.bottom - left.top).toBeCloseTo(0)
      else {
        expect(left.bottom - left.top).toBeGreaterThan(0)
        expect(left.bottom - left.top).toBeLessThanOrEqual(24 * .09 + 1e-6)
      }
      if (index === 2) expect(right.bottom - right.top).toBeCloseTo(0)
      else {
        expect(right.bottom - right.top).toBeGreaterThan(0)
        expect(right.bottom - right.top).toBeLessThanOrEqual(24 * .09 + 1e-6)
      }
      if (index === 0) {
        expect(right.top).toBeLessThan(left.top - 4)
        const end = arc.commands[1]!
        if (end.op !== 'C') throw new Error('expected outgoing half curve')
        // The fragment's contour follows its natural span, not its stretched width.
        expect(nativeRibbonRange(arc, arc.left, arc.right)!.top).toBeLessThanOrEqual(right.top)
        expect(end.cy2).not.toBe(end.y)
      } else if (index === 2) {
        expect(left.top).toBeLessThan(right.top - 4)
        const start = arc.commands[0]!, end = arc.commands[1]!
        if (start.op !== 'M' || end.op !== 'C') throw new Error('expected incoming half curve')
        // An open end follows the fitted curve; it need not be horizontal.
        expect(end.cy1).not.toBe(start.y)
      } else {
        expect(middle.top).toBeLessThan(left.top)
        expect(left.top).toBeCloseTo(right.top)
        expect(middle.bottom - middle.top).toBeCloseTo(24 * .09)
      }
      expect(arc.height).toBeGreaterThan(0)
      expect(arc.commands.at(-1)?.op).toBe('Z')
      expect(nativeArcPath(arc)).not.toMatch(/NaN|Infinity/)
      const system = layout.systems[index]!
      const placed = system.relationLayout!.get(relation)!
      expect(system.lanes[0]!.top).toBeCloseTo(-placed.ink.top)
      expect(system.lanes[0]!.top).toBeGreaterThanOrEqual(arc.top - .001)
    }
  })

  it('gives a long outgoing span its apex and a short closing span only its tail', () => {
    const layout = layoutNativeScore(parseM3NDocument(
      '{4/4}\nN: {lg}1 2 3 4 | 5 6 7 1e | {br}2e (3e){/} (4e) 5e 6e |||',
    ), { width: 320, paged: false, pageMargin: 0, minimumNoteGap: 8 })
    expect(layout.systems).toHaveLength(2)
    const slur = layout.relations.find(relation => relation.kind === 'slur')!
    const opening = nativeArcGeometry(slur, layout.systems[0]!)
    const closing = nativeArcGeometry(slur, layout.systems[1]!)
    const outgoingEnd = nativeArcSlice(opening.commands, opening.right)!
    expect(nativeRibbonRange(opening, opening.left, opening.right)!.top).toBeLessThan(outgoingEnd.top - 1)
    const start = closing.commands[0]!, curve = closing.commands[1]!
    if (start.op !== 'M' || curve.op !== 'C') throw new Error('expected closing curve')
    // The short tail descends immediately from the margin, without a second apex.
    expect(curve.cy1).toBeGreaterThan(start.y)
    const entry = nativeArcSlice(closing.commands, closing.left)!
    expect(nativeRibbonRange(closing, closing.left, closing.right)!.top).toBeCloseTo(entry.top)
    expect(closing.height).toBeLessThan(opening.height)
  })

  it.each([320, 540, 720])('separates an incoming phrase from a same-note tie at %spx', width => {
    const layout = layoutNativeScore(parseM3NDocument(
      '{4/4}\nN: {lg}1 2 3 4 | {br}5^~ (5){/} (6 7 1e) |||',
    ), { width, paged: false, pageMargin: 0 })
    const system = layout.systems[1]!
    const slur = layout.relations.find(relation => relation.kind === 'slur')!
    const tie = layout.relations.find(relation => relation.kind === 'tie')!
    const outer = system.relationLayout!.get(slur)!.arc!
    const inner = system.relationLayout!.get(tie)!.arc!
    const entry = nativeArcSlice(outer.commands, outer.left)!
    expect(entry.bottom - entry.top).toBeGreaterThan(0)
    expect(entry.bottom - entry.top).toBeLessThanOrEqual(2.16 + 1e-6)
    expect(nativeRibbonClearance(outer, inner, 2, 1e-6)).toBeLessThanOrEqual(1e-5)
    const tieStart = nativeArcSlice(inner.commands, inner.left)!
    expect(tieStart.bottom - tieStart.top).toBeCloseTo(0)
  })

  it('uses independent flatter and thinner ties without inheriting an adjacent phrase slur', () => {
    const score = layoutNativeScore(parseM3NDocument('{4/4}\nN: (1~ 1) {lg}2 3{/} 4 |||'), options)
    const system = score.systems[0]!, tie = score.relations.find(r => r.kind === 'tie')!, slur = score.relations.find(r => r.kind === 'slur')!
    const tieArc = nativeArcGeometry(tie, system), slurArc = nativeArcGeometry(slur, system)
    expect(tieArc.height).toBeLessThan(slurArc.height)
    const sameSpanSlur = nativeArcGeometry({ ...tie, kind: 'slur' }, system)
    expect(tieArc.height).toBeLessThan(sameSpanSlur.height)
    const middle = (arc: typeof tieArc) => nativeArcSlice(arc.commands, (arc.left + arc.right) / 2)!
    expect(middle(tieArc).bottom - middle(tieArc).top).toBeLessThan(middle(slurArc).bottom - middle(slurArc).top)
  })

  it.each([320, 720])('draws fitted cross-line ties with open cut edges at %spx', width => {
    const score = layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4~ | {br}4 5 6 7 |||'), { width, paged: true, pageMargin: 0 })
    const tie = score.relations.find(r => r.kind === 'tie')!
    for (const [index, system] of score.systems.entries()) {
      const arc = system.relationLayout!.get(tie)!.arc!
      const left = nativeArcSlice(arc.commands, arc.left)!, right = nativeArcSlice(arc.commands, arc.right)!
      const middle = nativeArcSlice(arc.commands, (arc.left + arc.right) / 2)!
      const tip = index === 0 ? left : right, cut = index === 0 ? right : left
      expect(tip.bottom - tip.top).toBeCloseTo(0)
      expect(cut.bottom - cut.top).toBeGreaterThan(0)
      expect(cut.bottom - cut.top).toBeLessThanOrEqual(24 * .07 + 1e-6)
      expect(middle.top).toBeLessThan(tip.top)
      expect(arc.commands.some(command => command.op === 'C')).toBe(true)
    }
  })

  it('clears a high intervening note and shares that envelope with pagination', () => {
    const layout = layoutNativeScore(parseM3NDocument('{3/4}\nN: {lg}1 2ee 3{/} |||'), options)
    const arc = nativeArcGeometry(layout.relations[0]!, layout.systems[0]!)
    const high = layout.projection.glyphs[1]!
    // The high note clears the curved lower edge; the endpoints can stay lower.
    expect(arc.top).toBeGreaterThan(high.top)
    expect(arc.top - arc.height).toBeLessThan(high.top)
    const tips = high.musicInk!.filter(piece => Math.abs(piece.top + high.tieTop!) < 1e-6)
    expect(tips).toHaveLength(1)
    for (const x of tips.flatMap(piece => [high.x + piece.left, high.x + piece.right])) {
      expect(nativeArcSlice(arc.commands, x)!.bottom).toBeLessThanOrEqual(-nativeTiePortTop(high) + 1e-7)
    }
    expect(layout.systems[0]!.lanes[0]!.top).toBeCloseTo(arc.top)
  })

  it.each([320, 720].flatMap(width => [false, true].map(paged => ({ width, paged }))))('scales a short closing slur independently of full-row continuations at $width, paged=$paged', ({ width, paged }) => {
    const layout = layoutNativeScore(parseM3NDocument('{4/4}\nN: {lg}1 2 3 4 | {br}5 6 7 1e | {br}2e{/} 3e 4e 5e |||'), {
      width, paged, pageMargin: 0,
    })
    const slur = layout.relations.find(relation => relation.kind === 'slur')!
    const arcs = layout.systems.map(system => nativeArcGeometry(slur, system))
    const closing = arcs.at(-1)!
    expect(closing.right).toBeCloseTo(slur.last.x)
    expect(closing.left).toBeCloseTo(0)
    expect(closing.height).toBeLessThan(arcs[1]!.height)
    for (const system of layout.systems) {
      const { ink, arc } = system.relationLayout!.get(slur)!
      expect(ink.left).toBeGreaterThanOrEqual(-.001)
      expect(ink.right).toBeLessThanOrEqual(width + .001)
      const center = nativeArcSlice(arc!.commands, (arc!.left + arc!.right) / 2)!
      expect(nativeRibbonRange(arc!, arc!.left, arc!.right)!.top).toBeCloseTo(ink.top, 5)
      expect(center.bottom - center.top).toBeGreaterThan(0)
      expect(center.bottom - center.top).toBeLessThanOrEqual(2.16 + 1e-6)
    }
  })

  it('keeps fitted continuations inside the page across page boundaries', () => {
    const measures = Array.from({ length: 20 }, (_, index) => `${index ? '{br}' : '{lg}'}1 2 3 4${index === 19 ? '{/} |||' : ' |'}`).join(' ')
    const layout = layoutNativeScore(parseM3NDocument(`{4/4}\nN: ${measures}`), { width: 320, paged: true, pageMargin: 0 })
    expect(layout.pages.length).toBeGreaterThan(1)
    const slur = layout.relations.find(relation => relation.kind === 'slur')!
    for (const page of layout.pages) for (const system of page.systems) {
      const { arc, ink } = system.relationLayout!.get(slur)!
      const midpoint = nativeArcSlice(arc!.commands, (arc!.left + arc!.right) / 2)!
      const start = nativeArcSlice(arc!.commands, arc!.left)!
      const closing = system === layout.systems.at(-1)
      const opening = system === layout.systems[0]
      if (opening) expect(start.bottom - start.top).toBeCloseTo(0)
      else {
        expect(start.bottom - start.top).toBeGreaterThan(0)
        expect(start.bottom - start.top).toBeLessThanOrEqual(2.16 + 1e-6)
      }
      if (!opening && !closing) {
        expect(midpoint.top).toBeLessThan(start.top)
        expect(midpoint.bottom - midpoint.top).toBeCloseTo(2.16)
      }
      const lane = system.lanes.find(lane => lane.id === 'melody')!
      expect(lane.y + ink.top).toBeGreaterThanOrEqual(-.001)
      expect(lane.y + ink.bottom).toBeLessThanOrEqual(page.height + .001)
    }
  })

  it('keeps an inline meter separate from the note port while clearing its actual column', () => {
    const source = '{4/4}\nN: 1 2 3 4~ | {3/4}4 5 6 |||'
    const fallback = new DefaultTextMeasurer()
    // This fixture needs tall fraction digits to obstruct the ribbon. Declare
    // their ink explicitly rather than using the fallback em box's blank tail.
    const textMeasurer = { measureText(text: string, style: Parameters<typeof fallback.measureText>[1]) {
      const metrics = fallback.measureText(text, style)
      return style.fontSize === 18 ? { ...metrics, inkBottom: metrics.h } : metrics
    } }
    const layout = layoutNativeScore(parseM3NDocument(source), { ...options, textMeasurer })
    const relation = layout.relations.find(relation => relation.kind === 'tie')!
    const arc = nativeArcGeometry(relation, layout.systems[0]!)
    expect(relation.last.controls.map(control => control.kind)).toContain('meter')
    expect(relation.last.top).toBeCloseTo(27.18)
    expect(relation.last.musicTop).toBeCloseTo(19.2)
    const control = relation.last.controls.find(control => control.kind === 'meter')!
    const gaps = control.ink.flatMap(piece => {
      const left = Math.max(arc.left, control.x! + piece.left), right = Math.min(arc.right, control.x! + piece.right)
      return left > right ? [] : [left, right].map(x => piece.top - nativeArcSlice(arc.commands, x)!.bottom)
    })
    expect(Math.min(...gaps)).toBeCloseTo(0, 8)
    // Lift only the overlap correction, rather than treating the meter as a note endpoint.
    expect(arc.top - arc.height).toBeLessThan(control.top)
    expect(layout.systems[0]!.lanes[0]!.top).toBeGreaterThanOrEqual(relation.last.top)
  })

  it('connects above a marked high note without duplicating its covered octave-dot gap beside a control', () => {
    const layout = layoutNativeScore(parseM3NDocument('{4/4}\nN: 1 2 3 4e~ | {3/4}4e{tip} 5 6 |||'), options)
    const relation = layout.relations.find(relation => relation.kind === 'tie')!
    const arc = nativeArcGeometry(relation, layout.systems[0]!)
    expect(nativeTiePortTop(relation.first) - relation.first.tieTop!).toBeCloseTo(24 * 0.05)
    const mark = relation.last.markLayout!.find(value => value.name === 'tip')!
    expect(arc.top - arc.height).toBeCloseTo(-mark.top)
  })

  it('clears a marked intervening note in a cross-system fragment', () => {
    const layout = layoutNativeScore(parseM3NDocument('{3/4}\nN: {lg}1 2ee{tip} 3 | {br}4 5 6{/} |||'), options)
    const relation = layout.relations.find(relation => relation.kind === 'slur')!
    const arc = nativeArcGeometry(relation, layout.systems[0]!)
    const high = layout.projection.glyphs[1]!
    expect(arc.height).toBeGreaterThan(0)
    expect(arc.top - arc.height).toBeLessThan(nativeTiePortTop(high))
    const tips = high.musicInk!.filter(piece => Math.abs(piece.top + high.tieTop!) < 1e-6)
    expect(tips.length).toBeGreaterThan(0)
    for (const x of tips.flatMap(piece => [high.x + piece.left, high.x + piece.right])) {
      expect(nativeArcSlice(arc.commands, x)!.bottom).toBeLessThanOrEqual(-nativeTiePortTop(high) + 1e-7)
    }
    expect(layout.systems[0]!.lanes[0]!.top).toBeCloseTo(arc.top)
  })

  it('measures both ribbon edges at the cubic midpoint and the tapered tips', () => {
    const layout = layoutNativeScore(parseM3NDocument('{2/4}\nN: {lg}1 2{/} |||'), options)
    const arc = nativeArcGeometry(layout.relations[0]!, layout.systems[0]!)
    const middle = nativeArcSlice(arc.commands, (arc.left + arc.right) / 2)!
    expect(middle.top).toBeCloseTo(-arc.top)
    expect(middle.bottom - middle.top).toBeCloseTo(2.16)
    const tip = nativeArcSlice(arc.commands, arc.left)!
    expect(tip.top).toBeCloseTo(tip.bottom)
    expect(nativeArcSlice(arc.commands, arc.left - 1)).toBeUndefined()
  })

  it('starts a continued arc after the shared voice connector', () => {
    const layout = layoutNativeScore(parseM3NDocument('{2/4}\nN: {lg}1 2 | {br}3 4{/} |||\nB: 1d^ | 5d^ |||'), options)
    const second = layout.systems[1]!, relation = layout.relations.find(relation => relation.kind === 'slur')!
    const firstNote = second.measures[0]!.columns[0]!.glyphs.find(glyph => glyph.lane === 'melody')!
    const arc = nativeArcGeometry(relation, second)
    expect(arc.left).toBeGreaterThan(second.measures[0]!.start + 20)
    expect(arc.left).toBeCloseTo(firstNote.x - firstNote.musicLeft!)
  })

  it('fills the measured ribbon without adding an outline that thickens its tips', () => {
    const document = parseM3NDocument('{2/4}\nN: {lg}1 2{/} |||')
    const svg = NativeNumberedNotationScore.create(document).render(options).join('')
    const arcs = svg.match(/<path[^>]+data-m3n-relation="slur"[^>]*>/g)!
    expect(arcs).toHaveLength(1)
    expect(arcs[0]).toContain('fill="#000"')
    expect(arcs[0]).not.toMatch(/\sstroke=/)
    expect(arcs[0]).toContain('transform="translate(0 ')
  })
})

it('keeps an initial accidental outside the arc from changing its musical port', () => {
  const plain = layoutNativeScore(parseM3NDocument('{2/4}\nN: {lg}1 2{/} |||'), options)
  const sharp = layoutNativeScore(parseM3NDocument('{2/4}\nN: {lg}1# 2{/} |||'), options)
  const port = (layout: typeof plain) => nativeTiePortTop(layout.relations[0]!.first)
  expect(port(sharp)).toBeCloseTo(port(plain))
  expect(sharp.relations[0]!.first.musicTop).toBeGreaterThan(port(sharp))
})

it('resolves side ink to a fixed point without moving past already separated components', async () => {
  const { nativeArcInkLift } = await import('./native-curve.js')
  const ribbon = [
    { op: 'M' as const, x: 0, y: -10 }, { op: 'L' as const, x: 100, y: -10 },
    { op: 'L' as const, x: 100, y: -8 }, { op: 'L' as const, x: 0, y: -8 }, { op: 'Z' as const },
  ]
  const high = { left: 20, right: 30, top: -16, bottom: -13 }
  const low = { left: 20, right: 30, top: -12, bottom: -9 }
  expect(nativeArcInkLift(ribbon, 0, 100, [high])).toBe(0)
  expect(nativeArcInkLift(ribbon, 0, 100, [high, low])).toBe(8)
  expect(nativeArcInkLift(ribbon, 0, 100, [low, high])).toBe(8)
  expect(nativeArcInkLift(ribbon, 0, 100, [high], 4)).toBe(8)
})

it('clears measured endpoint side ink through nesting and line breaks', () => {
  for (const source of [
    '{2/4}\nN: {lg}1 2#{/} |||',
    '{2/4}\nN: {lg}1{ac(3)} 2{/} |||',
    '{2/4}\nN: {lg}1 2{ac(3)}{/} |||',
    '{3/4}\nN: {lg}1 {lg}2 3#{/}{/} |||',
    '{2/4}\nN: {lg}1 2 | {br}3# 4{/} |||',
  ]) for (const width of [320, 800]) {
    const layout = layoutNativeScore(parseM3NDocument(source), { width, paged: false })
    for (const system of layout.systems) for (const [relation, placed] of system.relationLayout!) {
      if (relation.kind !== 'tie' && relation.kind !== 'slur') continue
      const arc = nativeArcGeometry(relation, system)
      const dy = placed.ink.top + arc.top
      for (const glyph of system.measures.flatMap(m => m.columns.flatMap(c => c.glyphs))) {
        if (glyph.lane !== relation.first.lane) continue
        for (const piece of glyph.musicInk ?? []) {
          const left = Math.max(arc.left, glyph.x + piece.left), right = Math.min(arc.right, glyph.x + piece.right)
          for (let x = left + 0.001; x < right; x += 0.1) {
            const band = nativeArcSlice(arc.commands, x)!
            expect(band.bottom + dy <= piece.top + 0.002 || band.top + dy >= piece.bottom - 0.002, source).toBe(true)
          }
        }
      }
    }
  }
})

it.each(['3', '5', '7'])('leaves clearance between a tapered slur and flat-topped %s', degree => {
  const layout = layoutNativeScore(parseM3NDocument(`{4/4}\nN: {lg}${degree} 2 1 ${degree}{/} |||`), options)
  const slur = layout.relations.find(relation => relation.kind === 'slur')!
  const arc = nativeArcGeometry(slur, layout.systems[0]!)
  for (const glyph of [slur.first, slur.last]) {
    const inset = (glyph === slur.first ? 1 : -1) * nativeStyle.music / 8
    const edge = nativeArcSlice(arc.commands, glyph.x + inset)!
    expect(-nativeTiePortTop(glyph) - edge.bottom).toBeCloseTo(nativeStyle.music * .05)
  }
})
