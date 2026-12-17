import { describe, expect, it } from 'vitest'
import { sortedScoreInkSeparation, cacheScoreInkSeparation, scoreInkChannel, scoreVisualInkGapCost } from './ink-separation.js'
import { scorePageCollision } from './page-collision.js'
import type { NativeInk } from '../native-ink.js'

const exhaustive = (upper: NativeInk[], lower: NativeInk[]) => {
  let distance = -Infinity
  for (const a of upper) for (const b of lower) if (Math.min(a.right, b.right) > Math.max(a.left, b.left)) distance = Math.max(distance, a.bottom - b.top)
  return distance
}
const compare = (upper: NativeInk[], lower: NativeInk[]) => {
  const a=[...upper].sort((a,b)=>a.left-b.left), b=[...lower].sort((a,b)=>a.left-b.left)
  const expected=exhaustive(upper,lower)
  expect(sortedScoreInkSeparation(a,b)).toBe(expected)
  cacheScoreInkSeparation(a);cacheScoreInkSeparation(b)
  const reverse = exhaustive(lower, upper)
  for (let repeat = 0; repeat < 4; repeat++) {
    expect(sortedScoreInkSeparation(a,b)).toBe(expected)
    expect(sortedScoreInkSeparation(b,a)).toBe(reverse)
  }
}

describe('horizontal ink sweep for vertical pagination', () => {
  it('scores exact visual clearance at the shared comfort and minimum anchors',()=>{
    const upper=[{left:0,right:100,top:0,bottom:10}]
    const lower=[{left:0,right:100,top:0,bottom:10}]
    expect(scoreVisualInkGapCost(upper,lower,22)).toBeCloseTo(1)
    expect(scoreVisualInkGapCost(upper,lower,28)).toBeCloseTo(.25)
    expect(scoreVisualInkGapCost(upper,lower,34)).toBe(0)
  })
  it('matches touching boundaries, nested spans, expired leaders and zero-width marks', () => {
    const upper = [
      { left: 0, right: 10, top: 0, bottom: 100 },
      { left: 1, right: 2, top: 0, bottom: 200 },
      { left: 20, right: 30, top: 0, bottom: 50 },
      { left: 25, right: 25, top: 0, bottom: 1000 },
    ]
    compare(upper, [
      { left: 10, right: 20, top: -1000, bottom: 0 },
      { left: 3, right: 25, top: -10, bottom: 0 },
      { left: 21, right: 22, top: -20, bottom: 0 },
      { left: 25, right: 25, top: -1000, bottom: 0 },
    ])
    compare([], upper); compare(upper, [])
  })
  it('matches exhaustive separation across randomized row pairs', () => {
    let seed = 98765
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 }
    const row = () => Array.from({ length: 80 }, () => {
      const left = random() * 500 - 100, top = random() * 50 - 25
      return { left, right: left + random() * 80, top, bottom: top + random() * 50 }
    })
    for (let i = 0; i < 100; i++) compare(row(), row())
  })
})

it('preserves infinite header spans and fresh results for mutable public arrays',()=>{
 const header=[{left:-Infinity,right:Infinity,top:0,bottom:30}]
 const row=[{left:10,right:20,top:-10,bottom:15},{left:15,right:25,top:-15,bottom:20}]
 compare(header,row);compare(row,header)
 expect(sortedScoreInkSeparation(header,row)).toBe(45)
 row[1]!.top=-30
 expect(sortedScoreInkSeparation(header,row)).toBe(60)
})


it('preserves late intersections behind expired leaders and ignores disjoint tails', () => {
  const tail = Array.from({ length: 200 }, (_, i) => ({
    left: 1000 + i * 3, right: 1002 + i * 3, top: -10000, bottom: 10000,
  }))
  const fixed = [
    { left: 0, right: 100, top: -10, bottom: 20 },
    { left: 1, right: 2, top: -100, bottom: 200 },
  ]
  for (const last of [2, 99, 100, 101]) compare(fixed, [
    { left: last, right: last + 1, top: 0, bottom: 5 }, ...tail,
  ])
  compare(fixed, tail)
  compare(tail, fixed)
})


