import { analyzeM3N } from '@m3n/notation'

export type SharedScore = {
  source: string
  createdAt: string
}

export function isSharedScoreId(value: string | undefined) {
  return value !== undefined && (/^[a-f0-9]{12}$/.test(value) || /^[a-z0-9]+(?:_[a-z0-9]+)*_[0-9]{13}$/.test(value))
}

function scoreTitle(source: string) {
  return analyzeM3N(source).score.title.trim()
}

export async function submittedScoreId(source: string, timestamp = Date.now()) {
  const { pinyin } = await import('pinyin-pro')
  const transliterated = pinyin(scoreTitle(source), { toneType: 'none', separator: '_' })
  const slug = transliterated
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128) || 'untitled'
  return `${slug}_${timestamp}`
}

async function responseError(response: Response) {
  const payload = await response.json().catch(() => null) as { error?: unknown } | null
  return typeof payload?.error === 'string' ? payload.error : `Request failed (${response.status}).`
}

export async function submitScore(source: string) {
  if (navigator.onLine === false) throw new Error('当前离线，联网后可生成分享链接。')
  const id = await submittedScoreId(source)
  const response = await fetch(`${import.meta.env.BASE_URL}api/scores/submissions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source, id }),
  })
  if (!response.ok) throw new Error(await responseError(response))
  const payload = await response.json() as { id?: unknown }
  if (typeof payload.id !== 'string' || payload.id !== id || !isSharedScoreId(payload.id)) throw new Error('Server returned an invalid score ID.')
  return payload.id
}

export async function loadSharedScore(id: string): Promise<SharedScore | null> {
  if (!isSharedScoreId(id)) return null
  const response = await fetch(`${import.meta.env.BASE_URL}api/scores/${encodeURIComponent(id)}`)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(await responseError(response))
  const payload = await response.json() as Partial<SharedScore>
  if (typeof payload.source !== 'string' || typeof payload.createdAt !== 'string') throw new Error('Server returned an invalid score.')
  return { source: payload.source, createdAt: payload.createdAt }
}
