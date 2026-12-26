import type { ScoreDocument, ScoreSemantics } from '@m3n/notation'
import type { PlaybackScore, SpessaPlayer } from '@m3n/score-renderer'
import type { PlaybackTone } from '@m3n/score-renderer/tones'

type PlayerListener = Parameters<typeof SpessaPlayer.create>[1]
type SessionListener = PlayerListener & { onInitializing: (loading: boolean) => void }
export type PlaybackConfiguration = { tone: PlaybackTone; bpm: number; transpose: number; metronome: boolean; dynamics: boolean; chordAccompaniment: boolean }
export type PlaybackSessionDependencies = {
  context: () => AudioContext
  score: (document: ScoreDocument, semantics?: ScoreSemantics, chordAccompaniment?: boolean) => Promise<PlaybackScore>
  player: typeof SpessaPlayer.create
}
const dependencies: PlaybackSessionDependencies = {
  context: () => new AudioContext(),
  score: async (document, semantics, chordAccompaniment) => (await import('@m3n/score-renderer/playback')).PlaybackScore.create(document, semantics, chordAccompaniment),
  player: async (...args) => (await import('@m3n/score-renderer/player')).SpessaPlayer.create(...args),
}

/** Own all resources and async requests for exactly one immutable document. */
export class ScorePlaybackSession {
  player: SpessaPlayer | null = null
  score: PlaybackScore | null = null
  private context: AudioContext | null = null
  private initialization: Promise<SpessaPlayer> | null = null
  private midi: ArrayBuffer | null = null
  private disposed = false
  private playVersion = 0
  private seekVersion = 0
  private readonly document: ScoreDocument
  private readonly semantics: ScoreSemantics | undefined
  private readonly configuration: () => PlaybackConfiguration
  private readonly listener: SessionListener
  private readonly deps: PlaybackSessionDependencies

  constructor(document: ScoreDocument, semantics: ScoreSemantics | undefined,
    configuration: () => PlaybackConfiguration, listener: SessionListener, deps: PlaybackSessionDependencies = dependencies) {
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

  getPlayer(initialTone = this.configuration().tone): Promise<SpessaPlayer> {
    this.check()
    if (this.player) return Promise.resolve(this.player)
    if (this.initialization) return this.initialization
    const context = this.context && this.context.state !== 'closed' ? this.context : this.activateAudio()
    this.listener.onInitializing(true)
    this.initialization = (async () => {
      try {
        if (!this.score) {
          const score = await this.deps.score(this.document, this.semantics, this.configuration().chordAccompaniment)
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
