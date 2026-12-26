import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { prepareScoreSemantics, assertScoreSemantics, type ScoreSemantics, type ScoreSourceRange, type ScoreDocument } from '@m3n/notation'
import type { ScoreDisplaySettings } from '../lib/render-score'
import { useScorePlayback } from '../hooks/useScorePlayback'
import { useScoreLayout } from '../hooks/useScoreLayout'
import { scoreDisplayDocument } from '../lib/score-display-document'
import { scaleDegreeColorVariables } from '../lib/scale-degree-colors'
import { measureClickTarget } from '../lib/score-measure-click'
import { COMPACT_LAYOUT_KEY, CONTINUOUS_READER_DISPLAY_MAXIMUM, NOTATION_MODES, type NotationMode, readRendererSetting, writeNotationMode, writeRenderMode, writeRendererSetting } from '../lib/renderer-settings'
import { attachScoreSettingsKeyboard } from '../lib/score-settings-keyboard'
import { ScoreControlIcon } from './ScoreControlIcon'
import { ScoreControls } from './ScoreControls'
import { ScoreAccessibleText } from './ScoreAccessibleText'
import { PlaybackLoadingDialog } from './PlaybackLoadingDialog'
import { ResourceLoadingDialog } from './ResourceLoadingDialog'

type ScoreRendererProps = {
  sourceMap: ScoreSourceRange[]
  scoreDocument: ScoreDocument
  semantics?: ScoreSemantics
  scoreId?: string
  compact?: boolean
  playbackEnabled?: boolean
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
  scoreDocument,
  semantics: suppliedSemantics,
  scoreId,
  compact = false,
  playbackEnabled = true,
  playbackOnly = false,
  cornerPlayback = false,
  notationMode: suppliedNotationMode,
  containedControls = false,
  previewWidth,
  autoSearchWidth = true,
  editorMode = false,
  fitPagedToViewport = false,
  immersive = false,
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
  const [degreeColors, setDegreeColors] = useState(() => readRendererSetting('m3n:staff-degree-colors', 0, 0, 1) === 1)
  const [showLyrics, setShowLyrics] = useState(true)
  const displayDocument = useMemo(() => scoreDisplayDocument(scoreDocument, showLyrics), [scoreDocument, showLyrics])
  const displaySemantics = useMemo(() => displayDocument === scoreDocument ? semantics : prepareScoreSemantics(displayDocument), [displayDocument, scoreDocument, semantics])
  const [immersiveReveal, setImmersiveReveal] = useState(0)
  const paperRef = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState('')
  const { showResumeFollow, resumeFollow, playbackBpm, playbackTranspose, metronomeEnabled, dynamicsEnabled, chordAccompanimentEnabled, changeChordAccompanimentEnabled, changeDynamicsEnabled, playbackTone, toneLoading, toneProgress, toneDownloadStarted,
    toneError, isPlayRequest, isPlaying, isPlayerLoading, playbackProgress, progressSource, restoreAfterLayoutRef, seekToMeasure, cancelTone, changeTone, retryTone,
    togglePlayback, beginSeek, previewSeek, commitSeek, changePlaybackBpm, changePlaybackTranspose, changeMetronomeEnabled, resetBpm } = useScorePlayback({
    enabled: playbackEnabled, paperRef, scoreDocument, semantics, scoreId, compact, playbackOnly, isSourceUpdating, fitPagedToViewport, sourceMap, onActiveXmlId, setMessage,
  })
  const { accessibleText, zoomed, resetZoom, notationMode, setNotationMode, renderMode, setRenderMode, measureNumbers, setMeasureNumbers,
    compactLayout, setCompactLayout,
    fitWidth, renderWidth, isRendering, renderPhase, hasAudioControls, setSelectedXmlId, changeLayoutWidth, resetWidth } = useScoreLayout({
    paperRef, scoreDocument: displayDocument, semantics: displaySemantics, showLyrics, degreeColors, scoreId, compact, playbackOnly, notationMode: suppliedNotationMode, previewWidth, autoSearchWidth, editorMode, fitPagedToViewport, immersive,
    playbackTranspose, invalidMeasureIds, activeXmlId, onNoteClick, onLayoutWidthChange, onDisplaySettingsChange, restoreAfterLayoutRef, setMessage,
  })

  const changeCompactLayout = useCallback((enabled: boolean) => {
    setCompactLayout(enabled)
    writeRendererSetting(COMPACT_LAYOUT_KEY, enabled ? 1 : 0)
  }, [setCompactLayout])
  const changePaged = useCallback((paged: boolean) => {
    if (editorMode) return
    const mode = paged ? 'paged' : 'continuous'
    setRenderMode(mode)
    if (!compact) writeRenderMode(mode)
  }, [editorMode, compact, setRenderMode])
  const changeNotationMode = useCallback((mode: NotationMode) => {
    setNotationMode(mode)
    writeNotationMode(mode)
  }, [setNotationMode])
  const changeMeasureNumbers = useCallback((enabled: boolean) => {
    setMeasureNumbers(enabled)
    writeRendererSetting('m3n:measure-numbers', enabled ? 1 : 0)
  }, [setMeasureNumbers])
  const changeDegreeColors = useCallback((enabled: boolean) => {
    setDegreeColors(enabled)
    writeRendererSetting('m3n:staff-degree-colors', enabled ? 1 : 0)
  }, [])
  const settingsShortcuts = hasAudioControls && !compact && !playbackOnly && !cornerPlayback
    && suppliedNotationMode === undefined && (fitPagedToViewport || editorMode)
  useLayoutEffect(() => {
    const root = paperRef.current?.closest('main')
    if (!settingsShortcuts || !root) return
    return attachScoreSettingsKeyboard(root, {
      notation: () => changeNotationMode(NOTATION_MODES[(NOTATION_MODES.findIndex(mode => mode.value === notationMode) + 1) % NOTATION_MODES.length]!.value),
      compact: compactLayout === undefined ? undefined : () => changeCompactLayout(!compactLayout),
      pagination: editorMode ? undefined : () => changePaged(renderMode !== 'paged'),
      measureNumbers: () => changeMeasureNumbers(!measureNumbers),
    })
  }, [settingsShortcuts, notationMode, compactLayout, editorMode, renderMode, measureNumbers,
    changeNotationMode, changeCompactLayout, changePaged, changeMeasureNumbers])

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
        readingMenuTarget={readingMenuTarget}
        wakeLockControl={wakeLockControl}
        editorMode={editorMode}
        settingsShortcuts={settingsShortcuts}
        playbackOnly={playbackOnly}
        contained={containedControls}
        isPlaying={isPlaying}
        isLoading={isPlayerLoading || isPlayRequest || isSourceUpdating}
        progress={playbackProgress}
        progressSource={progressSource}
        bpm={playbackBpm}
        width={renderWidth}
        paged={renderMode === 'paged'}
        compactLayout={compactLayout}
        onCompactLayoutChange={changeCompactLayout}
        onPagedChange={changePaged}
        notationMode={notationMode}
        onNotationModeChange={changeNotationMode}
        measureNumbers={measureNumbers}
        onMeasureNumbersChange={changeMeasureNumbers}
        degreeColors={degreeColors}
        onDegreeColorsChange={changeDegreeColors}
        onWidthChange={changeLayoutWidth}
        onResetWidth={resetWidth}
        originalKey={scoreDocument.key}
        scoreDocument={scoreDocument}
        transpose={playbackTranspose}
        metronomeEnabled={metronomeEnabled}
        dynamicsEnabled={dynamicsEnabled}
        chordAccompanimentEnabled={chordAccompanimentEnabled}
        onChordAccompanimentChange={changeChordAccompanimentEnabled}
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
      <ScoreAccessibleText text={accessibleText} />
      {immersive && <button type="button" className="immersive-playback-accessible control-button" onClick={() => setImmersiveReveal(value => value + 1)}>显示播放控件</button>}
      <div
        ref={paperRef}
        className="score-paper"
        data-render-phase={renderPhase ?? undefined}
        data-reading-fit={fitWidth}
        data-reader-layout={fitPagedToViewport && !compact && !previewWidth || undefined}
        style={{
          ...(fitPagedToViewport ? { '--reader-continuous-display-maximum': `${CONTINUOUS_READER_DISPLAY_MAXIMUM}px` } : {}),
          ...(degreeColors ? scaleDegreeColorVariables() : {}),
        } as CSSProperties}
        data-render-mode={renderMode}
        data-compact-layout={compactLayout}
        data-measure-numbers={measureNumbers}
        data-degree-colors={degreeColors ? 'true' : undefined}
        data-show-lyrics={showLyrics}
        data-notation={notationMode === 'staff' ? 'staff' : 'numbered'}
        data-notation-mode={notationMode}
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
