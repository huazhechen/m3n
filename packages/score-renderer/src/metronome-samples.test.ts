import { expect, it } from 'vitest'
import { metronomeSamples } from './metronome-samples.js'

it.each([24000, 44100, 48000])('keeps distinct, unclipped dry hits shorter than a 360 BPM beat at %i Hz', sampleRate => {
  const { strong, weak } = metronomeSamples(sampleRate)
  const peaks: number[] = []
  for (const sample of [strong, weak]) {
    expect(sample.every(Number.isFinite)).toBe(true)
    expect(sample.length / sampleRate).toBeCloseTo(.16, 4)
    expect(sample.length).toBeLessThan(sampleRate * 60 / 360)
    const peak = Math.max(...sample.map(Math.abs))
    expect(peak).toBeLessThan(.9)
    expect(peak).toBeGreaterThan(.5)
    expect(sample.reduce((sum, value) => sum + value * value, 0) / sample.length).toBeGreaterThan(.002)
    expect(Math.abs(sample.at(-1)!)).toBeLessThan(.0001)
    peaks.push(peak)
  }
  expect(peaks[0]).toBeGreaterThan(peaks[1]!)
  expect(strong).not.toEqual(weak)
})
