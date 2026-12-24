import { HARMONICA_TUNINGS } from '../src/lib/harmonica-diagram.ts'
import { C6_BLOCK, harmonicaFourHoleLayout, type HarmonicaFourHoleBlock } from '../src/lib/harmonica-scales.ts'
import { evaluateHarmonicaLayout, evaluateHarmonicaTuning, HARMONICA_BENCHMARK_RANGE } from '../src/lib/harmonica-tuning-evaluation.ts'

function searchMaxTuning() {
  const endingBlocks: HarmonicaFourHoleBlock[] = []
  for (const blow of [8, 9, 10, 11, 12]) {
    for (const draw of [10, 11, 12]) endingBlocks.push({ blow: [0, 4, 7, blow], draw: [2, 5, 9, draw] })
  }
  const rows: number[][] = []
  for (let a = 0; a <= 9; a++) for (let b = a + 1; b <= 10; b++) {
    for (let c = b + 1; c <= 11; c++) for (let d = c + 1; d <= 12; d++) rows.push([a, b, c, d])
  }
  const containsChord = (row: number[], chord: string) => row.slice(0, 3).join(',') === chord || row.slice(1).join(',') === chord
  const upperBlocks: HarmonicaFourHoleBlock[] = []
  for (const blow of rows) for (const draw of rows) {
    if (!containsChord(blow, '0,4,7') && !containsChord(draw, '2,5,9')) continue
    upperBlocks.push({ blow, draw })
  }
  const required = Array.from({ length: 37 }, (_, index) => 60 + index)
  const candidates = new Map<string, ReturnType<typeof measureCandidate>>()
  function measureCandidate(blocks: HarmonicaFourHoleBlock[], layout: ReturnType<typeof harmonicaFourHoleLayout>) {
    const { score, worstKey, flexibility } = evaluateHarmonicaLayout(layout)
    const distinctBlocks = new Set(blocks.map(block => JSON.stringify(block))).size
    const objective = .75 * score + .25 * worstKey.score
    return { blocks, objective, score, worstKey: worstKey.key, worstScore: worstKey.score, flexibility, distinctBlocks }
  }
  const add = (blocks: HarmonicaFourHoleBlock[]) => {
    const id = JSON.stringify(blocks)
    if (candidates.has(id)) return
    const layout = harmonicaFourHoleLayout(blocks)
    const pitches = new Set(layout.map(action => action.midi))
    if (!required.every(pitch => pitches.has(pitch))) return
    candidates.set(id, measureCandidate(blocks, layout))
  }
  for (const low of endingBlocks) for (const middle of endingBlocks) for (const high of endingBlocks) {
    const blocks = [low, middle, high]
    if (blocks.some(block => block.blow.at(-1) === 9)) add(blocks)
  }
  for (const block of upperBlocks) {
    add([C6_BLOCK, C6_BLOCK, block])
    add([C6_BLOCK, block, block])
  }
  const ranked = [...candidates.values()].sort((a, b) => a.objective - b.objective || a.distinctBlocks - b.distinctBlocks)
  return {
    evaluated: ranked.length,
    best: ranked.slice(0, 5),
    bestRepeating: ranked.find(candidate => candidate.distinctBlocks === 1),
    c6: candidates.get(JSON.stringify([C6_BLOCK, C6_BLOCK, C6_BLOCK])),
  }
}

const swapVariants = [[], [3], [4], [3, 4]].map(holes => {
  const block = { blow: [...C6_BLOCK.blow], draw: [...C6_BLOCK.draw] }
  for (const hole of holes) {
    const index = hole - 1
    const blow = block.blow[index]!
    block.blow[index] = block.draw[index]!
    block.draw[index] = blow
  }
  const { score, worstKey, flexibility } = evaluateHarmonicaLayout(harmonicaFourHoleLayout([block, block, block]))
  return { holes, block, score, worstScore: worstKey.score, flexibility }
})

console.log(JSON.stringify({
  comparisonRange: HARMONICA_BENCHMARK_RANGE,
  results: HARMONICA_TUNINGS.map(evaluateHarmonicaTuning),
  swapVariants,
  ...(process.argv.includes('--search') ? { chordPreservingSearch: searchMaxTuning() } : {}),
}, null, 2))
