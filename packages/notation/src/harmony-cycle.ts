const roots = [0, 2, 4, 5, 7, 9]
const triads = roots.map(root => [root, (root + ([2, 4, 9].includes(root) ? 3 : 4)) % 12, (root + 7) % 12] as const)

type Hint = { root: number; weight: number; period: number; splitStrength: number }

// Two slices per frame: two beats in 4/4, a strong eighth plus
// the other two in 6/8, or the two halves of an unsplit bar.
export function cycleEvidence(slices: number[][], stride: 1 | 2 = 1) {
  const votes = Array.from({ length: slices.length / 2 }, (_, i) => {
    const first = slices[2 * i]!, second = slices[2 * i + 1]!
    const mass = first.map((value, pc) => 1.7 * value + second[pc]!)
    const total = mass.reduce((a, b) => a + b, 0)
    return triads.map(([root, third, fifth]) => {
      const suspended = (root + 5) % 12
      const resolution = second[third]! > 0 ? first[suspended]! : 0
      const covered = 1.1 * mass[root]! + mass[third]! + mass[fifth]! + 1.7 * resolution
      return covered / Math.max(1, total)
    })
  })
  const result: (Hint | undefined)[] = Array(votes.length)
  const ranks = new Float64Array(votes.length).fill(-Infinity)
  // Try a cycle everywhere. Overlapping windows allow the phase and period
  // to change at an unmarked verse/chorus boundary.
  for (let period = 2 * stride; period <= Math.min(16 * stride, votes.length / 2); period += stride) {
    const longest = Math.min(8, Math.floor(votes.length / period))
    const minimum = Math.max(2, Math.ceil(8 * stride / period))
    if (longest < minimum) continue
    for (const turns of new Set([minimum, Math.min(4, longest), longest])) {
      const length = turns * period
      for (let start = 0; start + length <= votes.length; start += stride) {
        const pooled = Array.from({ length: period }, (_, phase) => roots.map((_, j) => {
          let sum = 0
          for (let k = start + phase; k < start + length; k += period) sum += votes[k]![j]!
          return sum / turns
        }))
        // Compare one change per bar with two. A split must explain
        // appreciably more of the melody across the whole window.
        const whole = stride === 1 ? pooled : pooled.map((row, i) =>
          row.map((score, j) => (score + pooled[i ^ 1]![j]!) / 2))
        const fit = (rows: number[][]) => rows.reduce((sum, row) => sum + Math.max(...row), 0) / period
        const gain = fit(pooled) - fit(whole)
        // Gradually shift from bar to half-bar evidence as coverage
        // improves by 5 to 15 percentage points.
        const splitStrength = Math.min(1, Math.max(0, (gain - .05) / .1))
        const rows = pooled.map((row, i) => row.map((value, j) =>
          splitStrength * value + (1 - splitStrength) * whole[i]![j]!))
        const pattern = rows.map(row => row.indexOf(Math.max(...row)))
        // Exclude a single bar disguised as a longer cycle, including a pedal.
        if (pattern.every((root, i) => root === pattern[i % stride])) continue
        const support = fit(rows)
        const motion = pattern.filter((root, i) => root !== pattern[(i + 1) % period]).length / period
        // Favor evidence spanning many turns and many bars. Cap the
        // length benefit at 32 bars to allow for different sections.
        const bars = period / stride
        const rank = support - .5 / turns - .2 / bars + .004 * Math.min(32, length / stride) + .12 * motion
        // How much worse would the same chords fit one bar out of phase?
        // Reduce influence where consecutive bars are interchangeable.
        let contrast = 0
        for (const [i, row] of rows.entries()) {
          contrast += row[pattern[i]!]! - row[pattern[(i + stride) % period]!]!
        }
        const clarity = Math.min(1, 5 * contrast / period)
        const weight = clarity * support * (.4 + (turns - 1) * motion * .6)
        // Discount ambiguous phases, particularly in irregular cycles.
        // Moving on every beat group across many turns is evidence in itself.
        const confidenceByPhase = rows.map((row, i) => {
          const winner = pattern[i]!
          const rival = Math.max(...row.filter((_, k) => k !== winner))
          const margin = row[winner]! - rival
          return Math.min(1, motion * turns / 8 + 3 * margin)
        })
        for (let j = start; j < start + length; j++) {
          if (ranks[j]! >= rank) continue
          ranks[j] = rank
          const index = pattern[(j - start) % period]!
          const localFit = votes[j]![index]!
          const confidence = confidenceByPhase[(j - start) % period]!
          result[j] = { root: roots[index]!, splitStrength, period: period / stride, weight: weight * Math.min(1, localFit * 3) * confidence }
        }
      }
    }
  }
  return result
}
