import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { PerformanceNote } from '@m3n/notation'
import type { StartupBeat } from '@m3n/score-renderer/startup-cue'
import { KeySelectionDialog } from '../components/KeySelectionDialog'
import { SightReadingStaff } from '../components/SightReadingStaff'
import { TopNav } from '../components/TopNav'
import { useNotePlayback } from '../hooks/useNotePlayback'
import { createSightReadingAudioContext, useSightReadingMicrophone } from '../hooks/useSightReadingMicrophone'
import { harmonicaActionId } from '../lib/harmonica-diagram'
import { actionLabel } from '../lib/harmonica-scales'
import { isFixedSightReadingLabel, SIGHT_READING_LABEL_MODES, sightReadingAnswerLabel, sightReadingAnswerOctave, sightReadingHarmonica, sightReadingSequentialLabels,
  type SightReadingHoleNote, type SightReadingLabelMode } from '../lib/harmonica-sight-reading'
import { readSightReadingPreferences, writeSightReadingPreferences, type SightReadingPreferences } from '../lib/sight-reading-preferences'
import { startSightReadingCountIn } from '../lib/sight-reading-count-in'
import type { SightReadingSheet } from '../lib/sight-reading-sheet'
import { keyPitchClass, openKeySelectionDialog, TRANSPOSE_KEYS } from '../lib/transpose-key'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LAST_HOLES, SIGHT_READING_RHYTHMS, SIGHT_READING_TEMPOS,
  createSightReadingStream, displaySightReadingPitch, generateSightReadingRound, matchesSightReadingPitch, scoreSightReading, sightReadingButtonPitches, sightReadingRangeLabel, startTimedSightReading,
  type SightReadingAnswer, type SightReadingProgress, type SightReadingRound, type SightReadingSettings,
} from '../lib/sight-reading'
import '../styles/sight-reading.css'

const HARMONICA_ROWS = [
  { breath: 'blow', pressed: true, row: 1 },
  { breath: 'blow', pressed: false, row: 2 },
  { breath: 'draw', pressed: false, row: 4 },
  { breath: 'draw', pressed: true, row: 5 },
] as const

type Round = { number: number; music: SightReadingRound; more?: () => SightReadingRound }
type RoundResult = ReturnType<typeof scoreSightReading> & {
  number: number
  missed: Array<{ note: number; answer: SightReadingAnswer }>
}

export function SightReadingPage() {
  const [preferences, setPreferences] = useState(readSightReadingPreferences)
  const { settings, soundEnabled, labelMode, buttonLayout, microphone, continuous } = preferences
  const [round, setRound] = useState<Round>()
  const audio = useNotePlayback('synth')
  const input = useSightReadingMicrophone()
  const page = useRef<HTMLElement>(null)
  const startRound = (number: number) => {
    if (microphone) input.start()
    else if (soundEnabled) audio.prepare()
    const more = continuous ? createSightReadingStream(settings) : undefined
    setRound({ number, music: more ? more() : generateSightReadingRound(settings), more })
  }
  const exitRound = () => {
    input.stop()
    audio.reset()
    setRound(undefined)
  }

  useEffect(() => { writeSightReadingPreferences(preferences) }, [preferences])

  useEffect(() => {
    if (window.CSS?.supports('height', '100dvh')) return
    const viewport = window.visualViewport
    const update = () => {
      if (viewport && viewport.scale !== 1) return
      page.current?.style.setProperty('--practice-viewport-height', `${Math.floor(viewport?.height ?? window.innerHeight)}px`)
    }
    update()
    window.addEventListener('resize', update)
    viewport?.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      viewport?.removeEventListener('resize', update)
    }
  }, [])

  return <main className="sight-reading-page" ref={page}>
    <TopNav />
    <section className={`sight-reading${round ? ' sight-reading-session' : ''}`} aria-label="五线谱视奏">
      {!round
        ? <ReadingSettings preferences={preferences} onChange={patch => setPreferences(current => ({ ...current, ...patch }))}
          onStart={() => startRound(1)} />
        : <ReadingRound key={round.number} round={round} settings={settings} labelMode={labelMode} buttonLayout={buttonLayout}
          playNote={soundEnabled ? audio.play : () => {}} audioStatus={soundEnabled ? audio.status : undefined} microphone={microphone ? input : undefined}
          onNext={() => startRound(round.number + 1)} onSettings={exitRound}
          onStopMicrophone={() => { input.stop(); setPreferences(current => ({ ...current, microphone: false })) }}
          onSwitchToButtons={() => { exitRound(); setPreferences(current => ({ ...current, microphone: false })) }} />}
    </section>
  </main>
}

