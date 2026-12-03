import type { BasicMIDI } from 'spessasynth_core'
import { metronomeSamples } from './metronome-samples.js'

const LOOK_AHEAD_SECONDS = 0.16
const SCHEDULER_INTERVAL_MILLISECONDS = 25

export type MetronomeBeat = { time: number; accent: boolean; sound?: 'sideStick' }

type TempoPoint = { ticks: number; tempo: number }
type MeterPoint = { ticks: number; numerator: number; denominator: number }

function sortedTempoPoints(midi: BasicMIDI): TempoPoint[] {
  const points = midi.tempoChanges
    .filter((point) => Number.isFinite(point.ticks) && point.ticks >= 0 && Number.isFinite(point.tempo) && point.tempo > 0)
    .sort((left, right) => left.ticks - right.ticks)
  if (points[0]?.ticks !== 0) points.unshift({ ticks: 0, tempo: 120 })
  return points.filter((point, index) => index === 0 || point.ticks !== points[index - 1]?.ticks)
}

function sortedMeterPoints(midi: BasicMIDI): MeterPoint[] {
  const points = midi.tracks.flatMap((track) => track.events)
    .filter((event) => event.statusByte === 0x58 && event.data.length >= 2)
    .map((event) => ({
      ticks: event.ticks,
      numerator: event.data[0] ?? 4,
      denominator: 2 ** (event.data[1] ?? 2),
    }))
    .filter((point) => point.ticks >= 0 && point.numerator > 0 && Number.isSafeInteger(point.numerator)
      && point.denominator > 0 && Number.isSafeInteger(point.denominator))
    .sort((left, right) => left.ticks - right.ticks)
  if (points.length === 0) points.unshift({ ticks: 0, numerator: 4, denominator: 4 })
  return points.filter((point, index) => index === 0 || point.ticks !== points[index - 1]?.ticks)
}

function secondsAtTick(tick: number, timeDivision: number, tempos: readonly TempoPoint[]) {
  let seconds = 0
  let previousTick = 0
  let tempo = tempos[0]?.tempo ?? 120
  for (const point of tempos) {
    if (point.ticks >= tick) break
    seconds += (point.ticks - previousTick) * 60 / (tempo * timeDivision)
    previousTick = point.ticks
    tempo = point.tempo
  }
  return seconds + (tick - previousTick) * 60 / (tempo * timeDivision)
}

export function initialBeatDurationSeconds(midi: BasicMIDI) {
  const tempo = sortedTempoPoints(midi)[0]?.tempo ?? 120
  const meter = sortedMeterPoints(midi)[0]
  return 60 / tempo * (4 / (meter?.denominator ?? 4))
}

/** Silence before a fractional pickup so its following beats share the count-in grid. */
export function initialBeatPadding(midi: BasicMIDI) {
  if (!Number.isFinite(midi.timeDivision) || midi.timeDivision <= 0) return 0
  const meter = sortedMeterPoints(midi)[0]!
  // The first meter event marks the first full bar, including after a pickup.
  const beats = meter.ticks / (midi.timeDivision * 4 / meter.denominator)
  const padding = Math.ceil(beats - 1e-9) - beats
  return padding > 1e-9 ? padding : 0
}

/** Reserve GM side stick for X; live playback uses its bundled, softer PCM. */
export function extractUnpitchedBeats(midi: BasicMIDI): MetronomeBeat[] {
  const tempos = sortedTempoPoints(midi)
  const beats: MetronomeBeat[] = []
  for (const track of midi.tracks) track.events = track.events.filter(event => {
    const kind = event.statusByte & 0xf0
    if ((event.statusByte & 0x0f) !== 9 || event.data[0] !== 37 || (kind !== 0x90 && kind !== 0x80)) return true
    if (kind === 0x90 && event.data[1]! > 0) beats.push({ time: secondsAtTick(event.ticks, midi.timeDivision, tempos), accent: false, sound: 'sideStick' })
    return false
  })
  return beats.sort((a, b) => a.time - b.time)
}

