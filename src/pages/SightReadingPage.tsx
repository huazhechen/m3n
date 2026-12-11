import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parseKey, parseM3NDocument, scoreEventIds } from '@m3n/notation'
import { PLAYBACK_TONES, type PlaybackTone } from '@m3n/score-renderer/tones'
import { TopNav } from '../components/TopNav'
import { useNotePlayback } from '../hooks/useNotePlayback'
import { harmonicaActionId } from '../lib/harmonica-diagram'
import { actionLabel } from '../lib/harmonica-scales'
import { SIGHT_READING_HOLES, sightReadingAnswerLabel, sightReadingHarmonicaNotes, type SightReadingLabelMode } from '../lib/harmonica-sight-reading'
import { CONTINUOUS_READER_DISPLAY_MAXIMUM } from '../lib/renderer-settings'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LEDGER_LINES,
  displaySightReadingPitch, generateSightReadingRound, scoreSightReading, sightReadingKeyLabel,
  type AnswerAccidental, type SightReadingAnswer, type SightReadingRound, type SightReadingSettings,
} from '../lib/sight-reading'
import '../styles/sight-reading.css'

const ACCIDENTALS = [
  { value: '', label: '调内', key: '=' },
  { value: '#', label: '升半音', key: '+' },
  { value: 'b', label: '降半音', key: '-' },
] as const
const HARMONICA_ROWS = [
  { breath: 'blow', pressed: true, label: '按吹', row: 1 },
  { breath: 'blow', pressed: false, label: '吹', row: 2 },
  { breath: 'draw', pressed: false, label: '吸', row: 4 },
  { breath: 'draw', pressed: true, label: '按吸', row: 5 },
] as const
type HarmonicaNote = ReturnType<typeof sightReadingHarmonicaNotes>[number]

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
    <section className={`sight-reading${round ? ' sight-reading-session' : ''}`} aria-labelledby="sight-reading-title">
      <h1 id="sight-reading-title">五线谱视奏</h1>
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
  return <form className="sight-reading-settings" onSubmit={event => { event.preventDefault(); onStart() }}>
    <p>每轮八小节，点口琴图上的调内音作答。</p>
    <div className="sight-reading-fields">
      <label>调性
        <select value={settings.key} onChange={event => onChange({ ...settings, key: event.target.value })}>
          <optgroup label={labelMode === 'movable' ? '大调（主音是 1）' : '大调'}>
            {SIGHT_READING_KEYS.major.map(key => <option value={key} key={key}>{sightReadingKeyLabel(key)}</option>)}
          </optgroup>
          <optgroup label={labelMode === 'movable' ? '小调（主音是 6）' : '小调'}>
            {SIGHT_READING_KEYS.minor.map(key => <option value={key} key={key}>{sightReadingKeyLabel(key)}</option>)}
          </optgroup>
        </select>
      </label>
      <label>音域
        <select value={settings.ledgerLines} onChange={event => onChange({ ...settings, ledgerLines: SIGHT_READING_LEDGER_LINES[event.target.selectedIndex]! })}>
          {SIGHT_READING_LEDGER_LINES.map(lines => <option value={lines} key={lines}>{lines === 0 ? '仅谱表内' : `上下各加 ${lines} 线`}</option>)}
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
    <div className="sight-reading-options">
      <label>
        <input type="checkbox" checked={settings.complexRhythm} onChange={event => onChange({ ...settings, complexRhythm: event.target.checked })} />
        <span>复杂节奏<small>加入八分、十六分、附点或休止符</small></span>
      </label>
      <label>
        <input type="checkbox" checked={settings.accidentals} onChange={event => onChange({ ...settings, accidentals: event.target.checked })} />
        <span>临时升降号<small>先选相对调号的升降，再点孔位</small></span>
      </label>
    </div>
    <button className="sight-reading-primary" type="submit">开始练习</button>
  </form>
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
      const targets = [...scoreEventIds(score)].filter(([event]) => event.kind === 'note').map(([, id]) => engraved.get(id))
      if (targets.length !== round.answers.length || targets.some(note => !note)) throw new Error('练习音符无法和谱面对齐')
      for (const svg of pages) {
        svg.setAttribute('aria-hidden', 'true')
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      }
      host.replaceChildren(...pages)
      setNotes(targets as SVGGElement[])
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

