import { useEffect, useMemo, useState } from 'react'
import { ScoreLibrary, type ScoreCardData } from '../components/ScoreLibrary'
import { getWorks, type Work } from '../lib/works'
import { sortScoresByTitle } from '@m3n/score-core/library'

export function WorksPage() {
  const [works, setWorks] = useState<Work[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    setError('')
    void getWorks().then(value => { if (!cancelled) setWorks(value) }).catch(() => {
      if (!cancelled) setError('独立作品加载失败，请重试。')
    })
    return () => { cancelled = true }
  }, [attempt])
  const cards = useMemo<ScoreCardData[]>(() => sortScoresByTitle((works ?? []).map(work => ({
    ...work, key: `work:${work.slug}`, isLocal: false, severity: work.diagnosticSeverity, to: `/works/${work.slug}`,
  }))), [works])
  const status = error
    ? <p role="alert">{error} <button type="button" onClick={() => setAttempt(value => value + 1)}>重试</button></p>
    : works === null ? <p role="status">正在加载...</p> : null
  return <ScoreLibrary title="独立作品" cards={cards} allowCategories={false} status={status} />
}
