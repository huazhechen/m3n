import { DEFAULT_PLAYBACK_VELOCITY, type ScorePerformance } from '@m3n/notation'

import { defaultAccents, type MetronomeSettings } from '../src/lib/metronome-settings.js'

type Voice = { stop(): void }

function tone(context: AudioContext, hz: number, time: number, duration: number, volume: number, ended: () => void): Voice {
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  const end = time + Math.max(.022, duration)
  const attack = time + .008
  oscillator.type = 'sine'
  oscillator.frequency.value = hz
  gain.gain.setValueAtTime(0, time)
  gain.gain.linearRampToValueAtTime(volume, attack)
  gain.gain.setValueAtTime(volume, Math.max(attack, end - .02))
  gain.gain.linearRampToValueAtTime(0, end)
  oscillator.connect(gain)
  gain.connect(context.destination)
  let connected = true
  const disconnect = () => {
    if (!connected) return
    connected = false
    oscillator.disconnect()
    gain.disconnect()
    ended()
  }
  oscillator.onended = disconnect
  oscillator.start(time)
  oscillator.stop(end)
  return { stop() {
    try { oscillator.stop() } catch { /* It may have already ended. */ }
    disconnect()
  } }
}

export function createRealtimePlayer(performance: ScorePerformance, context: AudioContext, callbacks: {
  onTime(seconds: number, duration: number): void
  onEnded(): void
  dynamicsEnabled?(): boolean
}) {
  const tempos = performance.tempos.map(tempo => ({ ...tempo, seconds: 0 }))
  for (let index = 1; index < tempos.length; index++) {
    const previous = tempos[index - 1]!
    const tempo = tempos[index]!
    tempo.seconds = previous.seconds + (tempo.beat - previous.beat) * 60 / previous.qpm
  }
  const secondsAtBeat = (beat: number) => {
    let low = 0
    let high = tempos.length
    while (low + 1 < high) {
      const middle = (low + high) >>> 1
      if (tempos[middle]!.beat <= beat) low = middle
      else high = middle
    }
    const tempo = tempos[low] ?? { beat: 0, qpm: 120, seconds: 0 }
    return tempo.seconds + (beat - tempo.beat) * 60 / tempo.qpm
  }
  const notes = performance.notes.map(note => ({ ...note, startSeconds: secondsAtBeat(note.start), endSeconds: secondsAtBeat(note.end) }))
    .sort((a, b) => a.startSeconds - b.startSeconds)
  const duration = secondsAtBeat(performance.beats)
  const voices = new Set<Voice>()
  let position = 0
  let noteIndex = 0
  let startedAt = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let version = 0
  let disposed = false
  const elapsed = () => Math.min(duration, position + Math.max(0, context.currentTime - startedAt))

  function pause() {
    version++
    if (timer !== undefined) {
      position = elapsed()
      clearInterval(timer)
      timer = undefined
    }
    for (const voice of voices) voice.stop()
  }

  function schedule() {
    const now = context.currentTime
    const current = elapsed()
    while (noteIndex < notes.length && notes[noteIndex]!.startSeconds <= current + .16) {
      const note = notes[noteIndex++]!
      if (note.endSeconds <= current) continue
      const start = Math.max(position, note.startSeconds, current)
      const time = Math.max(now, startedAt + start - position)
      const voice = tone(context, 440 * 2 ** ((note.pitch - 69) / 12), time, note.endSeconds - start,
        Math.min(.12, (callbacks.dynamicsEnabled?.() === false ? DEFAULT_PLAYBACK_VELOCITY : note.velocity) / 1000), () => voices.delete(voice))
      voices.add(voice)
    }
    callbacks.onTime(current, duration)
    if (current >= duration) {
      pause()
      position = 0
      callbacks.onEnded()
    }
  }
  return {
    async play() {
      if (disposed || duration <= 0) return false
      if (timer !== undefined) return true
      const request = ++version
      await context.resume()
      if (disposed || version !== request) return false
      noteIndex = notes.findIndex(note => note.endSeconds > position)
      if (noteIndex < 0) noteIndex = notes.length
      startedAt = context.currentTime + .02
      timer = setInterval(schedule, 40)
      schedule()
      return timer !== undefined
    },
    pause,
    destroy() {
      if (disposed) return
      disposed = true
      pause()
      void Promise.resolve(context.close()).catch(() => {})
    },
  }
}

export function createPracticeMetronome(context: AudioContext, onBeat: (beat: number) => void) {
  const voices = new Set<Voice>()
  const lights = new Set<ReturnType<typeof setTimeout>>()
  let timer: ReturnType<typeof setInterval> | undefined
  let version = 0
  let disposed = false
  let settings: MetronomeSettings = { bpm: 60, accents: defaultAccents(4) }
  let elapsed = 0
  let startedAt: number | undefined
  function stop() {
    if (startedAt !== undefined) elapsed += Math.max(0, context.currentTime - startedAt)
    startedAt = undefined
    version++
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
    for (const voice of voices) voice.stop()
    for (const light of lights) clearTimeout(light)
    lights.clear()
  }
  return {
    async start(bpm: number, beats: number, accents = defaultAccents(beats)) {
      stop()
      const request = version
      await context.resume()
      if (disposed || version !== request) return false
      settings = { bpm, accents: [...accents] }
      startedAt = context.currentTime + .04
      let beat = 0
      let nextTime = context.currentTime + .04
      const schedule = () => {
        const now = context.currentTime
        const interval = 60 / settings.bpm
        const beats = settings.accents.length
        if (nextTime < now - interval) {
          const skipped = Math.floor((now - nextTime) / interval)
          beat = (beat + skipped) % beats
          nextTime += skipped * interval
        }
        while (nextTime < now + .1) {
          const currentBeat = beat % beats
          const accent = settings.accents[currentBeat]
          const time = Math.max(now, nextTime)
          if (accent !== 'silent') {
            const voice = tone(context, accent === 'strong' ? 1320 : 880, time, .05, .15, () => voices.delete(voice))
            voices.add(voice)
          }
          const light = setTimeout(() => { lights.delete(light); onBeat(currentBeat) }, (time - now) * 1000)
          lights.add(light)
          beat = (beat + 1) % beats
          nextTime += interval
        }
      }
      timer = setInterval(schedule, 25)
      schedule()
      return true
    },
    update(value: MetronomeSettings) { settings = { bpm: value.bpm, accents: [...value.accents] } },
    get elapsedSeconds() { return elapsed + (startedAt === undefined ? 0 : Math.max(0, context.currentTime - startedAt)) },
    stop,
    destroy() {
      if (disposed) return
      disposed = true
      stop()
      void Promise.resolve(context.close()).catch(() => {})
    },
  }
}
