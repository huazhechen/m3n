const roots = [0, 2, 4, 5, 7, 9]
const triads = roots.map(root => [root, (root + ([2, 4, 9].includes(root) ? 3 : 4)) % 12, (root + 7) % 12] as const)

// Frame indices are relative to a continuous run of complete bars.
export type CyclePlan = { start: number; end: number; roots: number[]; strength: number }

type Hint = { root: number; weight: number; period: number; splitStrength: number }

// Relative-major degrees. Compare every rotation, since an excerpt can
// begin halfway through a loop. A cadence can turn back into its opening.
const progressions = [
  [4, 5, 3, 6], [6, 4, 1, 5], [1, 5, 6, 3, 4, 1, 4, 5],
  [6, 2, 5, 1], [1, 6, 4, 5], [4, 5, 3, 6, 2, 5, 1, 1],
]

function progression(rows: number[][], stride: number, winners: number[],
  start: number, length: number, plans?: CyclePlan[]) {
  let best = 0, second = 0, selected: number[] | undefined
  for (const degrees of progressions) {
    const width = rows.length / degrees.length
    if (width !== 1 && width !== stride) continue
    for (let rotation = 0; rotation < degrees.length; rotation++) {
      let loss = 0, support = 0
      const trial = rows.map((row, i) => {
        const degree = degrees[(rotation + Math.floor(i / width)) % degrees.length]! - 1
        loss += row[winners[i]!]! - row[degree]!
        support += row[degree]!
        return degree
      })
      // An eligible plan competes with free harmony across complete
      // turns. It need not win the independent vote at every phase.
      const mean = support / rows.length
      if (plans && mean >= .65 && loss <= .14 * rows.length) {
        plans.push({ start, end: start + length, roots: trial.map(d => roots[d]!), strength: mean })
      }
      // Spend at most a tenth of the available melodic evidence to
      // explain ambiguous phases by a single coherent progression.
      const strength = (support - 10 * loss) / rows.length
      if (strength > best) { second = best; best = strength; selected = trial }
      else if (strength > second) second = strength
    }
  }
  return { selected, confidence: Math.min(1, best, 3 * (best - second)) }
}

// Two slices per frame: two beats in 4/4, a strong eighth plus
// the other two in 6/8, or the two halves of an unsplit bar.
export function cycleEvidence(slices: number[][], stride: 1 | 2 = 1, useProgressions = true, plans?: CyclePlan[]) {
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
        const { selected, confidence } = useProgressions
          ? progression(rows, stride, pattern, start, length, turns === minimum ? plans : undefined) : { selected: undefined, confidence: 0 }
        if (selected && confidence > 0) {
          for (const [i, degree] of selected.entries()) {
            // Keep strong exceptions and never invent a missing pitch.
            const row = rows[i]!
            if (row[degree]! > 0 && row[pattern[i]!]! - row[degree]! <= .25 * confidence) pattern[i] = degree
          }
        }
        const support = fit(rows)
        const motion = pattern.filter((root, i) => root !== pattern[(i + 1) % period]).length / period
        // Favor evidence spanning many turns and many bars. Cap the
        // length benefit at 32 bars to allow for different sections.
        const bars = period / stride
        const rank = support - .5 / turns - .2 / bars + .004 * Math.min(32, length / stride) + .12 * motion + .1 * confidence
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
          const margin = Math.max(0, row[winner]! - rival)
          return Math.min(1, motion * turns / 8 + 3 * margin + (selected?.[i] === winner ? confidence : 0))
        })
        for (let j = start; j < start + length; j++) {
          if (ranks[j]! >= rank) continue
          ranks[j] = rank
          const phase = (j - start) % period
          const index = pattern[phase]!
          const localFit = votes[j]![index]!
          const emphasis = selected?.[phase] === index ? confidence : 0
          result[j] = { root: roots[index]!, splitStrength, period: period / stride,
            weight: (weight + emphasis) * Math.min(1, localFit * 3) * confidenceByPhase[phase]! }
        }
      }
    }
  }
  return result
}
