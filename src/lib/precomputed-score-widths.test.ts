import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => { vi.resetModules(); vi.stubEnv('VITE_WIDTH_CACHE_VERSION', 'current') })
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
const key = 'a'.repeat(64)

it('rejects outdated, malformed and partially damaged resources atomically', async () => {
  const { registerPrecomputedScoreWidths: register, precomputedScoreWidth: read } = await import('./precomputed-score-widths')
  for (const value of [null, {}, { version: 'old', entries: [[key, 600]] }, { version: 'current', entries: [[key, 600], ['bad', 601]] },
    ...[null, '600', 527, 721, 529, 600.5].map(width => ({ version: 'current', entries: [[key, width]] }))]) {
    register(value)
    expect(read(key)).toBeUndefined()
  }
  register({ version: 'current', entries: [[key, 600], ['b'.repeat(64), 528], ['c'.repeat(64), 720], ['d'.repeat(64), 534]] })
  expect(read(key)).toBe(600)
  expect(read('b'.repeat(64))).toBe(528)
  expect(read('c'.repeat(64))).toBe(720)
  expect(read('d'.repeat(64))).toBe(534)
  vi.stubEnv('VITE_WIDTH_CACHE_VERSION', 'new')
  expect(read(key)).toBeUndefined()
})

it('deduplicates downloads and retries failure without preventing reading', async () => {
  const { preparePrecomputedScoreWidths: prepare, precomputedScoreWidth: read } = await import('./precomputed-score-widths')
  const fetch = vi.fn().mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ version: 'current', entries: [[key, 600]] }))
  vi.stubGlobal('fetch', fetch)
  await Promise.all([prepare('/widths.json'), prepare('/widths.json')])
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(read(key)).toBeUndefined()
  await prepare('/widths.json')
  await prepare('/widths.json')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(read(key)).toBe(600)
})

it('ignores an HTML fallback and permits a subsequent valid response', async () => {
  const { preparePrecomputedScoreWidths: prepare, precomputedScoreWidth: read } = await import('./precomputed-score-widths')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<html></html>', { headers: { 'content-type': 'text/html' } }))
    .mockResolvedValueOnce(Response.json({ version: 'current', entries: [[key, 600]] })))
  await prepare('/widths.json')
  expect(read(key)).toBeUndefined()
  await prepare('/widths.json')
  expect(read(key)).toBe(600)
})
