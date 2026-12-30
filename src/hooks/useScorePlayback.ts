import { createPlaybackCursor } from '../lib/score-cursor'
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { openingPlaybackQpm, type ScoreSemantics, type ScoreDocument, type ScoreSourceRange } from '@m3n/notation'
import type { SpessaPlayer } from '@m3n/score-renderer'
import { scorePlaybackCoordinator, type PlaybackLease } from '@m3n/score-renderer/view'
import { cancelToneLoad, loadSampledTone, subscribeToneLoadProgress, type ToneLoadProgress, type PlaybackTone } from '@m3n/score-renderer/tones'
import { createPlaybackProgress } from '../lib/playback-progress'
import { usePlaybackTone } from './usePlaybackTone'
import { ScorePlaybackSession, type PlaybackConfiguration } from '../lib/score-playback-session'
import { scoreElementIndex } from '../lib/score-elements'
import { usePlaybackFollow } from './usePlaybackFollow'
import { addMeasureHighlight, drawStartupBeat } from '../lib/score-measure-highlight'
import { measureSeekProgress } from '../lib/score-measure-click'
import { useReadingMemory } from './useReadingMemory'
import { writeMemory } from '../lib/reading-memory'
import { METRONOME_ENABLED_KEY, DYNAMICS_ENABLED_KEY, CHORD_ACCOMPANIMENT_ENABLED_KEY, clampPlaybackBpm, PLAYBACK_TRANSPOSE_MIN, PLAYBACK_TRANSPOSE_MAX, readRendererSetting, writeRendererSetting } from '../lib/renderer-settings'

type ScorePlaybackOptions = {
  enabled?: boolean
  paperRef: RefObject<HTMLDivElement | null>
  scoreDocument: ScoreDocument
  semantics?: ScoreSemantics
  scoreId?: string
  compact: boolean
  playbackOnly: boolean
  isSourceUpdating: boolean
  fitPagedToViewport: boolean
  sourceMap: ScoreSourceRange[]
  onActiveXmlId?: (xmlId: string | null) => void
  setMessage: (message: string) => void
}

