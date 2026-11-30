import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { compileScorePerformance, type ScoreSemantics, type ScoreDocument, type ScoreSourceRange } from '@m3n/notation'
import type { PlaybackScore, SpessaPlayer } from '@m3n/score-renderer'
import { scorePlaybackCoordinator, type PlaybackLease } from '@m3n/score-renderer/view'
import { cancelToneLoad, loadSampledTone, subscribeToneLoadProgress, type ToneLoadProgress, type PlaybackTone } from '@m3n/score-renderer/tones'
import { usePlaybackTone } from './usePlaybackTone'
import { queryPlaybackElements } from '../lib/score-playback-elements'
import { followPlayingMeasure } from '../lib/score-playback-follow'
import { addMeasureHighlight, drawStartupBeat } from '../lib/score-measure-highlight'
import { measureSeekProgress } from '../lib/score-measure-click'
import { DEFAULT_PLAYBACK_TRANSPOSE, METRONOME_ENABLED_KEY, clampPlaybackBpm, PLAYBACK_TRANSPOSE_MIN, PLAYBACK_TRANSPOSE_MAX, readRendererSetting, writeRendererSetting } from '../lib/renderer-settings'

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
  const documentGenerationRef = useRef(0)
  const scoreRef = useRef<PlaybackScore | null>(null)
  const playerRef = useRef<SpessaPlayer | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const playerInitializationRef = useRef<Promise<SpessaPlayer> | null>(null)
  const stopPlaybackRef = useRef<() => void>(() => undefined)
  const playbackLeaseRef = useRef<PlaybackLease>({ stop: () => stopPlaybackRef.current() })
  const midiRef = useRef<ArrayBuffer | null>(null)
  const seekRequestRef = useRef(0)
  const isSeekingRef = useRef(false)
  const pendingSeekProgressRef = useRef(0)
  const playbackProgressRef = useRef(0)
  const measureSeekTimeRef = useRef<number | null>(null)
  const restorePlaybackHighlightRef = useRef<() => void>(() => undefined)
  const highlightedElementsRef = useRef<Element[]>([])
  const startupPositionRef = useRef(0)
  const startupBeatRef = useRef<1 | 2 | 3 | null>(null)
  const highlightedMeasuresRef = useRef<SVGGElement[]>([])
  const [savedPlaybackTone, changePlaybackTone] = usePlaybackTone()
  const playbackTone = playbackOnly ? 'synth' : savedPlaybackTone
  const toneRef = useRef(playbackTone)
  toneRef.current = playbackTone
  const [toneLoading, setToneLoading] = useState(false)
  const [toneProgress, setToneProgress] = useState<ToneLoadProgress | null>(null)
  const [toneDownloadStarted, setToneDownloadStarted] = useState(false)
  const readyToneRef = useRef<typeof playbackTone>('synth')
  useEffect(() => subscribeToneLoadProgress(progress => {
    if (progress.tone === toneRef.current) {
      setToneProgress(progress)
      if (progress.stage === 'download') setToneDownloadStarted(true)
    }
  }), [])
  const [toneError, setToneError] = useState('')
  const [toneRetry, setToneRetry] = useState(0)
  const playRequestRef = useRef(0)
  const [isPlayRequest, setIsPlayRequest] = useState(false)
  const [playbackProgress, setPlaybackProgress] = useState(0)
  const [audioDuration, setAudioDuration] = useState<number | null>(null)
  const estimatedDuration = useMemo(() => {
    try {
      const performance = compileScorePerformance(scoreDocument, semantics)
      return performance.tempos.reduce((seconds, point, index) => seconds +
        (Math.min(performance.beats, performance.tempos[index + 1]?.beat ?? performance.beats) - point.beat) * 60 / point.qpm, 0)
    } catch { return null }
  }, [scoreDocument, semantics])
  const [bpmOverride, setBpmOverride] = useState<number | null>(null)
  const playbackBpm = bpmOverride ?? clampPlaybackBpm(scoreDocument.tempo * scoreDocument.meterUnit / 4)
  const tempoScale = playbackBpm / (scoreDocument.tempo * scoreDocument.meterUnit / 4)
  const [playbackTranspose, setPlaybackTranspose] = useState(DEFAULT_PLAYBACK_TRANSPOSE)
  const [metronomeEnabled, setMetronomeEnabled] = useState(() => (
    !compact && readRendererSetting(METRONOME_ENABLED_KEY, 1, 0, 1) === 1
  ))
  const bpmRef = useRef(playbackBpm)
  bpmRef.current = playbackBpm
  const transposeRef = useRef(playbackTranspose)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isPlayerLoading, setIsPlayerLoading] = useState(false)
  useEffect(() => {
    transposeRef.current = DEFAULT_PLAYBACK_TRANSPOSE
    setPlaybackTranspose(DEFAULT_PLAYBACK_TRANSPOSE)
    playerRef.current?.setTranspose(DEFAULT_PLAYBACK_TRANSPOSE)
  }, [scoreId])
  useEffect(() => { setBpmOverride(null) }, [scoreId, compact, playbackOnly])
  useEffect(() => { if (isSourceUpdating) stopPlaybackRef.current() }, [isSourceUpdating])

  useEffect(() => {
    const playbackLease = playbackLeaseRef.current
    playbackProgressRef.current = 0
    measureSeekTimeRef.current = null
    setPlaybackProgress(0)
    setAudioDuration(null)
    setIsPlayRequest(false)
    setToneLoading(false)
    setIsPlaying(false)
    setIsPlayerLoading(false)
    return () => {
      documentGenerationRef.current += 1
      playRequestRef.current += 1
      seekRequestRef.current += 1
      isSeekingRef.current = false
      pendingSeekProgressRef.current = 0
      startupBeatRef.current = null
      scorePlaybackCoordinator.release(playbackLease)
      if (!playerRef.current && audioContextRef.current?.state !== 'closed') void audioContextRef.current?.close()
      playerRef.current?.destroy(); playerRef.current = null
      audioContextRef.current = null
      scoreRef.current?.destroy(); scoreRef.current = null
      playerInitializationRef.current = null
      midiRef.current = null
      highlightedElementsRef.current = []
      highlightedMeasuresRef.current = []
    }
  }, [scoreDocument, semantics])

  const clearPlaybackHighlight = () => {
    highlightedElementsRef.current.forEach((element) => {
      element.classList.remove('is-playing')
    })
    highlightedElementsRef.current = []
    paperRef.current?.querySelectorAll('.startup-beat-highlight').forEach(element => element.remove())
    startupBeatRef.current = null
    highlightedMeasuresRef.current.forEach((measure) => {
      measure.classList.remove('is-playing-measure')
    })
    highlightedMeasuresRef.current = []
    onActiveXmlId?.(null)
  }

  const highlightMeasure = (measure: SVGGElement) => {
    addMeasureHighlight(measure, 'measure-playback-highlight')
    measure.classList.add('is-playing-measure')
  }

  stopPlaybackRef.current = () => {
    playerRef.current?.pause()
    setIsPlaying(false)
    clearPlaybackHighlight()
    restorePlaybackHighlightRef.current()
    scorePlaybackCoordinator.release(playbackLeaseRef.current)
  }

  const pausePlayback = useCallback(() => {
    ++playRequestRef.current
    setIsPlayRequest(false)
    setToneLoading(false)
    stopPlaybackRef.current()
  }, [])
  useEffect(() => { if (!enabled) pausePlayback() }, [enabled, pausePlayback])

  const showStartupBeat = (beat: 1 | 2 | 3 | null, seconds: number) => {
    startupPositionRef.current = seconds
    clearPlaybackHighlight()
    restorePlaybackHighlightRef.current()
    startupBeatRef.current = beat
    if (beat === null) return
    drawStartupBeat(paperRef.current, scoreRef.current, beat, seconds * 1000)
  }

  const updatePlaybackHighlight = (seconds: number, duration: number, syncProgress = true) => {
    const progress = duration > 0 ? Math.max(0, Math.min(1, seconds / duration)) : 0
    if (syncProgress) {
      playbackProgressRef.current = progress
      setPlaybackProgress(progress)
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
    const timedElements = scoreRef.current?.elementsAtTime(milliseconds) ?? []
    const elements = timedElements.flatMap(({ xmlId, rendition, tupletSlot }) => queryPlaybackElements(paperRef.current, xmlId, rendition, tupletSlot))
    const orderIndex = timedElements.find(element => element.orderIndex !== undefined)?.orderIndex
    if (orderIndex !== undefined) elements.push(...paperRef.current?.querySelectorAll(`[data-m3n-order-index="${orderIndex}"]`) ?? [])
    highlightedElementsRef.current.forEach((element) => {
      if (!elements.includes(element)) {
        element.classList.remove('is-playing')
      }
    })
    elements.forEach((element) => {
      element.classList.add('is-playing')
    })
    highlightedElementsRef.current = elements
    const measures = [...new Set(elements.map((element) => element.closest<SVGGElement>('g.measure')).filter((measure): measure is SVGGElement => Boolean(measure)))]
    highlightedMeasuresRef.current.forEach((measure) => {
      if (!measures.includes(measure)) {
        measure.classList.remove('is-playing-measure')
      }
    })
    measures.forEach(highlightMeasure)
    if (fitPagedToViewport && playerRef.current && !playerRef.current.paused && measures[0]) {
      followPlayingMeasure(measures[0])
    }
    highlightedMeasuresRef.current = measures
    onActiveXmlId?.(timedElements.map((element) => element.xmlId).find((id) => sourceMap.some((range) => range.xmlId === id)) ?? null)
  }

  restorePlaybackHighlightRef.current = () => {
    const player = playerRef.current
    if (player) updatePlaybackHighlight(playbackProgressRef.current * player.duration, player.duration, false)
  }

  const onPlayerTime = (seconds: number, duration: number) => {
    setAudioDuration(duration)
    if (!isSeekingRef.current && startupBeatRef.current === null) {
      // The player clamps a seek to the end just before its final MIDI event.
      const atEnd = playbackProgressRef.current === 1 && duration - seconds <= 0.00101
      updatePlaybackHighlight(atEnd ? duration : seconds, duration)
    }
  }

  const activateAudio = () => {
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') audioContextRef.current = new AudioContext()
    // iOS requires resume() in the click/touch handler, before imports or downloads.
    // play() awaits resume again and reports failures through the normal UI.
    void audioContextRef.current.resume().catch(() => {})
    return audioContextRef.current
  }

  const getPlayer = (initialTone = toneRef.current) => {
    if (playerRef.current) return Promise.resolve(playerRef.current)
    if (playerInitializationRef.current) return playerInitializationRef.current
    const generation = documentGenerationRef.current
    const tone = initialTone
    const context = audioContextRef.current ?? activateAudio()
    const initialization = (async () => {
      setIsPlayerLoading(true)
      try {
        const scorePreparation = scoreRef.current ? Promise.resolve(scoreRef.current) : (async () => {
          const { PlaybackScore } = await import('@m3n/score-renderer/playback')
          const score = await PlaybackScore.create(scoreDocument, semantics)
          if (generation !== documentGenerationRef.current) { score.destroy(); throw new Error('乐谱或音色已更新，请重新播放。') }
          scoreRef.current = score
          return score
        })()
        const [score, { SpessaPlayer }] = await Promise.all([
          scorePreparation,
          import('@m3n/score-renderer/player'),
        ])
        midiRef.current ??= score.midi()
        const player = await SpessaPlayer.create(midiRef.current, {
          onEnded: () => {
            stopPlaybackRef.current()
          },
          onTime: onPlayerTime,
          onStartupBeat: showStartupBeat,
          resumeTime: seconds => score.resumeTimeAt(seconds * 1000) / 1000,
        }, transposeRef.current, tone, context)
        if (generation !== documentGenerationRef.current) { player.destroy(); throw new Error('乐谱或音色已更新，请重新播放。') }
        player.setTranspose(transposeRef.current)
        player.setTempo(bpmRef.current)
        player.setMetronomeEnabled(metronomeEnabled)
        playerRef.current = player
        setAudioDuration(player.duration)
        return player
      } finally {
        if (generation === documentGenerationRef.current) setIsPlayerLoading(false)
      }
    })()
    playerInitializationRef.current = initialization
    void initialization.then(
      () => {
        if (playerInitializationRef.current === initialization) playerInitializationRef.current = null
      },
      () => {
        if (playerInitializationRef.current === initialization) playerInitializationRef.current = null
      },
    )
    return initialization
  }

  useEffect(() => {
    let cancelled = false
    setToneError('')
    setToneLoading(false)
    setToneProgress(null)
    setToneDownloadStarted(false)
    // A paused player applies the selection on the next explicit play request.
    if (!playerRef.current || playerRef.current.paused) return
    setToneLoading(true)
    void (async () => {
      try {
        const player = playerRef.current
        if (playbackTone !== 'synth') await loadSampledTone(playbackTone)
        if (cancelled) return
        if (player) await player.setTone(playbackTone)
        if (!cancelled) { readyToneRef.current = playbackTone; setToneLoading(false) }
      } catch (error) {
        if (!cancelled) {
          setToneLoading(false)
          setToneError(error instanceof Error ? error.message : '无法加载音色，请重试。')
        }
      }
    })()
    return () => { cancelled = true }
  }, [playbackTone, toneRetry])

  const togglePlayback = async () => {
    if (!enabled) return
    if (isPlaying || (playerRef.current && !playerRef.current.paused)) {
      ++playRequestRef.current
      setIsPlayRequest(false)
      stopPlaybackRef.current()
      return
    }
    const request = ++playRequestRef.current
    const generation = documentGenerationRef.current
    const isCurrent = () => request === playRequestRef.current && generation === documentGenerationRef.current
    setIsPlayRequest(true)
    setToneError('')
    setToneProgress(null)
    setToneDownloadStarted(false)
    setToneLoading(true)
    try {
      activateAudio()
      // Cache hits report only readiness; only an actual download opens the dialog.
      let tone = toneRef.current
      if (tone !== 'synth') await loadSampledTone(tone)
      if (!isCurrent()) return
      const player = await getPlayer()
      while (isCurrent()) {
        tone = toneRef.current
        await player.setTone(tone)
        if (tone === toneRef.current) break
      }
      if (!isCurrent()) return
      readyToneRef.current = tone
      setToneLoading(false)
      scorePlaybackCoordinator.claim(playbackLeaseRef.current)
      setIsPlaying(true)
      await player.play()
      if (isCurrent()) setIsPlaying(!player.paused)
    } catch (error) {
      if (!isCurrent()) return
      scorePlaybackCoordinator.release(playbackLeaseRef.current)
      setIsPlaying(false)
      setToneError(error instanceof Error ? error.message : '无法加载音色，请重试。')
    } finally {
      if (request === playRequestRef.current) {
        setToneLoading(false)
        setIsPlayRequest(false)
      }
    }
  }

  const previewSeek = (progress: number) => {
    pendingSeekProgressRef.current = progress
    playbackProgressRef.current = progress
    setPlaybackProgress(progress)
    const player = playerRef.current
    if (player) {
      const playbackSeconds = progress * player.duration
      updatePlaybackHighlight(playbackSeconds, player.duration, false)
    }
  }

  // Only the latest positioning request may publish into this document.
  const seekWithPlayer = async (seek: (player: SpessaPlayer) => void) => {
    const generation = documentGenerationRef.current
    const request = ++seekRequestRef.current
    const isCurrent = () => generation === documentGenerationRef.current && request === seekRequestRef.current
    try {
      activateAudio()
      const player = playerRef.current ?? await getPlayer('synth')
      if (isCurrent()) seek(player)
    } catch (error) {
      if (isCurrent()) setMessage(error instanceof Error ? error.message : '当前浏览器无法初始化音频。')
    }
  }

  const beginSeek = () => {
    if (isSeekingRef.current) return
    isSeekingRef.current = true
    measureSeekTimeRef.current = null
    pendingSeekProgressRef.current = playbackProgress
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
    playerRef.current?.seek(progress)
    isSeekingRef.current = false
  }, [])

  const changePlaybackBpm = (value: number) => {
    if (!Number.isFinite(value)) return
    const bpm = clampPlaybackBpm(value)
    bpmRef.current = bpm
    setBpmOverride(bpm)
    playerRef.current?.setTempo(bpm)
  }

  const changePlaybackTranspose = (value: number) => {
    const transpose = Math.max(PLAYBACK_TRANSPOSE_MIN, Math.min(PLAYBACK_TRANSPOSE_MAX, Math.trunc(value)))
    transposeRef.current = transpose
    setPlaybackTranspose(transpose)
    playerRef.current?.setTranspose(transpose)
  }

  const changeMetronomeEnabled = (enabled: boolean) => {
    setMetronomeEnabled(enabled)
    if (!compact) writeRendererSetting(METRONOME_ENABLED_KEY, enabled ? 1 : 0)
    playerRef.current?.setMetronomeEnabled(enabled)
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
    const startupBeat = startupBeatRef.current
    restorePlaybackHighlightRef.current()
    startupBeatRef.current = startupBeat
    if (startupBeat !== null) drawStartupBeat(paperRef.current, scoreRef.current, startupBeat, startupPositionRef.current * 1000)
  }
  // Position with the built-in synth without downloading a sampled tone or playing.
  const seekToMeasure = (playbackId: string) => {
    void seekWithPlayer(player => {
      const milliseconds = scoreRef.current?.timeForElement(playbackId) ?? -1
      if (milliseconds < 0 || player.duration <= 0) return
      measureSeekTimeRef.current = milliseconds
      player.seek(measureSeekProgress(milliseconds, player.duration))
      restorePlaybackHighlightRef.current()
    })
  }
  const cancelTone = () => {
    ++playRequestRef.current
    setIsPlayRequest(false)
    setToneLoading(false)
    changePlaybackTone(readyToneRef.current)
    if (playbackTone !== 'synth') cancelToneLoad(playbackTone)
  }
  const changeTone = (tone: PlaybackTone) => { setToneError(''); changePlaybackTone(tone) }
  const retryTone = () => {
    if (playerRef.current && !playerRef.current.paused) setToneRetry(value => value + 1)
    else void togglePlayback()
  }
  const resetBpm = () => {
    setBpmOverride(null)
    const bpm = clampPlaybackBpm(scoreDocument.tempo * scoreDocument.meterUnit / 4)
    bpmRef.current = bpm
    playerRef.current?.setTempo(bpm)
  }
  const remainingSeconds = (audioDuration ?? estimatedDuration) === null ? null : Math.max(0, (audioDuration ?? estimatedDuration)! * (1 - playbackProgress) / tempoScale)
  return { remainingSeconds, pausePlayback, playbackBpm, tempoScale, playbackTranspose, metronomeEnabled, playbackTone, toneLoading, toneProgress, toneDownloadStarted,
    toneError, isPlayRequest, isPlaying, isPlayerLoading, playbackProgress, restoreAfterLayoutRef, seekToMeasure, cancelTone, changeTone, retryTone,
    togglePlayback, beginSeek, previewSeek, commitSeek, changePlaybackBpm, changePlaybackTranspose, changeMetronomeEnabled, resetBpm }
}