function ReadingSettings({ preferences, onChange, onStart }: {
  preferences: SightReadingPreferences
  onChange: (patch: Partial<SightReadingPreferences>) => void
  onStart: () => void
}) {
  const { settings, soundEnabled, labelMode, buttonLayout, microphone, continuous } = preferences
  const changeSettings = (patch: Partial<SightReadingSettings>) => onChange({ settings: { ...settings, ...patch } })
  const keyDialog = useRef<HTMLDialogElement>(null)
  const hasModal = typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function'
  const keyIndex = keyPitchClass(settings.key)
  const keyName = displaySightReadingPitch(settings.key)
  const chooseKey = (target: number) => {
    const key = SIGHT_READING_KEYS.find(key => displaySightReadingPitch(key) === TRANSPOSE_KEYS[target])
    if (key) changeSettings({ key })
  }
  return <form className="sight-reading-settings" onSubmit={event => { event.preventDefault(); onStart() }}>
    <div className="sight-reading-fields">
      <ReadingSettingField label="调式" dialog={hasModal && <KeySelectionDialog dialogRef={keyDialog} originalKey={DEFAULT_SIGHT_READING_SETTINGS.key} selectedKey={keyIndex} onSelect={chooseKey} />}>
        {hasModal ? <button type="button" aria-label={`调式，当前 ${keyName}`} aria-haspopup="dialog"
          onClick={() => openKeySelectionDialog(keyDialog.current)}>{keyName}</button>
          : <select value={keyIndex} onChange={event => chooseKey(Number(event.target.value))}>
            {TRANSPOSE_KEYS.map((name, index) => <option value={index} key={name}>{name}</option>)}
          </select>}
      </ReadingSettingField>
      <ReadingSettingField label="音域">
        <select value={settings.lastHole} onChange={event => changeSettings({ lastHole: SIGHT_READING_LAST_HOLES[event.target.selectedIndex]! })}>
          {SIGHT_READING_LAST_HOLES.map(hole => <option value={hole} key={hole}>{sightReadingRangeLabel({ ...settings, lastHole: hole })}</option>)}
        </select>
      </ReadingSettingField>
      <RhythmSettings selected={settings.rhythms} hasModal={hasModal} onConfirm={rhythms => changeSettings({ rhythms })} />
      <ReadingToggle label="无限模式" checked={continuous} onChange={continuous => onChange({ continuous })} />
      <ReadingToggle label="口琴布局" checked={buttonLayout === 'harmonica'}
        onChange={checked => onChange({ buttonLayout: checked ? 'harmonica' : 'sequential' })} />
      <ReadingSettingField label="按键显示">
        <select value={labelMode} onChange={event => onChange({ labelMode: SIGHT_READING_LABEL_MODES[event.target.selectedIndex]!.value })}>
          {SIGHT_READING_LABEL_MODES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </ReadingSettingField>
      <ReadingToggle label="麦克风" checked={microphone} onChange={microphone => onChange({ microphone })} />
      <ReadingToggle label="音色" checked={soundEnabled} onChange={soundEnabled => onChange({ soundEnabled })} />
    </div>
    <ReadingTempo tempo={settings.tempo} onChange={tempo => changeSettings({ tempo })} />
    <button className="sight-reading-primary" type="submit">开始练习</button>
  </form>
}

function ReadingToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <ReadingSettingField label={label} toggle>
    <button type="button" role="switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)}>
      {checked ? '开启' : '关闭'}
    </button>
  </ReadingSettingField>
}

