import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { NotationEditor } from '../components/NotationEditor'
import { TopNav } from '../components/TopNav'
import { ScoreNavigation } from '../components/ScoreNavigation'
import { isLocalScoreId, saveLocalScore } from '../lib/local-scores'
import { useScoreSource } from '../hooks/useScoreSource'
import { ScoreLoadStatus } from '../components/ScoreLoadStatus'

import newScoreSource from '../examples/editor-starter.m3n?raw'

export function EditorPage({ collection = 'scores' }: { collection?: 'scores' | 'works' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const exampleSource: string | undefined = typeof location.state?.exampleSource === 'string' ? location.state.exampleSource : undefined
  const { scoreId } = useParams()
  const localScoreId = collection === 'scores' && isLocalScoreId(scoreId) ? scoreId : undefined
  const { source, status, error, retry, progress } = useScoreSource(localScoreId)
  if (scoreId && !localScoreId) return <Navigate to={collection === 'works' ? `/works/${scoreId}` : `/${scoreId}`} replace />
  if (status !== 'ready') return <main className="editor-page"><TopNav /><ScoreLoadStatus status={status} progress={progress} error={error} onRetry={retry} /></main>

  return (
    <main className="editor-page">
      <ScoreNavigation showMetronome={false}>{readingControls => <NotationEditor
        readingControls={readingControls}
        key={`${collection}:${scoreId ?? 'blank-editor'}`}
        initialSource={exampleSource ?? source ?? newScoreSource}
        draftScope={exampleSource ? `example-${location.key}` : undefined}
        scoreId={localScoreId}
        onBrowse={async (source) => {
          const local = saveLocalScore(source, Date.now(), localScoreId)
          navigate(`/${local.id}`)
        }}
      />}</ScoreNavigation>
    </main>
  )
}
