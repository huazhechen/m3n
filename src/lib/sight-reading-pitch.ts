/** Detect stable pitches with a minimum interval between reports. */
export function createSightReadingPitchDetector(sampleRate: number, frameSize: number) {
  // Average adjacent samples before calculating YIN's normalized difference.
  const samples = new Float32Array(frameSize / 2)
  const rate = sampleRate / 2
  const minLag = Math.max(2, Math.floor(rate / 2300))
  const maxLag = Math.min(Math.ceil(rate / 120), Math.floor(samples.length / 2) - 1)
  const difference = new Float32Array(maxLag + 1)
  const quietSamples = Math.min(frameSize, Math.round(sampleRate * .008))
  let candidate: number | undefined
  let candidateSince = 0
  let lastReport = -Infinity
  const minimumInterval = 120

  function estimate(frame: Float32Array) {
    let power = 0
    for (let index = frame.length - quietSamples; index < frame.length; index++) power += frame[index]! ** 2
    if (power < quietSamples * .008 ** 2) return undefined
    for (let index = 0; index < samples.length; index++) samples[index] = (frame[2 * index]! + frame[2 * index + 1]!) * .5
    let sum = 0
    for (let lag = 1; lag <= maxLag; lag++) {
      let error = 0
      for (let index = 0; index < samples.length - maxLag; index++) {
        const delta = samples[index]! - samples[index + lag]!
        error += delta * delta
      }
      sum += error
      difference[lag] = sum ? error * lag / sum : 1
      // Take the first clear local minimum to avoid matching a subharmonic.
      if (lag <= minLag + 1 || difference[lag]! <= difference[lag - 1]! || difference[lag - 1]! >= .16) continue
      const left = difference[lag - 2]!, center = difference[lag - 1]!, right = difference[lag]!
      const curvature = left + right - 2 * center
      const period = lag - 1 + (curvature > 0 ? (left - right) / (2 * curvature) : 0)
      const midi = 69 + 12 * Math.log2(rate / period / 440)
      if (Math.abs(midi - Math.round(midi)) <= .45) return Math.round(midi)
      break
    }
    return null
  }

  return {
    read(frame: Float32Array, now = performance.now()) {
      const pitch = estimate(frame)
      if (pitch == null) {
        candidate = undefined
        return
      }
      if (pitch !== candidate) {
        candidate = pitch
        candidateSince = now
        return
      }
      if (now - candidateSince < 60 || now - lastReport < minimumInterval) return
      lastReport = now
      return pitch
    },
  }
}
