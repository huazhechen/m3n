import { gzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import { createLibraryResources } from './library-resources'

afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks() })

function fixture() {
  const source = gzipSync(JSON.stringify({ 'one.m3n': 'first source', 'two.m3n': 'second source' }))
  const descriptors = { sources: { url: '/score/scores.gz', bytes: source.length } }
  return { source, descriptors }
}

it.each(['native', 'fallback'])('shares and reuses sources with %s gzip decoding', async mode => {
  const NativeDecompressionStream = DecompressionStream
  const nativeDecompression = vi.fn(function (format: CompressionFormat) { return new NativeDecompressionStream(format) })
  vi.stubGlobal('DecompressionStream', mode === 'fallback' ? undefined : nativeDecompression)
  const { source, descriptors } = fixture()
  let finish!: () => void
  vi.stubGlobal('fetch', vi.fn(async () => {
    await new Promise<void>(resolve => { finish = resolve })
    return new Response(Uint8Array.from(source))
  }))
  const library = createLibraryResources(descriptors), progress = vi.fn()
  const first = library.prepare({ onProgress: progress })
  const second = library.source('two.m3n')
  finish()
  await first
  expect(await second).toBe('second source')
  await library.prepare()
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/score/scores.gz')
  expect(progress).toHaveBeenLastCalledWith({ completed: source.length, total: source.length })
  expect(nativeDecompression).toHaveBeenCalledTimes(mode === 'native' ? 1 : 0)
})

it('cancels one waiting reader while another keeps the shared download', async () => {
  const { source, descriptors } = fixture()
  let finish!: () => void
  vi.stubGlobal('fetch', vi.fn(async () => {
    await new Promise<void>(resolve => { finish = resolve })
    return new Response(Uint8Array.from(source))
  }))
  const library = createLibraryResources(descriptors), controller = new AbortController(), progress = vi.fn()
  const cancelled = library.prepare({ signal: controller.signal, onProgress: progress })
  const reader = library.source('one.m3n')
  controller.abort()
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
  const before = progress.mock.calls.length
  finish()
  expect(await reader).toBe('first source')
  expect(progress).toHaveBeenCalledTimes(before)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('retries a failed request and reports missing entries', async () => {
  const { source, descriptors } = fixture()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('failed', { status: 503 }))
    .mockResolvedValueOnce(new Response(Uint8Array.from(source))))
  const library = createLibraryResources(descriptors)
  await expect(library.prepare()).rejects.toThrow('下载失败')
  expect(await library.source('one.m3n')).toBe('first source')
  expect(fetch).toHaveBeenCalledTimes(2)
  await expect(library.source('missing.m3n')).rejects.toThrow('缺少曲目')
})

it('rejects truncated packages', async () => {
  const { source, descriptors } = fixture()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(Uint8Array.from(source.subarray(0, -1)))))
  await expect(createLibraryResources(descriptors).prepare()).rejects.toThrow('长度不一致')
})

it('retries a failed gzip decode when native decompression is unavailable', async () => {
  vi.stubGlobal('DecompressionStream', undefined)
  const { source, descriptors } = fixture()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(new Uint8Array(source.length)))
    .mockResolvedValueOnce(new Response(Uint8Array.from(source))))
  const library = createLibraryResources(descriptors)
  await expect(library.source('one.m3n')).rejects.toThrow()
  expect(await library.source('one.m3n')).toBe('first source')
  expect(fetch).toHaveBeenCalledTimes(2)
})
