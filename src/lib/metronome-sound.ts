export type BeatSound = 'strong' | 'weak' | 'silent'
export type MetronomeSettings = { bpm: number; accents: BeatSound[] }

export function fillMetronomeBar(data: Float32Array, settings: MetronomeSettings, sampleRate: number) {
  const beatFrames = Math.round(sampleRate * 60 / settings.bpm)
  for (let beat = 0; beat < settings.accents.length; beat++) {
    if (settings.accents[beat] === 'silent') continue
    const frequency = settings.accents[beat] === 'strong' ? 1500 : 900
    for (let frame = 0; frame < Math.min(beatFrames, Math.ceil(.085 * sampleRate)); frame++) {
      const seconds = frame / sampleRate
      const gain = seconds < .002 ? seconds / .002 : seconds < .02 ? 1 : Math.pow(.001, (Math.min(seconds, .08) - .02) / .06)
      data[beat * beatFrames + frame] = Math.sin(2 * Math.PI * frequency * seconds) * gain
    }
  }
}

/** Real audible PCM media, so iOS can keep playing without a live Web Audio context. */
export function metronomeWave(settings: MetronomeSettings) {
  const sampleRate = 24000
  const beatFrames = Math.round(sampleRate * 60 / settings.bpm)
  const bar = new Float32Array(beatFrames * settings.accents.length)
  fillMetronomeBar(bar, settings, sampleRate)
  // Long media reduces native loop seams; every repetition still contains whole bars.
  const frames = bar.length * Math.ceil(60 * sampleRate / bar.length)
  const bytes = new ArrayBuffer(44 + frames * 2)
  const view = new DataView(bytes)
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)) }
  text(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); text(8, 'WAVE')
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true)
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, frames * 2, true)
  for (let frame = 0; frame < frames; frame++) view.setInt16(44 + frame * 2, Math.round(bar[frame % bar.length]! * 32767), true)
  return { blob: new Blob([bytes], { type: 'audio/wav' }), beatDuration: beatFrames / sampleRate }
}
