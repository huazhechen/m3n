import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { PLAYBACK_TONES, type PlaybackTone } from '@m3n/score-renderer/tones'
import { KeySelectionDialog } from '../components/KeySelectionDialog'
import { TopNav } from '../components/TopNav'
import { useNotePlayback } from '../hooks/useNotePlayback'
import { harmonicaActionId } from '../lib/harmonica-diagram'
import { actionLabel } from '../lib/harmonica-scales'
import { sightReadingAnswerLabel, sightReadingAnswerOctave, sightReadingHarmonica, type SightReadingHoleNote, type SightReadingLabelMode } from '../lib/harmonica-sight-reading'
import { CONTINUOUS_READER_DISPLAY_MAXIMUM } from '../lib/renderer-settings'
import { keyPitchClass, openKeySelectionDialog, TRANSPOSE_KEYS } from '../lib/transpose-key'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_FIRST_HOLES, SIGHT_READING_KEYS, SIGHT_READING_LAST_HOLE, SIGHT_READING_RHYTHMS,
  displaySightReadingPitch, generateSightReadingRound, scoreSightReading,
  type SightReadingAnswer, type SightReadingRound, type SightReadingSettings,
} from '../lib/sight-reading'
import '../styles/sight-reading.css'

const HARMONICA_ROWS = [
  { breath: 'blow', pressed: true, row: 1 },
  { breath: 'blow', pressed: false, row: 2 },
  { breath: 'draw', pressed: false, row: 4 },
  { breath: 'draw', pressed: true, row: 5 },
] as const

type Round = { number: number; music: SightReadingRound }
type RoundResult = ReturnType<typeof scoreSightReading> & {
  number: number
  missed: Array<{ note: number; answer: SightReadingAnswer }>
}

export function SightReadingPage() {
  const [settings, setSettings] = useState(DEFAULT_SIGHT_READING_SETTINGS)
  const [tone, setTone] = useState<PlaybackTone>('harmonica')
  const [labelMode, setLabelMode] = useState<SightReadingLabelMode>('movable')
  const [round, setRound] = useState<Round>()
  const audio = useNotePlayback(tone)
  const page = useRef<HTMLElement>(null)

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
        ? <ReadingSettings settings={settings} onChange={setSettings} tone={tone} onToneChange={setTone} labelMode={labelMode} onLabelChange={setLabelMode}
          onStart={() => { audio.prepare(); setRound({ number: 1, music: generateSightReadingRound(settings) }) }} />
        : <ReadingRound key={round.number} round={round} settings={settings} labelMode={labelMode}
          playNote={audio.play} audioStatus={audio.status}
          onNext={() => setRound({ number: round.number + 1, music: generateSightReadingRound(settings) })}
          onSettings={() => { audio.reset(); setRound(undefined) }} />}
    </section>
  </main>
}

