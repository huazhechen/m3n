import { describe, expect, it } from 'vitest'
import { continuityColor, continuityScore, harmonicaLayout, harmonicaScale, isScaleTone, movableDegree, optimizeHarmonicaPhrase, scalePitchLabel, type HarmonicaAction } from './harmonica-scales'

function baseCost(from: HarmonicaAction, to: HarmonicaAction): number {
  const d = Math.abs(from.hole - to.hole)
  const movement = d === 0 ? 0 : 2 * (d * d + d - 1)
  return movement + (from.breath === to.breath ? 0 : 6) + (from.pressed === to.pressed ? 0 : 1)
}

function phraseCost(actions: HarmonicaAction[]): number {
  let base = 0
  const switches: boolean[] = []
  for (let index = 1; index < actions.length; index++) {
    const from = actions[index - 1]!, to = actions[index]!
    switches.push(from.breath !== to.breath)
    base += baseCost(from, to)
  }
  // Alternating runs add 0, 3, 9, 18, 27, ...
  return base + switches.map(value => value ? 'x' : ' ').join('').split(' ').reduce((sum, run) =>
    sum + (run.length < 2 ? 0 : run.length === 2 ? 3 : 9 * (run.length - 2)), 0)
}

function diagramCost(from: HarmonicaAction, to: HarmonicaAction, before: HarmonicaAction[] = [], after: HarmonicaAction[] = []): number {
  const base = baseCost(from, to)
  if (from.breath === to.breath || Math.abs(from.hole - to.hole) >= 2) return base
  const forcesSwitch = (action: HarmonicaAction, options: HarmonicaAction[]) => {
    const breaths = new Set(options.filter(option => Math.abs(option.hole - action.hole) < 2).map(option => option.breath))
    return breaths.size === 1 && !breaths.has(action.breath)
  }
  return base + 3 * (Number(forcesSwitch(from, before)) + Number(forcesSwitch(to, after)))
}

