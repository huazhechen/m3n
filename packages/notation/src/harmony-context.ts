import { models } from './harmony-weights.js'

// Rows contain the bias and peak absolute weight (both in thousandths)
// followed by signed weights quantized to [-127, 127].
function affine(input: number[], row: number[]) {
  let sum = 0
  for (let i = 0; i < input.length; i++) sum += input[i]! * row[i + 2]!
  return (row[0]! + sum * row[1]! / 127) / 1000
}

function predict(beats: number[][], { steps, layers }: typeof models[number]) {
  let features = Array.from({ length: beats.length / 2 }, (_, i) =>
    [...beats[i * 2]!, ...beats[i * 2 + 1]!, i % 2])
  for (const [layer, step] of steps.entries()) {
    const zero = Array<number>(features[0]!.length).fill(0)
    features = features.map((row, i) => {
      const input = [...(features[i - step] ?? zero), ...row, ...(features[i + step] ?? zero)]
      return layers[layer]!.map((weights, j) =>
        Math.max(0, affine(input, weights) + (layer ? row[j]! : 0)))
    })
  }
  return features.map(row => layers[steps.length]!.map(weights => affine(row, weights)))
}

export function harmonyContext(beats: number[][]) {
  const outputs = models.map(m => predict(beats, m))
  const frames = outputs[0]!.map((v, i) => {
    const values = v.map((_, j) => outputs.reduce((t, o) => t + o[i]![j]!, 0) / outputs.length)
    const roots = values.slice(0, 12)
    const top = Math.max(...roots)
    return {
      logits: roots.map(x => Math.max(-5, x - top)),
      change: values[13]! - values[12]!,
      minor: values[15]! - values[14]!,
      seventh: values[17]! - values[16]!,
      suspended: values[19]! - values[18]!,
    }
  })
  // Estimate local harmonic rhythm from third beats in a nine-bar window.
  // Read all raw log odds before updating any of them.
  const changes = frames.map(frame => Math.tanh(frame.change / 2))
  for (let k = 1; k < frames.length; k += 2) {
    let total = 0, count = 0
    for (let j = Math.max(1, k - 8); j <= Math.min(frames.length - 1, k + 8); j += 2) {
      total += changes[j]!
      count++
    }
    frames[k]!.change += 2 * total / count
  }
  return frames
}
