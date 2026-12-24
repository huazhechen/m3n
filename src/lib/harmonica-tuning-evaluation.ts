import { harmonicaLayout, isScaleTone, optimizeHarmonicaActions, type HarmonicaAction, type HarmonicaTuning } from './harmonica-scales.ts'

export const HARMONICA_PATTERN_FAMILIES = ['steps', 'turns', 'mixed'] as const
export type HarmonicaPatternFamily = typeof HARMONICA_PATTERN_FAMILIES[number]

const weights = { steps: 4 / 7, turns: 2 / 7, mixed: 1 / 7 }
const BACKUP_TOLERANCE = 2
const SCORE_SCALE = 10
// An adjacent move with one breath change and a slide change, before alternation penalties.
const REFERENCE_SCORE = SCORE_SCALE * (2 + 6 + 1)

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
export function harmonicaBenchmarkPhrases(key: number, range: readonly [number, number]): Record<HarmonicaPatternFamily, number[][]> {
  const [low, high] = range
  const scale = Array.from({ length: high - low + 1 }, (_, index) => low + index).filter(pitch => isScaleTone(pitch, key))
  const families: Record<HarmonicaPatternFamily, number[][]> = { steps: [], turns: [], mixed: [] }
  function extend(path: number[], index: number, hasThird: boolean) {
    if (path.length === 5) {
      // Keep the lexicographically smaller orientation, including palindromes once.
      if (path[0]! > path[4]! || (path[0] === path[4] && path[1]! > path[3]!)) return
      if (hasThird) families.mixed.push(path)
      else if (path.some((pitch, i) => i > 0 && pitch < path[i - 1]!)) families.turns.push(path)
      else families.steps.push(path)
      return
    }
    for (const delta of hasThird ? [-1, 1] : [-2, -1, 1, 2]) {
      const next = index + delta
      if (scale[next] !== undefined) extend([...path, scale[next]!], next, hasThird || Math.abs(delta) === 2)
    }
  }
  scale.forEach((pitch, i) => extend([pitch], i, false))
  return families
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
    const { steps, turns, mixed } = harmonicaBenchmarkPhrases(key, range)
    const group = (paths: number[][]) => {
      const raw = paths.map(pitches => phraseImportance(pitches, key, strength))
      const sum = raw.reduce((a, b) => a + b, 0)
      return paths.map((pitches, i) => ({ pitches, id: pitches.join(','), mass: raw[i]! / sum }))
    }
    return {
      steps: group(steps),
      turns: group(turns),
      mixed: group(mixed),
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

function weightedBurden(average: number, hardestTenth: number) {
  return (2 * average + hardestTenth) / 3
}

function summarizeFamily(phrases: Sample[], measure: (sample: Sample) => Metric) {
  const metrics = phrases.map(sample => ({ ...measure(sample), mass: sample.mass }))
  const average = (field: keyof Metric) => metrics.reduce((sum, item) => sum + item.mass * item[field], 0)
  const averageCost = average('cost')
  const adjustedAverageCost = average('adjustedCost')
  const flexibility = average('flexibility')
  const tailCost = upperDecile(metrics, 'cost')
  const adjustedTailCost = upperDecile(metrics, 'adjustedCost')
  const linearScore = SCORE_SCALE * weightedBurden(adjustedAverageCost, adjustedTailCost)
  return {
    phrases: metrics.length, averageCost, tailCost, adjustedAverageCost, adjustedTailCost,
    burden: weightedBurden(averageCost, tailCost),
    flexibility,
    linearScore,
    score: linearScore ** 2 / REFERENCE_SCORE,
  }
}

// Reuse normalized samples across layouts with the same playable range.
const benchmarks = new Map<string, ReturnType<typeof buildBenchmark>>()

function benchmark(low: number, high: number, strength: number) {
  if (strength !== 1) return buildBenchmark([low, high], strength)
  const id = `${low}-${high}`
  let phrases = benchmarks.get(id)
  if (!phrases) {
    phrases = buildBenchmark([low, high])
    benchmarks.set(id, phrases)
  }
  return phrases
}

export function evaluateC6Swaps(holes: readonly number[]) {
  const layout = harmonicaLayout('c6').map((action): HarmonicaAction => holes.includes(action.hole)
    ? { ...action, breath: action.breath === 'blow' ? 'draw' : 'blow' }
    : action)
  return evaluateHarmonicaLayout(layout)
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
  const choices = actionsByPitch(layout)
  return layout.map(action => {
    const neighbors = [-2, -1, 1, 2].flatMap(offset => {
      const pitch = action.midi + offset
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

export function evaluateHarmonicaLayout(layout: readonly HarmonicaAction[], strength = 1) {
  const choices = actionsByPitch(layout)
  const low = Math.min(...choices.keys())
  const high = Math.max(...choices.keys())
  if (!choices.size || high - low + 1 !== choices.size) throw new RangeError('Expected a continuous pitch range')
  const phrases = benchmark(low, high, strength)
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
  const keys = phrases.map((benchmark, key) => {
    const families = HARMONICA_PATTERN_FAMILIES.map(family => ({
      family, weight: weights[family],
      ...summarizeFamily(benchmark[family], measure),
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
    range: { low, high, pitches: choices.size },
    score: mean(keys.map(key => key.score)),
    worstKey: keys.reduce((worst, key) => key.score > worst.score ? key : worst),
    flexibility: mean(keys.map(key => key.flexibility)),
    referenceChords,
  }
}

export function evaluateHarmonicaTuning(tuning: HarmonicaTuning) {
  return { tuning, ...evaluateHarmonicaLayout(harmonicaLayout(tuning)) }
}