describe('12-hole C chromatic harmonica', () => {
  it('uses solo tuning with the extended high draw reed', () => {
    const layout = harmonicaLayout()
    expect(layout).toHaveLength(48)
    expect(layout.filter(action => !action.pressed && action.breath === 'blow').map(action => action.midi))
      .toEqual([60, 64, 67, 72, 72, 76, 79, 84, 84, 88, 91, 96])
    expect(layout.filter(action => !action.pressed && action.breath === 'draw').map(action => action.midi))
      .toEqual([62, 65, 69, 71, 74, 77, 81, 83, 86, 89, 93, 95])
    for (const action of layout.filter(action => action.pressed)) {
      const open = layout.find(other => other.hole === action.hole && other.breath === action.breath && !other.pressed)!
      expect(action.midi).toBe(open.midi + (action.hole === 12 && action.breath === 'draw' ? 3 : 1))
    }
  })

  it('retunes only the fourth and eighth blow pairs in C6 and scores playable routes', () => {
    const standard = harmonicaLayout(), c6 = harmonicaLayout(true)
    expect(c6).toHaveLength(48)
    for (let index = 0; index < standard.length; index++) {
      const action = standard[index]!, retuned = c6[index]!
      const changed = [4, 8].includes(action.hole) && action.breath === 'blow'
      expect(retuned).toEqual({ ...action, midi: action.midi - (changed ? 3 : 0) })
    }
    expect(c6.filter(action => action.breath === 'blow' && !action.pressed).map(action => action.midi))
      .toEqual([60, 64, 67, 69, 72, 76, 79, 81, 84, 88, 91, 96])
    for (let key = 0; key < 12; key++) {
      const scale = harmonicaScale(key, true)
      expect(scale.difficulty.ascending.total).toBe(scale.difficulty.descending.total)
      for (const route of [scale.difficulty.ascending, scale.difficulty.descending]) {
        expect(route.actions).toHaveLength(15)
        expect(route.total).toBe(phraseCost(route.actions))
        for (const action of route.actions) expect(c6).toContainEqual(action)
      }
      for (const edge of [...scale.transitions, ...scale.descending]) {
        expect(c6).toContainEqual(edge.from)
        expect(c6).toContainEqual(edge.to)
      }
    }
    expect(harmonicaScale(1, true).total).toBeLessThan(harmonicaScale(1).total)
  })

  it('supports the four-hole diminished tuning cycle', () => {
    const layout = harmonicaLayout('diminished')
    expect(layout.filter(action => !action.pressed && action.breath === 'blow').slice(0, 4).map(action => action.midi % 12))
      .toEqual([0, 3, 6, 9])
    expect(layout.filter(action => !action.pressed && action.breath === 'draw').slice(0, 4).map(action => action.midi % 12))
      .toEqual([2, 5, 8, 11])
    expect(new Set(layout.map(action => action.midi % 12))).toEqual(new Set(Array.from({ length: 12 }, (_, pitch) => pitch)))
    for (let key = 0; key < 12; key++) expect(harmonicaScale(key, 'diminished').total).toBeGreaterThanOrEqual(0)
    expect(layout.filter(action => action.pressed).every(action => layout.some(open => open.hole === action.hole && open.breath === action.breath && !open.pressed && action.midi === open.midi + 1))).toBe(true)
  })

  it('supports the specified full blow/draw tuning rows', () => {
    const layout = harmonicaLayout('full-blow-draw')
    const row = (breath: 'blow' | 'draw', pressed: boolean) => layout.filter(action => action.breath === breath && action.pressed === pressed).map(action => action.midi % 12)
    expect(row('blow', true)).toEqual([5, 8, 11, 1, 3, 5, 8, 11, 1, 3, 5, 8])
    expect(row('blow', false)).toEqual([4, 7, 9, 0, 2, 4, 7, 9, 0, 2, 4, 7])
    expect(row('draw', false)).toEqual([6, 9, 11, 2, 4, 6, 9, 11, 2, 4, 6, 9])
    expect(row('draw', true)).toEqual([7, 10, 0, 3, 5, 7, 10, 0, 3, 5, 7, 10])
    for (let key = 0; key < 12; key++) expect(harmonicaScale(key, 'full-blow-draw').total).toBeGreaterThanOrEqual(0)
    const bb = harmonicaScale(10, 'full-blow-draw'), eb = harmonicaScale(3, 'full-blow-draw')
    expect(bb.difficulty.ascending.actions[0]!.midi % 12).toBe(10)
    expect(bb.difficulty.ascending.actions.at(-1)!.midi % 12).toBe(10)
    expect(bb.difficulty.ascending.actions.every(action => action.breath === 'draw')).toBe(true)
    expect(eb.difficulty.ascending.actions[0]!.midi % 12).toBe(3)
    expect(eb.difficulty.ascending.actions.at(-1)!.midi % 12).toBe(3)
    expect(eb.difficulty.ascending.actions.some((action, index, actions) => index > 0 && action.breath !== actions[index - 1]!.breath)).toBe(true)
  })

  it('prioritizes an adjacent move with breath and slide changes over skipping a hole', () => {
    const start: HarmonicaAction = { hole: 1, breath: 'blow', pressed: false, midi: 60 }
    expect(continuityScore(start, start)).toBe(0)
    expect(continuityScore(start, { ...start, pressed: true })).toBe(1)
    expect(continuityScore(start, { ...start, hole: 2 })).toBe(2)
    expect(continuityScore(start, { ...start, breath: 'draw' })).toBe(6)
    expect(continuityScore(start, { ...start, hole: 2, breath: 'draw' })).toBe(8)
    expect(continuityScore(start, { ...start, hole: 2, breath: 'draw', pressed: true })).toBe(9)
    expect(continuityScore(start, { ...start, hole: 3 })).toBe(10)
    expect(continuityScore(start, { ...start, hole: 4 })).toBe(22)
    expect(continuityColor(0)).toBe('hsl(120 65% 38%)')
    expect(continuityColor(15)).toBe('hsl(0 65% 38%)')
    expect(continuityColor(20)).toBe(continuityColor(15))
  })

  it('maps movable-do semitones and octave dots relative to the selected tonic', () => {
    expect(movableDegree(60, 0)).toEqual({ degree: '1', octave: 0 })
    expect(movableDegree(72, 0)).toEqual({ degree: '1', octave: 1 })
    expect(movableDegree(60, 2)).toEqual({ degree: '♭7', octave: -1 })
    expect(movableDegree(66, 2)).toEqual({ degree: '3', octave: 0 })
    expect(movableDegree(97, 1)).toEqual({ degree: '1', octave: 3 })
    expect(scalePitchLabel(71, 6)).toBe('C♭5')
  })

  it('uses substitutes to avoid isolated breathing but charges unavoidable reversals', () => {
    const c = harmonicaScale(0), g = harmonicaScale(7)
    const eToF = c.transitions.find(edge => edge.from.midi === 64 && edge.to.midi === 65)!
    expect(eToF.from.breath).toBe('blow')
    expect(eToF.to.breath).toBe('blow')
    expect(eToF.to.pressed).toBe(true)
    expect(eToF.isolation).toBe(0)
    const fSharpToG = g.transitions.find(edge => edge.from.midi === 66 && edge.to.midi === 67)!
    expect(fSharpToG).toMatchObject({ base: 9, isolation: 6, score: 15 })
    const db = harmonicaScale(1)
    expect(db.transitions.some((edge, index) => index > 0 && JSON.stringify(db.transitions[index - 1]!.to) !== JSON.stringify(edge.from))).toBe(true)
  })

  it('preserves G major’s five-note bottleneck instead of averaging it away', () => {
    const g = harmonicaScale(7)
    const bottleneck = g.difficulty.windows.find(window =>
      window.ascending.actions.map(action => action.midi).join(',') === '74,76,78,79,81')!
    expect(bottleneck.ascending.actions.map(action => action.breath)).toEqual(['draw', 'blow', 'draw', 'blow', 'draw'])
    expect(bottleneck.ascending.total).toBe(48)
    expect(g.difficulty.bottleneck).toBe(bottleneck.ascending.total)
    expect(g.difficulty.bottleneck).toBeGreaterThan(g.difficulty.windowAverage)
    const c6 = harmonicaScale(7, true)
    const improved = c6.difficulty.windows.find(window =>
      window.ascending.actions.map(action => action.midi).join(',') === '74,76,78,79,81')!
    expect(improved.ascending.actions.at(-1)!.breath).toBe('blow')
    expect(improved.ascending.total).toBeLessThan(bottleneck.ascending.total)
    expect(c6.difficulty.bottleneck).toBeLessThan(g.difficulty.bottleneck)
    expect(c6.total).toBeLessThan(g.total)
  })

  it('chooses the adjacent draw reed over the farther C6 blow substitute', () => {
    const layout = harmonicaLayout('c6')
    const far = layout.find(action => action.midi === 69 && action.hole === 4 && action.breath === 'blow')!
    const route = optimizeHarmonicaPhrase([64, 69], 'c6')
    expect(route.actions.map(({ hole, breath }) => [hole, breath])).toEqual([[2, 'blow'], [3, 'draw']])
    expect(route.total).toBeLessThan(continuityScore(route.actions[0]!, far))
  })

  it('optimizes every five-note window across tonic boundaries in both tunings', () => {
    for (const c6 of [false, true]) for (let key = 0; key < 12; key++) {
      const layout = harmonicaLayout(c6), scale = harmonicaScale(key, c6)
      expect(scale.difficulty.windows).toHaveLength(7)
      const starts = new Set<number>()
      const costs: number[] = []
      for (const window of scale.difficulty.windows) {
        starts.add((window.ascending.actions[0]!.midi - key + 12) % 12)
        expect(window.descending.actions.map(action => action.midi)).toEqual(window.ascending.actions.map(action => action.midi).reverse())
        expect(window.ascending.total).toBe(window.descending.total)
        for (const route of [window.ascending, window.descending]) {
          expect(route.actions).toHaveLength(5)
          for (const action of route.actions) expect(layout).toContainEqual(action)
          let routes: HarmonicaAction[][] = [[]]
          for (const action of route.actions) routes = routes.flatMap(prefix =>
            layout.filter(choice => choice.midi === action.midi).map(choice => [...prefix, choice]))
          expect(route.total).toBe(Math.min(...routes.map(phraseCost)))
          costs.push(route.total)
        }
      }
      expect([...starts].sort((a, b) => a - b)).toEqual([0, 2, 4, 5, 7, 9, 11])
      expect(scale.difficulty.bottleneck).toBe(Math.max(...costs))
      expect(scale.difficulty.windowAverage).toBe(costs.reduce((sum, cost) => sum + cost, 0) / costs.length)
    }
  })

  it('shows both upper and lower F-major 3–4–5 paths when C6 provides them', () => {
    const scale = harmonicaScale(5, true)
    for (const offset of [0, 12]) for (const breath of ['blow', 'draw'] as const) {
      for (const [from, to] of [[69 + offset, 70 + offset], [70 + offset, 72 + offset]]) {
        expect(scale.diagramTransitions.some(edge => edge.from.midi === from && edge.to.midi === to
          && edge.from.breath === breath && edge.to.breath === breath)).toBe(true)
        expect(scale.diagramDescending.some(edge => edge.from.midi === to && edge.to.midi === from
          && edge.from.breath === breath && edge.to.breath === breath)).toBe(true)
      }
    }
  })

  it('only supplements the primary route with one nearby connection per breath half', () => {
    for (const tuning of ['standard', 'c6', 'diminished', 'full-blow-draw'] as const) for (let key = 0; key < 12; key++) {
      const scale = harmonicaScale(key, tuning)
      for (const [direction, edges] of [[1, scale.diagramTransitions], [-1, scale.diagramDescending]] as const) {
        const ids = edges.map(edge => JSON.stringify([edge.from, edge.to]))
        expect(new Set(ids).size).toBe(ids.length)
        for (let index = 0; index < scale.notes.length - 1; index++) {
          const fromIndex = direction === 1 ? index : scale.notes.length - 1 - index
          const toIndex = fromIndex + direction
          const fromNote = scale.notes[fromIndex]!, toNote = scale.notes[toIndex]!
          const pairEdges = edges.filter(edge => edge.from.midi === fromNote.midi && edge.to.midi === toNote.midi)
          const primary = (direction === 1 ? scale.transitions : scale.descending)[index]!
          expect(pairEdges).toContain(primary)
          expect(pairEdges.length).toBeLessThanOrEqual(3)
          expect(pairEdges.filter(edge => edge.from.breath !== edge.to.breath).length)
            .toBe(Number(primary.from.breath !== primary.to.breath))
          for (const breath of ['blow', 'draw'] as const) {
            const costs = fromNote.actions.filter(from => from.breath === breath).flatMap(from =>
              toNote.actions.filter(to => to.breath === breath && Math.abs(to.hole - from.hole) < 2).map(to => baseCost(from, to)))
            const drawn = pairEdges.filter(edge => edge.from.breath === breath && edge.to.breath === breath)
            if (costs.length) {
              expect(drawn).toHaveLength(1)
              expect(drawn[0]!.score).toBe(Math.min(...costs))
            } else {
              expect(drawn.every(edge => edge === primary)).toBe(true)
            }
          }
        }
      }
    }
  })

  it('finds the global optimum against exhaustive playable fingerings in every key', () => {
    for (const c6 of [false, true]) {
      const layout = harmonicaLayout(c6)
      for (let key = 0; key < 12; key++) {
        const pitches = [0, 2, 4, 5, 7, 9, 11, 12].map(offset => 60 + key + offset)
        for (const phrase of [pitches, [...pitches].reverse()]) {
          let routes: HarmonicaAction[][] = [[]]
          for (const midi of phrase) routes = routes.flatMap(route => layout.filter(action => action.midi === midi).map(action => [...route, action]))
          const best = optimizeHarmonicaPhrase(phrase, c6)
          expect(best.actions.map(action => action.midi)).toEqual(phrase)
          expect(best.total).toBe(Math.min(...routes.map(phraseCost)))
        }
      }
    }
  })

  it('charges consecutive breath changes across jumps and caps the surcharge', () => {
    // Unique reeds: E4 (blow), F#4 (draw), G4 (blow), A4 (draw).
    const alternating = optimizeHarmonicaPhrase([64, 66, 67, 69])
    const isolated = optimizeHarmonicaPhrase([64, 66, 67, 67])
    const extras = (route: ReturnType<typeof optimizeHarmonicaPhrase>) => route.total - route.actions.slice(1)
      .reduce((sum, action, index) => sum + baseCost(route.actions[index]!, action), 0)
    expect(extras(alternating)).toBe(9)
    expect(extras(isolated)).toBe(3)
    expect(extras(optimizeHarmonicaPhrase([64, 66, 76, 78]))).toBe(9)
    for (const [changes, expected] of [[1, 0], [2, 3], [3, 9], [4, 18], [5, 27], [6, 36]]) {
      const route = optimizeHarmonicaPhrase(Array.from({ length: changes! + 1 }, (_, index) => index % 2 ? 66 : 64))
      expect(extras(route)).toBe(expected)
    }
    expect(optimizeHarmonicaPhrase([])).toEqual({ actions: [], total: 0 })
    expect(() => optimizeHarmonicaPhrase([59])).toThrow(RangeError)
  })

  it('independently minimizes each adjacent pair in both directions, allowing substitute breaks', () => {
    const layout = harmonicaLayout()
    for (let key = 0; key < 12; key++) {
      const scale = harmonicaScale(key)
      const pitches = [...new Set(layout.filter(action => isScaleTone(action.midi, key)).map(action => action.midi))].sort((a, b) => a - b)
      expect(scale.notes.map(note => note.midi)).toEqual(pitches)
      expect(scale.transitions).toHaveLength(pitches.length - 1)
      const average = (scale.difficulty.ascending.total + scale.difficulty.descending.total) / 2
      expect(scale.total).toBe(Math.round((.4 * scale.difficulty.bottleneck / 4 + .4 * scale.difficulty.windowAverage / 4 + .2 * average / 14) * 14))
      expect(scale.difficulty.ascending.total).toBe(scale.difficulty.descending.total)
      for (const route of [scale.difficulty.ascending, scale.difficulty.descending]) {
        expect(route.actions).toHaveLength(15)
        expect(Math.abs(route.actions.at(-1)!.midi - route.actions[0]!.midi)).toBe(24)
        expect(Math.min(...route.actions.map(action => action.midi))).toBe(60 + key)
        expect(route.total).toBe(phraseCost(route.actions))
        for (const action of route.actions) expect(layout).toContainEqual(action)
      }
      for (const [direction, edges] of [[1, scale.transitions], [-1, scale.descending]] as const) {
        for (const edge of edges) {
          expect(layout).toContainEqual(edge.from)
          expect(layout).toContainEqual(edge.to)
          const fromIndex = pitches.indexOf(edge.from.midi), toIndex = pitches.indexOf(edge.to.midi)
          const possible: number[] = []
          for (const from of layout.filter(action => action.midi === edge.from.midi)) {
            for (const to of layout.filter(action => action.midi === edge.to.midi)) {
              const before = layout.filter(action => action.midi === pitches[fromIndex - direction])
              const after = layout.filter(action => action.midi === pitches[toIndex + direction])
              possible.push(diagramCost(from, to, before, after))
            }
          }
          expect(edge.score).toBe(Math.min(...possible))
        }
      }
    }
  })
})

// Check every tuning and key against the visible SVG bounds.
it('uses finite, bounded twelve-hole geometry and local connection lanes for every key and tuning', async () => {
  const { harmonicaDiagram, harmonicaPosition, HARMONICA_TUNINGS, HARMONICA_FIFTHS } = await import('./harmonica-diagram')
  expect(new Set(HARMONICA_FIFTHS).size).toBe(12)
  for (const tuning of HARMONICA_TUNINGS) for (let key = 0; key < 12; key++) {
    const diagram = harmonicaDiagram(key, tuning)
    const tiles = harmonicaLayout(tuning).map(action => ({ ...action, ...harmonicaPosition(action) }))
    expect(tiles).toHaveLength(48)
    expect(new Set(tiles.map(tile => tile.hole)).size).toBe(12)
    expect(tiles.every(tile => tile.x >= 26 && tile.x + 44 <= 618 && tile.y >= 4 && tile.y + 44 <= 316)).toBe(true)
    for (const edge of diagram.edges) {
      expect([edge.start, edge.control, edge.end].every(point => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true)
      expect(edge.path).not.toMatch(/NaN|Infinity/)
    }
  }
})
