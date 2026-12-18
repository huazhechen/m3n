import { parseM3NDocument } from '@m3n/notation'
import { expect, it } from 'vitest'
import { layoutNativeScore, repaginateNativeLayout } from '../native-layout.js'
import { nativeLayoutQuality } from '../native-quality.js'
import { scorePageTurns } from '../page-turn.js'
import { prepareScorePagination, type ScorePageBlock } from './pagination.js'
import { scoreFixedVerticalSpacing, scoreVerticalSpacing } from './policy.js'
import { fitScorePageGap } from './turn-pagination.js'

const run = '((1 2 3 4))'
function turns(notes: string, tempo = 120) {
  const score = parseM3NDocument(`{1/4}{${tempo}qpm}\nN: ${notes}`)
  const part = [...score.parts.values()][0]!
  return scorePageTurns(part.melody, part.bass, score.tempo)
}

it('prices both sides of a turn using written tempo, rests and attack duration', () => {
  const notes = [run, run, '0', run, '1', run].join(' | ')
  const fast = turns(notes).map(t => t.before)
  expect(fast).toEqual([0, .25, 0, 0, 0, 0])
  expect(turns(notes, 60)[1]!.before).toBeLessThan(fast[1]!)
  expect(turns(`${run} | {30qpm}${run}`)[1]!.before).toBe(0)
  expect(turns(`${run} | ([1 2 3:2])`)[1]!.before).toBeGreaterThan(0)
})

it('charges only boundaries crossed on the return, including implicit starts', () => {
  expect(turns('1 | ||: 2 | 3 :|| 4 | 5').map(t => t.before)).toEqual([0, 0, .125, 0, 0])
  expect(turns('1 | 2 :|| 3 | 4').map(t => t.before)).toEqual([0, .125, 0, 0])
  expect(turns('||: 1 :|| 2')[0]!.inside).toBe(.375)
  expect(turns(`${run} |\n===Next\nN: ${run}`)[1]!.before).toBe(0)
})

const block = (turn: number): ScorePageBlock => ({
  height: 20, ink: [{left: 0, right: 10, top: 0, bottom: 20}], core: { top: 0, bottom: 20 }, pageTurnBefore: turn,
})
it('finds the best pair of turns jointly without adding pages or detaching a header', () => {
  const blocks = [{ height: 5, ink: [{left: 0, right: 10, top: 0, bottom: 5}] }, ...[0, .5, 0, .5, .5, 0, .5].map(block)]
  const fit = prepareScorePagination(blocks)
  const options = { margin: 0, gap: 10, headerGap: 5, vertical: scoreFixedVerticalSpacing(10) }
  const result = fit({ ...options, pageHeight: 90 })
  expect(result.positions.map(p => p.page)).toEqual([0, 0, 0, 1, 1, 1, 2, 2])
  expect(result.pageTurnCost).toBe(0)
  expect(fit({ ...options, pageHeight: Infinity }).heights).toHaveLength(1)
  expect(() => fit({ ...options, pageHeight: 90, pageCeiling: 2 })).toThrow()
})

it('refits the shared gap when moving a turn and respects the minimum clearance', () => {
  const fit = prepareScorePagination([0, .5, 0, .5, .5, .5].map(block))
  const options = { margin: 0, gap: 12, vertical: scoreVerticalSpacing() }
  const result = fit({ ...options, pageHeight: 152 })
  expect(result.positions.map(p => p.page)).toEqual([0, 0, 0, 0, 1, 1])
  expect(result.coreGaps[0]).toBeCloseTo(24, 5)
  expect(result.coreGaps[1]).toBe(result.coreGaps[0])
  const tight = fit({ ...options, pageHeight: 110 })
  expect(tight.positions.map(p => p.page)).toEqual([0, 0, 0, 1, 1, 1])
  expect(tight.pageTurnCost).toBe(.5)
})

it('retains two-page positions and exact gap when the tighter span is fitted first', () => {
  let seed = 139
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  let pairs = 0
  for (let sample = 0; sample < 120; sample++) {
    const rows = Array.from({ length: 7 + sample % 8 }, (_, i) => ({
      ...block(i % 4 / 8), lyricLayers: sample % 2 ? random() * 3 : 0, resolvedInk: true,
      ink: [{ left: 0, right: 10, top: -random() * 14, bottom: 14 + random() * 34 }],
    }))
    const heading = (gap: number) => ({ height: 12 + gap / 3, ink: [{ left: 0, right: 10, top: 0, bottom: 12 + gap / 3 }] })
    const blocks = sample % 3 ? [{ ...heading(12), atRowGap: heading }, ...rows] : rows
    const options = { margin: 5, pageHeight: rows.length * 28 + 30, gap: 12,
      headerGapRatio: 2 / 3, vertical: scoreVerticalSpacing() }
    const expected = prepareScorePagination(blocks)(options)
    if (expected.heights.length !== 2) continue
    pairs++
    expect(prepareScorePagination(blocks, { immutableBlocks: true })(options)).toEqual(expected)
  }
  expect(pairs).toBeGreaterThan(60)
})

