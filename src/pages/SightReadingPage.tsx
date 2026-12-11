import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { compileScorePerformance, parseM3NDocument, type PerformanceNote } from '@m3n/notation'
import { PLAYBACK_TONES, type PlaybackTone } from '@m3n/score-renderer/tones'
import { KeySelectionDialog } from '../components/KeySelectionDialog'
import { TopNav } from '../components/TopNav'
import { useNotePlayback } from '../hooks/useNotePlayback'
import { harmonicaActionId } from '../lib/harmonica-diagram'
import { actionLabel } from '../lib/harmonica-scales'
import { sightReadingAnswerLabel, sightReadingAnswerOctave, sightReadingHarmonica, type SightReadingHoleNote, type SightReadingLabelMode } from '../lib/harmonica-sight-reading'
import { CONTINUOUS_READER_DISPLAY_MAXIMUM } from '../lib/renderer-settings'
import { createSightReadingCursor } from '../lib/sight-reading-cursor'
import { keyPitchClass, openKeySelectionDialog, TRANSPOSE_KEYS } from '../lib/transpose-key'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LAST_HOLES, SIGHT_READING_RHYTHMS, SIGHT_READING_TEMPOS,
  displaySightReadingPitch, generateSightReadingRound, scoreSightReading, startTimedSightReading,
  type SightReadingAnswer, type SightReadingProgress, type SightReadingRound, type SightReadingSettings,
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
    <div className="sight-reading-fields">
      <ReadingSettingField label="调式" dialog={hasModal && <KeySelectionDialog dialogRef={keyDialog} originalKey={DEFAULT_SIGHT_READING_SETTINGS.key} selectedKey={keyIndex} onSelect={chooseKey} />}>
        {hasModal ? <button type="button" aria-label={`调式，当前 ${keyName}`} aria-haspopup="dialog"
          onClick={() => openKeySelectionDialog(keyDialog.current)}>{keyName}</button>
          : <select value={keyIndex} onChange={event => chooseKey(Number(event.target.value))}>
            {TRANSPOSE_KEYS.map((name, index) => <option value={index} key={name}>{name}</option>)}
          </select>}
      </ReadingSettingField>
      <ReadingSettingField label="读谱">
        <select value={labelMode} onChange={event => onLabelChange(event.target.value === 'fixed' ? 'fixed' : 'movable')}>
          <option value="movable">首调</option>
          <option value="fixed">固定调</option>
        </select>
      </ReadingSettingField>
      <ReadingSettingField label="孔位">
        <select value={settings.lastHole} onChange={event => onChange({ ...settings, lastHole: SIGHT_READING_LAST_HOLES[event.target.selectedIndex]! })}>
          {SIGHT_READING_LAST_HOLES.map(hole => <option value={hole} key={hole}>1–{hole}</option>)}
        </select>
      </ReadingSettingField>
      <RhythmSettings selected={settings.rhythms} hasModal={hasModal} onConfirm={rhythms => onChange({ ...settings, rhythms })} />
      <ReadingSettingField label="速度">
        <select value={settings.tempo} onChange={event => onChange({ ...settings, tempo: SIGHT_READING_TEMPOS[event.target.selectedIndex]! })}>
          {SIGHT_READING_TEMPOS.map(tempo => <option key={tempo} value={tempo}>{tempo === 'free' ? '自由' : `${tempo} BPM`}</option>)}
        </select>
      </ReadingSettingField>
      <ReadingSettingField label="音色">
        <select value={tone} onChange={event => onToneChange(PLAYBACK_TONES[event.target.selectedIndex]!.value)}>
          {PLAYBACK_TONES.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
      </ReadingSettingField>
    </div>
    <button className="sight-reading-primary" type="submit">开始练习</button>
  </form>
}

