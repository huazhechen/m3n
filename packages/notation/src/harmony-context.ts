import { layers } from './harmony-weights.js'

function dense(input: number[], weights: number[][], bias: number[], relu: boolean) {
  return weights.map((row, i) => {
    let value = bias[i]!
    for (let j = 0; j < row.length; j++) value += input[j]! * row[j]!
    return (relu ? Math.max(0, value) : value) / 1000
  })
}

// Like tools/train-harmony.py: nine half-bar chroma vectors centered
// on the current half, then its first beat and the metrical position.
export function rootLogits(beats: number[][], index: number) {
  const input: number[] = []
  for (let i = index - 8; i <= index + 8; i += 2) {
    for (let p = 0; p < 12; p++) input.push(((beats[i]?.[p] ?? 0) + (beats[i + 1]?.[p] ?? 0)) / 2)
  }
  input.push(...beats[index]!, index % 4 / 2)
  const [w, b, v, c, u, d] = layers
  const hidden = dense(dense(input, w, b, true), v, c, true)
  const logits = dense(hidden, u, d, false)
  const best = Math.max(...logits)
  return logits.map(value => Math.max(-5, value - best))
}