function ReadingTempo({ tempo, onChange }: {
  tempo: SightReadingSettings['tempo']
  onChange: (tempo: SightReadingSettings['tempo']) => void
}) {
  const id = useId()
  const value = tempo === 'free' ? 0 : tempo
  const description = value === 0 ? '自由' : `${value} BPM`
  const change = (value: number) => onChange(SIGHT_READING_TEMPOS[value / 10]!)
  return <div className="sight-reading-tempo">
    <div className="sight-reading-tempo-heading">
      <label htmlFor={id}>速度</label>
      <output htmlFor={id}>{description}</output>
    </div>
    <div className="sight-reading-tempo-controls">
      <button type="button" aria-label="减慢速度" disabled={value === 0} onClick={() => change(value - 10)}>−</button>
      <input id={id} type="range" min="0" max="120" step="10" value={value} aria-valuetext={description}
        onChange={event => change(Number(event.target.value))} />
      <button type="button" aria-label="加快速度" disabled={value === 120} onClick={() => change(value + 10)}>+</button>
    </div>
  </div>
}

function ReadingSettingField({ label, children, dialog, fallbackOpen, toggle }: {
  label: string
  children: ReactNode
  dialog?: ReactNode
  fallbackOpen?: boolean
  toggle?: boolean
}) {
  const Field = dialog ? 'div' : 'label'
  return <Field className="sight-reading-field" data-fallback-open={fallbackOpen || undefined}>
    <span>{label}</span>
    <span className="sight-reading-setting-value" data-toggle={toggle || undefined}>{children}</span>
    {dialog}
  </Field>
}