function ReadingSettingField({ label, children, dialog, fallbackOpen }: {
  label: string
  children: ReactNode
  dialog?: ReactNode
  fallbackOpen?: boolean
}) {
  const Field = dialog ? 'div' : 'label'
  return <Field className="sight-reading-field" data-fallback-open={fallbackOpen || undefined}>
    <span>{label}</span>
    <span className="sight-reading-setting-value">{children}</span>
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
  const [draft, setDraft] = useState(selected)
  const [fallbackOpen, setFallbackOpen] = useState(false)
  const selectedOptions = SIGHT_READING_RHYTHMS.filter(option => selected.includes(option.value))
  const description = ['四分音符', ...selectedOptions.map(option => option.label)].join('、')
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

  return <ReadingSettingField label="节奏" fallbackOpen={fallbackOpen} dialog={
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
      <h2 id={`${id}-title`}>节奏</h2>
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
  }>
    <button type="button" ref={trigger} aria-label={`节奏，${description}`} title={description} aria-haspopup="dialog" aria-controls={id} onClick={open}>
      {['4', ...selectedOptions.map(option => option.shortLabel)].join('+')}
    </button>
  </ReadingSettingField>
}

type ReadingCursor = ReturnType<typeof createSightReadingCursor>

function ReadingStaff({ round, reviewNoteIndex, progress, timed, onReady }: {
  round: SightReadingRound
  reviewNoteIndex?: number
  progress: SightReadingProgress
  timed: boolean
  onReady: (notes: readonly PerformanceNote[], cursor?: ReadingCursor) => void
}) {
  const paper = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [noteGroups, setNoteGroups] = useState<SVGGElement[][]>([])
  const score = useMemo(() => parseM3NDocument(round.source), [round.source])

  useEffect(() => {
    const host = paper.current!
    let active = true
    void import('@m3n/score-renderer/staff').then(async ({ prepareStaffScoreForRows }) => {
      if (!active) return
      const render = await prepareStaffScoreForRows(score, 4, { interactive: timed, pageMargin: 8, systemCjk: true })
      if (!active) return
      const pages = render(false)
      const engraved = new Map(pages.flatMap(svg => [...svg.querySelectorAll<SVGGElement>('g.note[id]')].map(note => [note.id, note] as const)))
      const { elements, notes } = compileScorePerformance(score)
      if (notes.length !== round.answers.length) throw new Error('练习音符数与答案数不符')
      const attackIndexes = new Map(notes.map((note, index) => [note.start, index]))
      const groups: SVGGElement[][] = notes.map(() => [])
      let attackIndex = -1
      // Tuplet slots have separate attacks. Tied continuations share the attack's feedback.
      for (const { start, xmlId, tupletSlot } of elements) {
        const target = engraved.get(tupletSlot === undefined ? xmlId : `${xmlId}-n${tupletSlot + 1}`)
        const attack = attackIndexes.get(start)
        if (attack !== undefined) {
          if (!target || notes[attack]!.pitch !== round.answers[attack]!.midi) throw new Error('练习音符无法和谱面对齐')
          attackIndex = attack
        }
        if (target && attackIndex >= 0) groups[attackIndex]!.push(target)
      }
      if (groups.some(group => !group.length)) throw new Error('练习音符无法和谱面对齐')
      for (const svg of pages) {
        svg.setAttribute('aria-hidden', 'true')
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      }
      host.replaceChildren(...pages)
      const cursor = timed ? createSightReadingCursor(groups.map(group => group[0]!)) : undefined
      setNoteGroups(groups)
      setFailed(false)
      onReady(notes, cursor)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt, onReady, round.answers, score, timed])

  useEffect(() => {
    const missed = new Set(progress.missed)
    for (const [index, group] of noteGroups.entries()) {
      const current = index === progress.index
      const wrong = missed.has(index) || (current && progress.rejected !== undefined)
      const correct = index < progress.index || (current && progress.accepted) || (progress.acceptedNext && index === progress.index + 1)
      const feedback = wrong ? 'incorrect' : correct ? 'correct' : current ? 'current' : undefined
      group[0]!.classList.toggle('sight-reading-current', current)
      for (const note of group) {
        if (feedback) note.dataset.noteFeedback = feedback
        else delete note.dataset.noteFeedback
      }
    }
  }, [noteGroups, progress])

  useEffect(() => {
    if (reviewNoteIndex === undefined) return
    const head = noteGroups[reviewNoteIndex]?.[0]?.querySelector<SVGGElement>('.notehead')
    const glyph = head?.querySelector<SVGGElement>('[data-m3n-glyph]')
    if (!head || !glyph) return
    const headMatrix = head.getCTM()
    const glyphMatrix = glyph.getCTM()
    if (!headMatrix || !glyphMatrix) return
    const { x, width } = head.getBBox()
    // The glyph's origin is at the note's pitch. SVG text bounds include the font's ascenders and descenders.
    const y = headMatrix.inverse().multiply(glyphMatrix).f
    const ring = head.ownerDocument.createElementNS(head.namespaceURI, 'ellipse')
    ring.setAttribute('class', 'sight-reading-review-ring')
    ring.setAttribute('aria-hidden', 'true')
    ring.setAttribute('cx', String(x + width / 2))
    ring.setAttribute('cy', String(y))
    ring.setAttribute('rx', String(width * .85))
    ring.setAttribute('ry', String(width * .75))
    head.prepend(ring)
    return () => ring.remove()
  }, [noteGroups, reviewNoteIndex])

  return <div className="sight-reading-paper" style={{ maxWidth: CONTINUOUS_READER_DISPLAY_MAXIMUM }}>
    <div ref={paper} className="sight-reading-score" role="img" aria-label="八小节练习谱" />
    {failed
      ? <div className="sight-reading-paper-status"><span role="alert">谱面加载失败。</span>
        <button type="button" onClick={() => { setFailed(false); setAttempt(current => current + 1) }}>重试</button></div>
      : !noteGroups.length && <p className="sight-reading-paper-status" role="status">正在绘制谱面…</p>}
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

function ReadingRound({ round, settings, labelMode, playNote, audioStatus, onSettings, onNext }: {
  round: Round
  settings: SightReadingSettings
  labelMode: SightReadingLabelMode
  playNote: (note: number) => void
  audioStatus?: 'loading' | 'error'
  onSettings: () => void
  onNext: () => void
}) {
  const { tempo } = settings
  const [ready, setReady] = useState(false)
  const [startedAt, setStartedAt] = useState<number>()
  const [progress, setProgress] = useState<SightReadingProgress>({ index: 0, errors: 0, missed: [] })
  const timing = useRef<{ notes: readonly PerformanceNote[]; cursor: ReadingCursor; clock?: ReturnType<typeof startTimedSightReading> }>(undefined)
  const [reviewIndex, setReviewIndex] = useState(0)
  const harmonica = useMemo(() => sightReadingHarmonica(settings), [settings])
  const { notes } = harmonica
  const heading = useRef<HTMLHeadingElement>(null)
  const { answers } = round.music
  const { index, errors, missed, rejected, accepted, finishedAt } = progress
  const locked = !ready || finishedAt !== undefined
  const result = useMemo(() => startedAt === undefined || finishedAt === undefined ? undefined : {
    ...scoreSightReading(answers.length, errors, finishedAt - startedAt, tempo),
    number: round.number,
    missed: missed.map(index => ({ note: index + 1, answer: answers[index]! })),
  }, [answers, errors, finishedAt, missed, round.number, startedAt, tempo])

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [round.number])

  const prepareRound = useCallback((notes: readonly PerformanceNote[], cursor?: ReadingCursor) => {
    if (cursor) {
      timing.current = { notes, cursor }
      cursor.show(0, 0)
    } else setStartedAt(performance.now())
    setReady(true)
  }, [])

  const syncTimedProgress = useCallback((now: number) => {
    const timed = timing.current
    if (!timed?.clock) return
    const { clock, cursor } = timed
    const before = clock.progress
    const current = clock.advance(now)
    if (current !== before) setProgress(current)
    if (current.finishedAt === undefined) cursor.show(current.index, clock.fraction(now))
    else cursor.clear()
    return current
  }, [])

  useEffect(() => {
    if (locked || startedAt === undefined || tempo === 'free') return
    const draw = () => {
      const current = syncTimedProgress(performance.now())
      if (current && current.finishedAt === undefined) frame = requestAnimationFrame(draw)
    }
    let frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [locked, startedAt, syncTimedProgress, tempo])

  const submit = useCallback((guess: SightReadingAnswer, now = performance.now()) => {
    if (locked) return
    const timed = timing.current
    if (tempo !== 'free' && timed) {
      if (!timed.clock) {
        timed.clock = startTimedSightReading(timed.notes, tempo, now)
        setStartedAt(now)
      }
      const current = syncTimedProgress(now)!
      if (current.finishedAt !== undefined) return
      playNote(guess.midi)
      const updated = timed.clock.answer(guess.midi, now)
      if (updated !== current) setProgress(updated)
      return
    }
    playNote(guess.midi)
    setProgress(current => {
      const answer = answers[current.index]
      if (!answer) return current
      const missed = guess.midi === answer.midi ? current.missed : [...current.missed, current.index]
      const index = current.index + 1
      return { ...current, index, missed, errors: missed.length, finishedAt: index === answers.length ? now : undefined }
    })
  }, [answers, locked, playNote, syncTimedProgress, tempo])

  useEffect(() => {
    if (locked) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.target instanceof Element && event.target.closest('input:not([type="radio"]), textarea, select, [contenteditable="true"]')) return
      const key = event.key.toUpperCase()
      const now = performance.now()
      const currentIndex = syncTimedProgress(now)?.index ?? index
      const targetMidi = timing.current?.clock?.earlyPitch(now) ?? answers[currentIndex]?.midi
      if (targetMidi === undefined) return
      let note: SightReadingHoleNote | undefined
      for (const candidate of notes) {
        const label = labelMode === 'fixed' ? candidate.answer.name[0] : String(candidate.answer.degree)
        if (label === key && (!note || Math.abs(candidate.midi - targetMidi) < Math.abs(note.midi - targetMidi))) note = candidate
      }
      if (note) {
        event.preventDefault()
        submit(note.answer, now)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [answers, index, labelMode, locked, notes, submit, syncTimedProgress])

  const keyLabel = displaySightReadingPitch(settings.key)
  const reviewed = result?.missed[reviewIndex]
  const formatAnswer = (answer: SightReadingAnswer) => labelMode === 'fixed' ? `${answer.name}${answer.octave}`
    : `${sightReadingAnswerLabel(answer, labelMode)}${octaveDescription(answer.movableOctave)}`
  const currentAnswer = answers[index]
  const rejectedAnswer = notes.find(note => note.midi === rejected)?.answer
  const wrongOctave = rejectedAnswer && currentAnswer?.degree === rejectedAnswer.degree
  return <div className="sight-reading-round-content">
    <div className="sight-reading-round">
      <div>
        <h2 tabIndex={-1} ref={heading}>第 {round.number} 轮</h2>
        <p>{keyLabel} 调 · {labelMode === 'fixed' ? '固定调' : `1 = ${keyLabel}`} · 1–{settings.lastHole} 孔
          {tempo !== 'free' && ` · ${tempo} BPM`}</p>
      </div>
      <button type="button" className="sight-reading-secondary" onClick={onSettings}>调整设置</button>
    </div>
    <ReadingStaff round={round.music} reviewNoteIndex={reviewed ? reviewed.note - 1 : undefined} timed={tempo !== 'free'}
      progress={progress} onReady={prepareRound} />
    {result ? <ReadingResult result={result} formatAnswer={formatAnswer} onConfirm={onNext} reviewIndex={reviewIndex} onReview={setReviewIndex} /> : (
      <div className="sight-reading-input">
        <div className="sight-reading-progress">
          <progress aria-label="已读音符" value={index} max={answers.length} />
          <p role="status" data-incorrect={rejected !== undefined}>
            {tempo !== 'free' && startedAt === undefined ? '按孔位开始作答'
              : rejectedAnswer ? `第 ${index + 1} 音 · ${wrongOctave ? '八度' : formatAnswer(rejectedAnswer)}不对，再试一次`
              : `第 ${index + 1} 音／共 ${answers.length} 音${accepted ? ' · 已答对' : ''}`}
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
