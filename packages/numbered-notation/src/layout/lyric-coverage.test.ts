import { expect, it } from 'vitest'
import { ScoreLyricCoverage, scoreLyricRowGap, visibleScoreLyric } from './lyric-coverage.js'
import { prepareScorePagination, type ScorePageBlock } from './pagination.js'
import { scoreCorePagePlanCanWin } from './height-feasibility.js'
import { scoreFixedVerticalSpacing, scoreVerticalSpacing } from './policy.js'

const vertical = scoreVerticalSpacing()
const options = { gap: vertical.minimum, margin: 0, vertical, headerGap: 8 }
const ink = { top: 0, bottom: 10, left: 0, right: 100 }
const row = (lyricLayers: number): ScorePageBlock => ({ height: 10, core: ink, ink: [ink], lyricLayers })

it('weights verses by musical span including rests, simultaneous notes and empty measures', () => {
  const coverage = new ScoreLyricCoverage()
  coverage.startMeasure(0)
  coverage.anchor(10, 2)
  coverage.anchor(10, 1)
  coverage.anchor(30, 1)
  coverage.anchor(50, 0)
  coverage.endMeasure(80)
  coverage.startMeasure(80)
  coverage.endMeasure(120)
  expect(coverage.effectiveLayers).toBe(.5)
  expect(visibleScoreLyric(' \u200b\u2800')).toBe(false)
  expect(visibleScoreLyric('春')).toBe(true)
})

it('preserves fixed and endpoint gaps while varying comfort continuously', () => {
  const layers = [0, .5, 1, 1.5, 2, 3]
  expect(layers.map(l => scoreLyricRowGap(24, vertical, l))).toEqual([24, 8 + 16 / 1.5, 16, 14.4, 8 + 16 / 3, 12])
  for (const l of layers) {
    expect(scoreLyricRowGap(8, vertical, l)).toBe(8)
    expect(scoreLyricRowGap(36, vertical, l)).toBe(36)
    expect(scoreLyricRowGap(21, scoreFixedVerticalSpacing(21), l)).toBe(21)
  }
  expect(scoreLyricRowGap(30, vertical, 1)).toBe(26)
})

it('fits mixed rows from the preceding coverage and averages only same-page music links', () => {
  const fit = prepareScorePagination([row(0), row(1), row(0), row(0), row(3)], {})({ ...options, pageHeight: 58 })
  expect(fit.positions.map(p => p.page)).toEqual([0, 0, 0, 1, 1])
  expect(fit.positions[1]!.top).toBeCloseTo(26, 5)
  expect(fit.positions[2]!.top).toBeCloseTo(48, 5)
  expect(fit.verticalCost).toBeCloseTo((.25 + .0625 + .25) / 3, 6)
  const header = { height: 10, ink: [ink] }
  expect(prepareScorePagination([header, row(1)], {})({ ...options, pageHeight: 30 }).verticalCost).toBe(0)
})

it('retains actual ink clearance and never prunes an affordable lyric plan at minimum spacing', () => {
  const tall = { ...row(2), ink: [{ ...ink, bottom: 30 }] }
  const fit = prepareScorePagination([tall, row(0)], {})({ ...options, pageHeight: 46 })
  expect(fit.positions[1]!.top).toBeCloseTo(36, 5)
  expect(fit.verticalCost).toBeCloseTo(1 / 144, 5)
  const proof = { ...options, minimumPages: 1, maximumPages: 1, musicRows: 2,
    pageHeight: 32, horizontalCost: 0, maximumCost: 1 / 144 }
  expect(scoreCorePagePlanCanWin([row(0), row(0)], proof)).toBe(false)
  expect(scoreCorePagePlanCanWin([row(0), row(0)], { ...proof, maxLyricLayers: 2 })).toBe(true)
})