/** Own the audio task, tone loading, transport and playback highlights. */
export function useScorePlayback({ enabled = true, paperRef, scoreDocument, semantics, scoreId, compact, playbackOnly, isSourceUpdating, fitPagedToViewport, sourceMap, onActiveXmlId, setMessage }: ScorePlaybackOptions) {
  const sessionRef = useRef<ScorePlaybackSession | null>(null)
  const stopPlaybackRef = useRef<() => void>(() => undefined)
  const playbackLeaseRef = useRef<PlaybackLease>({ stop: () => pausePlayback() })
  const isSeekingRef = useRef(false)
  const pendingSeekProgressRef = useRef(0)
  const playbackProgressRef = useRef(0)
  const measureSeekTimeRef = useRef<number | null>(null)
  const restorePlaybackHighlightRef = useRef<() => void>(() => undefined)
  const sourceIds = useMemo(() => new Set(sourceMap.map(range => range.xmlId)), [sourceMap])
  const highlightedElementsRef = useRef(new Set<Element>())
  const highlightSnapshotRef = useRef<{
    root: Element | null; events: string; activeCallback: typeof onActiveXmlId
  } | null>(null)
  const startupPositionRef = useRef(0)
  const startupBeatRef = useRef<1 | 2 | 3 | null>(null)
  const highlightedMeasuresRef = useRef(new Set<SVGGElement>())
  const [savedPlaybackTone, changePlaybackTone] = usePlaybackTone()
  const playbackTone = playbackOnly ? 'synth' : savedPlaybackTone
  const toneRef = useRef(playbackTone)
  toneRef.current = playbackTone
  const toneChangeVersionRef = useRef(0)
  const [toneLoad, setToneLoad] = useState<{
    loading: boolean; progress: ToneLoadProgress | null; downloadStarted: boolean; error: string
  }>({ loading: false, progress: null, downloadStarted: false, error: '' })
  const { loading: toneLoading, progress: toneProgress, downloadStarted: toneDownloadStarted, error: toneError } = toneLoad
  const resetToneLoad = (loading = false) => setToneLoad({ loading, progress: null, downloadStarted: false, error: '' })
  const finishToneLoad = (error = '') => setToneLoad(current => ({ ...current, loading: false, error }))
  const readyToneRef = useRef<typeof playbackTone>('synth')
  useEffect(() => subscribeToneLoadProgress(progress => {
    if (progress.tone === toneRef.current) {
      setToneLoad(current => ({ ...current, progress, downloadStarted: current.downloadStarted || progress.stage === 'download' }))
    }
  }), [])
  const [toneRetry, setToneRetry] = useState(0)
  const [isPlayRequest, setIsPlayRequest] = useState(false)
  const progressSource = useMemo(createPlaybackProgress, [])
  const readerId = fitPagedToViewport ? scoreId : undefined
  const { memory, restore, resumeId } = useReadingMemory(readerId, paperRef)
  const [bpmOverride, setBpmOverride] = useState(memory.bpm)
  const defaultBpm = useMemo(() => clampPlaybackBpm(openingPlaybackQpm(scoreDocument, semantics) * scoreDocument.meterUnit / 4),
    [scoreDocument, semantics])
  const playbackBpm = bpmOverride ?? defaultBpm
  const [playbackTranspose, setPlaybackTranspose] = useState(memory.transpose)
  const [metronomeEnabled, setMetronomeEnabled] = useState(() => (
    !compact && readRendererSetting(METRONOME_ENABLED_KEY, 0, 0, 1) === 1
  ))
  const [dynamicsEnabled, setDynamicsEnabled] = useState(() => readRendererSetting(DYNAMICS_ENABLED_KEY, 1, 0, 1) === 1)
  const [chordAccompanimentEnabled, setChordAccompanimentEnabled] = useState(() => readRendererSetting(CHORD_ACCOMPANIMENT_ENABLED_KEY, 0, 0, 1) === 1)
  const configurationRef = useRef<PlaybackConfiguration>({ tone: playbackTone, bpm: playbackBpm, transpose: playbackTranspose, metronome: metronomeEnabled, dynamics: dynamicsEnabled, chordAccompaniment: chordAccompanimentEnabled })
  configurationRef.current = { tone: playbackTone, bpm: playbackBpm, transpose: playbackTranspose, metronome: metronomeEnabled, dynamics: dynamicsEnabled, chordAccompaniment: chordAccompanimentEnabled }
  const pendingResumeProgressRef = useRef<number | null>(null)
  const callbacksRef = useRef({ onEnded: () => {}, onTime: (_seconds: number, _duration: number) => {}, onStartupBeat: (_beat: 1 | 2 | 3 | null, _seconds: number) => {} })
  const [isPlaying, setIsPlaying] = useState(false)
  const [isPlayerLoading, setIsPlayerLoading] = useState(false)
  const { showResumeFollow, advancePlayback, resumeFollow } = usePlaybackFollow(paperRef, fitPagedToViewport && isPlaying, scoreId)
  useEffect(() => {
    setPlaybackTranspose(memory.transpose)
    sessionRef.current?.player?.setTranspose(memory.transpose)
    setBpmOverride(memory.bpm)
  }, [memory, scoreId, compact, playbackOnly])
  useEffect(() => {
    if (!readerId) return
    memory.transpose = playbackTranspose
    memory.bpm = bpmOverride
    writeMemory(readerId, memory)
  }, [readerId, memory, playbackTranspose, bpmOverride])
  useEffect(() => { if (isSourceUpdating) stopPlaybackRef.current() }, [isSourceUpdating])

  useEffect(() => {
    const playbackLease = playbackLeaseRef.current
    const session = new ScorePlaybackSession(scoreDocument, semantics, () => configurationRef.current, {
      onInitializing: setIsPlayerLoading,
      onEnded: () => callbacksRef.current.onEnded(),
      onTime: (seconds, duration) => callbacksRef.current.onTime(seconds, duration),
      onStartupBeat: (beat, seconds) => callbacksRef.current.onStartupBeat(beat, seconds),
    })
    sessionRef.current = session
    playbackProgressRef.current = pendingResumeProgressRef.current ?? 0
    measureSeekTimeRef.current = null
    progressSource.set(playbackProgressRef.current)
    setIsPlayRequest(false)
    finishToneLoad()
    setIsPlaying(false)
    setIsPlayerLoading(false)
    return () => {
      toneChangeVersionRef.current++
      isSeekingRef.current = false
      pendingSeekProgressRef.current = 0
      startupBeatRef.current = null
      scorePlaybackCoordinator.release(playbackLease)
      session.destroy()
      if (sessionRef.current === session) sessionRef.current = null
      highlightedElementsRef.current = new Set()
      highlightedMeasuresRef.current = new Set()
    }
  }, [scoreDocument, semantics, chordAccompanimentEnabled])

  const cursor = useMemo(createPlaybackCursor, [])
  const clearPlaybackHighlight = () => {
    cursor.clear()
    highlightSnapshotRef.current = null
    highlightedElementsRef.current.forEach((element) => {
      element.classList.remove('is-playing')
    })
    highlightedElementsRef.current = new Set()
    paperRef.current?.querySelectorAll('.startup-beat-highlight').forEach(element => element.remove())
    startupBeatRef.current = null
    highlightedMeasuresRef.current.forEach((measure) => {
      measure.classList.remove('is-playing-measure')
    })
    highlightedMeasuresRef.current = new Set()
    onActiveXmlId?.(null)
  }

  const highlightMeasure = (measure: SVGGElement) => {
    addMeasureHighlight(measure, 'measure-playback-highlight')
    measure.classList.add('is-playing-measure')
  }

  stopPlaybackRef.current = () => {
    sessionRef.current?.player?.pause()
    setIsPlaying(false)
    clearPlaybackHighlight()
    restorePlaybackHighlightRef.current()
    scorePlaybackCoordinator.release(playbackLeaseRef.current)
  }

  const pausePlayback = useCallback(() => {
    toneChangeVersionRef.current++
    sessionRef.current?.cancelPlay()
    setIsPlayRequest(false)
    setToneLoad(current => ({ ...current, loading: false }))
    stopPlaybackRef.current()
  }, [])
  useEffect(() => { if (!enabled) pausePlayback() }, [enabled, pausePlayback])

  const showStartupBeat = (beat: 1 | 2 | 3 | null, seconds: number) => {
    startupPositionRef.current = seconds
    clearPlaybackHighlight()
    restorePlaybackHighlightRef.current()
    startupBeatRef.current = beat
    if (beat === null) return
    cursor.clear()
    drawStartupBeat(paperRef.current, sessionRef.current?.score ?? null, beat, seconds * 1000)
  }

  const updatePlaybackHighlight = (seconds: number, duration: number, syncProgress = true) => {
    const progress = duration > 0 ? Math.max(0, Math.min(1, seconds / duration)) : 0
    if (syncProgress) {
      playbackProgressRef.current = progress
      progressSource.set(progress)
    }
    if (progress <= 0 || progress >= 1) {
      clearPlaybackHighlight()
      return
    }
    // The transport sits 1ms before a clicked boundary to preserve its note-on.
    // Display the selected first event while the clock remains at that boundary.
    const selectedTime = measureSeekTimeRef.current
    const milliseconds = selectedTime !== null && Math.abs(seconds * 1000 - selectedTime) <= 1.01
      ? selectedTime : seconds * 1000
    const timedElements = sessionRef.current?.score?.elementsAtTime(milliseconds) ?? []
    const paper = paperRef.current
    const index = paper ? scoreElementIndex(paper) : null
    const score = sessionRef.current?.score
    if (paper && score && startupBeatRef.current === null) cursor.show(paper, score, milliseconds)
    else cursor.clear()
    const events = JSON.stringify(timedElements)
    const previous = highlightSnapshotRef.current
    const root = paper?.firstElementChild ?? null
    if (previous?.root === root && previous.events === events && previous.activeCallback === onActiveXmlId) return
    highlightSnapshotRef.current = { root, events, activeCallback: onActiveXmlId }
    const elements = new Set(timedElements.flatMap(({ xmlId, rendition, tupletSlot }) => index?.elements(xmlId, rendition, tupletSlot) ?? []))
    const orderIndex = timedElements.find(element => element.orderIndex !== undefined)?.orderIndex
    if (orderIndex !== undefined) for (const element of index?.orders.get(orderIndex) ?? []) elements.add(element)
    for (const element of highlightedElementsRef.current) if (!elements.has(element)) element.classList.remove('is-playing')
    const measures = new Set<SVGGElement>()
    for (const element of elements) {
      if (!highlightedElementsRef.current.has(element)) element.classList.add('is-playing')
      const measure = index?.measures.get(element)
      if (measure) measures.add(measure)
    }
    highlightedElementsRef.current = elements
    for (const measure of highlightedMeasuresRef.current) if (!measures.has(measure)) measure.classList.remove('is-playing-measure')
    for (const measure of measures) if (!highlightedMeasuresRef.current.has(measure)) highlightMeasure(measure)
    advancePlayback(measures.values().next().value, fitPagedToViewport && !!sessionRef.current?.player && !sessionRef.current?.player.paused)
    highlightedMeasuresRef.current = measures
    onActiveXmlId?.(timedElements.find(element => sourceIds.has(element.xmlId))?.xmlId ?? null)
  }

  restorePlaybackHighlightRef.current = () => {
    const player = sessionRef.current?.player
    if (player) updatePlaybackHighlight(playbackProgressRef.current * player.duration, player.duration, false)
  }

  const onPlayerTime = (seconds: number, duration: number) => {
    if (!isSeekingRef.current && startupBeatRef.current === null) {
      // The player clamps a seek to the end just before its final MIDI event.
      const atEnd = playbackProgressRef.current === 1 && duration - seconds <= 0.00101
      updatePlaybackHighlight(atEnd ? duration : seconds, duration)
    }
  }

  const activateAudio = () => sessionRef.current?.activateAudio()
  const getPlayer = (tone = toneRef.current) => sessionRef.current?.getPlayer(tone)
    ?? Promise.reject(new Error('播放任务尚未准备好。'))
  callbacksRef.current = { onEnded: () => stopPlaybackRef.current(), onTime: onPlayerTime, onStartupBeat: showStartupBeat }

  useEffect(() => {
    const version = ++toneChangeVersionRef.current
    resetToneLoad()
    const session = sessionRef.current
    const player = session?.player
    // A paused player applies the selection on the next explicit play request.
    if (!player || player.paused) return
    const isCurrent = () => version === toneChangeVersionRef.current && sessionRef.current === session
    resetToneLoad(true)
    void (async () => {
      try {
        if (playbackTone !== 'synth') await loadSampledTone(playbackTone)
        if (!isCurrent()) return
        await player.setTone(playbackTone)
        if (isCurrent()) { readyToneRef.current = playbackTone; finishToneLoad() }
      } catch (error) {
        if (isCurrent()) finishToneLoad(error instanceof Error ? error.message : '无法加载音色，请重试。')
      }
    })()
    return () => { toneChangeVersionRef.current++ }
  }, [playbackTone, toneRetry, scoreDocument, semantics])

  const togglePlayback = async () => {
    if (!enabled) return
    if (isPlaying || (sessionRef.current?.player && !sessionRef.current?.player.paused)) {
      pausePlayback()
      return
    }
    scorePlaybackCoordinator.claim(playbackLeaseRef.current)
    const session = sessionRef.current
    if (!session) return
    const isCurrent = session.beginPlay()
    setIsPlayRequest(true)
    resetToneLoad(true)
    try {
      activateAudio()
      // Cache hits report only readiness; only an actual download opens the dialog.
      let tone = toneRef.current
      if (tone !== 'synth') await loadSampledTone(tone)
      if (!isCurrent()) return
      const player = await getPlayer()
      if (pendingResumeProgressRef.current !== null) {
        player.seek(pendingResumeProgressRef.current)
        pendingResumeProgressRef.current = null
      }
      while (isCurrent()) {
        tone = toneRef.current
        await player.setTone(tone)
        if (tone === toneRef.current) break
      }
      if (!isCurrent()) return
      readyToneRef.current = tone
      finishToneLoad()
      setIsPlaying(true)
      if (resumeId.current) {
        positionPlayer(player, resumeId.current)
        resumeId.current = undefined
      }
      await player.play()
      if (isCurrent()) setIsPlaying(!player.paused)
    } catch (error) {
      if (!isCurrent()) return
      scorePlaybackCoordinator.release(playbackLeaseRef.current)
      setIsPlaying(false)
      finishToneLoad(error instanceof Error ? error.message : '无法加载音色，请重试。')
    } finally {
      if (isCurrent()) {
        setToneLoad(current => ({ ...current, loading: false }))
        setIsPlayRequest(false)
      }
    }
  }

  const previewSeek = (progress: number) => {
    pendingSeekProgressRef.current = progress
    playbackProgressRef.current = progress
    progressSource.set(progress)
    const player = sessionRef.current?.player
    if (player) {
      const playbackSeconds = progress * player.duration
      updatePlaybackHighlight(playbackSeconds, player.duration, false)
    }
  }

  // Only the latest positioning request may publish into this document.
  const seekWithPlayer = async (seek: (player: SpessaPlayer) => void) => {
    const session = sessionRef.current
    if (!session) return
    const isCurrent = session.beginSeek()
    try {
      activateAudio()
      const player = sessionRef.current?.player ?? await getPlayer('synth')
      if (isCurrent()) seek(player)
    } catch (error) {
      if (isCurrent()) setMessage(error instanceof Error ? error.message : '当前浏览器无法初始化音频。')
    }
  }

  const beginSeek = () => {
    resumeId.current = undefined
    if (isSeekingRef.current) return
    isSeekingRef.current = true
    measureSeekTimeRef.current = null
    pendingSeekProgressRef.current = playbackProgressRef.current
    void seekWithPlayer(player => {
      const progress = pendingSeekProgressRef.current
      const playbackSeconds = progress * player.duration
      updatePlaybackHighlight(playbackSeconds, player.duration, false)
      if (!isSeekingRef.current) player.seek(progress)
    })
  }

  const commitSeek = useCallback(() => {
    if (!isSeekingRef.current) return
    const progress = pendingSeekProgressRef.current
    sessionRef.current?.player?.seek(progress)
    isSeekingRef.current = false
  }, [])

  const changePlaybackBpm = (value: number) => {
    if (!Number.isFinite(value)) return
    const bpm = clampPlaybackBpm(value)
    configurationRef.current.bpm = bpm
    setBpmOverride(bpm)
    sessionRef.current?.player?.setTempo(bpm)
  }

  const changePlaybackTranspose = (value: number) => {
    const transpose = Math.max(PLAYBACK_TRANSPOSE_MIN, Math.min(PLAYBACK_TRANSPOSE_MAX, Math.trunc(value)))
    configurationRef.current.transpose = transpose
    setPlaybackTranspose(transpose)
    sessionRef.current?.player?.setTranspose(transpose)
  }

  const changeDynamicsEnabled = (enabled: boolean) => {
    configurationRef.current.dynamics = enabled
    setDynamicsEnabled(enabled)
    writeRendererSetting(DYNAMICS_ENABLED_KEY, enabled ? 1 : 0)
    sessionRef.current?.player?.setDynamicsEnabled(enabled)
  }

  const changeMetronomeEnabled = (enabled: boolean) => {
    configurationRef.current.metronome = enabled
    setMetronomeEnabled(enabled)
    if (!compact) writeRendererSetting(METRONOME_ENABLED_KEY, enabled ? 1 : 0)
    sessionRef.current?.player?.setMetronomeEnabled(enabled)
  }

  const changeChordAccompanimentEnabled = (enabled: boolean) => {
    if (isPlaying || isPlayerLoading || isPlayRequest) return
    pendingResumeProgressRef.current = playbackProgressRef.current
    configurationRef.current.chordAccompaniment = enabled
    setChordAccompanimentEnabled(enabled)
    writeRendererSetting(CHORD_ACCOMPANIMENT_ENABLED_KEY, enabled ? 1 : 0)
  }

  useEffect(() => {
    window.addEventListener('pointerup', commitSeek)
    window.addEventListener('pointercancel', commitSeek)
    return () => {
      window.removeEventListener('pointerup', commitSeek)
      window.removeEventListener('pointercancel', commitSeek)
    }
  }, [commitSeek])

  const restoreAfterLayoutRef = useRef<() => void>(() => undefined)
  restoreAfterLayoutRef.current = () => {
    restore()
    const startupBeat = startupBeatRef.current
    restorePlaybackHighlightRef.current()
    startupBeatRef.current = startupBeat
    if (startupBeat !== null) drawStartupBeat(paperRef.current, sessionRef.current?.score ?? null, startupBeat, startupPositionRef.current * 1000)
  }
  // Position with the built-in synth without downloading a sampled tone or playing.
  const positionPlayer = (player: SpessaPlayer, playbackId: string) => {
    const milliseconds = sessionRef.current?.score?.timeForElement(playbackId) ?? -1
    if (milliseconds < 0 || player.duration <= 0) return
    measureSeekTimeRef.current = milliseconds
    player.seek(measureSeekProgress(milliseconds, player.duration))
    restorePlaybackHighlightRef.current()
  }
  const seekToMeasure = (playbackId: string) => {
    resumeId.current = undefined
    void seekWithPlayer(player => positionPlayer(player, playbackId))
  }
  const cancelTone = () => {
    toneChangeVersionRef.current++
    sessionRef.current?.cancelPlay()
    setIsPlayRequest(false)
    setToneLoad(current => ({ ...current, loading: false }))
    scorePlaybackCoordinator.release(playbackLeaseRef.current)
    changePlaybackTone(readyToneRef.current)
    if (playbackTone !== 'synth') cancelToneLoad(playbackTone)
  }
  const changeTone = (tone: PlaybackTone) => { setToneLoad(current => ({ ...current, error: '' })); changePlaybackTone(tone) }
  const retryTone = () => {
    if (sessionRef.current?.player && !sessionRef.current?.player.paused) setToneRetry(value => value + 1)
    else void togglePlayback()
  }
  const resetBpm = () => {
    setBpmOverride(null)
    configurationRef.current.bpm = defaultBpm
    sessionRef.current?.player?.setTempo(defaultBpm)
  }
  return { showResumeFollow, resumeFollow, pausePlayback, playbackBpm, playbackTranspose, metronomeEnabled, dynamicsEnabled, chordAccompanimentEnabled, changeChordAccompanimentEnabled, changeDynamicsEnabled, playbackTone, toneLoading, toneProgress, toneDownloadStarted,
    toneError, isPlayRequest, isPlaying, isPlayerLoading, progressSource, get playbackProgress() { return playbackProgressRef.current }, restoreAfterLayoutRef, seekToMeasure, cancelTone, changeTone, retryTone,
    togglePlayback, beginSeek, previewSeek, commitSeek, changePlaybackBpm, changePlaybackTranspose, changeMetronomeEnabled, resetBpm }
}
