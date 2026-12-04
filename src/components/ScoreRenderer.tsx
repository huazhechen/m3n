import { useMemo, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { prepareScoreSemantics, assertScoreSemantics, type ScoreSemantics, type ScoreSourceRange, type ScoreDocument } from '@m3n/notation'
import type { ScoreDisplaySettings } from '../lib/render-score'
import { useScorePlayback } from '../hooks/useScorePlayback'
import { useScoreLayout } from '../hooks/useScoreLayout'
import { scoreDisplayDocument } from '../lib/score-display-document'
import { measureClickTarget } from '../lib/score-measure-click'
import { CONTINUOUS_READER_WIDTH, type NotationMode, writeNotationMode, writeRenderMode, writeRendererSetting } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'
import { ScoreControls } from './ScoreControls'
import { ScoreAccessibleText } from './ScoreAccessibleText'
import { PlaybackLoadingDialog } from './PlaybackLoadingDialog'
import { ResourceLoadingDialog } from './ResourceLoadingDialog'

type ScoreRendererProps = {
  sourceMap: ScoreSourceRange[]
  scoreDocument: ScoreDocument
  semantics?: ScoreSemantics
  fontScope?: import('@m3n/numbered-notation').ScoreFontScope
  systemCjk?: boolean
  scoreId?: string
  compact?: boolean
  playbackOnly?: boolean
  cornerPlayback?: boolean
  notationMode?: NotationMode
  containedControls?: boolean
  previewWidth?: number
  /** Disable for editable sources so content changes preserve the chosen width. */
  autoSearchWidth?: boolean
  editorMode?: boolean
  fitPagedToViewport?: boolean
  immersive?: boolean
  readingControlsTarget?: HTMLElement | null
  readingMenuTarget?: HTMLElement | null
  wakeLockControl?: ReactNode
  isSourceUpdating?: boolean
  activeXmlId?: string | null
  invalidMeasureIds?: string[]
  onActiveXmlId?: (xmlId: string | null) => void
  onDisplaySettingsChange?: (settings: ScoreDisplaySettings) => void
  onLayoutWidthChange?: (width: number) => void
  onNoteClick?: (xmlId: string) => void
  onPaperBlur?: () => void
}

const EMPTY_INVALID_MEASURE_IDS: string[] = []

export function ScoreRenderer({
  sourceMap,
  fontScope = 'library',
  systemCjk = true,
  scoreDocument,
  semantics: suppliedSemantics,
  scoreId,
  compact = false,
  playbackOnly = false,
  cornerPlayback = false,
  notationMode: suppliedNotationMode,
  containedControls = false,
  previewWidth,
  autoSearchWidth = true,
  editorMode = false,
  fitPagedToViewport = false,
  immersive = false,
  readingControlsTarget,
  readingMenuTarget,
  wakeLockControl,
  isSourceUpdating = false,
  activeXmlId,
  invalidMeasureIds = EMPTY_INVALID_MEASURE_IDS,
  onActiveXmlId,
  onLayoutWidthChange,
  onDisplaySettingsChange,
  onNoteClick,
  onPaperBlur,
}: ScoreRendererProps) {
  const semantics = useMemo(() => {
    assertScoreSemantics(scoreDocument, suppliedSemantics)
    return suppliedSemantics ?? prepareScoreSemantics(scoreDocument)
  }, [scoreDocument, suppliedSemantics])
  const [showLyrics, setShowLyrics] = useState(true)
  const displayDocument = useMemo(() => scoreDisplayDocument(scoreDocument, showLyrics), [scoreDocument, showLyrics])
  const displaySemantics = useMemo(() => displayDocument === scoreDocument ? semantics : prepareScoreSemantics(displayDocument), [displayDocument, scoreDocument, semantics])
  const [immersiveReveal, setImmersiveReveal] = useState(0)
  const paperRef = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState('')
  const { showResumeFollow, resumeFollow, playbackBpm, playbackTranspose, metronomeEnabled, dynamicsEnabled, changeDynamicsEnabled, playbackTone, toneLoading, toneProgress, toneDownloadStarted,
    toneError, isPlayRequest, isPlaying, isPlayerLoading, playbackProgress, restoreAfterLayoutRef, seekToMeasure, cancelTone, changeTone, retryTone,
    togglePlayback, beginSeek, previewSeek, commitSeek, changePlaybackBpm, changePlaybackTranspose, changeMetronomeEnabled, resetBpm } = useScorePlayback({
    paperRef, scoreDocument, semantics, scoreId, compact, playbackOnly, isSourceUpdating, fitPagedToViewport, sourceMap, onActiveXmlId, setMessage,
  })
  const { zoomed, resetZoom, notationMode, setNotationMode, renderMode, setRenderMode, measureNumbers, setMeasureNumbers,
    fitWidth, renderWidth, isRendering, renderPhase, hasAudioControls, setSelectedXmlId, changeLayoutWidth, resetWidth } = useScoreLayout({
    paperRef, scoreDocument: displayDocument, semantics: displaySemantics, showLyrics, scoreId, fontScope, systemCjk, compact, playbackOnly, notationMode: suppliedNotationMode, previewWidth, autoSearchWidth, editorMode, fitPagedToViewport, immersive,
    playbackTranspose, invalidMeasureIds, activeXmlId, onNoteClick, onLayoutWidthChange, onDisplaySettingsChange, restoreAfterLayoutRef, setMessage,
  })

  const cornerLoading = isPlayerLoading || isPlayRequest || isSourceUpdating
  return (
    <section className={`score-card score-renderer${compact ? ' compact' : ''}${cornerPlayback ? ' has-corner-playback' : ''}`}>
      <ResourceLoadingDialog
        active={isRendering && renderPhase !== null}
        loading={renderPhase !== 'layout'}
        title={notationMode === 'staff' ? '准备五线谱' : '准备简谱'}
        description={renderPhase === 'layout' ? '正在排版乐谱…' : renderPhase === 'loading-fonts' ? '正在准备乐谱字体…' : '正在加载乐谱渲染资源…'}
        progressLabel="乐谱准备进度"
      />
      {isPlayRequest && toneLoading && toneDownloadStarted && <PlaybackLoadingDialog
        tone={playbackTone}
        progress={toneProgress}
        onCancelTone={cancelTone}
      />}
      {hasAudioControls && cornerPlayback && <div className="score-example-corner-controls">
        <button type="button" className="reader-immersion-toggle score-example-playback" aria-label={isPlaying ? '暂停' : '播放'} title={isPlaying ? '暂停' : '播放'} aria-busy={cornerLoading || undefined} aria-disabled={cornerLoading || undefined} onClick={() => { if (!cornerLoading) togglePlayback() }}>
          <ScoreControlIcon name={isPlaying ? 'pause' : 'play'} />
        </button>
      </div>}
      {hasAudioControls && !cornerPlayback && <ScoreControls
        immersive={immersive}
        immersiveReveal={immersiveReveal}
        followDetached={showResumeFollow}
        onResumeFollow={resumeFollow}
        hasLyrics={scoreDocument.lyrics.length > 0}
        showLyrics={showLyrics}
        onShowLyricsChange={setShowLyrics}
        readingControlsTarget={readingControlsTarget}
        readingMenuTarget={readingMenuTarget}
        wakeLockControl={wakeLockControl}
        editorMode={editorMode}
        playbackOnly={playbackOnly}
        contained={containedControls}
        isPlaying={isPlaying}
        isLoading={isPlayerLoading || isPlayRequest || isSourceUpdating}
        progress={playbackProgress}
        bpm={playbackBpm}
        width={renderWidth}
        paged={renderMode === 'paged'}
        onPagedChange={paged => {
          if (editorMode) return
          const mode = paged ? 'paged' : 'continuous'
          setRenderMode(mode)
          if (!compact) writeRenderMode(mode)
        }}
        notationMode={notationMode}
        onNotationModeChange={mode => { setNotationMode(mode); writeNotationMode(mode) }}
        measureNumbers={measureNumbers}
        onMeasureNumbersChange={enabled => { setMeasureNumbers(enabled); writeRendererSetting('m3n:measure-numbers', enabled ? 1 : 0) }}
        onWidthChange={changeLayoutWidth}
        onResetWidth={resetWidth}
        originalKey={scoreDocument.key}
        transpose={playbackTranspose}
        metronomeEnabled={metronomeEnabled}
        dynamicsEnabled={dynamicsEnabled}
        onDynamicsChange={changeDynamicsEnabled}
        tone={playbackTone}
        toneLoading={toneLoading}
        toneError={toneError}
        onToneChange={changeTone}
        onToneRetry={retryTone}
        onTogglePlayback={() => void togglePlayback()}
        onSeekStart={beginSeek}
        onSeek={previewSeek}
        onSeekCommit={commitSeek}
        onBpmChange={changePlaybackBpm}
        onTransposeChange={changePlaybackTranspose}
        onMetronomeChange={changeMetronomeEnabled}
        onResetBpm={resetBpm}
      />}
      <ScoreAccessibleText semantics={displaySemantics} score={displayDocument} notationMode={notationMode} transpose={playbackTranspose} tempoScale={1} />
      {immersive && <button type="button" className="immersive-playback-accessible control-button" onClick={() => setImmersiveReveal(value => value + 1)}>显示播放控件</button>}
      <div
        ref={paperRef}
        className="score-paper"
        data-render-phase={renderPhase ?? undefined}
        data-reading-fit={fitWidth}
        data-reader-layout={fitPagedToViewport && !compact && !previewWidth || undefined}
        style={fitPagedToViewport ? { '--reader-continuous-width': `${CONTINUOUS_READER_WIDTH}px` } as CSSProperties : undefined}
        data-render-mode={renderMode}
        data-measure-numbers={measureNumbers}
        data-show-lyrics={showLyrics}
        data-notation={notationMode === 'staff' ? 'staff' : 'numbered'}
        aria-busy={isRendering || isSourceUpdating || undefined}
        aria-hidden="true"
        onClick={(event) => {
          if (immersive) {
            setImmersiveReveal(value => value + 1)
          }
          const target = measureClickTarget(event.currentTarget, event.target as Element)
          if (!target) return
          const { xmlId, playbackId } = target
          setSelectedXmlId(xmlId)
          seekToMeasure(playbackId)
          window.requestAnimationFrame(() => onNoteClick?.(xmlId))
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onPaperBlur?.()
        }}
      />
      {zoomed && <div className="score-zoom-actions">
        <button type="button" className="control-button score-zoom-reset" title="恢复原始大小" aria-label="恢复原始大小" onClick={resetZoom}>
          复原
        </button>
      </div>}
      {message && <p className="render-message">{message}</p>}
    </section>
  )
}
