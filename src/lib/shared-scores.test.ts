import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSharedScoreId, submittedScoreId, submitScore, loadSharedScore } from './shared-scores'

describe('submittedScoreId', () => {
  it('uses the score title pinyin and timestamp', async () => {
    const id = await submittedScoreId('{title="小星星"}\n{key=C}', 1785859200000)

    expect(id).toBe('xiao_xing_xing_1785859200000')
    expect(isSharedScoreId(id)).toBe(true)
  })

  it('uses an untitled fallback for scores without a title', async () => {
    expect(await submittedScoreId('{key=C}', 1785859200000)).toBe('untitled_1785859200000')
  })
})

afterEach(() => vi.unstubAllGlobals())

it('submits the source to the API and rejects an unexpected response ID', async () => {
  const source = '{title="API test"}{4/4}\nN: 1 2 3 4 |||'
  const fetch = vi.fn(async (_url: string, request?: RequestInit) => {
    const payload = JSON.parse(String(request?.body))
    expect(request?.method).toBe('POST')
    expect(payload.source).toBe(source)
    expect(isSharedScoreId(payload.id)).toBe(true)
    return Response.json({ id: payload.id })
  })
  vi.stubGlobal('fetch', fetch)
  expect(isSharedScoreId(await submitScore(source))).toBe(true)
  expect(fetch.mock.calls[0][0]).toBe(`${import.meta.env.BASE_URL}api/scores/submissions`)
  fetch.mockResolvedValueOnce(Response.json({ id: 'unexpected' }))
  await expect(submitScore(source)).rejects.toThrow('invalid score ID')
})

it('loads shared scores through the API and preserves missing and failed responses', async () => {
  const score = { source: '{4/4}\nN: 1 2 3 4 |||', createdAt: '2026-11-30T00:00:00Z' }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(score))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ error: 'Try again' }, { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  expect(await loadSharedScore('abcdef012345')).toEqual(score)
  expect(await loadSharedScore('abcdef012345')).toBeNull()
  await expect(loadSharedScore('abcdef012345')).rejects.toThrow('Try again')
  expect(await loadSharedScore('invalid')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(3)
})
