import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parseKey, parseM3NDocument, scoreEventIds } from '@m3n/notation'
import { TopNav } from '../components/TopNav'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_RANGES,
  displaySightReadingPitch, generateSightReadingRound, scoreSightReading, sightReadingKeyLabel,
  type AnswerAccidental, type SightReadingAnswer, type SightReadingRound, type SightReadingSettings,
} from '../lib/sight-reading'
import '../styles/sight-reading.css'

const NEXT_ROUND_MS = 5_000
const DEGREES = [1, 2, 3, 4, 5, 6, 7]
const ACCIDENTALS = [
  { value: '', label: '调内', key: '=' },
  { value: '#', label: '升半音', key: '+' },
  { value: 'b', label: '降半音', key: '-' },
] as const

type Round = { number: number; music: SightReadingRound }
type RoundResult = ReturnType<typeof scoreSightReading> & {
  number: number
  missed: Array<{ note: number; answer: SightReadingAnswer }>
}

export function SightReadingPage() {
  const [settings, setSettings] = useState(DEFAULT_SIGHT_READING_SETTINGS)
  const [round, setRound] = useState<Round>()
  const [previous, setPrevious] = useState<RoundResult>()
  const nextRound = useCallback((result: RoundResult) => {
    setPrevious(result)
    setRound({ number: result.number + 1, music: generateSightReadingRound(settings) })
  }, [settings])

  return <main className="sight-reading-page">
    <TopNav />
    <section className="sight-reading" aria-labelledby="sight-reading-title">
      <h1 id="sight-reading-title">五线谱首调读谱</h1>
      {!round
        ? <ReadingSettings settings={settings} onChange={setSettings}
          onStart={() => setRound({ number: 1, music: generateSightReadingRound(settings) })} />
        : <ReadingRound key={round.number} round={round} settings={settings} previous={previous}
          onNext={nextRound} onSettings={() => { setRound(undefined); setPrevious(undefined) }} />}
    </section>
  </main>
}

