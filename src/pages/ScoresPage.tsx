import { useEffect, useMemo, useState } from 'react'
import { scoreMetadataFromSource } from '@m3n/notation'
import { ScoreLibrary, type ScoreCardData } from '../components/ScoreLibrary'
import { deleteLocalScore, listLocalScores, type LocalScore } from '../lib/local-scores'
import { initializeCatalog, presetScores, type PresetScore } from '../lib/samples'
import { sortScoresByTitle } from '@m3n/score-core/library'
import { TopNav } from '../components/TopNav'

function presetCardData(score: PresetScore): ScoreCardData {
  return {
    key: `preset:${score.slug}`,
    category: score.category,
    isLocal: false,
    title: score.title,
    titleSortKey: score.titleSortKey,
    severity: score.diagnosticSeverity,
    keySignature: score.keySignature,
    timeSignature: score.timeSignature,
    tempo: score.tempo,
    hasLyrics: score.hasLyrics,
    hasBass: score.hasBass,
    singer: score.singer,
    composer: score.composer,
    origin: score.origin,
    searchText: score.searchText,
    to: `/${score.slug}`,
  }
}

function localCardData(score: LocalScore, onDelete: () => void): ScoreCardData {
  const metadata = scoreMetadataFromSource(score.id, score.source)
  return {
    key: `local:${score.id}`,
    isLocal: true,
    title: metadata.title,
    titleSortKey: '',
    severity: metadata.diagnosticSeverity,
    keySignature: metadata.keySignature,
    timeSignature: metadata.timeSignature,
    tempo: metadata.tempo,
    hasLyrics: metadata.hasLyrics,
    hasBass: metadata.hasBass,
    singer: metadata.singer,
    composer: metadata.composer,
    origin: metadata.origin,
    searchText: metadata.searchText,
    to: `/${score.id}`,
    editTo: `/editor/${score.id}`,
    onDelete,
  }
}

export function ScoresPage() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    void initializeCatalog().then(
      () => { if (current) setStatus('ready') },
      () => { if (current) setStatus('error') },
    )
    return () => { current = false }
  }, [attempt])
  if (status === 'ready') return <LoadedScoresPage />
  return <main className="score-library-page">
    <div className="library-page-header"><TopNav /></div>
    {status === 'loading'
      ? <div className="page-status" role="status">正在加载曲库…</div>
      : <div className="page-status page-error" role="alert">
        <p>曲库目录加载失败，请检查网络后重试。</p>
        <button type="button" className="action-button" onClick={() => {
          setStatus('loading')
          setAttempt(value => value + 1)
        }}>重新加载</button>
      </div>}
  </main>
}

function LoadedScoresPage() {
  const [localScores, setLocalScores] = useState<LocalScore[]>(() => listLocalScores())
  const cards = useMemo(() => {
    const locals = localScores.map((score) => localCardData(score, () => {
      if (window.confirm('确定删除这首本地乐谱吗？')) {
        deleteLocalScore(score.id)
        setLocalScores(listLocalScores())
      }
    }))
    return [...locals, ...sortScoresByTitle(presetScores.map(presetCardData))]
  }, [localScores])
  useEffect(() => { setLocalScores(listLocalScores()) }, [])
  return <ScoreLibrary title="乐谱库" cards={cards} libraryHome />
}
