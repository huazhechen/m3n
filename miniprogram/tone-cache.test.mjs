import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { build } from 'esbuild'

const bank = Buffer.alloc(32)
bank.write('RIFF'); bank.writeUInt32LE(24, 4); bank.write('sfbk', 8)
const file = 'audio/piano-' + createHash('sha256').update(bank).digest('hex').slice(0, 24) + '.sf3'
const asset = { file, bytes: bank.length, crc32: crc32(bank) }
const { outputFiles } = await build({
  entryPoints: [new URL('./tone-cache.ts', import.meta.url).pathname],
  bundle: true, write: false, format: 'cjs', platform: 'browser',
  plugins: [{ name: 'test-assets', setup(api) {
    api.onResolve({ filter: /^m3n-mini-audio$/ }, () => ({ path: 'assets', namespace: 'test' }))
    api.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `export const cloud = globalThis.cloudConfig; export const manifest = ${JSON.stringify({ piano: asset })}` }))
  } }],
})

function cache(config = { env: 'test-env', storageRoot: 'cloud://test.bucket/sounds' }) {
  const files = new Map()
  const saved = '/local/m3n-tone-' + file.slice('audio/'.length)
  let downloads = 0
  let inits = 0
  let fail = false
  let quota = false
  let corrupt = false
  let gate = Promise.resolve()
  const fs = {
    readFileSync(path) { if (!files.has(path)) throw new Error('ENOENT'); return Uint8Array.from(files.get(path)).buffer },
    writeFileSync(path, data) { if (quota) throw new Error('ENOSPC'); files.set(path, new Uint8Array(data)) },
    readdirSync() { return [...files.keys()].filter(path => path.startsWith('/local/')).map(path => path.slice('/local/'.length)) },
    unlinkSync(path) { files.delete(path) },
  }
  const module = { exports: {} }
  runInNewContext(outputFiles[0].text, {
    module, exports: module.exports, cloudConfig: config,
    wx: { env: { USER_DATA_PATH: '/local' }, getFileSystemManager: () => fs, cloud: {
      init({ env }) { assert.equal(env, 'test-env'); inits++ },
      async downloadFile({ fileID, config }) {
        downloads++
        assert.equal(fileID, 'cloud://test.bucket/sounds/' + file)
        assert.equal(config.env, 'test-env')
        await gate
        if (fail) throw new Error('offline')
        const value = Buffer.from(bank)
        if (corrupt) value[value.length - 8] ^= 1
        const temporary = '/temp/download-' + downloads
        files.set(temporary, value)
        return { tempFilePath: temporary, statusCode: 200 }
      },
    } },
  })
  return {
    load: () => module.exports.loadMiniTone('piano'), files, saved,
    get downloads() { return downloads }, get inits() { return inits },
    set fail(value) { fail = value }, set quota(value) { quota = value }, set corrupt(value) { corrupt = value },
    delay() { let release; gate = new Promise(resolve => { release = resolve }); return release },
  }
}

test('cloud tones deduplicate downloads, persist by content version and clean only old versions of the selected tone', async () => {
  const store = cache()
  const old = '/local/m3n-tone-piano-' + 'a'.repeat(24) + '.sf3'
  const otherTone = '/local/m3n-tone-flute-' + 'a'.repeat(24) + '.sf3'
  store.files.set(old, bank)
  store.files.set(otherTone, bank)
  store.files.set('/local/user-data', bank)
  const release = store.delay()
  const first = store.load(), second = store.load()
  assert.equal(first, second)
  assert.equal(store.downloads, 1)
  release()
  assert.deepEqual(Buffer.from(await first), bank)
  assert.deepEqual(Buffer.from(await store.load()), bank)
  assert.equal(store.downloads, 1)
  assert.equal(store.inits, 1)
  assert.ok(store.files.has(store.saved))
  assert.ok(!store.files.has(old))
  assert.ok(store.files.has(otherTone))
  assert.ok(store.files.has('/local/user-data'))
  assert.ok(![...store.files.keys()].some(path => path.startsWith('/temp/')))
})

test('corrupt persistent cache is evicted and download failures can be retried', async () => {
  const store = cache()
  store.files.set(store.saved, Buffer.alloc(bank.length))
  store.fail = true
  await assert.rejects(store.load(), /音源加载失败/)
  assert.ok(!store.files.has(store.saved))
  store.fail = false
  assert.deepEqual(Buffer.from(await store.load()), bank)
  assert.equal(store.downloads, 2)
})

test('quota failures preserve playback and corrupt downloads never enter persistent cache', async () => {
  const store = cache()
  store.corrupt = true
  await assert.rejects(store.load(), /音源加载失败/)
  assert.ok(!store.files.has(store.saved))
  assert.ok(![...store.files.keys()].some(path => path.startsWith('/temp/')))
  store.corrupt = false
  store.quota = true
  assert.deepEqual(Buffer.from(await store.load()), bank)
  assert.ok(!store.files.has(store.saved))
  assert.equal(store.downloads, 2)
})

test('existing cached tones work before cloud setup and missing configuration gives an actionable error', async () => {
  const store = cache({ env: '', storageRoot: '' })
  await assert.rejects(store.load(), /尚未配置云存储/)
  assert.equal(store.downloads, 0)
  store.files.set(store.saved, bank)
  assert.deepEqual(Buffer.from(await store.load()), bank)
})