function RhythmSettings({ selected, hasModal, onConfirm }: {
  selected: SightReadingSettings['rhythms']
  hasModal: boolean
  onConfirm: (rhythms: SightReadingSettings['rhythms']) => void
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [fallbackOpen, setFallbackOpen] = useState(false)
  const selectedOptions = SIGHT_READING_RHYTHMS.filter(option => selected.includes(option.value))
  const description = ['四分音符', ...selectedOptions.map(option => option.label)].join('、')
  useEffect(() => {
    if (!fallbackOpen) return
    dialog.current?.querySelector('input')?.focus()
    const dismiss = (event: PointerEvent) => {
      if (!dialog.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setFallbackOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [fallbackOpen])

  const open = () => {
    if (hasModal) dialog.current?.showModal()
    else setFallbackOpen(true)
  }
  const close = () => {
    if (hasModal) dialog.current?.close()
    else {
      setFallbackOpen(false)
      trigger.current?.focus()
    }
  }

  return <ReadingSettingField label="节奏" fallbackOpen={fallbackOpen} dialog={
    <dialog ref={dialog} id={id} className="sight-reading-rhythm-dialog" role="dialog" aria-label="节奏"
      open={fallbackOpen || undefined} aria-modal={fallbackOpen || undefined} onClick={event => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close()
      }} onKeyDown={event => {
        if (!fallbackOpen) return
        if (event.key === 'Escape') { event.preventDefault(); close(); return }
        if (event.key !== 'Tab') return
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input, button'))
        const edge = event.shiftKey ? controls[0] : controls.at(-1)
        if (event.target !== edge) return
        event.preventDefault()
        const next = event.shiftKey ? controls.at(-1) : controls[0]
        next?.focus()
      }}>
      <div className="sight-reading-rhythm-options">
        {SIGHT_READING_RHYTHMS.map(({ value, label }) => <label key={value}>
          <input type="checkbox" checked={selected.includes(value)} onChange={event => {
            onConfirm(event.target.checked ? [...selected, value] : selected.filter(rhythm => rhythm !== value))
          }} />
          {label}
        </label>)}
      </div>
    </dialog>
  }>
    <button type="button" ref={trigger} aria-label={`节奏，${description}`} title={description} aria-haspopup="dialog" aria-controls={id} onClick={open}>
      {['4', ...selectedOptions.map(option => option.shortLabel)].join('+')}
    </button>
  </ReadingSettingField>
}

function HarmonicaAnswers({ holes, notes, labelMode, disabled, onAnswer }: {
  holes: number[]
  notes: SightReadingHoleNote[]
  labelMode: SightReadingLabelMode
  disabled: boolean
  onAnswer: (answer: SightReadingAnswer) => void
}) {
  const labelKind = labelMode === 'pitch' ? '音名' : labelMode === 'degree' ? '音级' : '唱名'
  return <div className="sight-reading-harmonica" role="group" aria-label="半音阶口琴孔位"
    data-solfege={labelMode.endsWith('solfege') || undefined} style={{ '--hole-count': holes.length } as CSSProperties}>
    {HARMONICA_ROWS.map(({ row, breath, pressed }) => <div className="sight-reading-harmonica-row" key={row}>
      {notes.filter(note => note.breath === breath && note.pressed === pressed).map(note => {
        const name = sightReadingAnswerLabel(note.answer, labelMode)
        const octave = sightReadingAnswerOctave(note.answer, labelMode)
        const label = `${actionLabel(note)}，${labelKind} ${name}${isFixedSightReadingLabel(labelMode) ? note.answer.octave : octaveDescription(octave)}`
        return <button type="button" key={harmonicaActionId(note)} className="sight-reading-hole-note" disabled={disabled}
          style={{ gridRow: row, gridColumn: note.hole - holes[0]! + 1 }} data-degree={note.answer.degree} data-midi={note.midi}
          aria-label={label} title={label} onClick={() => onAnswer(note.answer)}>
          <span>{name}</span>
          {octave !== 0 && <span className="sight-reading-octave" data-high={octave > 0} aria-hidden="true">{'•'.repeat(Math.abs(octave))}</span>}
        </button>
      })}
    </div>)}
    <div className="sight-reading-holes" aria-hidden="true">
      {holes.map(hole => <span key={hole}>{hole}</span>)}
    </div>
  </div>
}

function octaveDescription(octave: number) {
  return octave ? `（${octave > 0 ? '高' : '低'}${Math.abs(octave)}个八度）` : ''
}

function ReadingRound({ round, settings, labelMode, buttonLayout, playNote, audioStatus, microphone, onSettings, onNext, onStopMicrophone, onSwitchToButtons }: {
  round: Round
  settings: SightReadingSettings
  labelMode: SightReadingLabelMode
  buttonLayout: SightReadingPreferences['buttonLayout']
  playNote: (note: number) => void
  audioStatus?: 'loading' | 'error'
  microphone?: ReturnType<typeof useSightReadingMicrophone>
  onSettings: () => void
  onNext: () => void
  onStopMicrophone: () => void
  onSwitchToButtons: () => void
}) {
  const { tempo } = settings
  const continuous = Boolean(round.more)
  const timed = tempo !== 'free'
  const fixed = isFixedSightReadingLabel(labelMode)
  const sequential = buttonLayout === 'sequential'
  const [ready, setReady] = useState(false)
  const [startedAt, setStartedAt] = useState<number>()
  const [counting, setCounting] = useState(false)
  const [beat, setBeat] = useState<StartupBeat | null>(null)
  const [available, setAvailable] = useState(0)
  const [progress, setProgress] = useState<SightReadingProgress>({ index: 0, errors: 0, missed: [] })
  const sheet = useRef<SightReadingSheet>(undefined)
  const clock = useRef<ReturnType<typeof startTimedSightReading>>(undefined)
  const sequence = useRef<{ offset: number; notes: PerformanceNote[]; answers: SightReadingAnswer[] }>({ offset: 0, notes: [], answers: [] })
  const cancelCue = useRef<() => void>(undefined)
  const [reviewIndex, setReviewIndex] = useState(0)
  const harmonica = useMemo(() => sightReadingHarmonica(settings), [settings])
  const { notes } = harmonica
  const heading = useRef<HTMLHeadingElement>(null)
  const { index, errors, missed, rejected, accepted, finishedAt } = progress
  const inputReady = !microphone || microphone.status === 'ready'
  const locked = !ready || !inputReady || startedAt === undefined || finishedAt !== undefined
  const result = useMemo(() => continuous || startedAt === undefined || finishedAt === undefined ? undefined : {
    ...scoreSightReading(round.music.answers.length, errors, finishedAt - startedAt, tempo),
    number: round.number,
    missed: missed.map(index => ({ note: index + 1, answer: round.music.answers[index]! })),
  }, [continuous, errors, finishedAt, missed, round, startedAt, tempo])

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    return () => cancelCue.current?.()
  }, [])

  const stopMicrophone = microphone?.stop
  useEffect(() => {
    if (finishedAt !== undefined) stopMicrophone?.()
  }, [finishedAt, stopMicrophone])
  useEffect(() => {
    if (!timed && ready && inputReady) setStartedAt(current => current ?? performance.now())
  }, [inputReady, ready, timed])

  const prepareRound = useCallback((prepared: SightReadingSheet) => {
    sheet.current = prepared
    if (timed) prepared.show(0, 0)
    setReady(true)
  }, [timed])

  const appendNotes = useCallback((notes: readonly PerformanceNote[], answers: SightReadingAnswer[]) => {
    const current = sequence.current
    if (clock.current) {
      const now = performance.now()
      setProgress(clock.current.advance(now))
      clock.current.append(notes, now)
    } else if (timed) {
      const beatOffset = current.notes.at(-1)?.end ?? 0
      current.notes.push(...notes.map(note => ({ ...note, start: note.start + beatOffset, end: note.end + beatOffset })))
    }
    current.answers.push(...answers)
    setAvailable(current.offset + current.answers.length)
  }, [timed])

  const discardNotes = useCallback((before: number) => {
    const current = sequence.current
    current.answers.splice(0, before - current.offset)
    current.offset = before
    if (clock.current) setProgress(clock.current.discardBefore(before))
    else setProgress(previous => ({ ...previous, missed: previous.missed.filter(missed => missed >= before) }))
  }, [])

  const startTimed = () => {
    if (!ready || !inputReady || tempo === 'free' || cancelCue.current || clock.current) return
    setCounting(true)
    cancelCue.current = startSightReadingCountIn(createSightReadingAudioContext(), tempo, beat => {
      sheet.current?.startup(beat)
      setBeat(beat)
    }, () => {
      const now = performance.now()
      clock.current = startTimedSightReading(sequence.current.notes, tempo, now, continuous, !sequential)
      sequence.current.notes = []
      cancelCue.current = undefined
      setCounting(false)
      setStartedAt(now)
    })
  }

  const syncTimedProgress = useCallback((now: number) => {
    const timedClock = clock.current
    if (!timedClock) return
    const before = timedClock.progress
    const current = timedClock.advance(now)
    if (current !== before) setProgress(current)
    if (current.finishedAt === undefined) sheet.current?.show(current.index, timedClock.fraction(now))
    else sheet.current?.clear()
    return current
  }, [])

  useEffect(() => {
    if (!timed || startedAt === undefined || finishedAt !== undefined) return
    const draw = () => {
      const current = syncTimedProgress(performance.now())
      if (current && current.finishedAt === undefined) frame = requestAnimationFrame(draw)
    }
    let frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [finishedAt, startedAt, syncTimedProgress, timed])

  const submit = useCallback((pitch: number, now = performance.now()) => {
    if (locked) return
    const timedClock = clock.current
    if (timedClock) {
      const current = syncTimedProgress(now)!
      if (current.finishedAt !== undefined || current.index >= available) return
      if (!microphone) playNote(pitch)
      const updated = timedClock.answer(pitch, now)
      if (updated !== current) setProgress(updated)
      return
    }
    if (index >= available) return
    if (!microphone) playNote(pitch)
    setProgress(current => {
      const { answers, offset } = sequence.current
      const answer = answers[current.index - offset]
      if (!answer) return current
      const wrong = !matchesSightReadingPitch(pitch, answer.midi, !sequential)
      if (microphone && wrong) {
        const firstError = !current.missed.includes(current.index)
        return { ...current, rejected: pitch, missed: firstError ? [...current.missed, current.index] : current.missed,
          errors: current.errors + Number(firstError) }
      }
      const missed = wrong ? [...current.missed, current.index] : current.missed
      const index = current.index + 1
      return { ...current, index, missed, rejected: undefined, errors: current.errors + Number(wrong),
        finishedAt: !continuous && index === answers.length ? now : undefined }
    })
  }, [available, continuous, index, locked, microphone, playNote, sequential, syncTimedProgress])

  const microphoneListener = microphone?.listener
  useEffect(() => {
    if (!microphoneListener) return
    microphoneListener.current = submit
    return () => { microphoneListener.current = undefined }
  }, [microphoneListener, submit])

  const targetForInput = useCallback((now: number) => {
    const currentIndex = syncTimedProgress(now)?.index ?? index
    const early = clock.current?.earlyPitch(now)
    const { answers, offset } = sequence.current
    return answers[currentIndex - offset + Number(early !== undefined)]
  }, [index, syncTimedProgress])

  useEffect(() => {
    if (locked || microphone) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.target instanceof Element && event.target.closest('input:not([type="radio"]), textarea, select, [contenteditable="true"]')) return
      const key = event.key.toUpperCase()
      const now = performance.now()
      const target = targetForInput(now)
      if (!target) return
      if (sequential) {
        const position = fixed && key === 'C' && event.shiftKey ? 7 : (fixed ? 'CDEFGAB' : '12345678').indexOf(key)
        if (key.length === 1 && position >= 0) {
          event.preventDefault()
          submit(sightReadingButtonPitches(settings, target, fixed)[position]!, now)
        }
        return
      }
      let note: SightReadingHoleNote | undefined
      for (const candidate of notes) {
        const label = fixed ? candidate.answer.name[0] : String(candidate.answer.degree)
        if (label === key && (!note || Math.abs(candidate.midi - target.midi) < Math.abs(note.midi - target.midi))) note = candidate
      }
      if (note) {
        event.preventDefault()
        submit(note.midi, now)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fixed, locked, microphone, notes, sequential, settings, submit, targetForInput])

  const keyLabel = displaySightReadingPitch(settings.key)
  const reviewed = result?.missed[reviewIndex]
  const formatAnswer = (answer: SightReadingAnswer) => sightReadingAnswerLabel(answer, labelMode)
    + (sequential ? '' : fixed ? answer.octave : octaveDescription(answer.movableOctave))
  const currentAnswer = sequence.current.answers[index - sequence.current.offset]
  const submitName = (position: number) => {
    const now = performance.now()
    const target = targetForInput(now)
    if (target) submit(sightReadingButtonPitches(settings, target, fixed)[position]!, now)
  }
  const rejectedAnswer = notes.find(note => note.midi === rejected)?.answer
  const wrongOctave = !sequential && rejectedAnswer && currentAnswer?.degree === rejectedAnswer.degree
  const currentPosition = continuous ? `第 ${index + 1} 音` : `第 ${index + 1} 音／共 ${available} 音`
  let message = currentPosition + (accepted ? ' · 已答对' : '')
  if (!ready) message = '正在准备练习'
  else if (microphone?.status === 'pending') message = '等待麦克风授权…'
  else if (counting) message = beat ? `预备拍 ${beat}` : '准备计拍…'
  else if (timed && startedAt === undefined) message = '开始跟拍后有三拍预备'
  else if (continuous && index >= available) message = '正在准备下一行…'
  else if (rejected !== undefined) message = `第 ${index + 1} 音 · ${wrongOctave ? '八度' : rejectedAnswer ? formatAnswer(rejectedAnswer) : '音高'}不对，再试一次`
  const microphoneFailed = microphone?.status === 'error' || microphone?.status === 'unavailable'

  return <div className="sight-reading-round-content">
    <div className="sight-reading-round">
      <div>
        <h2 tabIndex={-1} ref={heading}>{continuous ? '无限练习' : `第 ${round.number} 轮`}</h2>
        <p>{keyLabel} 调 · {fixed ? '固定调' : `1 = ${keyLabel}`} · {sightReadingRangeLabel(settings)}
          {timed && ` · ${tempo} BPM`}</p>
      </div>
      <button type="button" className="sight-reading-secondary" onClick={onSettings}>调整设置</button>
    </div>
    <SightReadingStaff round={round.music} next={round.more} reviewNoteIndex={reviewed ? reviewed.note - 1 : undefined} timed={timed}
      progress={progress} onReady={prepareRound} onNotes={appendNotes} onDiscard={discardNotes} />
    {result ? <ReadingResult result={result} formatAnswer={formatAnswer} onConfirm={onNext} reviewIndex={reviewIndex} onReview={setReviewIndex} /> : (
      <div className="sight-reading-input" data-timed={timed || undefined}>
        <div className="sight-reading-progress">
          {!continuous && <progress aria-label="已读音符" value={index} max={round.music.answers.length} />}
          <p role="status" data-incorrect={rejected !== undefined}>
            {microphoneFailed ? microphone.status === 'unavailable' ? '此浏览器或页面无法使用麦克风。' : '无法使用麦克风，请检查权限或连接。' : message}
          </p>
        </div>
        {timed && <button type="button" className="sight-reading-primary sight-reading-timed-start"
          style={{ visibility: startedAt !== undefined || microphoneFailed ? 'hidden' : undefined }}
          disabled={!ready || !inputReady || counting || startedAt !== undefined || microphoneFailed} onClick={startTimed}>开始跟拍</button>}
        {microphone ? <div className="sight-reading-microphone">
          {microphoneFailed ? <>
            <button type="button" onClick={microphone.start}>重新连接</button>
            <button type="button" onClick={onSwitchToButtons}>{sequential ? '改用按钮' : '改用孔位'}</button>
          </> : <>
            <p>{inputReady ? '麦克风已连接，请逐音作答。' : microphone.status === 'pending' ? '请允许访问麦克风。' : '麦克风已停止。'}</p>
            {microphone.status === undefined && <button type="button" onClick={microphone.start}>连接麦克风</button>}
            <button type="button" onClick={onStopMicrophone}>关闭麦克风</button>
          </>}
        </div> : <>
          {audioStatus && <p className={`sight-reading-audio-status${continuous ? ' sight-reading-stream-audio' : ''}`} role="status">
            {audioStatus === 'loading' ? '正在加载音色…' : '音色暂不可用，可点孔位重试。'}
          </p>}
          {sequential
            ? <div className="sight-reading-names" role="group" aria-label="顺序按键">
              {sightReadingSequentialLabels(labelMode).map((label, position) => <button key={position} type="button" disabled={locked || index >= available}
                onClick={() => submitName(position)}>
                {label}
              </button>)}
            </div>
            : <HarmonicaAnswers holes={harmonica.holes} notes={notes} labelMode={labelMode} disabled={locked || index >= available}
              onAnswer={answer => submit(answer.midi)} />}
          <p className="sight-reading-shortcuts">{fixed
            ? sequential ? '字母键 A–G' : '字母键 A–G 按谱音区作答'
            : sequential ? '数字键 1–8' : '数字键 1–7 按谱音区作答'}</p>
        </>}
      </div>
    )}
  </div>
}

function ReadingResult({ result, formatAnswer, onConfirm, reviewIndex, onReview }: {
  result: RoundResult
  formatAnswer: (answer: SightReadingAnswer) => string
  onConfirm: () => void
  reviewIndex: number
  onReview: (index: number) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const missed = result.missed[reviewIndex]
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])

  return <section className="sight-reading-result" aria-labelledby="sight-reading-result-title">
    <h2 id="sight-reading-result-title" tabIndex={-1} ref={heading}>第 {result.number} 轮得分</h2>
    <dl>
      <div><dt>评分</dt><dd>{result.score} <small>/ 100</small></dd></div>
      <div><dt>错误率</dt><dd>{(result.errorRate * 100).toFixed(0)}<small>%</small></dd></div>
      <div><dt>平均用时</dt><dd>{result.secondsPerNote.toFixed(1)} <small>秒／音</small></dd></div>
    </dl>
    {missed && <div className="sight-reading-review">
      <p role="status">错音 {reviewIndex + 1}/{result.missed.length} · 第 {missed.note} 音 · {formatAnswer(missed.answer)}</p>
      {result.missed.length > 1 && <div role="group" aria-label="复盘错音">
        <button type="button" disabled={reviewIndex === 0} onClick={() => onReview(reviewIndex - 1)}>上一处</button>
        <button type="button" disabled={reviewIndex === result.missed.length - 1} onClick={() => onReview(reviewIndex + 1)}>下一处</button>
      </div>}
    </div>}
    <button type="button" className="sight-reading-primary" onClick={onConfirm}>下一组</button>
  </section>
}