function ReadingSettings({ settings, onChange, tone, onToneChange, labelMode, onLabelChange, onStart }: {
  settings: SightReadingSettings
  onChange: (settings: SightReadingSettings) => void
  tone: PlaybackTone
  onToneChange: (tone: PlaybackTone) => void
  labelMode: SightReadingLabelMode
  onLabelChange: (labelMode: SightReadingLabelMode) => void
  onStart: () => void
}) {
  const keyDialog = useRef<HTMLDialogElement>(null)
  const hasModal = typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function'
  const keyIndex = keyPitchClass(settings.key)
  const keyName = displaySightReadingPitch(settings.key)
  const chooseKey = (target: number) => {
    const key = SIGHT_READING_KEYS.find(key => displaySightReadingPitch(key) === TRANSPOSE_KEYS[target])
    if (key) onChange({ ...settings, key })
  }
  return <form className="sight-reading-settings" onSubmit={event => { event.preventDefault(); onStart() }}>
    <p>每轮八小节，点口琴图上的对应音高作答。</p>
    <div className="sight-reading-fields">
      {hasModal ? <div className="sight-reading-key-field">
        <span>调</span>
        <button type="button" className="sight-reading-key-button" aria-label={`选择调性，当前 ${keyName}`} aria-haspopup="dialog"
          onClick={() => openKeySelectionDialog(keyDialog.current)}>{keyName}</button>
        <KeySelectionDialog dialogRef={keyDialog} selectedKey={keyIndex} onSelect={chooseKey} />
      </div> : <label>调
        <select value={keyIndex} onChange={event => chooseKey(Number(event.target.value))}>
          {TRANSPOSE_KEYS.map((name, index) => <option value={index} key={name}>{name}</option>)}
        </select>
      </label>}
      <label>孔位
        <select value={settings.firstHole} onChange={event => onChange({ ...settings, firstHole: SIGHT_READING_FIRST_HOLES[event.target.selectedIndex]! })}>
          {SIGHT_READING_FIRST_HOLES.map(hole => <option value={hole} key={hole}>{hole}–{SIGHT_READING_LAST_HOLE} 孔</option>)}
        </select>
      </label>
      <label>音色
        <select value={tone} onChange={event => onToneChange(PLAYBACK_TONES[event.target.selectedIndex]!.value)}>
          {PLAYBACK_TONES.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label>读谱方式
        <select value={labelMode} onChange={event => onLabelChange(event.target.value === 'fixed' ? 'fixed' : 'movable')}>
          <option value="movable">首调 1–7</option>
          <option value="fixed">固定调 C–B</option>
        </select>
      </label>
    </div>
    <RhythmSettings selected={settings.rhythms} hasModal={hasModal} onConfirm={rhythms => onChange({ ...settings, rhythms })} />
    <button className="sight-reading-primary" type="submit">开始练习</button>
  </form>
}

function RhythmSettings({ selected, hasModal, onConfirm }: {
  selected: SightReadingSettings['rhythms']
  hasModal: boolean
  onConfirm: (rhythms: SightReadingSettings['rhythms']) => void
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState(selected)
  const [fallbackOpen, setFallbackOpen] = useState(false)
  useEffect(() => {
    if (fallbackOpen) dialog.current?.querySelector('input')?.focus()
  }, [fallbackOpen])

  const open = () => {
    setDraft(selected)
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

  return <div className="sight-reading-rhythm" data-fallback-open={fallbackOpen || undefined}>
    <button type="button" className="sight-reading-rhythm-button" ref={trigger} aria-haspopup="dialog" aria-controls={id} onClick={open}>
      复杂节奏 <small>{selected.length ? `已选 ${selected.length} 项` : '仅四分音符'}</small>
    </button>
    <dialog ref={dialog} id={id} className="sight-reading-rhythm-dialog" role="dialog" aria-labelledby={`${id}-title`}
      open={fallbackOpen || undefined} aria-modal={fallbackOpen || undefined} onKeyDown={event => {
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
      <h2 id={`${id}-title`}>复杂节奏</h2>
      <div className="sight-reading-rhythm-options">
        {SIGHT_READING_RHYTHMS.map(({ value, label }) => <label key={value}>
          <input type="checkbox" checked={draft.includes(value)} onChange={event => {
            setDraft(event.target.checked ? [...draft, value] : draft.filter(rhythm => rhythm !== value))
          }} />
          {label}
        </label>)}
      </div>
      <div className="sight-reading-rhythm-actions">
        <button type="button" onClick={close}>取消</button>
        <button type="button" className="sight-reading-primary" onClick={() => { onConfirm(draft); close() }}>确认</button>
      </div>
    </dialog>
  </div>
}

function ReadingStaff({ round, activeIndex, retrying, onReady }: {
  round: SightReadingRound
  activeIndex: number
  retrying: boolean
  onReady: () => void
}) {
  const paper = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [notes, setNotes] = useState<SVGGElement[]>([])
  const score = useMemo(() => parseM3NDocument(round.source), [round.source])

  useEffect(() => {
    const host = paper.current!
    let active = true
    void import('@m3n/score-renderer/staff').then(async ({ prepareStaffScoreForRows }) => {
      if (!active) return
      const render = await prepareStaffScoreForRows(score, 4, { interactive: false, pageMargin: 8, systemCjk: true })
      if (!active) return
      const pages = render(false)
      const engraved = new Map(pages.flatMap(svg => [...svg.querySelectorAll<SVGGElement>('g.note[id]')].map(note => [note.id, note] as const)))
      const { elements, notes } = compileScorePerformance(score)
      const elementsByBeat = new Map(elements.map(element => [element.start, element]))
      if (notes.length !== round.answers.length) throw new Error('练习音符数与答案数不符')
      // Only playback attacks take answers. Each tuplet slot has its own staff note.
      const targets = notes.map((note, index) => {
        const element = elementsByBeat.get(note.start)
        if (!element || note.pitch !== round.answers[index]!.midi) throw new Error('练习音符无法和谱面对齐')
        const { xmlId, tupletSlot } = element
        const target = engraved.get(tupletSlot === undefined ? xmlId : `${xmlId}-n${tupletSlot + 1}`)
        if (!target) throw new Error('练习音符无法和谱面对齐')
        return target
      })
      for (const svg of pages) {
        svg.setAttribute('aria-hidden', 'true')
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      }
      host.replaceChildren(...pages)
      setNotes(targets)
      setFailed(false)
      onReady()
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt, onReady, round.answers.length, score])

  useEffect(() => {
    for (const [index, note] of notes.entries()) {
      note.classList.toggle('sight-reading-current', index === activeIndex)
      note.classList.toggle('sight-reading-retry', index === activeIndex && retrying)
    }
  }, [activeIndex, notes, retrying])

  return <div className="sight-reading-paper" style={{ maxWidth: CONTINUOUS_READER_DISPLAY_MAXIMUM }}>
    <div ref={paper} role="img" aria-label="八小节练习谱" />
    {failed
      ? <div className="sight-reading-paper-status"><span role="alert">谱面加载失败。</span>
        <button type="button" onClick={() => { setFailed(false); setAttempt(current => current + 1) }}>重试</button></div>
      : !notes.length && <p className="sight-reading-paper-status" role="status">正在绘制谱面…</p>}
  </div>
}

function HarmonicaAnswers({ holes, notes, labelMode, disabled, onAnswer }: {
  holes: number[]
  notes: SightReadingHoleNote[]
  labelMode: SightReadingLabelMode
  disabled: boolean
  onAnswer: (answer: SightReadingAnswer) => void
}) {
  return <div className="sight-reading-harmonica" role="group" aria-label="半音阶口琴孔位"
    style={{ '--hole-count': holes.length } as CSSProperties}>
    {HARMONICA_ROWS.map(({ row, breath, pressed }) => <div className="sight-reading-harmonica-row" key={row}>
      {notes.filter(note => note.breath === breath && note.pressed === pressed).map(note => {
        const name = sightReadingAnswerLabel(note.answer, labelMode)
        const octave = sightReadingAnswerOctave(note.answer, labelMode)
        const label = `${actionLabel(note)}，${labelMode === 'fixed' ? `音名 ${name}${note.answer.octave}` : `唱名 ${name}${octaveDescription(octave)}`}`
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

type Progress = {
  index: number
  errors: number
  missed: number[]
  rejected?: SightReadingAnswer
  finishedAt?: number
}

function ReadingRound({ round, settings, labelMode, playNote, audioStatus, onSettings, onNext }: {
  round: Round
  settings: SightReadingSettings
  labelMode: SightReadingLabelMode
  playNote: (note: number) => void
  audioStatus?: 'loading' | 'error'
  onSettings: () => void
  onNext: () => void
}) {
  const [startedAt, setStartedAt] = useState<number>()
  const [progress, setProgress] = useState<Progress>({ index: 0, errors: 0, missed: [] })
  const [reviewIndex, setReviewIndex] = useState(0)
  const harmonica = useMemo(() => sightReadingHarmonica(settings), [settings])
  const { notes } = harmonica
  const heading = useRef<HTMLHeadingElement>(null)
  const { answers } = round.music
  const { index, errors, missed, rejected, finishedAt } = progress
  const locked = startedAt === undefined || finishedAt !== undefined
  const result = useMemo(() => startedAt === undefined || finishedAt === undefined ? undefined : {
    ...scoreSightReading(answers.length, errors, finishedAt - startedAt),
    number: round.number,
    missed: missed.map(index => ({ note: index + 1, answer: answers[index]! })),
  }, [answers, errors, finishedAt, missed, round.number, startedAt])

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [round.number])

  const startTimer = useCallback(() => {
    const now = performance.now()
    setStartedAt(current => current ?? now)
  }, [])
  const submit = useCallback((guess: SightReadingAnswer) => {
    if (locked) return
    const now = performance.now()
    playNote(guess.midi)
    setProgress(current => {
      const answer = answers[current.index]
      if (!answer) return current
      if (guess.midi !== answer.midi) {
        return { ...current, errors: current.errors + 1, rejected: guess,
          missed: current.missed.at(-1) === current.index ? current.missed : [...current.missed, current.index] }
      }
      const index = current.index + 1
      return { ...current, index, rejected: undefined, finishedAt: index === answers.length ? now : undefined }
    })
  }, [answers, locked, playNote])

  useEffect(() => {
    if (locked) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.target instanceof Element && event.target.closest('input:not([type="radio"]), textarea, select, [contenteditable="true"]')) return
      const key = event.key.toUpperCase()
      const targetMidi = answers[index]!.midi
      let note: SightReadingHoleNote | undefined
      for (const candidate of notes) {
        const label = labelMode === 'fixed' ? candidate.answer.name[0] : String(candidate.answer.degree)
        if (label === key && (!note || Math.abs(candidate.midi - targetMidi) < Math.abs(note.midi - targetMidi))) note = candidate
      }
      if (note) {
        event.preventDefault()
        submit(note.answer)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [answers, index, labelMode, locked, notes, submit])

  const keyLabel = displaySightReadingPitch(settings.key)
  const reviewed = result?.missed[reviewIndex]
  const formatAnswer = (answer: SightReadingAnswer) => labelMode === 'fixed' ? `${answer.name}${answer.octave}`
    : `${sightReadingAnswerLabel(answer, labelMode)}${octaveDescription(answer.movableOctave)}`
  const currentAnswer = answers[index]
  const wrongOctave = rejected && currentAnswer?.degree === rejected.degree
  return <div className="sight-reading-round-content">
    <div className="sight-reading-round">
      <div>
        <h2 tabIndex={-1} ref={heading}>第 {round.number} 轮</h2>
        <p>{keyLabel} 调 · {labelMode === 'fixed' ? '固定调' : `1 = ${keyLabel}`} · {settings.firstHole}–{SIGHT_READING_LAST_HOLE} 孔</p>
      </div>
      <button type="button" className="sight-reading-secondary" onClick={onSettings}>调整设置</button>
    </div>
    <ReadingStaff round={round.music} activeIndex={reviewed ? reviewed.note - 1 : index}
      retrying={!!rejected || !!reviewed} onReady={startTimer} />
    {result ? <ReadingResult result={result} formatAnswer={formatAnswer} onConfirm={onNext} reviewIndex={reviewIndex} onReview={setReviewIndex} /> : (
      <div className="sight-reading-input">
        <div className="sight-reading-progress">
          <progress aria-label="已读音符" value={index} max={answers.length} />
          <p role="status" data-incorrect={!!rejected}>
            {rejected ? `第 ${index + 1} 音 · ${wrongOctave ? '八度' : formatAnswer(rejected)}不对，再试一次` : `第 ${index + 1} 音／共 ${answers.length} 音`}
          </p>
        </div>
        {audioStatus && <p className="sight-reading-audio-status" role="status">
          {audioStatus === 'loading' ? '正在加载音色…' : '音色暂不可用，可点孔位重试。'}
        </p>}
        <HarmonicaAnswers holes={harmonica.holes} notes={notes} labelMode={labelMode} disabled={locked} onAnswer={submit} />
        <p className="sight-reading-shortcuts">{labelMode === 'fixed' ? '字母键 A–G' : '数字键 1–7'}按谱音区作答</p>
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
