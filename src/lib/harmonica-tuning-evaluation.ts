import { harmonicaLayout, isScaleTone, optimizeHarmonicaActions, type HarmonicaAction, type HarmonicaTuning } from './harmonica-scales.ts'

export const HARMONICA_BENCHMARK_RANGE = [64, 94] as const
export const HARMONICA_PATTERN_FAMILIES = ['chromatic', 'steps', 'thirds'] as const
export type HarmonicaPatternFamily = typeof HARMONICA_PATTERN_FAMILIES[number]

const weights = { chromatic: .1, steps: .8, thirds: .1 }
const BACKUP_TOLERANCE = 2
const SCORE_SCALE = 10

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/** Measure the optimum and the cost of enforcing each different hole/breath at a middle note. */
export function measureHarmonicaPhrase(choices: readonly (readonly HarmonicaAction[])[]) {
  const best = optimizeHarmonicaActions(choices)
  const backups = choices.slice(1, -1).map((alternatives, index) => {
    const note = index + 1
    const selected = best.actions[note]!
    const groups = new Map<number, HarmonicaAction[]>()
    for (const action of alternatives) {
      if (action.hole === selected.hole && action.breath === selected.breath) continue
      const id = action.hole * 2 + Number(action.breath === 'draw')
      const group = groups.get(id)
      if (group) group.push(action)
      else groups.set(id, [action])
    }
    const margins = [...groups.values()].map(group => {
      const constrained = choices.map((actions, position) => position === note ? group : actions)
      return optimizeHarmonicaActions(constrained).total - best.total
    }).sort((a, b) => a - b)
    return margins.reduce((sum, margin, rank) =>
      sum + Math.max(0, 1 - margin / BACKUP_TOLERANCE) / 2 ** (rank + 1), 0)
  })
  const flexibility = backups.length ? mean(backups) : 0
  const transitions = Math.max(1, choices.length - 1)
  return {
    ...best,
    cost: best.total / transitions,
    flexibility,
    adjustedCost: Math.max(0, best.total - BACKUP_TOLERANCE * flexibility) / transitions,
  }
}

/** Ascending five-note windows represent both directions under the symmetric cost model. */
export function harmonicaBenchmarkPhrases(key: number, range: readonly [number, number] = HARMONICA_BENCHMARK_RANGE): Record<HarmonicaPatternFamily, number[][]> {
  const [low, high] = range
  const scale = Array.from({ length: high - low + 1 }, (_, index) => low + index).filter(pitch => isScaleTone(pitch, key))
  return {
    chromatic: scale.filter(pitch => pitch >= low + 2 && pitch <= high - 2)
      .map(pitch => [-2, -1, 0, 1, 2].map(offset => pitch + offset)),
    steps: scale.slice(0, -4).map((_, start) => scale.slice(start, start + 5)),
    thirds: scale.slice(0, -8).map((_, start) => [0, 2, 4, 6, 8].map(offset => scale[start + offset]!)),
  }
}

function summarizeFamily(phrases: readonly number[][], choices: ReadonlyMap<number, HarmonicaAction[]>) {
  const metrics = phrases.map(phrase => measureHarmonicaPhrase(phrase.map(pitch => choices.get(pitch) ?? [])))
  const tailCount = Math.ceil(metrics.length / 10)
  const costs = metrics.map(metric => metric.cost).sort((a, b) => b - a)
  const adjusted = metrics.map(metric => metric.adjustedCost).sort((a, b) => b - a)
  const averageCost = mean(costs)
  const tailCost = mean(costs.slice(0, tailCount))
  return {
    phrases: metrics.length,
    averageCost,
    tailCost,
    burden: .7 * averageCost + .3 * tailCost,
    flexibility: mean(metrics.map(metric => metric.flexibility)),
    score: SCORE_SCALE * (.7 * mean(adjusted) + .3 * mean(adjusted.slice(0, tailCount))),
  }
}

function buildBenchmark(range: readonly [number, number]) {
  return Array.from({ length: 12 }, (_, key) => harmonicaBenchmarkPhrases(key, range))
}

