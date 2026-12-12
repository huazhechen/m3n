/** Detect a stable single note and report each attack once. */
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
  let sustained: number | undefined
  let quietSince: number | undefined

  function estimate(frame: Float32Array) {
    let power = 0
    for (let index = frame.length - quietSamples; index < frame.length; index++) power += frame[index]! ** 2
    const threshold = sustained === undefined ? .01 : .006
    if (power < quietSamples * threshold ** 2) return undefined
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
    // Only an actual quiet interval rearms a sustained note.
    return null
  }

  return {
    read(frame: Float32Array, now = performance.now()) {
      const pitch = estimate(frame)
      if (pitch === undefined) {
        quietSince ??= now
        // Brief breath fluctuations must not create another attack.
        if (now - quietSince >= 45) sustained = undefined
        candidate = undefined
        return
      }
      quietSince = undefined
      if (pitch === null || pitch === sustained) {
        candidate = undefined
        return
      }
      if (pitch !== candidate) {
        candidate = pitch
        candidateSince = now
        return
      }
      // Use elapsed audio time so high-refresh displays cannot submit faster.
      // Changing a held pitch needs extra confirmation against transient harmonics.
      if (now - candidateSince < (sustained === undefined ? 60 : 90)) return
      sustained = pitch
      candidate = undefined
      return pitch
    },
  }
}