function ReadingSettings({ settings, onChange, onStart }: {
  settings: SightReadingSettings
  onChange: (settings: SightReadingSettings) => void
  onStart: () => void
}) {
  return <form className="sight-reading-settings" onSubmit={event => { event.preventDefault(); onStart() }}>
    <p>每轮读四小节。从左到右，为每个音选出它在调内的唱名。</p>
    <div className="sight-reading-fields">
      <label>调性
        <select value={settings.key} onChange={event => onChange({ ...settings, key: event.target.value })}>
          <optgroup label="大调（主音是 1）">
            {SIGHT_READING_KEYS.major.map(key => <option value={key} key={key}>{sightReadingKeyLabel(key)}</option>)}
          </optgroup>
          <optgroup label="小调（主音是 6）">
            {SIGHT_READING_KEYS.minor.map(key => <option value={key} key={key}>{sightReadingKeyLabel(key)}</option>)}
          </optgroup>
        </select>
      </label>
      <label>音域
        <select value={settings.range} onChange={event => onChange({ ...settings, range: event.target.value as SightReadingSettings['range'] })}>
          {Object.entries(SIGHT_READING_RANGES).map(([value, range]) => <option value={value} key={value}>{range.label}</option>)}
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
        <span>临时升降号<small>先选相对调号的升降，再选数字</small></span>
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
  const [width, setWidth] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [notes, setNotes] = useState<SVGGElement[]>([])
  const score = useMemo(() => parseM3NDocument(round.source), [round.source])

  useEffect(() => {
    const host = paper.current!
    const updateWidth = () => setWidth(Math.max(320, Math.round(host.clientWidth)))
    updateWidth()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(updateWidth)
    observer?.observe(host)
    if (!observer) window.addEventListener('resize', updateWidth)
    return () => {
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', updateWidth)
    }
  }, [])

  useEffect(() => {
    if (!width) return
    const host = paper.current!
    let active = true
    void import('@m3n/score-renderer/staff').then(async ({ prepareStaffScore }) => {
      if (!active) return
      const render = await prepareStaffScore(score, { width, paged: false, interactive: false, pageMargin: 8, systemCjk: true })
      if (!active) return
      const pages = render(false)
      const engraved = new Map(pages.flatMap(svg => [...svg.querySelectorAll<SVGGElement>('g.note[id]')].map(note => [note.id, note] as const)))
      const targets = [...scoreEventIds(score)].filter(([event]) => event.kind === 'note').map(([, id]) => engraved.get(id))
      if (targets.length !== round.answers.length || targets.some(note => !note)) throw new Error('练习音符无法和谱面对齐')
      for (const svg of pages) svg.setAttribute('aria-hidden', 'true')
      host.replaceChildren(...pages)
      setNotes(targets as SVGGElement[])
      setFailed(false)
      onReady()
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt, onReady, round.answers.length, score, width])

  useEffect(() => {
    for (const [index, note] of notes.entries()) {
      note.classList.toggle('sight-reading-current', index === activeIndex)
      note.classList.toggle('sight-reading-retry', index === activeIndex && retrying)
    }
  }, [activeIndex, notes, retrying])

  return <div className="sight-reading-paper">
    <div ref={paper} role="img" aria-label="四小节练习谱" />
    {failed
      ? <div className="sight-reading-paper-status"><span role="alert">谱面加载失败。</span>
        <button type="button" onClick={() => { setFailed(false); setAttempt(current => current + 1) }}>重试</button></div>
      : !notes.length && <p className="sight-reading-paper-status" role="status">正在绘制谱面…</p>}
  </div>
}

function answerLabel(answer: SightReadingAnswer) {
  return `${displaySightReadingPitch(answer.accidental)}${answer.degree}`
}

type Progress = {
  index: number
  errors: number
  missed: number[]
  rejected?: SightReadingAnswer
  finishedAt?: number
}

function ReadingRound({ round, settings, previous, onSettings, onNext }: {
  round: Round
  settings: SightReadingSettings
  previous?: RoundResult
  onSettings: () => void
  onNext: (result: RoundResult) => void
}) {
  const [startedAt, setStartedAt] = useState<number>()
  const [progress, setProgress] = useState<Progress>({ index: 0, errors: 0, missed: [] })
  const [accidental, setAccidental] = useState<AnswerAccidental>('')
  const [reviewing, setReviewing] = useState(false)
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
    if (round.number === 1) heading.current?.focus({ preventScroll: true })
  }, [round.number])

  const startTimer = useCallback(() => {
    const now = performance.now()
    setStartedAt(current => current ?? now)
  }, [])
  const submit = useCallback((degree: number) => {
    if (locked) return
    const now = performance.now()
    const guess = { degree, accidental }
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
  }, [accidental, answers, locked])

  useEffect(() => {
    if (locked) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.target instanceof Element && event.target.closest('input:not([type="radio"]), textarea, select, [contenteditable="true"]')) return
      if (/^[1-7]$/.test(event.key)) {
        event.preventDefault()
        submit(Number(event.key))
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
  }, [locked, settings.accidentals, submit])

  useEffect(() => {
    if (!result || reviewing) return
    const timer = window.setTimeout(() => onNext(result), NEXT_ROUND_MS)
    return () => window.clearTimeout(timer)
  }, [onNext, result, reviewing])

  return <>
    <div className="sight-reading-round">
      <div>
        <h2 tabIndex={-1} ref={heading}>第 {round.number} 轮</h2>
        <p>{sightReadingKeyLabel(settings.key)} · {parseKey(settings.key).mode === 'm' ? '6' : '1'} = {displaySightReadingPitch(parseKey(settings.key).tonic)}</p>
      </div>
      <button type="button" className="sight-reading-secondary" onClick={onSettings}>调整设置</button>
    </div>
    <ReadingStaff round={round.music} activeIndex={index} retrying={!!rejected} onReady={startTimer} />
    <div className="sight-reading-input">
      <div className="sight-reading-progress">
        <progress aria-label="已读音符" value={index} max={answers.length} />
        <p role="status" data-incorrect={!!rejected}>
          {result ? '本轮完成' : rejected
            ? `第 ${index + 1} 音 · ${answerLabel(rejected)} 不对，再试一次`
            : `第 ${index + 1} 音／共 ${answers.length} 音`}
        </p>
      </div>
      {settings.accidentals && <fieldset className="sight-reading-accidentals" disabled={locked}>
        <legend>相对调号</legend>
        {ACCIDENTALS.map(choice => <label key={choice.key}>
          <input type="radio" name="sight-reading-accidental" value={choice.value} checked={accidental === choice.value}
            onChange={() => setAccidental(choice.value)} />
          <span>{choice.value ? displaySightReadingPitch(choice.value) : '—'} {choice.label}</span>
        </label>)}
      </fieldset>}
      <div className="sight-reading-degrees" role="group" aria-label="唱名">
        {DEGREES.map(degree => <button type="button" key={degree} disabled={locked} onClick={() => submit(degree)}>{degree}</button>)}
      </div>
      <p className="sight-reading-shortcuts">可用数字键 1–7{settings.accidentals && '，用 + / − / = 键切换变音'}</p>
    </div>
    {(result ?? previous) && <ReadingResult result={(result ?? previous)!} onReview={result ? setReviewing : undefined}
      onNext={result ? () => onNext(result) : undefined} reviewing={reviewing} />}
  </>
}

function ReadingResult({ result, onNext, onReview, reviewing }: {
  result: RoundResult
  onNext?: () => void
  onReview?: (value: boolean) => void
  reviewing: boolean
}) {
  return <section className="sight-reading-result" aria-labelledby="sight-reading-result-title">
    <div className="sight-reading-result-heading">
      <h2 id="sight-reading-result-title">第 {result.number} 轮得分</h2>
      {onNext && <button type="button" className="sight-reading-secondary" onClick={onNext}>下一轮</button>}
    </div>
    <dl>
      <div><dt>评分</dt><dd>{result.score} <small>/ 100</small></dd></div>
      <div><dt>错误率</dt><dd>{(result.errorRate * 100).toFixed(0)}<small>%</small></dd></div>
      <div><dt>平均用时</dt><dd>{result.secondsPerNote.toFixed(1)} <small>秒／音</small></dd></div>
    </dl>
    {result.missed.length > 0 && <details onToggle={event => onReview?.(event.currentTarget.open)}>
      <summary>复盘 {result.missed.length} 个错音</summary>
      <ul>{result.missed.map(({ note, answer }) => <li key={note}>第 {note} 音 · {answerLabel(answer)}</li>)}</ul>
    </details>}
    {onNext && <p className="sight-reading-next-message">{reviewing ? '合上错音后继续自动出题' : '5 秒后自动开始下一轮'}</p>}
  </section>
}