it('keeps numbered measurement and repagination in agreement for unavoidable rapid turns', () => {
  const score = parseM3NDocument('{1/4}{120qpm}\nN: ' + Array(18).fill(run).join(' | {br} '))
  const layout = layoutNativeScore(score, { width: 360, paged: true, pageMargin: 0 })
  const pages = layout.pages.length
  expect(pages).toBeGreaterThan(1)
  expect(nativeLayoutQuality(layout).pageTurnCost).toBe((pages - 1) * .25)
  repaginateNativeLayout(layout, false)
  expect(nativeLayoutQuality(layout).pageTurnCost).toBe(0)
  repaginateNativeLayout(layout, true)
  expect(nativeLayoutQuality(layout).pageTurnCost).toBe((pages - 1) * .25)
})

it('matches exhaustive three-page splits with unequal row heights and shared clearance', () => {
  const heights = [22, 24, 21, 28, 21, 26, 24, 25, 20, 26]
  const costs = [0, .25, 0, .125, .375, .25, .125, 0, .25, .375]
  const blocks = heights.map((height, i) => ({
    height, ink: [{ left: 0, right: 20, top: 0, bottom: height }],
    core: { top: 0, bottom: height }, pageTurnBefore: costs[i],
  }))
  const vertical = scoreVerticalSpacing()
  const capacity = 165
  const fit = prepareScorePagination(blocks)
  const result = fit({ margin: 0, gap: vertical.minimum, vertical, pageHeight: capacity })
  expect(result.heights).toHaveLength(3)
  let best = Infinity
  for (let i = 1; i < heights.length; i++) for (let j = i + 1; j < heights.length; j++) {
    const groups = [heights.slice(0, i), heights.slice(i, j), heights.slice(j)]
    const tails = groups.map(rows => capacity - rows.reduce((sum, h) => sum + h, 0))
    const gap = Math.min(vertical.maximum, ...groups.map((rows, n) => tails[n]! / (rows.length - 1)))
    if (gap < vertical.minimum) continue
    const whitespace = (tails[0]! + tails[1]! - gap * (groups[0]!.length - 1 + groups[1]!.length - 1)) / capacity
    best = Math.min(best, costs[i]! + costs[j]! + whitespace)
  }
  expect(result.bottomWhitespaceCost + result.verticalCost! + result.pageTurnCost!).toBeCloseTo(best, 5)
})

it('replays the same binary gap grid after additional interpolation probes', () => {
  const vertical = { minimum: 3, comfortable: 17, maximum: 31 }
  let seed = 1703
  const random = () => { seed = seed * 48271 % 2147483647; return seed / 2147483647 }
  for (let i = 0; i < 1000; i++) {
    const root = vertical.minimum + random() * (vertical.maximum - vertical.minimum)
    const kink = vertical.minimum + random() * (vertical.maximum - vertical.minimum)
    const slope = .05 + random() * 5
    const residual = (gap: number) => slope * (gap - root)
      + Math.max(0, gap - kink) ** 2 - Math.max(0, root - kink) ** 2
    const upper = Math.min(vertical.maximum, root + random() * (vertical.maximum - root))
    if (residual(upper) <= 0) continue
    const args = [vertical, upper, residual(vertical.minimum), residual(upper), residual] as const
    expect(fitScorePageGap(...args, true)).toBe(fitScorePageGap(...args, false))
  }
})

it('falls back to the binary grid when a supplementary probe throws', () => {
  const vertical = { minimum: 0, comfortable: 12, maximum: 24 }
  const residual = (gap: number) => gap * gap - 200
  const originalProbes = new Set<number>()
  const expected = fitScorePageGap(vertical, 24, residual(0), residual(24), gap => {
    originalProbes.add(gap)
    return residual(gap)
  }, false)
  let failed = 0
  const actual = fitScorePageGap(vertical, 24, residual(0), residual(24), gap => {
    if (!originalProbes.has(gap)) { failed++; throw new Error('Extra probe unavailable') }
    return residual(gap)
  }, true)
  expect(failed).toBe(1)
  expect(actual).toBe(expected)
})

it('preserves the grid when the later secant probe fails', () => {
  const vertical = { minimum: 0, comfortable: 12, maximum: 24 }
  const residual = (gap: number) => gap * gap - 200
  let probes = 0
  const actual = fitScorePageGap(vertical, 24, residual(0), residual(24), gap => {
    probes++
    if (probes === 5) throw new Error('Secant probe unavailable')
    return residual(gap)
  }, true)
  expect(probes).toBeGreaterThan(5)
  expect(actual).toBe(fitScorePageGap(vertical, 24, residual(0), residual(24), residual, false))
})
