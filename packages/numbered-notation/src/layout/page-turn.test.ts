import { parseM3NDocument } from '@m3n/notation'
import { expect, it } from 'vitest'
import { layoutNativeScore, repaginateNativeLayout } from '../native-layout.js'
import { nativeLayoutQuality } from '../native-quality.js'
import { scorePageTurns } from '../page-turn.js'
import { prepareScorePagination, type ScorePageBlock } from './pagination.js'
import { scoreFixedVerticalSpacing, scoreVerticalCost, scoreVerticalSpacing } from './policy.js'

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
  expect(result.positions.map(p => p.page)).toEqual([0, 0, 1, 1, 1, 1])
  expect(result.coreGaps[0]).toBeCloseTo(24, 5)
  expect(result.coreGaps[1]).toBe(result.coreGaps[0])
  const tight = fit({ ...options, pageHeight: 110 })
  expect(tight.positions.map(p => p.page)).toEqual([0, 0, 0, 1, 1, 1])
  expect(tight.pageTurnCost).toBe(.5)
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
  const capacity = 150
  const fit = prepareScorePagination(blocks)
  const result = fit({ margin: 0, gap: vertical.minimum, vertical, pageHeight: capacity })
  expect(result.heights).toHaveLength(3)
  let best = Infinity
  for (let i = 1; i < heights.length; i++) for (let j = i + 1; j < heights.length; j++) {
    const groups = [heights.slice(0, i), heights.slice(i, j), heights.slice(j)]
    const tails = groups.map(rows => capacity - rows.reduce((sum, h) => sum + h, 0))
    const gap = Math.min(vertical.maximum, ...groups.map((rows, n) => tails[n]! / (rows.length - 1)))
    if (gap < vertical.minimum) continue
    const whitespace = (tails.reduce((sum, h) => sum + h, 0) - gap * (heights.length - 3)) / capacity
    best = Math.min(best, costs[i]! + costs[j]! + whitespace + scoreVerticalCost(gap, vertical))
  }
  expect(result.bottomWhitespaceCost + result.verticalCost! + result.pageTurnCost!).toBeCloseTo(best, 5)
})
