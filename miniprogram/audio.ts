import type { ScorePerformance } from '@m3n/notation'
import { NativeSynthPlayer } from '@m3n/score-renderer/native-player'
import { loadMiniTone } from './tone-cache.js'
import { defaultAccents, type MetronomeSettings } from '../src/lib/metronome-settings.js'
export { PLAYBACK_TONES, isPlaybackTone } from '@m3n/score-renderer/native-player'

export function createRealtimePlayer(performance: ScorePerformance, context: AudioContext, callbacks: ConstructorParameters<typeof NativeSynthPlayer>[2]) {
  try { return new NativeSynthPlayer(performance, context, callbacks, loadMiniTone) }
  catch (error) {
    void Promise.resolve(context.close()).catch(() => {})
    throw error
  }
}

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
