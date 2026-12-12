import { useCallback, useEffect, useRef, useState } from 'react'
import { createSightReadingPitchDetector } from '../lib/sight-reading-pitch'

export function createSightReadingAudioContext() {
  const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  try { return Context && new Context() } catch { return undefined }
}

function setAudioSessionType(type: 'auto' | 'playback') {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
    if (session) session.type = type
  } catch { /* The audio session API is optional. */ }
}

type Capture = {
  context: AudioContext
  stream?: MediaStream
  source?: MediaStreamAudioSourceNode
  analyser?: AnalyserNode
  inputGain?: GainNode
  silence?: GainNode
  frame?: number
}

export function useSightReadingMicrophone() {
  const active = useRef<Capture>(undefined)
  const listener = useRef<((pitch: number) => void) | undefined>(undefined)
  const [level, setLevel] = useState(0)
  const [audioSettings, setAudioSettings] = useState<{ settings: MediaTrackSettings; supported: MediaTrackSupportedConstraints; sampleRate: number; sessionType?: string; input: string }>()
  const [status, setStatus] = useState<'pending' | 'ready' | 'unavailable' | 'error'>()
  const release = useCallback(() => {
    const capture = active.current
    if (!capture) return
    active.current = undefined
    if (capture.frame !== undefined) cancelAnimationFrame(capture.frame)
    capture.stream?.getTracks().forEach(track => track.stop())
    setAudioSessionType('playback')
    capture.source?.disconnect()
    capture.inputGain?.disconnect()
    capture.analyser?.disconnect()
    capture.silence?.disconnect()
    void capture.context.close().catch(() => {})
  }, [])
  const stop = useCallback(() => {
    release()
    setLevel(0)
    setAudioSettings(undefined)
    setStatus(undefined)
  }, [release])

  useEffect(() => {
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      release()
    }
  }, [release, stop])

  const start = useCallback(() => {
    if (active.current) return
    const devices = navigator.mediaDevices
    const context = typeof devices?.getUserMedia === 'function' ? createSightReadingAudioContext() : undefined
    if (!context) { setStatus('unavailable'); return }
    setAudioSessionType('auto')
    setAudioSettings(undefined)
    const capture: Capture = { context }
    active.current = capture
    setStatus('pending')
    const resumed = context.resume().then(() => true, () => false)
    const fail = () => {
      if (active.current !== capture) return
      release()
      setStatus('error')
    }
    void devices.getUserMedia({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } }).then(async stream => {
      if (active.current !== capture) {
        stream.getTracks().forEach(track => track.stop())
        if (!active.current) setAudioSessionType('playback')
        return
      }
      capture.stream = stream
      for (const track of stream.getAudioTracks()) track.addEventListener('ended', fail, { once: true })
      if (!await resumed) { fail(); return }
      if (active.current !== capture) return
      const analyser = context.createAnalyser()
      analyser.fftSize = context.sampleRate > 48_000 ? 4096 : 2048
      capture.analyser = analyser
      const source = context.createMediaStreamSource(stream)
      capture.source = source
      const silence = context.createGain()
      capture.silence = silence
      silence.gain.value = 0
      // Keep the analysis graph active in browsers that only process nodes
      // connected to an output, without playing the microphone through speakers.
      const bytes = typeof analyser.getFloatTimeDomainData === 'function' ? undefined : new Uint8Array(analyser.fftSize)
      if (bytes) {
        // Amplify before the 8-bit conversion to retain quiet input detail.
        const inputGain = context.createGain()
        capture.inputGain = inputGain
        inputGain.gain.value = 8
        source.connect(inputGain)
        inputGain.connect(analyser)
      } else source.connect(analyser)
      analyser.connect(silence)
      silence.connect(context.destination)
      const samples = new Float32Array(analyser.fftSize)
      const detector = createSightReadingPitchDetector(context.sampleRate, samples.length)
      let lastLevelUpdate = -Infinity
      const sample = () => {
        if (active.current !== capture) return
        if (bytes) {
          analyser.getByteTimeDomainData(bytes)
          for (let index = 0; index < bytes.length; index++) samples[index] = (bytes[index]! - 128) / (128 * 8)
        } else analyser.getFloatTimeDomainData(samples)
        const pitch = detector.read(samples, context.currentTime * 1000)
        if (pitch !== undefined) listener.current?.(pitch)
        if (context.currentTime * 1000 - lastLevelUpdate >= 100) {
          lastLevelUpdate = context.currentTime * 1000
          setLevel(detector.level)
        }
        capture.frame = requestAnimationFrame(sample)
      }
      capture.frame = requestAnimationFrame(sample)
      const track = stream.getAudioTracks()[0]
      if (track) {
        let settings: MediaTrackSettings = {}
        let supported: MediaTrackSupportedConstraints = {}
        try { settings = track.getSettings?.() ?? {} } catch { /* Settings are optional. */ }
        try { supported = devices.getSupportedConstraints?.() ?? {} } catch { /* Support information is optional. */ }
        let sessionType: string | undefined
        try { sessionType = (navigator as Navigator & { audioSession?: { type: string } }).audioSession?.type } catch { /* Audio session is optional. */ }
        setAudioSettings({ settings, supported, sampleRate: context.sampleRate, sessionType, input: track.label })
      }
      setStatus('ready')
    }).catch(fail)
  }, [release])

  return { start, stop, status, listener, level, audioSettings }
}
