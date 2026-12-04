import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { testRoot } from './test-sandbox.mjs'
function fixture() {
  let definition
  const pending = [], players = [], contexts = [], saved = new Map()
  const runtime = {
    compilePlayback: () => ({}),
    createAudioContext() { const context = { resumed: 0, resume() { this.resumed++; return Promise.resolve() } }; contexts.push(context); return context },
    NativePlaybackScore: { create: async () => ({ destroyed: false, destroy() { this.destroyed = true }, elementsAtTime: () => [], timeForElement: () => 0 }) },
    createRealtimePlayer(_performance, context, listener) {
      const player = { version: 0, destroyed: 0, duration: 4, currentTime: 0, plays: 0,
        setTempo(value) { this.tempo = value }, setTranspose(value) { this.transpose = value }, setMetronomeEnabled(value) { this.metronome = value },
        setTone() { return new Promise(resolve => pending.push({ resolve })) },
        play() { this.plays++; const version = ++this.version; return new Promise((resolve, reject) => pending.push({ resolve: () => resolve(version === this.version), reject })) },
        pause() { this.version++ }, destroy() { this.destroyed++; this.pause() },
        seek(value) { this.currentTime = value * 4; listener.onTime(this.currentTime, 4) },
      }
      players.push(player); return player
    },
  }
  runInNewContext(readFileSync(resolve(testRoot, 'pages/reader/index.js'), 'utf8'), {
    Page: value => { definition = value }, wx: { createWebAudioContext() {} },
    setTimeout, clearTimeout,
    require(name) {
      if (name === '../../shared/runtime') return runtime
      throw new Error('unexpected import ' + name)
    },
  })
  const page = { ...definition, data: { ...definition.data, loading: false, tones: [{ value: 'synth', label: '合成' }], toneIndex: 0 },
    settings: { transposeLabel: (_key, shift) => String(shift), writeSetting: (key, value) => saved.set(key, value) }, visible: true, document: {},
    setData(value) { Object.assign(this.data, value) }, updatePlaybackPosition() {},
  }
  return { page, pending, players, contexts, saved }
}
test('pausing or hiding during startup prevents late playback; retry reuses owned audio', async () => {
  const { page, pending, players, contexts } = fixture()
  const first = page.togglePlay()
  assert.equal(page.data.starting, true)
  assert.equal(contexts[0].resumed, 1, 'resume occurs before awaiting tone loading')
  page.pause()
  const second = page.togglePlay()
  pending[0].reject(new Error('old request failure'))
  await first
  assert.equal(players[0].destroyed, 0, 'stale request cannot destroy current player')
  pending[1].resolve()
  await second
  assert.equal(page.data.playing, true)
  assert.equal(players.length, 1)
  page.pause()
  const third = page.togglePlay()
  page.onHide()
  pending[2].resolve()
  await third
  assert.equal(page.data.playing, false)
  page.onUnload()
  assert.equal(players[0].destroyed, 1)
  assert.equal(page.playbackScore.destroyed, true)
})
test('seeking while paused prepares audio without playing; live settings reach transport', async () => {
  const { page, pending, players, saved } = fixture()
  const seek = page.seekEnd({ detail: { value: 500 } })
  pending[0].resolve(true)
  await seek
  assert.equal(players[0].plays, 0)
  assert.equal(players[0].currentTime, 2)
  assert.equal(page.data.position, '0:02')
  page.changeTempo({ detail: { value: 180 } })
  page.changeTranspose({ detail: { value: -5 } })
  page.toggleMetronome()
  assert.equal(players[0].tempo, 180)
  assert.equal(players[0].transpose, -5)
  assert.equal(players[0].metronome, true)
  assert.equal(saved.get('m3n:playback-bpm'), '180')
  const play = page.togglePlay()
  pending[1].resolve()
  await play
  const moving = page.seekEnd({ detail: { value: 750 } })
  pending[2].resolve(true)
  await new Promise(resolve => setTimeout(resolve, 0))
  pending[3].resolve()
  await moving
  assert.equal(page.data.playing, true)
  assert.equal(players[0].currentTime, 3)
  page.onUnload()
})
test('current startup error releases audio and permits a fresh retry', async () => {
  const { page, pending, players } = fixture()
  const first = page.togglePlay()
  pending[0].reject(new Error('offline tone'))
  await first
  assert.match(page.data.audioError, /offline tone/)
  assert.equal(players[0].destroyed, 1)
  const second = page.togglePlay()
  pending[1].resolve()
  await second
  assert.equal(players.length, 2)
  assert.equal(page.data.playing, true)
  page.onUnload()
})
