import { HARMONICA_TUNINGS } from '../src/lib/harmonica-diagram.ts'
import { C6_BLOCK, harmonicaFourHoleLayout, harmonicaLayout, type HarmonicaAction, type HarmonicaFourHoleBlock } from '../src/lib/harmonica-scales.ts'
import { evaluateC6Swaps, evaluateHarmonicaLayout, evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE } from '../src/lib/harmonica-tuning-evaluation.ts'

function measure(layout: HarmonicaAction[]) {
  const { score, worstKey } = evaluateHarmonicaLayout(layout, true)
  return { score, worst: worstKey.score }
}

function coversFullRange(layout: HarmonicaAction[]) {
  return layout.every(action => action.midi >= 60 && action.midi <= 98)
    && new Set(layout.map(action => action.midi)).size === 39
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
      if (coversFullRange(layout)) candidates.push({ block, ...measure(layout) })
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

// Search the two open notes at the turning point of the opposing chromatic rows.
function searchFolded() {
  const base = harmonicaLayout('folded')
  const candidates = []
  for (let blow = 60; blow <= 98; blow++) for (let draw = 60; draw <= 98; draw++) {
    const layout = base.map(action => action.hole === 12 && !action.pressed
      ? { ...action, midi: action.breath === 'blow' ? blow : draw } : action)
    if (coversFullRange(layout)) candidates.push({ blow, draw, ...measure(layout) })
  }
  candidates.sort((a, b) => a.score - b.score)
  return { evaluated: candidates.length, best: candidates.slice(0, 5) }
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

// Independent of the block and hole constraints. Proposals that lose a pitch are rejected.
function anneal(initial: HarmonicaAction[], seed: number) {
  let state = seed
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  let layout = initial
  let current = measure(layout)
  let best = { ...current, layout }
  const steps = 12_000
  for (let step = 0; step < steps; step++) {
    const i = Math.floor(random() * 48)
    const j = Math.floor(random() * 48)
    const next = layout.slice()
    if (random() < .5) {
      next[i] = { ...layout[i]!, midi: 60 + Math.floor(random() * 39) }
    } else {
      next[i] = { ...layout[i]!, midi: layout[j]!.midi }
      next[j] = { ...layout[j]!, midi: layout[i]!.midi }
    }
    if (next[i]!.midi === layout[i]!.midi || !coversFullRange(next)) continue
    const proposal = measure(next)
    const temperature = .35 * Math.exp(-5 * step / steps)
    if (proposal.score < current.score || random() < Math.exp((current.score - proposal.score) / temperature)) {
      layout = next
      current = proposal
      if (current.score < best.score) best = { ...current, layout }
    }
  }
  return { seed, steps, ...best }
}

const search = process.argv.includes('--search')
console.log(JSON.stringify({
  comparisonRange: HARMONICA_BENCHMARK_RANGE,
  results: HARMONICA_TUNINGS.map(evaluateHarmonicaTuning),
  fullRange: HARMONICA_TUNINGS.filter(tuning => coversFullRange(harmonicaLayout(tuning)))
    .map(tuning => ({ tuning, ...evaluateHarmonicaLayout(harmonicaLayout(tuning), true) })),
  degreeSensitivity: [0, 1, 2].map(strength => ({
    strength,
    fullRangeMeans: HARMONICA_TUNINGS.filter(tuning => coversFullRange(harmonicaLayout(tuning)))
      .map(tuning => ({ tuning, score: evaluateHarmonicaLayout(harmonicaLayout(tuning), true, strength).score })),
    standardKeys: evaluateHarmonicaLayout(harmonicaLayout(), false, strength).keys.map(key => key.score),
  })),
  prototype: [false, true].map(full => evaluateC6Swaps([3, 4, 7, 8, 11], full)),
  ...(process.argv.includes('--anneal') ? {
    unrestricted: [
      anneal(harmonicaLayout('max'), 1),
      anneal(harmonicaLayout('folded').map(a => a.hole === 12 && a.breath === 'blow' && !a.pressed
        ? { ...a, midi: 82 } : a), 2),
    ],
  } : {}),
  ...(search ? {
    breathSwaps: searchBreathSwaps(false), fullRangeSwaps: searchBreathSwaps(true),
    periodic: searchPeriodic(), folded: searchFolded(),
  } : {}),
}, null, 2))
