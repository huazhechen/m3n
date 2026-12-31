// Align only pitch and timing. No chord labels, predicted roots or song IDs
// enter the path search. An affine gap accounts for omitted/repeated sections.
function sample(notes, step) {
  const end = notes.reduce((t, n) => Math.max(t, n.start + n.duration), 0)
  const bins = Array.from({ length: Math.ceil(end / step) }, () => new Float32Array(12))
  for (const { start, duration, pc } of notes) {
    for (let i = Math.max(0, Math.floor(start / step)); i < bins.length && i * step < start + duration; i++) {
      bins[i][pc] += Math.max(0, Math.min(start + duration, (i + 1) * step) - Math.max(start, i * step))
    }
  }
  return bins.map(row => {
    const norm = Math.hypot(...row)
    return norm < step * .06 ? null : row.map(x => x / norm)
  })
}

function similarity(a, b) {
  if (!a || !b) return a || b ? -.4 : 0
  let dot = 0
  for (let k = 0; k < 12; k++) dot += a[k] * b[k]
  return 2 * dot - 1
}

function path(left, right) {
  const width = right.length + 1
  const trace = new Uint8Array(width * (left.length + 1))
  let prev = new Float64Array(width)
  const vertical = new Float64Array(width).fill(-Infinity)
  for (let i = 1; i <= left.length; i++) {
    const row = new Float64Array(width)
    let horizontal = -Infinity
    for (let j = 1; j < width; j++) {
      const across = row[j - 1] - 2, down = prev[j] - 2
      horizontal = Math.max(horizontal - .04, across)
      vertical[j] = Math.max(vertical[j] - .04, down)
      const diag = prev[j - 1] + similarity(left[i - 1], right[j - 1])
      const best = row[j] = Math.max(diag, horizontal, vertical[j])
      trace[i * width + j] = (best === diag ? 0 : best === horizontal ? 1 : 2)
        | (horizontal > across ? 4 : 0) | (vertical[j] > down ? 8 : 0)
    }
    prev = row
  }
  const match = Array(left.length).fill(-1)
  let i = left.length, j = prev.indexOf(Math.max(...prev)), state = 0
  const score = prev[j]
  while (i && j) {
    const code = trace[i * width + j]
    state ||= code & 3
    if (!state) match[--i] = --j
    else if (state === 1) { j--; state = code & 4 ? 1 : 0 }
    else { i--; state = code & 8 ? 2 : 0 }
  }
  return { score, match }
}

// Each output position represents half a quarter note in the project.
// Retain only locally substantiated runs, even on the best global path.
export function alignMelodies(project, piano, rates = [.5, 1, 2]) {
  const left = sample(project, .5)
  let best
  for (const rate of rates) {
    const right = sample(piano, rate * .5)
    const result = path(left, right)
    if (!best || result.score > best.score) best = { ...result, right, rate }
  }
  const { right, rate, match } = best
  const beats = match.map((j, i) => {
    if (j < 0) return null
    let support = 0, heard = 0
    const classes = new Set()
    for (let k = Math.max(0, i - 8); k <= Math.min(left.length - 1, i + 8); k++) {
      const l = match[k]
      if (!left[k] || l < 0 || Math.abs(l - j - k + i) > 2) continue
      heard++
      if (similarity(left[k], right[l]) > 0) {
        support++
        classes.add(left[k].indexOf(Math.max(...left[k])))
      }
    }
    return support >= 5 && support >= .6 * heard && classes.size >= 2 ? (j + .5) * rate * .5 : null
  })
  return { rate, beats }
}