const BENCHMARK = buildBenchmark(HARMONICA_BENCHMARK_RANGE)
const FULL_BENCHMARK = buildBenchmark([60, 98])

export function evaluateC6Swaps(holes: readonly number[], fullRange = false) {
  const layout = harmonicaLayout('c6').map((action): HarmonicaAction => holes.includes(action.hole)
    ? { ...action, breath: action.breath === 'blow' ? 'draw' : 'blow' }
    : action)
  return evaluateHarmonicaLayout(layout, fullRange)
}

function actionsByPitch(layout: readonly HarmonicaAction[]) {
  const choices = new Map<number, HarmonicaAction[]>()
  for (const action of layout) {
    const group = choices.get(action.midi)
    if (group) group.push(action)
    else choices.set(action.midi, [action])
  }
  return choices
}

export function harmonicaPositionContinuity(layout: readonly HarmonicaAction[]) {
  const [low, high] = HARMONICA_BENCHMARK_RANGE
  const choices = actionsByPitch(layout)
  return layout.map(action => {
    const neighbors = [-2, -1, 1, 2].flatMap(offset => {
      const pitch = action.midi + offset
      if (action.midi >= low && action.midi <= high && (pitch < low || pitch > high)) return []
      const options = choices.get(pitch)
      return options ? [options] : []
    })
    const costs = neighbors.flatMap((before, index) => neighbors.slice(index).map(after =>
      optimizeHarmonicaActions([before, [action], after]).total / 2))
    return { action, cost: costs.length ? mean(costs) : 0, contexts: costs.length }
  })
}

export function harmonicaChordWindows(layout: readonly HarmonicaAction[]) {
  const windows: { firstHole: number; breath: HarmonicaAction['breath']; pressed: boolean; pitches: number[] }[] = []
  for (const first of layout) {
    const pitches = [first.midi]
    for (let hole = first.hole + 1; hole < first.hole + 4; hole++) {
      const next = layout.find(action => action.hole === hole && action.breath === first.breath && action.pressed === first.pressed)
      if (!next) break
      pitches.push(next.midi)
      windows.push({ firstHole: first.hole, breath: first.breath, pressed: first.pressed, pitches: [...pitches] })
    }
  }
  return windows
}

export function evaluateHarmonicaLayout(layout: readonly HarmonicaAction[], fullRange = false) {
  const phrases = fullRange ? FULL_BENCHMARK : BENCHMARK
  const choices = actionsByPitch(layout)
  const available = [...choices.keys()]
  const keys = phrases.map((benchmark, key) => {
    const families = HARMONICA_PATTERN_FAMILIES.map(family => ({ family, weight: weights[family], ...summarizeFamily(benchmark[family], choices) }))
    return {
      key, families,
      score: families.reduce((sum, item) => sum + item.weight * item.score, 0),
      flexibility: families.reduce((sum, item) => sum + item.weight * item.flexibility, 0),
    }
  })
  const chords = harmonicaChordWindows(layout)
  const referenceChords = [
    { name: 'C 大三和弦', root: 0, intervals: [0, 4, 7], breath: 'blow' },
    { name: 'D 小三和弦', root: 2, intervals: [0, 3, 7], breath: 'draw' },
    { name: 'C6 和弦', root: 0, intervals: [0, 4, 7, 9], breath: 'blow' },
  ].map(({ name, root, intervals, breath }) => ({ name, windows: chords.filter(window =>
    !window.pressed && window.breath === breath && window.pitches.length === intervals.length
    && window.pitches[0]! % 12 === root
    && window.pitches.every((pitch, index) => pitch - window.pitches[0]! === intervals[index])) }))
  return {
    keys,
    range: { low: Math.min(...available), high: Math.max(...available), pitches: available.length },
    score: mean(keys.map(key => key.score)),
    worstKey: keys.reduce((worst, key) => key.score > worst.score ? key : worst),
    flexibility: mean(keys.map(key => key.flexibility)),
    referenceChords,
  }
}

export function evaluateHarmonicaTuning(tuning: HarmonicaTuning) {
  return { tuning, ...evaluateHarmonicaLayout(harmonicaLayout(tuning)) }
}
