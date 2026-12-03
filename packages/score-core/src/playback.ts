import type { ScoreDocument, ScoreSemantics } from '@m3n/notation'
export { NativePlaybackScore, PlaybackScore, type TimedScoreElement } from './native-playback-score.js'
export { writePerformanceMidi } from './midi-writer.js'

export type PlaybackConfiguration<Tone> = { tone: Tone; bpm: number; transpose: number; metronome: boolean; dynamics: boolean }
type PlayerListener<Beat> = {
  onEnded: () => void
  onTime: (seconds: number, duration: number) => void
  onStartupBeat?: (beat: Beat, seconds: number) => void
  resumeTime?: (seconds: number) => number
}
export type SessionListener<Beat> = PlayerListener<Beat> & { onInitializing: (loading: boolean) => void }

type AudioSession = { state: string; resume(): Promise<void>; close(): Promise<void> }
type SessionScore = { midi(): ArrayBuffer; resumeTimeAt(milliseconds: number): number; destroy(): void }
type SessionPlayer = {
  setTranspose(value: number): void
  setTempo(value: number): void
  setMetronomeEnabled(value: boolean): void
  setDynamicsEnabled(value: boolean): void
  destroy(): void
}
export type PlaybackSessionDependencies<Tone, Beat, Context, Score, Player> = {
  context: () => Context
  score: (document: ScoreDocument, semantics?: ScoreSemantics) => Promise<Score>
  player: (midi: ArrayBuffer, listener: PlayerListener<Beat>, transpose: number, tone: Tone, context: Context) => Promise<Player>
}

/** Own all resources and async requests for exactly one immutable document. */
export class ScorePlaybackSession<Tone, Beat, Context extends AudioSession, Score extends SessionScore, Player extends SessionPlayer> {
  player: Player | null = null
  score: Score | null = null
  private context: Context | null = null
  private initialization: Promise<Player> | null = null
  private midi: ArrayBuffer | null = null
  private disposed = false
  private playVersion = 0
  private seekVersion = 0
  private readonly document: ScoreDocument
  private readonly semantics: ScoreSemantics | undefined
  private readonly configuration: () => PlaybackConfiguration<Tone>
  private readonly listener: SessionListener<Beat>
  private readonly deps: PlaybackSessionDependencies<Tone, Beat, Context, Score, Player>

  constructor(document: ScoreDocument, semantics: ScoreSemantics | undefined,
    configuration: () => PlaybackConfiguration<Tone>, listener: SessionListener<Beat>, deps: PlaybackSessionDependencies<Tone, Beat, Context, Score, Player>) {
    this.document = document; this.semantics = semantics
    this.configuration = configuration; this.listener = listener; this.deps = deps
  }

  /** Must run synchronously in the user gesture, before any imports/downloads. */
  activateAudio() {
    this.check()
    if (!this.context || this.context.state === 'closed') this.context = this.deps.context()
    void this.context.resume().catch(() => {})
    return this.context
  }

  beginPlay() {
    const version = ++this.playVersion
    return () => !this.disposed && version === this.playVersion
  }
  cancelPlay() { this.playVersion++ }
  beginSeek() {
    const version = ++this.seekVersion
    return () => !this.disposed && version === this.seekVersion
  }

  getPlayer(initialTone = this.configuration().tone): Promise<Player> {
    this.check()
    if (this.player) return Promise.resolve(this.player)
    if (this.initialization) return this.initialization
    const context = this.context && this.context.state !== 'closed' ? this.context : this.activateAudio()
    this.listener.onInitializing(true)
    this.initialization = (async () => {
      try {
        if (!this.score) {
          const score = await this.deps.score(this.document, this.semantics)
          if (this.disposed) { score.destroy(); this.check() }
          this.score = score
        }
        const score = this.score!
        this.midi ??= score.midi()
        const player = await this.deps.player(this.midi, {
          onEnded: () => { if (!this.disposed) this.listener.onEnded() },
          onTime: (seconds, duration) => { if (!this.disposed) this.listener.onTime(seconds, duration) },
          onStartupBeat: (beat, seconds) => { if (!this.disposed) this.listener.onStartupBeat?.(beat, seconds) },
          resumeTime: seconds => score.resumeTimeAt(seconds * 1000) / 1000,
        }, this.configuration().transpose, initialTone, context)
        if (this.disposed) { player.destroy(); this.check() }
        this.player = player
        const latest = this.configuration()
        player.setTranspose(latest.transpose)
        player.setTempo(latest.bpm)
        player.setMetronomeEnabled(latest.metronome)
        player.setDynamicsEnabled(latest.dynamics)
        return player
      } finally {
        this.initialization = null
        if (!this.disposed) this.listener.onInitializing(false)
      }
    })()
    return this.initialization
  }

  destroy() {
    if (this.disposed) return
    this.disposed = true
    this.playVersion++; this.seekVersion++
    if (this.player) this.player.destroy()
    else if (this.context && this.context.state !== 'closed') void this.context.close().catch(() => {})
    this.score?.destroy()
    this.player = null; this.score = null; this.context = null; this.midi = null
  }
  private check() { if (this.disposed) throw new Error('播放任务已结束，请重新播放。') }
}
