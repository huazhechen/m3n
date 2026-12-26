import { expect, it, vi } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { ScorePlaybackSession, type PlaybackConfiguration, type PlaybackSessionDependencies } from './score-playback-session'

function setup() {
  const context = { state: 'running', resume: vi.fn(async () => {}), close: vi.fn(async () => { context.state = 'closed' }) }
  const score = { destroy: vi.fn(), midi: vi.fn(() => new ArrayBuffer(1)), resumeTimeAt: vi.fn((value: number) => value) }
  const player = { destroy: vi.fn(), setTempo: vi.fn(), setTranspose: vi.fn(), setMetronomeEnabled: vi.fn(), setDynamicsEnabled: vi.fn() }
  const configuration: PlaybackConfiguration = { tone: 'synth', bpm: 100, transpose: 0, metronome: false, dynamics: true, chordAccompaniment: false }
  const listener = { onInitializing: vi.fn(), onEnded: vi.fn(), onTime: vi.fn() }
  const deps = { context: vi.fn(() => context), score: vi.fn(async () => score), player: vi.fn(async () => player) }
  const session = new ScorePlaybackSession(parseM3NDocument('{4/4}\nN: 1 2 3 4 |||'), undefined, () => configuration, listener, deps as unknown as PlaybackSessionDependencies)
  return { session, configuration, listener, deps, score, player, context }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
it('unlocks synchronously, deduplicates initialization and applies the latest settings after loading', async () => {
  const { session, configuration, context, deps, player } = setup()
  const gate = deferred<typeof player>()
  deps.player.mockReturnValueOnce(gate.promise)
  session.activateAudio()
  expect(context.resume).toHaveBeenCalledOnce()
  const first = session.getPlayer(), second = session.getPlayer()
  expect(first).toBe(second)
  configuration.bpm = 132; configuration.transpose = 5; configuration.dynamics = false
  gate.resolve(player)
  await first
  expect(deps.score).toHaveBeenCalledOnce()
  expect(deps.player).toHaveBeenCalledOnce()
  expect(player.setTempo).toHaveBeenCalledWith(132)
  expect(player.setTranspose).toHaveBeenCalledWith(5)
  expect(player.setDynamicsEnabled).toHaveBeenCalledWith(false)
  session.destroy(); session.destroy()
  expect(player.destroy).toHaveBeenCalledOnce()
  expect(context.close).not.toHaveBeenCalled()
})
it('disposes a score arriving after document disposal and invalidates both request channels', async () => {
  const { session, deps, score, context } = setup()
  const gate = deferred<typeof score>()
  deps.score.mockReturnValueOnce(gate.promise)
  const playCurrent = session.beginPlay(), seekCurrent = session.beginSeek()
  const request = session.getPlayer()
  session.destroy()
  gate.resolve(score)
  await expect(request).rejects.toThrow('播放任务已结束')
  expect(score.destroy).toHaveBeenCalledOnce()
  expect(context.close).toHaveBeenCalledOnce()
  expect(deps.player).not.toHaveBeenCalled()
  expect(playCurrent()).toBe(false)
  expect(seekCurrent()).toBe(false)
})
it('destroys a late player and prevents callbacks from a disposed task', async () => {
  const { session, deps, player, listener, score } = setup()
  const gate = deferred<typeof player>()
  deps.player.mockReturnValueOnce(gate.promise)
  const request = session.getPlayer()
  await vi.waitFor(() => expect(deps.player).toHaveBeenCalledOnce())
  session.destroy()
  gate.resolve(player)
  await expect(request).rejects.toThrow('播放任务已结束')
  const callbacks = (deps.player.mock.calls as unknown as Array<[unknown, { onTime: (seconds: number, duration: number) => void }]>)[0]![1]
  callbacks.onTime(1, 4)
  expect(listener.onTime).not.toHaveBeenCalled()
  expect(player.destroy).toHaveBeenCalledOnce()
  expect(score.destroy).toHaveBeenCalledOnce()
})
it('retries failed initialization, reuses prepared MIDI and gives play and seek independent latest requests', async () => {
  const { session, deps, score, player } = setup()
  deps.player.mockRejectedValueOnce(new Error('Unavailable'))
  await expect(session.getPlayer()).rejects.toThrow('Unavailable')
  expect(await session.getPlayer()).toBe(player)
  expect(score.midi).toHaveBeenCalledOnce()
  const play = session.beginPlay(), seek = session.beginSeek()
  const nextSeek = session.beginSeek()
  expect(play()).toBe(true); expect(seek()).toBe(false); expect(nextSeek()).toBe(true)
  session.cancelPlay()
  expect(play()).toBe(false); expect(nextSeek()).toBe(true)
  session.destroy()
})