it('matches exhaustive single-interval queries with finite and unbounded spans', () => {
  const row = [
    { left: -20, right: -10, top: -12, bottom: 30 },
    { left: 0, right: 10, top: -8, bottom: 17 },
    { left: 5, right: 5, top: -1000, bottom: 1000 },
    { left: 10, right: 20, top: -15, bottom: 25 },
  ]
  for (const [left, right] of [[-Infinity, Infinity], [-10, 0], [0, 0], [5, 12], [20, 30]]) {
    const single = [{ left: left!, right: right!, top: -4, bottom: 11 }]
    compare(single, row); compare(row, single); compare(single, single)
  }
})

it('reuses immutable row extrema for changing full-span headers with exact single-sweep parity', () => {
  const row = [
    { left: -Infinity, right: -2, top: -0, bottom: 12.125 },
    { left: -1, right: 3, top: -17.375, bottom: 0 },
    { left: 0, right: 0, top: -1000, bottom: 1000 },
    { left: 4, right: Infinity, top: 0, bottom: 22.5 },
    { left: Infinity, right: Infinity, top: -2000, bottom: 2000 },
  ]
  cacheScoreInkSeparation(row)
  for (const offset of [0, 17.25, -3.125, 1e100, 0]) {
    const header = [{ left: -Infinity, right: Infinity, top: offset - 12, bottom: offset }]
    expect(sortedScoreInkSeparation(header, row)).toBe(exhaustive(header, row))
    expect(sortedScoreInkSeparation(row, header)).toBe(exhaustive(row, header))
  }
  for (const top of [-Infinity, Infinity, NaN]) {
    const unusual = [{ left: 0, right: 2, top, bottom: 5 }, { left: 1, right: 3, top: -1, bottom: 7 }]
    cacheScoreInkSeparation(unusual)
    const header = [{ left: -Infinity, right: Infinity, top: 0, bottom: 12 }]
    expect(sortedScoreInkSeparation(header, unusual)).toBe(exhaustive(header, unusual))
  }
})

it('preserves exact collision constraints when real rules dominate interior ink', () => {
  let seed = 43
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  const sort = (ink: NativeInk[]) => ink.sort((a, b) => a.left - b.left)
  for (let trial = 0; trial < 120; trial++) {
    const upperRules = [0, 25, 60].map(left => ({ left, right: left + 30, top: -2, bottom: 2 }))
    const lowerRules = upperRules.map(piece => ({ ...piece, top: -3, bottom: 3 }))
    const music = () => Array.from({ length: 60 }, (_, index) => {
      const left = random() * 100, top = random() * 24 - 12
      return { left, right: left + (index % 11 ? random() * 20 : 0), top, bottom: top + random() * 16 }
    })
    const upper = [...upperRules, ...music()], lower = [...lowerRules, ...music()]
    const expected = scorePageCollision({ ink: sort([...upper]) }, { ink: sort([...lower]) })
    const reducedUpper = sort(scoreInkChannel(upper, upperRules, 'bottom'))
    const reducedLower = sort(scoreInkChannel(lower, lowerRules, 'top'))
    expect(scorePageCollision({ ink: reducedUpper }, { ink: reducedLower })).toEqual(expected)
    for (const projection of [{ scale: .5, xOffset: -3, epsilon: 1e-7 }, { scale: 2, xOffset: 7, epsilon: 0 }]) {
      const project = (p: NativeInk) => ({ left: (p.left + projection.xOffset) * projection.scale + projection.epsilon,
        right: (p.right + projection.xOffset) * projection.scale - projection.epsilon,
        top: p.top * projection.scale + projection.epsilon, bottom: p.bottom * projection.scale - projection.epsilon })
      const projected = upper.map(project).filter(piece => piece.right > piece.left)
      expect(scoreInkChannel(upper, upperRules.map(project), 'bottom', projection))
        .toEqual(scoreInkChannel(projected, upperRules.map(project), 'bottom'))
    }
  }
  const rules = [{ left: 0, right: 5, top: 0, bottom: 10 }, { left: 5, right: 10, top: 0, bottom: 10 }]
  const bridge = { left: 1, right: 9, top: 2, bottom: 8 }
  const point = { left: 5, right: 5, top: 0, bottom: 1 }
  expect(scorePageCollision({ ink: sort(scoreInkChannel([...rules, bridge], rules, 'bottom')) }, { ink: [point] }).collision).toBe(8)
  const fullRule = [{ left: 0, right: 100, top: 0, bottom: 10 }]
  const interior = Array.from({ length: 40 }, (_, index) => ({ left: index, right: index + 1, top: 2, bottom: 8 }))
  expect(scoreInkChannel([...fullRule, ...interior], fullRule, 'bottom')).toEqual(fullRule)
})


