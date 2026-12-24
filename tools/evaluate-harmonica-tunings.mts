import { HARMONICA_TUNINGS } from '../src/lib/harmonica-diagram.ts'
import { C6_BLOCK, periodicHarmonicaLayout, harmonicaFourHoleLayout, harmonicaLayout, type HarmonicaAction, type HarmonicaFourHoleBlock } from '../src/lib/harmonica-scales.ts'
import { evaluateC6Swaps, evaluateHarmonicaLayout, evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE, HARMONICA_DESIGN_RANGE } from '../src/lib/harmonica-tuning-evaluation.ts'

function measure(layout: HarmonicaAction[]) {
  const { score, worstKey } = evaluateHarmonicaLayout(layout, true)
  return { score, worst: worstKey.score }
}

function coversDesignRange(layout: HarmonicaAction[]) {
  const pitches = new Set(layout.map(action => action.midi))
  for (let p = HARMONICA_DESIGN_RANGE[0]; p <= HARMONICA_DESIGN_RANGE[1]; p++) {
    if (!pitches.has(p)) return false
  }
  return true
}

function searchPeriodic() {
  const rows: number[][] = []
  for (let a = 0; a <= 9; a++) for (let b = a + 1; b <= 10; b++)
    for (let c = b + 1; c <= 11; c++) for (let d = c + 1; d <= 12; d++) rows.push([a, b, c, d])

  const single = new Map<string, HarmonicaFourHoleBlock>()
  for (let i = 0; i < 4; i++) for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12; b++) {
    const block = { blow: [...C6_BLOCK.blow], draw: [...C6_BLOCK.draw] }
    block.blow[i] = a
    block.draw[i] = b
    single.set(JSON.stringify(block), block)
  }

  function rank(blocks: Iterable<HarmonicaFourHoleBlock>) {
    const candidates = []
    for (const block of blocks) {
      const layout = harmonicaFourHoleLayout([block, block, block])
      if (coversDesignRange(layout)) candidates.push({ block, ...measure(layout) })
    }
    candidates.sort((a, b) => a.score - b.score)
    return { evaluated: candidates.length, best: candidates.slice(0, 5) }
  }

  function* ascending() {
    for (const blow of rows) for (const draw of rows) {
      if (blow[0] === 0 || draw[0] === 0) yield { blow, draw }
    }
  }
  return { onePosition: rank(single.values()), ascending: rank(ascending()) }
}

// All 14 pitches from C4 through Db5 must occur in the first cycle.
// The eight open reeds each supply a pair of adjacent pitches.
function searchCycles() {
  const offsets: number[] = []
  let evaluated = 0
  let best: { offsets: number[]; score: number; worst: number } | undefined
  function visit(mask: number) {
    if (offsets.length === 8) {
      if (mask !== (1 << 14) - 1) return
      const result = measure(periodicHarmonicaLayout(offsets))
      evaluated++
      if (!best || result.score < best.score) best = { offsets: [...offsets], ...result }
      return
    }
    let missing = 0
    for (let i = 0; i < 14; i++) if (!(mask & (1 << i))) missing++
    if (missing > 2 * (8 - offsets.length)) return
    // Simultaneously reversing all breaths preserves all path costs.
    for (let pitch = offsets.length === 1 ? offsets[0]! : 0; pitch <= 12; pitch++) {
      offsets.push(pitch)
      visit(mask | (3 << pitch))
      offsets.pop()
    }
  }
  visit(0)
  return { evaluated, best }
}

// One change exchanges blow and draw in both slide states of one hole.
function searchBreathSwaps(fullRange: boolean) {
  const candidates = Array.from({ length: 2 ** 11 }, (_, mask) => {
    const holes = Array.from({ length: 11 }, (_, index) => index + 1).filter(hole => mask & (1 << (hole - 1)))
    const { score, worstKey } = evaluateC6Swaps(holes, fullRange)
    return { holes, score, worst: worstKey.score }
  })
  const byCount = Array.from({ length: 12 }, (_, count) => {
    const group = candidates.filter(item => item.holes.length === count)
    return {
      count, evaluated: group.length,
      lowestMean: group.reduce((a, b) => a.score <= b.score ? a : b),
      lowestWorst: group.reduce((a, b) => a.worst <= b.worst ? a : b),
    }
  })
  return { evaluated: candidates.length, byCount }
}

const search = process.argv.includes('--search')
const designResults = HARMONICA_TUNINGS.filter(tuning => coversDesignRange(harmonicaLayout(tuning)))
  .map(tuning => ({ tuning, ...evaluateHarmonicaLayout(harmonicaLayout(tuning), true) }))
console.log(JSON.stringify({
  designRange: HARMONICA_DESIGN_RANGE,
  comparisonRange: HARMONICA_BENCHMARK_RANGE,
  results: HARMONICA_TUNINGS.map(evaluateHarmonicaTuning),
  fullRange: designResults,
  patternSensitivity: [.25, .5, 1].map(lambda => ({
    lambda,
    fullRangeMeans: designResults.map(({ tuning, keys }) => ({
      tuning,
      score: keys.reduce((sum, key) => sum + key.families.reduce((total, f, i) =>
        total + f.score * lambda ** i, 0), 0) / keys.length / (1 + lambda + lambda ** 2),
    })),
  })),
  degreeSensitivity: [0, 1, 2].map(strength => ({
    strength,
    fullRangeMeans: HARMONICA_TUNINGS.filter(tuning => coversDesignRange(harmonicaLayout(tuning)))
      .map(tuning => ({ tuning, score: evaluateHarmonicaLayout(harmonicaLayout(tuning), true, strength).score })),
    standardKeys: evaluateHarmonicaLayout(harmonicaLayout(), false, strength).keys.map(key => key.score),
  })),
  prototype: [false, true].map(full => evaluateC6Swaps([3, 4, 7, 8, 11], full)),
  ...(process.argv.includes('--cycles') ? { strictCycles: searchCycles() } : {}),
  ...(search ? {
    breathSwaps: searchBreathSwaps(false), fullRangeSwaps: searchBreathSwaps(true),
    standardEnding: searchPeriodic(),
  } : {}),
}, null, 2))
