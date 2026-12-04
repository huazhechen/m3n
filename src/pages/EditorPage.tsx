import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { NotationEditor } from '../components/NotationEditor'
import { EditorDocumentationLinks, LibraryHomeLink, TopNav } from '../components/TopNav'
import { ScoreNavigation } from '../components/ScoreNavigation'
import { isLocalScoreId, saveLocalScore } from '../lib/local-scores'
import { useScoreSource } from '../hooks/useScoreSource'
import { ScoreLoadStatus } from '../components/ScoreLoadStatus'

export function EditorPage({ collection = 'scores' }: { collection?: 'scores' | 'works' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const exampleSource: string | undefined = typeof location.state?.exampleSource === 'string' ? location.state.exampleSource : undefined
  const { scoreId } = useParams()
  const { source, status, error, retry, progress } = useScoreSource(scoreId ?? (exampleSource || collection === 'works' ? undefined : 'huan_le_song_01'), collection)
  const navProps = collection === 'works' ? { libraryTo: '/works', libraryLabel: '独立作品' } : {}
  if (status !== 'ready') return <main className="editor-page"><TopNav /><ScoreLoadStatus {...navProps} status={status} progress={progress} error={error} onRetry={retry} /></main>

  return (
    <main className="editor-page">
      <ScoreNavigation showMetronome={false} menuActions={() => <>
        <EditorDocumentationLinks />
        <LibraryHomeLink />
      </>}>{readingControls => <NotationEditor
        readingControls={readingControls}
        key={`${collection}:${scoreId ?? 'blank-editor'}`}
        initialSource={exampleSource ?? source ?? ''}
        draftScope={exampleSource ? `example-${location.key}` : collection === 'works' ? `works-${scoreId}` : undefined}
        scoreId={collection === 'works' ? `works:${scoreId}` : scoreId}
        onBrowse={async (source) => {
          const local = saveLocalScore(source, Date.now(), collection === 'scores' && isLocalScoreId(scoreId) ? scoreId : undefined)
          navigate(`/${local.id}`)
        }}
      />}</ScoreNavigation>
    </main>
  )
}