it('shares extended visual ink across both directions and multiple neighbors with exact piecewise costs', () => {
  const expected = (upper: NativeInk[], lower: NativeInk[], distance: number) => {
    const extend = (pieces: NativeInk[]) => {
      const left = Math.min(...pieces.map(piece => piece.left)), right = Math.max(...pieces.map(piece => piece.right))
      return pieces.map(piece => ({ ...piece, left: Math.max(left, piece.left - 12), right: Math.min(right, piece.right + 12) }))
    }
    const above = extend(upper), below = extend(lower)
    const edges = [...new Set([...above, ...below].flatMap(piece => [piece.left, piece.right]))].sort((a, b) => a - b)
    let span = 0, loss = 0
    for (let i = 1; i < edges.length; i++) {
      const left = edges[i - 1]!, right = edges[i]!, midpoint = (left + right) / 2
      const first = above.filter(piece => piece.left < midpoint && piece.right > midpoint)
      const second = below.filter(piece => piece.left < midpoint && piece.right > midpoint)
      if (!first.length || !second.length) continue
      const gap = Math.max(0, distance - Math.max(...first.map(piece => piece.bottom)) + Math.min(...second.map(piece => piece.top)))
      span += right - left
      loss += (right - left) * Math.max(0, 24 - gap) ** 2
    }
    return span ? loss / span / 144 : 0
  }
  let seed = 871
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  for (let sample = 0; sample < 50; sample++) {
    const rows = Array.from({ length: 3 }, () => Array.from({ length: 8 }, () => {
      const left = Math.floor(random() * 120), top = Math.floor(random() * 40) - 20
      return { left, right: left + 1 + Math.floor(random() * 30), top, bottom: top + 1 + Math.floor(random() * 30) }
    }))
    const originals = structuredClone(rows)
    for (const upper of rows) for (const lower of rows) for (const distance of [12, 24, 36, 60])
      expect(scoreVisualInkGapCost(upper, lower, distance)).toBeCloseTo(expected(upper, lower, distance), 12)
    expect(rows).toEqual(originals)
  }
})

it('keeps the exact contour after dropping a dominated leader or incoming piece', () => {
  const upper = [
    { left: 0, right: 40, top: -1, bottom: 2 },
    { left: 1, right: 20, top: -2, bottom: 4 },
    { left: 2, right: 10, top: -3, bottom: 8 },
    { left: 3, right: 30, top: -4, bottom: 12 },
    { left: 4, right: 25, top: -3, bottom: 10 },
    { left: 5, right: 35, top: -4, bottom: 12 },
    { left: 6, right: 50, top: -5, bottom: 20 },
    { left: 51, right: 60, top: -6, bottom: 22 },
  ]
  for (let left = 0; left <= 60; left++) {
    const lower = [
      { left, right: left + .5, top: -7, bottom: 9 },
      { left: left + .75, right: left + 1, top: -8, bottom: 10 },
    ]
    compare(upper, lower)
  }
})
