import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { crc32 } from 'node:zlib'
import { build } from 'esbuild'

const bank = Buffer.alloc(32)
bank.write('RIFF'); bank.writeUInt32LE(24, 4); bank.write('sfbk', 8)
const asset = { bytes: bank.length, crc32: crc32(bank) }
const { outputFiles } = await build({
  entryPoints: [new URL('./tone-cache.ts', import.meta.url).pathname],
  bundle: true, write: false, format: 'cjs', platform: 'browser',
  plugins: [{ name: 'test-assets', setup(api) {
    api.onResolve({ filter: /^m3n-mini-audio$/ }, () => ({ path: 'assets', namespace: 'test' }))
    api.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `export const manifest = ${JSON.stringify({ piano: asset, flute: asset })}` }))
  } }],
})

function cache() {
  const paths = []
  let fail = false, corrupt = false
  let gate = Promise.resolve()
  const module = { exports: {} }
  runInNewContext(outputFiles[0].text, { module, exports: module.exports, require: { async: async path => {
    paths.push(path)
    await gate
    if (fail) throw new Error('offline')
    return { read() { const value = Buffer.from(bank); if (corrupt) value[16] ^= 1; return Uint8Array.from(value).buffer } }
  } } })
  return {
    load: tone => module.exports.loadMiniTone(tone), paths,
    set fail(value) { fail = value }, set corrupt(value) { corrupt = value },
    delay() { let release; gate = new Promise(resolve => { release = resolve }); return release },
  }
}

test('concurrent loads share a request and select the correct resource package', async () => {
  const store = cache()
  const release = store.delay()
  const first = store.load('piano'), second = store.load('piano')
  assert.equal(first, second)
  await Promise.resolve()
  assert.deepEqual(store.paths, ['../tone-piano/index.js'])
  release()
  assert.deepEqual(Buffer.from(await first), bank)
  assert.deepEqual(Buffer.from(await store.load('flute')), bank)
  assert.deepEqual(store.paths, ['../tone-piano/index.js', '../tone-instruments/index.js'])
})

test('failed loads and corrupt resources can be retried', async () => {
  const store = cache()
  store.fail = true
  await assert.rejects(store.load('piano'), /音源加载失败/)
  store.fail = false
  store.corrupt = true
  await assert.rejects(store.load('piano'), /音源加载失败/)
  store.corrupt = false
  assert.deepEqual(Buffer.from(await store.load('piano')), bank)
  assert.equal(store.paths.length, 3)
})
