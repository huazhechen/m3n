import type { ScoreDocument, ScoreSemantics } from '@m3n/notation'
import type { PlaybackScore, SpessaPlayer } from '@m3n/score-renderer'
import type { PlaybackTone } from '@m3n/score-renderer/tones'
import { ScorePlaybackSession as CoreSession, type PlaybackConfiguration as Configuration, type PlaybackSessionDependencies as Dependencies, type SessionListener } from '@m3n/score-core/playback'

type StartupBeat = Parameters<NonNullable<Parameters<typeof SpessaPlayer.create>[1]['onStartupBeat']>>[0]
export type PlaybackConfiguration = Configuration<PlaybackTone>
export type PlaybackSessionDependencies = Dependencies<PlaybackTone, StartupBeat, AudioContext, PlaybackScore, SpessaPlayer>
const dependencies: PlaybackSessionDependencies = {
  context: () => new AudioContext(),
  score: async (document, semantics) => (await import('@m3n/score-renderer/playback')).PlaybackScore.create(document, semantics),
  player: async (...args) => (await import('@m3n/score-renderer/player')).SpessaPlayer.create(...args),
}

export class ScorePlaybackSession extends CoreSession<PlaybackTone, StartupBeat, AudioContext, PlaybackScore, SpessaPlayer> {
  constructor(document: ScoreDocument, semantics: ScoreSemantics | undefined,
    configuration: () => PlaybackConfiguration, listener: SessionListener<StartupBeat>, deps = dependencies) {
    super(document, semantics, configuration, listener, deps)
  }
}
