import { useEffect, useMemo, useState } from 'react'
import { scoreMetadataFromSource } from '@m3n/notation'
import { ScoreLibrary, type ScoreCardData } from '../components/ScoreLibrary'
import { deleteLocalScore, listLocalScores, type LocalScore } from '../lib/local-scores'
import { presetScores, type PresetScore } from '../lib/samples'
import { sortScoresByTitle } from '@m3n/score-core/library'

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
    to: `/scores/${score.slug}`,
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
    to: `/scores/${score.id}`,
    onDelete,
  }
}

export function ScoresPage() {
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
  return <ScoreLibrary title="乐谱库" cards={cards} />
}
