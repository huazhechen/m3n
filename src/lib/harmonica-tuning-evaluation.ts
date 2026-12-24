import { harmonicaLayout, isScaleTone, optimizeHarmonicaActions, type HarmonicaAction, type HarmonicaTuning } from './harmonica-scales.ts'

export const HARMONICA_BENCHMARK_RANGE = [64, 94] as const
export const HARMONICA_PATTERN_FAMILIES = ['steps', 'thirds', 'arpeggios', 'leaps', 'chromatic'] as const
export type HarmonicaPatternFamily = typeof HARMONICA_PATTERN_FAMILIES[number]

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

const LEAP_PATTERNS = [3, 4, 5, 6, 7].flatMap(jump => [
  [0, 1, 1 + jump, 2 + jump], [0, 1, 1 + jump, jump],
  [1, 0, jump, jump + 1], [1, 0, jump, jump - 1],
])

/** Return one representative of each phrase and its reversal, which have identical costs. */
export function harmonicaBenchmarkPhrases(key: number): Record<HarmonicaPatternFamily, number[][]> {
  const [low, high] = HARMONICA_BENCHMARK_RANGE
  const scale = Array.from({ length: high - low + 1 }, (_, index) => low + index).filter(pitch => isScaleTone(pitch, key))
  const phrases: Record<HarmonicaPatternFamily, number[][]> = { steps: [], thirds: [], arpeggios: [], leaps: [], chromatic: [] }
  const seen = new Set<string>()
  const add = (family: HarmonicaPatternFamily, pitches: (number | undefined)[]) => {
    const playable = pitches.filter((pitch): pitch is number => pitch !== undefined && pitch >= low && pitch <= high)
    if (playable.length !== pitches.length) return
    const id = `${family}:${playable.join(',')}`
    const reverseId = `${family}:${[...playable].reverse().join(',')}`
    if (seen.has(id) || seen.has(reverseId)) return
    seen.add(id)
    phrases[family].push(playable)
  }
  const patterns = [
    ['steps', [[0, 1, 2, 3, 4]]],
    ['thirds', [[0, 2, 1, 3, 2], [0, -2, -1, -3, -2]]],
    ['arpeggios', [[0, 2, 4, 7], [2, 4, 7, 9], [4, 7, 9, 11], [0, 2, 4, 6]]],
    ['leaps', LEAP_PATTERNS],
  ] as const
  for (const [family, templates] of patterns) {
    for (let start = 0; start < scale.length; start++) {
      for (const offsets of templates) add(family, offsets.map(offset => scale[start + offset]))
    }
  }
  for (const [index, pitch] of scale.entries()) {
    add('chromatic', [pitch - 2, pitch - 1, pitch, pitch + 1, pitch + 2])
    for (const neighbor of [pitch - 1, pitch + 1]) {
      if (!isScaleTone(neighbor, key)) add('chromatic', [scale[index - 1], pitch, neighbor, pitch, scale[index + 1]])
    }
  }
  return phrases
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

const BENCHMARK = Array.from({ length: 12 }, (_, key) => harmonicaBenchmarkPhrases(key))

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

export function evaluateHarmonicaLayout(layout: readonly HarmonicaAction[]) {
  const choices = actionsByPitch(layout)
  const available = [...choices.keys()]
  const keys = BENCHMARK.map((benchmark, key) => {
    const families = HARMONICA_PATTERN_FAMILIES.map(family => ({ family, ...summarizeFamily(benchmark[family], choices) }))
    return { key, families, score: mean(families.map(family => family.score)), flexibility: mean(families.map(family => family.flexibility)) }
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
