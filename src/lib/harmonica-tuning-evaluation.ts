import { harmonicaLayout, isScaleTone, optimizeHarmonicaActions, type HarmonicaAction, type HarmonicaTuning } from './harmonica-scales.ts'

export const HARMONICA_BENCHMARK_RANGE = [64, 94] as const
export const HARMONICA_PATTERN_FAMILIES = ['chromatic', 'thirds', 'turns', 'steps'] as const
export type HarmonicaPatternFamily = typeof HARMONICA_PATTERN_FAMILIES[number]

const weights = { chromatic: 1 / 32, thirds: 5 / 32, turns: 10 / 32, steps: 16 / 32 }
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

/** Reverse-equivalent paths have identical optimal cost and backup margins. */
export function harmonicaBenchmarkPhrases(key: number, range: readonly [number, number] = HARMONICA_BENCHMARK_RANGE): Record<HarmonicaPatternFamily, number[][]> {
  const [low, high] = range
  const scale = Array.from({ length: high - low + 1 }, (_, index) => low + index).filter(pitch => isScaleTone(pitch, key))
  const turns: number[][] = []
  function extend(path: number[], index: number) {
    if (path.length === 5) {
      if (path[0]! < path[4]! || (path[0] === path[4] && path[1]! <= path[3]!)) {
        if (path.some((p, i) => i > 0 && p < path[i - 1]!)) turns.push(path)
      }
      return
    }
    for (const next of [index - 1, index + 1]) {
      if (scale[next] !== undefined) extend([...path, scale[next]!], next)
    }
  }
  scale.forEach((pitch, i) => extend([pitch], i))
  return {
    chromatic: Array.from({ length: high - low - 3 }, (_, i) => [0, 1, 2, 3, 4].map(offset => low + i + offset)),
    steps: scale.slice(0, -4).map((_, i) => scale.slice(i, i + 5)),
    turns,
    thirds: scale.slice(0, -4).map((_, start) => [0, 2, 4].map(offset => scale[start + offset]!)),
  }
}

export function phraseImportance(pitches: readonly number[], key: number, strength = 1) {
  return mean(pitches.map(pitch => {
    const interval = (pitch - key + 12) % 12
    const bonus = !isScaleTone(pitch, key) ? -.5 : [0, 7, 9].includes(interval) ? .2 : 0
    return 1 + strength * bonus
  }))
}

type Sample = { pitches: number[]; id: string; mass: number }
type Metric = Pick<ReturnType<typeof measureHarmonicaPhrase>, 'cost' | 'adjustedCost' | 'flexibility'>

function buildBenchmark(range: readonly [number, number], strength = 1) {
  return Array.from({ length: 12 }, (_, key) => {
    const { chromatic, steps, turns, thirds } = harmonicaBenchmarkPhrases(key, range)
    const group = (paths: number[][]) => {
      const raw = paths.map(pitches => phraseImportance(pitches, key, strength))
      const sum = raw.reduce((a, b) => a + b, 0)
      return paths.map((pitches, i) => ({ pitches, id: pitches.join(','), mass: raw[i]! / sum }))
    }
    return {
      chromatic: chromatic.map(pitches => ({ pitches, id: pitches.join(','), mass: 1 / chromatic.length })),
      steps: group(steps),
      turns: group(turns),
      thirds: group(thirds),
    }
  })
}

// Integrate exactly the most difficult tenth of probability mass, splitting the boundary sample.
function upperDecile(items: (Metric & { mass: number })[], field: 'cost' | 'adjustedCost') {
  items.sort((a, b) => b[field] - a[field])
  let remaining = .1, total = 0
  for (const item of items) {
    const used = Math.min(remaining, item.mass)
    total += used * item[field]
    remaining -= used
    if (remaining <= 0) break
  }
  return total / .1
}

function summarizeFamily(phrases: Sample[], measure: (sample: Sample) => Metric) {
  const metrics = phrases.map(sample => ({ ...measure(sample), mass: sample.mass }))
  const average = (field: keyof Metric) => metrics.reduce((sum, item) => sum + item.mass * item[field], 0)
  const averageCost = average('cost')
  const adjusted = average('adjustedCost')
  const flexibility = average('flexibility')
  const tailCost = upperDecile(metrics, 'cost')
  return {
    phrases: metrics.length, averageCost, tailCost,
    burden: .7 * averageCost + .3 * tailCost,
    flexibility,
    score: SCORE_SCALE * (.7 * adjusted + .3 * upperDecile(metrics, 'adjustedCost')),
  }
}

export const HARMONICA_DESIGN_RANGE = [60, 97] as const
const BENCHMARK = buildBenchmark(HARMONICA_BENCHMARK_RANGE)
const FULL_BENCHMARK = buildBenchmark(HARMONICA_DESIGN_RANGE)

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

export function evaluateHarmonicaLayout(layout: readonly HarmonicaAction[], fullRange = false, strength = 1) {
  const phrases = strength === 1 ? (fullRange ? FULL_BENCHMARK : BENCHMARK)
    : buildBenchmark(fullRange ? HARMONICA_DESIGN_RANGE : HARMONICA_BENCHMARK_RANGE, strength)
  const choices = actionsByPitch(layout)
  const available = [...choices.keys()]
  // Absolute paths shared by multiple keys have the same action costs.
  const cache = new Map<string, Metric>()
  function measure({ id, pitches }: Sample) {
    const cached = cache.get(id)
    if (cached) return cached
    const { cost, adjustedCost, flexibility } = measureHarmonicaPhrase(pitches.map(pitch => choices.get(pitch) ?? []))
    const metric = { cost, adjustedCost, flexibility }
    cache.set(id, metric)
    return metric
  }
  // All keys share the same uniformly weighted absolute chromatic windows.
  const chromatic = summarizeFamily(phrases[0]!.chromatic, measure)
  const keys = phrases.map((benchmark, key) => {
    const families = HARMONICA_PATTERN_FAMILIES.map(family => ({
      family, weight: weights[family],
      ...(family === 'chromatic' ? chromatic : summarizeFamily(benchmark[family], measure)),
    }))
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