/** Builds accented beat positions from the expanded MIDI sequence. */
export function buildMetronomeBeats(midi: BasicMIDI): MetronomeBeat[] {
  if (!Number.isFinite(midi.timeDivision) || midi.timeDivision <= 0 || midi.duration <= 0) return []
  const tempos = sortedTempoPoints(midi)
  const meters = sortedMeterPoints(midi)
  const endTick = Math.max(midi.lastVoiceEventTick, ...midi.tracks.flatMap((track) => track.events.map((event) => event.ticks)))
  const beats: MetronomeBeat[] = []

  for (let index = 0; index < meters.length; index += 1) {
    const meter = meters[index]
    if (!meter) continue
    const nextMeterTick = meters[index + 1]?.ticks ?? endTick + 1
    const ticksPerBeat = midi.timeDivision * 4 / meter.denominator
    if (!Number.isFinite(ticksPerBeat) || ticksPerBeat <= 0) continue
    for (let tick = meter.ticks, beat = 0; tick < nextMeterTick; tick += ticksPerBeat, beat += 1) {
      const time = secondsAtTick(tick, midi.timeDivision, tempos)
      if (time <= midi.duration + 0.001) beats.push({ time, accent: beat % meter.numerator === 0 })
    }
  }
  return beats
}

/** Schedules sampled percussion against an existing playback audio clock. */
export class Metronome {
  private timer: ReturnType<typeof setTimeout> | undefined
  private nextBeatIndex = 0
  private anchorAudioTime = 0
  private anchorPlaybackTime = 0
  private playbackRate = 1
  private readClock: (() => { time: number; rate: number }) | undefined
  private countInOnly = false
  private readonly scheduled = new Set<AudioBufferSourceNode>()
  private readonly buffers = new Map<string, AudioBuffer>()

  constructor(
    private readonly context: AudioContext,
    beats: readonly MetronomeBeat[],
    countInBeats = 0,
    beatDurationSeconds = 0,
    private readonly destination: AudioNode = context.destination,
  ) {
    const count = Math.max(0, Math.ceil(countInBeats - 1e-9))
    const countIn = count > 0 && beatDurationSeconds > 0
      ? Array.from({ length: count }, (_, index) => ({
          time: -(count - index) * beatDurationSeconds,
          accent: index === 0,
        }))
      : []
    this.beats = [...countIn, ...beats]
    this.countInSeconds = count * beatDurationSeconds
  }

  private readonly beats: readonly MetronomeBeat[]
  private readonly countInSeconds: number

  start(playbackTime: number, playbackRate: number, includeCountIn = false, readClock?: () => { time: number; rate: number }) {
    this.stop()
    this.readClock = readClock
    this.countInOnly = includeCountIn
    this.anchorAudioTime = this.context.currentTime
    this.anchorPlaybackTime = Math.max(0, playbackTime) - (includeCountIn ? this.countInSeconds : 0)
    this.playbackRate = Math.max(0.01, playbackRate)
    this.nextBeatIndex = this.findNextBeat(this.anchorPlaybackTime)
    this.schedule()
  }

  get countInDurationSeconds() {
    return this.countInSeconds
  }

  stop() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.scheduled.forEach((source) => {
      source.disconnect()
      source.stop()
    })
    this.scheduled.clear()
  }

  private findNextBeat(playbackTime: number) {
    let low = 0
    let high = this.beats.length
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if ((this.beats[middle]?.time ?? Infinity) < playbackTime) low = middle + 1
      else high = middle
    }
    return low
  }

  private schedule = () => {
    const now = this.context.currentTime
    const horizon = now + LOOK_AHEAD_SECONDS
    const clock = this.readClock?.()
    while (this.nextBeatIndex < this.beats.length) {
      const beat = this.beats[this.nextBeatIndex]
      if (!beat || this.countInOnly && beat.time >= 0) return
      const at = clock ? now + (beat.time - clock.time) / Math.max(0.01, clock.rate)
        : this.anchorAudioTime + (beat.time - this.anchorPlaybackTime) / this.playbackRate
      if (at > horizon) break
      this.nextBeatIndex += 1
      if (at >= now) this.click(beat.accent, at, beat.sound)
    }
    if (this.nextBeatIndex < this.beats.length) this.timer = setTimeout(this.schedule, SCHEDULER_INTERVAL_MILLISECONDS)
  }

  private click(accent: boolean, at: number, sound?: 'sideStick') {
    const key = sound ?? (accent ? 'strong' : 'weak')
    let buffer = this.buffers.get(key)
    if (!buffer) {
      const samples = metronomeSamples(this.context.sampleRate)
      const data = samples[key]
      buffer = this.context.createBuffer(1, data.length, this.context.sampleRate)
      buffer.getChannelData(0).set(data)
      this.buffers.set(key, buffer)
    }
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(this.destination)
    source.onended = () => {
      this.scheduled.delete(source)
      source.disconnect()
    }
    this.scheduled.add(source)
    source.start(at)
    source.stop(at + buffer.duration)
  }
}