function HarmonicaAnswers({ notes, labelMode, disabled, onAnswer }: {
  notes: HarmonicaNote[]
  labelMode: SightReadingLabelMode
  disabled: boolean
  onAnswer: (note: HarmonicaNote) => void
}) {
  return <div className="sight-reading-harmonica" role="group" aria-label="8 孔半音阶口琴音阶图">
    {HARMONICA_ROWS.map(({ label, row, breath, pressed }) => <div className="sight-reading-harmonica-row" key={row}>
      <span className="sight-reading-hole-label" aria-hidden="true" style={{ gridRow: row }}>{label}</span>
      {notes.filter(note => note.breath === breath && note.pressed === pressed).map(note => {
        const label = `${actionLabel(note)}，${labelMode === 'fixed' ? '音名' : '唱名'} ${note.label}${note.octave ? `（${note.octave > 0 ? '高' : '低'}${Math.abs(note.octave)}个八度）` : ''}`
        return <button type="button" key={harmonicaActionId(note)} className="sight-reading-hole-note" disabled={disabled}
          style={{ gridRow: row, gridColumn: note.hole + 1 }} data-degree={note.degree}
          aria-label={label} title={label} onClick={() => onAnswer(note)}>
          <span>{note.label}</span>
          {note.octave !== 0 && <span className="sight-reading-octave" data-high={note.octave > 0} aria-hidden="true">{'•'.repeat(Math.abs(note.octave))}</span>}
        </button>
      })}
    </div>)}
    <div className="sight-reading-holes" aria-hidden="true">
      {SIGHT_READING_HOLES.map(hole => <span key={hole}>{hole}</span>)}
    </div>
  </div>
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
  const [accidental, setAccidental] = useState<AnswerAccidental>('')
  const [reviewIndex, setReviewIndex] = useState(0)
  const notes = useMemo(() => sightReadingHarmonicaNotes(settings.key, labelMode), [settings.key, labelMode])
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
  const submit = useCallback(({ degree, midi }: HarmonicaNote) => {
    if (locked) return
    const now = performance.now()
    const guess = { degree, accidental }
    playNote(midi + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0))
    setProgress(current => {
      const answer = answers[current.index]
      if (!answer) return current
      if (degree !== answer.degree || accidental !== answer.accidental) {
        return { ...current, errors: current.errors + 1, rejected: guess,
          missed: current.missed.at(-1) === current.index ? current.missed : [...current.missed, current.index] }
      }
      const index = current.index + 1
      return { ...current, index, rejected: undefined, finishedAt: index === answers.length ? now : undefined }
    })
    setAccidental('')
  }, [accidental, answers, locked, playNote])

  useEffect(() => {
    if (locked) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.target instanceof Element && event.target.closest('input:not([type="radio"]), textarea, select, [contenteditable="true"]')) return
      const key = event.key.toUpperCase()
      const note = notes.find(note => (labelMode === 'fixed' ? note.label[0] : note.label) === key)
      if (note) {
        event.preventDefault()
        submit(note)
      } else if (settings.accidentals) {
        const choice = ACCIDENTALS.find(choice => choice.key === event.key)
        if (choice) {
          event.preventDefault()
          setAccidental(choice.value)
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [labelMode, locked, notes, settings.accidentals, submit])

  const { mode, tonic } = parseKey(settings.key)
  const reviewed = result?.missed[reviewIndex]
  const formatAnswer = (answer: SightReadingAnswer) => sightReadingAnswerLabel(answer, settings.key, labelMode)
  return <div className="sight-reading-round-content">
    <div className="sight-reading-round">
      <div>
        <h2 tabIndex={-1} ref={heading}>第 {round.number} 轮</h2>
        <p>{sightReadingKeyLabel(settings.key)} · {labelMode === 'fixed' ? '固定调' : `${mode === 'm' ? '6' : '1'} = ${displaySightReadingPitch(tonic)}`}</p>
      </div>
      <button type="button" className="sight-reading-secondary" onClick={onSettings}>调整设置</button>
    </div>
    <ReadingStaff round={round.music} activeIndex={reviewed ? reviewed.note - 1 : index}
      retrying={!!rejected || !!reviewed} onReady={startTimer} />
    {result ? <ReadingResult result={result} formatAnswer={formatAnswer} onConfirm={onNext} reviewIndex={reviewIndex} onReview={setReviewIndex} /> : (
      <div className="sight-reading-input">
        <div className="sight-reading-response" data-accidentals={settings.accidentals}>
          <div>
            <div className="sight-reading-progress">
              <progress aria-label="已读音符" value={index} max={answers.length} />
              <p role="status" data-incorrect={!!rejected}>
                {rejected ? `第 ${index + 1} 音 · ${formatAnswer(rejected)} 不对，再试一次` : `第 ${index + 1} 音／共 ${answers.length} 音`}
              </p>
            </div>
            {audioStatus && <p className="sight-reading-audio-status" role="status">
              {audioStatus === 'loading' ? '正在加载音色…' : '音色暂不可用，可点孔位重试。'}
            </p>}
          </div>
          {settings.accidentals && <fieldset className="sight-reading-accidentals" aria-label="相对调号" disabled={locked}>
            {ACCIDENTALS.map(choice => <label key={choice.key}>
              <input type="radio" name="sight-reading-accidental" value={choice.value} checked={accidental === choice.value}
                onChange={() => setAccidental(choice.value)} />
              <span>{choice.value ? displaySightReadingPitch(choice.value) : '—'} {choice.label}</span>
            </label>)}
          </fieldset>}
        </div>
        <HarmonicaAnswers notes={notes} labelMode={labelMode} disabled={locked} onAnswer={submit} />
        <p className="sight-reading-shortcuts">{labelMode === 'fixed' ? '可用字母键 A–G' : '可用数字键 1–7'}{settings.accidentals && '，用 + / − / = 键切换变音'}</p>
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
