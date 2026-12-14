import { earLevels, earPitch, earQuestion, meters, readPracticeOptions } from '../lib/ear-exercise'
import { scoreScale, scoreAnswer, practiceMeasures, scoreExercise, scoreHarmonica, rhythmTempo, type PracticeScore } from '../lib/score-practice'
import { useLocation, useNavigate } from 'react-router-dom'
import { SightReadingHistory } from '../components/SightReadingHistory'
import { SightReadingRecorder, type NoteDetail, type PracticeInput, type PracticeNote } from '../lib/sight-reading-history'
import { historyStores } from '../lib/sight-reading-history-storage'
import { SIGHT_READING_MINIMUM_LEVEL } from '../lib/sight-reading-pitch'
import { useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { PerformanceNote } from '@m3n/notation'
import type { StartupBeat } from '@m3n/score-renderer/startup-cue'
import { KeySelectionDialog } from '../components/KeySelectionDialog'
import { SightReadingStaff } from '../components/SightReadingStaff'
import { NavActionIcon, TopNav } from '../components/TopNav'
import { useNotePlayback } from '../hooks/useNotePlayback'
import { createSightReadingAudioContext, useSightReadingMicrophone } from '../hooks/useSightReadingMicrophone'
import { harmonicaActionId } from '../lib/harmonica-diagram'
import { actionLabel } from '../lib/harmonica-scales'
import { isFixedSightReadingLabel, SIGHT_READING_LABEL_MODES, sightReadingAnswerLabel, sightReadingAnswerOctave, sightReadingHarmonica, sightReadingSequentialLabels,
  type SightReadingHoleNote, type SightReadingLabelMode } from '../lib/harmonica-sight-reading'
import { readSightReadingPreferences, writeSightReadingPreferences, type SightReadingPreferences } from '../lib/sight-reading-preferences'
import { playPracticeTap, startPracticeClicks, startSightReadingCountIn } from '../lib/sight-reading-count-in'
import type { SightReadingSheet } from '../lib/sight-reading-sheet'
import { keyPitchClass, openKeySelectionDialog, TRANSPOSE_KEYS } from '../lib/transpose-key'
import {
  DEFAULT_SIGHT_READING_SETTINGS, SIGHT_READING_KEYS, SIGHT_READING_LAST_HOLES, SIGHT_READING_RHYTHM_LEVELS, SIGHT_READING_TEMPOS,
  createRhythmExercise, createSightReadingStream, displaySightReadingPitch, generateSightReadingRound, matchesSightReadingPitch, scoreSightReading, sightReadingButtonPitches, sightReadingRangeLabel, startTimedSightReading,
  type SightReadingAnswer, type SightReadingProgress, type SightReadingRound, type SightReadingSettings,
} from '../lib/sight-reading'
import '../styles/sight-reading.css'

const HARMONICA_ROWS = [
  { breath: 'blow', pressed: true, row: 1 },
  { breath: 'blow', pressed: false, row: 2 },
  { breath: 'draw', pressed: false, row: 4 },
  { breath: 'draw', pressed: true, row: 5 },
] as const

type Round = { rhythm: boolean; loop: boolean; number: number; music: SightReadingRound; more?: () => SightReadingRound }
type RoundResult = ReturnType<typeof scoreSightReading> & {
  number: number
  missed: Array<{ note: number; answer: SightReadingAnswer }>
}

export function SightReadingPage({ piece, title, onBack }: { piece?: PracticeScore; title?: string; onBack?: () => void } = {}) {
  const location = useLocation()
  const requestedMode = new URLSearchParams(location.search).get('mode')
  const [selectedMode, setMode] = useState<'reading' | 'rhythm' | 'ear'>(requestedMode === 'rhythm' || (!piece && requestedMode === 'ear') ? requestedMode : 'reading')
  const historyOpen = location.pathname.endsWith('/history')
  const mode = historyOpen ? (requestedMode === 'rhythm' || requestedMode === 'ear' ? requestedMode : 'reading') : selectedMode
  const modeQuery = mode === 'reading' ? '' : '?mode=' + mode
  const rhythm = mode === 'rhythm'
  const ear = mode === 'ear'
  const [listening, setListening] = useState(false)
  const [loop, setLoop] = useState(false)
  const count = useMemo(() => piece ? practiceMeasures(piece.score).length : 0, [piece])
  const [range, setRange] = useState([1, count])
  const [problem, setProblem] = useState('')
  const [preferences, setPreferences] = useState<SightReadingPreferences>(() => ({ ...readSightReadingPreferences(), ...readPracticeOptions() }))
  useEffect(() => {
    try { localStorage.setItem('m3n:practice-options', JSON.stringify({ ...preferences.ear, meter: preferences.meter })) } catch { /* Optional storage. */ }
  }, [preferences.ear, preferences.meter])
  const { labelMode, buttonLayout } = preferences
  const settings = useMemo(() => rhythm && !preferences.settings.rhythms.length
    ? { ...preferences.settings, rhythms: DEFAULT_SIGHT_READING_SETTINGS.rhythms }
    : preferences.settings, [preferences.settings, rhythm])
  const [tapTempo, setTapTempo] = useState(() => {
    try {
      const saved = SIGHT_READING_TEMPOS.find(value => value === Number(localStorage.getItem('m3n:rhythm-tempo')))
      if (saved) return rhythmTempo(saved)
    } catch { /* Storage is optional. */ }
    return rhythmTempo(settings.tempo)
  })
  const microphone = !rhythm && preferences.microphone
  const soundEnabled = !rhythm && preferences.soundEnabled
  const [round, setRound] = useState<Round>()
  const navigate = useNavigate()
  const audio = useNotePlayback('synth')
  const input = useSightReadingMicrophone()
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!historyOpen && !piece) void historyStores[mode].readPracticeHistory()
  }, [historyOpen, mode, piece])
  const startRound = (number: number) => {
    if (ear) {
      audio.prepare()
      setListening(true)
      return
    }
    const continuous = !piece && preferences.continuous
    const generate = rhythm ? createRhythmExercise(settings, continuous, preferences.meter) : continuous ? createSightReadingStream(settings) : () => generateSightReadingRound(settings)
    const more = continuous ? generate : undefined
    let music: SightReadingRound
    try {
      music = piece ? scoreExercise(piece, range[0]!, range[1]!, rhythm) : generate()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '无法准备所选小节')
      return
    }
    setProblem('')
    if (microphone) input.start()
    else if (soundEnabled) audio.prepare()
    setRound({ number, music, more, rhythm, loop })
  }
  const [roundExit, setRoundExit] = useState<{ label: string; onClick: () => void } | undefined>()
  const exitRound = () => {
    input.stop()
    audio.reset()
    setListening(false)
    setRound(undefined)
    setRoundExit(undefined)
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

  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current
    if (!node) return
    const root = document.documentElement
    const overflow = root.style.overflow
    root.style.overflow = 'hidden'
    if (node.showModal) node.showModal()
    else {
      node.dataset.fallback = 'true'
      node.setAttribute('open', '')
      node.querySelector('button')?.focus()
    }
    return () => {
      root.style.overflow = overflow
      node.close?.()
    }
  }, [])

  const exitButton = round && roundExit && <button type="button" className="action-button" aria-label={roundExit.label} title={roundExit.label} onClick={roundExit.onClick}><NavActionIcon action="back" /></button>
  const Container = piece ? 'section' : 'main'
  const content = <Container className="sight-reading-page" ref={page}>
    {piece ? <header className="performance-header">
      <h1 id="performance-title">{title} · 演奏</h1>
      {exitButton}
      <button type="button" className="action-button" aria-label="关闭演奏，返回乐谱" title="关闭演奏" onClick={onBack}><NavActionIcon action="close" /></button>
    </header> :
    <TopNav actions={historyOpen ? <button type="button" className="action-button" aria-label="返回练习" title="返回练习" onClick={() => navigate('/tools/sight-reading' + modeQuery)}><NavActionIcon action="back" /></button> : listening ? <button type="button" className="action-button" aria-label="结束练习" onClick={exitRound}><NavActionIcon action="back" /></button> : exitButton} />}
    <section data-settings={!round && !listening && !historyOpen || undefined} className={`sight-reading${round ? ' sight-reading-session' : ''}${historyOpen ? ' sight-reading-history-container' : ''}`} aria-label="五线谱视奏">
      {historyOpen ? <SightReadingHistory key={mode} preferences={{ ...preferences, mode, settings: rhythm ? { ...settings, tempo: tapTempo } : settings }} /> : listening
        ? <EarPractice preferences={preferences} audio={audio} />
        : !round
        ? <ReadingSettings rhythm={rhythm} ear={ear} onMode={setMode} tapTempo={tapTempo} onTapTempo={tempo => {
            setTapTempo(tempo)
            try { localStorage.setItem('m3n:rhythm-tempo', String(tempo)) } catch { /* Storage is optional. */ }
          }}
          selection={piece && <>
            {['起始小节', '结束小节'].map((label, i) => <ReadingSettingField key={label} label={label}>
              <select value={range[i]} onChange={event => {
                const n = Number(event.target.value)
                setRange(i ? [Math.min(range[0]!, n), n] : [n, Math.max(n, range[1]!)])
                setProblem('')
              }}>
                {Array.from({ length: count }, (_, j) => <option key={j} value={j + 1}>第 {j + 1} 小节</option>)}
              </select>
            </ReadingSettingField>)}
            <ReadingToggle label="循环演奏" checked={loop} onChange={setLoop} />
          </>} problem={problem} preferences={{ ...preferences, settings }} onChange={patch => setPreferences(current => ({ ...current, ...patch }))}
          onHistory={() => navigate('/tools/sight-reading/history' + modeQuery)} onStart={() => startRound(1)} />
        : <ReadingRound key={round.number} round={round} settings={settings} tapTempo={tapTempo} labelMode={labelMode} buttonLayout={buttonLayout}
          preferences={preferences} playNote={soundEnabled ? audio.play : () => {}} audioStatus={soundEnabled ? audio.status : undefined} microphone={microphone ? input : undefined}
          onNext={() => startRound(round.number + 1)} onSettings={exitRound} onExitAction={setRoundExit}
          onStopMicrophone={() => { input.stop(); setPreferences(current => ({ ...current, microphone: false })) }}
          onSwitchToButtons={() => { exitRound(); setPreferences(current => ({ ...current, microphone: false })) }} />}
    </section>
  </Container>
  return piece ? <dialog ref={dialog} className="performance-dialog" aria-modal="true" aria-labelledby="performance-title"
    onCancel={event => { event.preventDefault(); onBack?.() }}
    onKeyDown={event => { if (!dialog.current?.showModal && event.key === 'Escape') onBack?.() }}>
    {content}
  </dialog> : content
}

function ReadingSettings({ preferences, onChange, onStart, onHistory, selection, rhythm, ear, onMode, tapTempo, onTapTempo, problem }: {
  selection?: ReactNode
  rhythm: boolean
  ear: boolean
  onMode: (mode: 'reading' | 'rhythm' | 'ear') => void
  tapTempo: ReturnType<typeof rhythmTempo>
  onTapTempo: (tempo: ReturnType<typeof rhythmTempo>) => void
  problem: string
  preferences: SightReadingPreferences
  onChange: (patch: Partial<SightReadingPreferences>) => void
  onStart: () => void
  onHistory: () => void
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
    <div className="practice-kind" role="group" aria-label="练习内容">
      <button type="button" aria-pressed={!rhythm && !ear} onClick={() => onMode('reading')}>视奏</button>
      <button type="button" aria-pressed={rhythm} onClick={() => onMode('rhythm')}>节奏</button>
      {!selection && <button type="button" aria-pressed={ear} onClick={() => onMode('ear')}>练耳</button>}
    </div>
    <div className="sight-reading-fields">
      {ear ? <>
        <ReadingSettingField label="难度">
          <select value={preferences.ear!.difficulty} onChange={event => onChange({ ear: { ...preferences.ear!, difficulty: earLevels[event.target.selectedIndex]! } })}>
            {earLevels.map(level => <option key={level}>{level}</option>)}
          </select>
        </ReadingSettingField>
        <ReadingSettingField label="音符数量">
          <select value={preferences.ear!.length} onChange={event => onChange({ ear: { ...preferences.ear!, length: Number(event.target.value) } })}>
            {[1, 2, 3, 4, 5].map(n => <option key={n}>{n}</option>)}
          </select>
        </ReadingSettingField>
      </> : selection || <>
      {!rhythm && <>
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
      </>}
      {!ear && <>
      <ReadingSettingField label={rhythm ? '难度' : '节奏'}>
        <select value={SIGHT_READING_RHYTHM_LEVELS.findIndex(level => level.rhythms.length === settings.rhythms.length && level.rhythms.every(value => settings.rhythms.includes(value)))}
          onChange={event => changeSettings({ rhythms: SIGHT_READING_RHYTHM_LEVELS[Number(event.target.value)]!.rhythms })}>
          {SIGHT_READING_RHYTHM_LEVELS.map((level, index) => (!rhythm || index > 0) && <option value={index} key={level.label}>{level.label}</option>)}
        </select>
      </ReadingSettingField>
      {rhythm && <ReadingSettingField label="拍号">
        <select value={preferences.meter} onChange={event => onChange({ meter: meters[event.target.selectedIndex]! })}>
          {meters.map(meter => <option key={meter}>{meter}</option>)}
        </select>
      </ReadingSettingField>}
      <ReadingToggle label="无限模式" checked={continuous} onChange={continuous => onChange({ continuous })} />
      </>}
      </>}
      {rhythm && !selection && <ReadingToggle label="按键发声" checked={soundEnabled} onChange={soundEnabled => onChange({ soundEnabled })} />}
      {selection && !rhythm && <ReadingToggle label="麦克风" checked={microphone} onChange={microphone => onChange({ microphone })} />}
      {!rhythm && !ear && <>
      <ReadingToggle label="口琴布局" checked={buttonLayout === 'harmonica'}
        onChange={checked => onChange({ buttonLayout: checked ? 'harmonica' : 'sequential' })} />
      <ReadingSettingField label="按键显示">
        <select value={labelMode} onChange={event => onChange({ labelMode: SIGHT_READING_LABEL_MODES[event.target.selectedIndex]!.value })}>
          {SIGHT_READING_LABEL_MODES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </ReadingSettingField>
      {!selection && !ear && <>
      <ReadingToggle label="麦克风" checked={microphone} onChange={microphone => onChange({ microphone })} />
      <ReadingToggle label="按键发声" checked={soundEnabled} onChange={soundEnabled => onChange({ soundEnabled })} />
      </>}
      </>}
    </div>
    {problem && <p role="alert">{problem}</p>}
    {!ear && <ReadingTempo minimum={rhythm ? 10 : 0} tempo={rhythm ? tapTempo : settings.tempo}
      onChange={tempo => rhythm ? onTapTempo(rhythmTempo(tempo)) : changeSettings({ tempo })} />}
    <div className="sight-reading-settings-actions"><button className="sight-reading-primary" type="submit">{selection ? '开始演奏' : '开始练习'}</button>
      {!selection && <button type="button" className="sight-reading-history-link" onClick={onHistory}>练习记录</button>}</div>
  </form>
}

function ReadingToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <ReadingSettingField label={label} toggle>
    <button type="button" role="switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)}>
      {checked ? '开启' : '关闭'}
    </button>
  </ReadingSettingField>
}

function ReadingTempo({ tempo, onChange, minimum }: {
  minimum: number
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
      <button type="button" aria-label="减慢速度" disabled={value === minimum} onClick={() => change(value - 10)}>−</button>
      <input id={id} type="range" min={minimum} max="120" step="10" value={value} aria-valuetext={description}
        onChange={event => change(Number(event.target.value))} />
      <button type="button" aria-label="加快速度" disabled={value === 120} onClick={() => change(value + 10)}>+</button>
    </div>
  </div>
}

function ReadingSettingField({ label, children, dialog, toggle }: {
  label: string
  children: ReactNode
  dialog?: ReactNode
  toggle?: boolean
}) {
  const Field = dialog ? 'div' : 'label'
  return <Field className="sight-reading-field">
    <span>{label}</span>
    <span className="sight-reading-setting-value" data-toggle={toggle || undefined}>{children}</span>
    {dialog}
  </Field>
}

function HarmonicaAnswers({ holes, notes, labelMode, disabled, onAnswer }: {
  holes: number[]
  notes: SightReadingHoleNote[]
  labelMode: SightReadingLabelMode
  disabled: boolean
  onAnswer: (answer: SightReadingHoleNote) => void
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
          aria-label={label} title={label} onClick={() => onAnswer(note)}>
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

function ReadingRound({ round, settings: defaults, tapTempo, preferences, labelMode, buttonLayout, playNote, audioStatus, microphone, onSettings, onExitAction, onNext, onStopMicrophone, onSwitchToButtons }: {
  round: Round
  tapTempo: ReturnType<typeof rhythmTempo>
  settings: SightReadingSettings
  preferences: SightReadingPreferences
  labelMode: SightReadingLabelMode
  buttonLayout: SightReadingPreferences['buttonLayout']
  playNote: (note: number) => void
  audioStatus?: 'loading' | 'error'
  microphone?: ReturnType<typeof useSightReadingMicrophone>
  onSettings: () => void
  onExitAction: (action: { label: string; onClick: () => void }) => void
  onNext: () => void
  onStopMicrophone: () => void
  onSwitchToButtons: () => void
}) {
  const { rhythm, loop } = round
  const selection = round.music.selection
  const settings = useMemo(() => ({ ...defaults, key: selection?.key ?? defaults.key, tempo: rhythm ? tapTempo : defaults.tempo }),
    [defaults, rhythm, selection, tapTempo])
  const { tempo } = settings
  const special = Boolean(selection || rhythm)
  const clickAudio = useRef<AudioContext | undefined>(undefined)
  const stopClicks = useRef<(() => void) | undefined>(undefined)
  const mode = rhythm ? 'rhythm' : 'reading'
  const { practiceHistoryStatus, subscribePracticeHistory, savePracticeRow } = historyStores[mode]
  const [recorder] = useState(() => new SightReadingRecorder({ ...preferences, settings, mode }, row => { void savePracticeRow(row) }))
  const [saveStatus, setSaveStatus] = useState(practiceHistoryStatus)
  useEffect(() => subscribePracticeHistory(() => setSaveStatus(practiceHistoryStatus())), [])
  const continuous = Boolean(round.more)
  const timed = tempo !== 'free'
  const fixed = isFixedSightReadingLabel(labelMode)
  const sequential = buttonLayout === 'sequential'
  const keys = useMemo(() => {
    const labels = sightReadingSequentialLabels(labelMode)
    const natural = labels.map((label, i) => ({ label, position: selection ? scoreScale[i]! : i, column: 2 * i + 1, upper: false, alias: '' }))
    if (!selection || !sequential || rhythm) return natural
    const used = new Set<number>()
    const root = fixed ? 0 : keyPitchClass(selection.key)
    for (const answer of round.music.answers) {
      const position = (answer.midi - root + 12) % 12
      used.add(position)
      const base = natural.find(key => key.position === position)
      if (!base) continue
      const sign = fixed ? answer.name.slice(1) : answer.accidental
      const degree = fixed ? 'CDEFGAB'.indexOf(answer.name[0]!) : answer.degree - 1
      if (sign) base.alias = labels[degree]! + sign
    }
    const extras = natural.flatMap(({ label, position, column }, i) =>
      used.has(position + 1) && scoreScale[i + 1] === position + 2
        ? [{ label: label + '♯', alias: labels[i + 1]! + '♭', position: position + 1, column: column + 1, upper: true }]
        : [])
    return [...natural, ...extras]
  }, [labelMode, selection, sequential, rhythm, fixed, round.music])
  const [ready, setReady] = useState(false)
  const [startedAt, setStartedAt] = useState<number>()
  const [counting, setCounting] = useState(false)
  const [beat, setBeat] = useState<StartupBeat | null>(null)
  const [available, setAvailable] = useState(0)
  const [progress, setProgress] = useState<SightReadingProgress>({ index: 0, errors: 0, missed: [] })
  const [buttonFeedback, setButtonFeedback] = useState<{ position: number; correct: boolean }>()
  const sheet = useRef<SightReadingSheet>(undefined)
  const clock = useRef<ReturnType<typeof startTimedSightReading>>(undefined)
  const sequence = useRef<{ offset: number; notes: PerformanceNote[]; answers: SightReadingAnswer[] }>({ offset: 0, notes: [], answers: [] })
  const cancelCue = useRef<() => void>(undefined)
  const [reviewIndex, setReviewIndex] = useState(0)
  const harmonica = useMemo(() => selection ? scoreHarmonica(round.music.answers, selection.key) : sightReadingHarmonica(settings), [round.music, selection, settings])
  const matchOctave = useMemo(() => {
    if (sequential || !selection) return !sequential
    const playable = new Set(harmonica.notes.map(note => note.midi))
    return round.music.answers.every(answer => playable.has(answer.midi))
  }, [harmonica, round.music, selection, sequential])
  const { notes } = harmonica
  const heading = useRef<HTMLHeadingElement>(null)
  const { index, errors, missed, rejected, accepted, finishedAt } = progress
  const usingMicrophone = Boolean(microphone)
  useEffect(() => { recorder.setInput(usingMicrophone ? 'harmonica' : 'button') }, [recorder, usingMicrophone])
  const inputReady = !microphone || microphone.status === 'ready'
  const locked = !ready || !inputReady || startedAt === undefined || finishedAt !== undefined
  const result = useMemo(() => continuous || startedAt === undefined || finishedAt === undefined ? undefined : {
    ...scoreSightReading(round.music.answers.length, errors, finishedAt - startedAt, tempo),
    number: round.number,
    missed: missed.map(index => ({ note: index + 1, answer: round.music.answers[index]! })),
  }, [continuous, errors, finishedAt, missed, round, startedAt, tempo])

  const exitCallback = useRef(onSettings)
  useEffect(() => { exitCallback.current = onSettings }, [onSettings])
  useEffect(() => {
    onExitAction({ label: result ? '返回设置' : '结束练习', onClick: () => { recorder.flush(); exitCallback.current() } })
  }, [onExitAction, recorder, result])

  useEffect(() => {
    const flush = () => {
      clock.current?.checkpoint(performance.now())
      recorder.flush()
    }
    window.addEventListener('pagehide', flush)
    const visibility = () => {
      if (document.hidden) { recorder.pause(performance.now()); flush() }
      else recorder.resume(performance.now())
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', visibility)
      flush()
    }
  }, [recorder])

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    return () => {
      cancelCue.current?.()
      stopClicks.current?.()
      void clickAudio.current?.close().catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!result) return
    stopClicks.current?.()
    if (loop) onNext()
  }, [loop, result, onNext])

  const stopMicrophone = microphone?.stop
  useEffect(() => {
    if (!loop && finishedAt !== undefined) stopMicrophone?.()
  }, [finishedAt, loop, stopMicrophone])
  useEffect(() => {
    if (!timed && ready && inputReady) setStartedAt(current => current ?? performance.now())
  }, [inputReady, ready, timed])

  useEffect(() => {
    if (startedAt !== undefined) recorder.start(startedAt)
    if (inputReady) recorder.resume(performance.now())
    else recorder.pause(performance.now())
  }, [inputReady, recorder, startedAt])

  const prepareRound = useCallback((prepared: SightReadingSheet) => {
    sheet.current = prepared
    if (timed) prepared.show(0, 0)
    setReady(true)
  }, [timed])

  const appendNotes = useCallback((notes: readonly PerformanceNote[], answers: SightReadingAnswer[], details: NoteDetail[], ends: number[]) => {
    if (!selection) recorder.append(answers, details, ends)
    if (!document.hidden) recorder.resume(performance.now())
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
  }, [recorder, selection, timed])

  const discardNotes = useCallback((before: number) => {
    const current = sequence.current
    current.answers.splice(0, before - current.offset)
    current.offset = before
    if (clock.current) setProgress(clock.current.discardBefore(before))
    else setProgress(previous => ({ ...previous, missed: previous.missed.filter(missed => missed >= before) }))
  }, [])

  const startTimed = useCallback(() => {
    if (!ready || !inputReady || tempo === 'free' || cancelCue.current || clock.current) return
    setCounting(true)
    if (rhythm) {
      clickAudio.current = createSightReadingAudioContext()
      void clickAudio.current?.resume().catch(() => {})
    }
    cancelCue.current = startSightReadingCountIn(createSightReadingAudioContext(), tempo, beat => {
      sheet.current?.startup(beat)
      setBeat(beat)
    }, () => {
      const now = performance.now()
      const meter = round.music.meter
      const count = selection?.document.meterCount ?? Number(meter?.split('/')[0] ?? 4)
      const unit = selection?.document.meterUnit ?? Number(meter?.split('/')[1] ?? 4)
      const beat = rhythm ? 4 / unit : 1
      clock.current = startTimedSightReading(sequence.current.notes, tempo * beat, now, continuous, matchOctave, selection ? undefined : recorder.timed, rhythm)
      if (rhythm) stopClicks.current = startPracticeClicks(clickAudio.current, tempo, now, count)
      sequence.current.notes = []
      cancelCue.current = undefined
      setCounting(false)
      setStartedAt(now)
    })
  }, [ready, inputReady, tempo, rhythm, continuous, matchOctave, selection, recorder, round.music.meter])

  const autoStart = selection && (!rhythm || (loop && round.number > 1))
  useEffect(() => {
    if (autoStart && timed && !counting && startedAt === undefined) startTimed()
  }, [autoStart, timed, counting, startedAt, startTimed])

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

  useLayoutEffect(() => {
    if (!timed || startedAt === undefined || finishedAt !== undefined) return
    const draw = () => {
      const current = syncTimedProgress(performance.now())
      if (current && current.finishedAt === undefined) frame = requestAnimationFrame(draw)
    }
    let frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [finishedAt, startedAt, syncTimedProgress, timed])

  const submit = useCallback((pitch: number, now = performance.now(), input: PracticeInput = microphone ? 'harmonica' : 'button', action?: PracticeNote['action']) => {
    if (locked) return
    recorder.setInput(input, action)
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
    if (!special) recorder.attempt(index, pitch, now, undefined, undefined, action)
    if (!special && matchesSightReadingPitch(pitch, sequence.current.answers[index - sequence.current.offset]!.midi, matchOctave)) recorder.complete(index, now)
    setProgress(current => {
      const { answers, offset } = sequence.current
      const answer = answers[current.index - offset]
      if (!answer) return current
      const wrong = !matchesSightReadingPitch(pitch, answer.midi, matchOctave)
      if (wrong) {
        const firstError = !current.missed.includes(current.index)
        return { ...current, rejected: pitch, missed: firstError ? [...current.missed, current.index] : current.missed,
          errors: current.errors + Number(firstError) }
      }
      const index = current.index + 1
      return { ...current, index, rejected: undefined,
        finishedAt: !continuous && index === answers.length ? now : undefined }
    })
  }, [available, continuous, index, locked, microphone, playNote, recorder, special, matchOctave, syncTimedProgress])

  const microphoneListener = microphone?.listener
  useEffect(() => {
    if (!microphoneListener) return
    microphoneListener.current = pitch => submit(pitch, performance.now(), 'harmonica')
    return () => { microphoneListener.current = undefined }
  }, [microphoneListener, submit])

  const targetForInput = useCallback((now: number) => {
    const currentIndex = syncTimedProgress(now)?.index ?? index
    const early = clock.current?.earlyPitch(now)
    const { answers, offset } = sequence.current
    return answers[currentIndex - offset + Number(early !== undefined)]
  }, [index, syncTimedProgress])

  useEffect(() => {
    if (!buttonFeedback) return
    const timer = window.setTimeout(() => setButtonFeedback(undefined), 400)
    return () => window.clearTimeout(timer)
  }, [buttonFeedback])

  const waitingForTap = rhythm && ready && !counting && startedAt === undefined && !autoStart
  const tap = useCallback(() => {
    if (waitingForTap) return startTimed()
    if (locked || !clock.current) return
    const now = performance.now()
    if (preferences.soundEnabled) playPracticeTap(clickAudio.current)
    setProgress(clock.current.tap(now))
  }, [locked, waitingForTap, startTimed, preferences.soundEnabled])

  const submitName = useCallback((position: number, now = performance.now(), input: PracticeInput = 'button') => {
    const target = targetForInput(now)
    if (!target) return
    const pitch = selection
      ? target.midi + position - (fixed ? target.midi % 12 : (target.midi - keyPitchClass(settings.key) + 12) % 12)
      : sightReadingButtonPitches(settings, target, fixed)[position]!
    const timedClock = clock.current
    const alreadyAccepted = timedClock?.progress.accepted
    const early = timedClock?.earlyPitch(now)
    const correct = matchesSightReadingPitch(pitch, target.midi, false)
    submit(pitch, now, input)
    if (!alreadyAccepted || (early !== undefined && correct)) setButtonFeedback({ position, correct })
  }, [fixed, selection, settings, submit, targetForInput])

  useLayoutEffect(() => {
    if ((locked && !waitingForTap) || microphone) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      if (event.target instanceof Element && event.target.closest('input:not([type="radio"]), textarea, select, [contenteditable="true"]')) return
      if (rhythm) {
        if (event.key === ' ') { event.preventDefault(); tap() }
        return
      }
      const key = selection && event.code?.startsWith('Digit') ? event.code.slice(5) : event.key.toUpperCase()
      const now = performance.now()
      const target = targetForInput(now)
      if (!target) return
      if (sequential) {
        const position = !fixed && key === '8' ? 0 : (fixed ? 'CDEFGAB' : '1234567').indexOf(key)
        if (key.length === 1 && position >= 0) {
          event.preventDefault()
          const chromatic = scoreScale[position]!
          submitName(selection ? chromatic + Number(event.shiftKey && ![4, 11].includes(chromatic)) : position, now, 'keyboard')
        }
        return
      }
      let note: SightReadingHoleNote | undefined
      for (const candidate of notes) {
        const label = fixed ? candidate.answer.name[0] : String(candidate.answer.degree)
        if (label === key && (!selection || (fixed ? candidate.answer.name.includes('♯') : Boolean(candidate.answer.accidental)) === event.shiftKey) && (!note || Math.abs(candidate.midi - target.midi) < Math.abs(note.midi - target.midi))) note = candidate
      }
      if (note) {
        event.preventDefault()
        submit(note.midi, now, 'keyboard')
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fixed, locked, microphone, notes, sequential, submit, submitName, targetForInput, rhythm, tap, selection, waitingForTap])

  const keyLabel = displaySightReadingPitch(settings.key)
  const reviewed = result?.missed[reviewIndex]
  const formatAnswer = (answer: SightReadingAnswer) => sightReadingAnswerLabel(answer, labelMode)
    + (sequential ? '' : fixed ? answer.octave : octaveDescription(answer.movableOctave))
  const currentAnswer = sequence.current.answers[index - sequence.current.offset]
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
  if (rhythm && startedAt !== undefined) message = (currentAnswer?.midi === 0 ? '休止' : currentPosition) + (progress.timing ? ' · ' + progress.timing : '')
  const microphoneFailed = microphone?.status === 'error' || microphone?.status === 'unavailable'

  return <div className="sight-reading-round-content">
    <div className="sight-reading-round">
      <div>
        <h2 tabIndex={-1} ref={heading}>{continuous ? '无限练习' : `第 ${round.number} 轮`}</h2>
        <p>{selection ? `第 ${selection.from}–${selection.to} 小节` : rhythm ? '节奏' : `${keyLabel} 调 · ${fixed ? '固定调' : '1 = ' + keyLabel} · ${sightReadingRangeLabel(settings)}`}
          {timed && ` · ${tempo} BPM`}</p>
      </div>
      <div className="sight-reading-session-actions"><small>{special ? (loop ? `循环演奏 · 第 ${round.number} 轮` : rhythm ? `失误 ${errors}` : `已完成 ${index} 音`) : saveStatus || `本次 ${recorder.practiced} 音 · 已完成 ${recorder.savedRows} 行`}</small></div>
    </div>
    <SightReadingStaff round={round.music} next={round.more} reviewNoteIndex={reviewed ? reviewed.note - 1 : undefined} timed={timed}
      progress={progress} onReady={prepareRound} onNotes={appendNotes} onDiscard={discardNotes} />
    {result ? <ReadingResult repeat={Boolean(selection)} result={result} formatAnswer={rhythm ? answer => answer.midi === 0 ? '休止误拍' : '漏拍' : formatAnswer} onConfirm={() => { recorder.flush(); onNext() }} reviewIndex={reviewIndex} onReview={setReviewIndex} /> : (
      <div className="sight-reading-input" data-timed={timed && !special || undefined}>
        <div className="sight-reading-progress">
          {!continuous && <progress aria-label="已读音符" value={index} max={round.music.answers.length} />}
          <p role="status" data-incorrect={rejected !== undefined || (rhythm && ['过早', '过晚', '漏拍', '误拍'].includes(progress.timing ?? ''))}>
            {microphoneFailed ? microphone.status === 'unavailable' ? '此浏览器或页面无法使用麦克风。' : '无法使用麦克风，请检查权限或连接。' : message}
          </p>
        </div>
        {timed && !special && <button type="button" className="sight-reading-primary sight-reading-timed-start"
          style={{ visibility: startedAt !== undefined || microphoneFailed ? 'hidden' : undefined }}
          disabled={!ready || !inputReady || counting || startedAt !== undefined || microphoneFailed} onClick={startTimed}>开始跟拍</button>}
        <div className="sight-reading-controls">
        {rhythm ? <button type="button" className="practice-pad" disabled={locked && !waitingForTap}
          onPointerDown={event => { if (event.button === 0) tap() }}
          onClick={event => { if (!event.detail || !window.PointerEvent) tap() }}>{waitingForTap ? '开始跟拍' : '拍击'} · 空格键</button> : <>
        {microphone && <div className="sight-reading-microphone">
          {microphoneFailed ? <>
            <button type="button" onClick={microphone.start}>重新连接</button>
            <button type="button" onClick={onSwitchToButtons}>{sequential ? '改用按钮' : '改用孔位'}</button>
          </> : <>
            {microphone.status === 'ready' ? <MicrophoneLevel level={microphone.level} />
              : <p>{microphone.status === 'pending' ? '请允许访问麦克风。' : '麦克风已停止。'}</p>}
            {microphone.status === undefined && <button type="button" onClick={microphone.start}>连接麦克风</button>}
            <button type="button" onClick={onStopMicrophone}>关闭麦克风</button>
          </>}
        </div>}
        <div className="sight-reading-buttons" aria-hidden={microphone ? true : undefined} inert={microphone ? true : undefined}>
          {!microphone && audioStatus && <p className="sight-reading-audio-status" role="status">
            {audioStatus === 'loading' ? '正在准备按键声音…' : '按键声音暂不可用，可点击按键重试。'}
          </p>}
          {sequential
            ? <div className={selection ? 'sight-reading-names score-keys' : 'sight-reading-names'} role="group" aria-label="顺序按键">
              {keys.map(({ label, position, upper, column, alias }) => <button key={position} type="button"
                data-upper={upper || undefined} aria-label={alias ? label + ' / ' + alias : undefined}
                style={selection ? { gridColumn: column + ' / span 2' } : undefined} disabled={locked || index >= available}
                data-feedback={buttonFeedback?.position === position ? buttonFeedback.correct ? 'correct' : 'incorrect' : undefined}
                onClick={() => submitName(position)}>
                <span>{label}</span>{alias && <small>{alias}</small>}
              </button>)}
            </div>
            : <HarmonicaAnswers holes={harmonica.holes} notes={notes} labelMode={labelMode} disabled={locked || index >= available}
              onAnswer={answer => submit(answer.midi, performance.now(), 'button', { hole: answer.hole, breath: answer.breath, pressed: answer.pressed })} />}
          <p className="sight-reading-shortcuts">{selection ? (fixed ? '字母键 A–G · Shift 升半音' : '数字键 1–7 · Shift 升半音') : fixed
            ? sequential ? '字母键 A–G' : '字母键 A–G 按谱音区作答'
            : sequential ? '数字键 1–8' : '数字键 1–7 按谱音区作答'}</p>
        </div>
        </>}
        </div>
      </div>
    )}
  </div>
}

function ReadingResult({ repeat, result, formatAnswer, onConfirm, reviewIndex, onReview }: {
  repeat: boolean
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
    <button type="button" className="sight-reading-primary" onClick={onConfirm}>{repeat ? '再练一次' : '下一组'}</button>
  </section>
}

function MicrophoneLevel({ level }: { level: number }) {
  const decibels = (value: number) => Math.max(-100, Math.min(0, 20 * Math.log10(Math.max(value, .00001))))
  const current = decibels(level)
  const threshold = decibels(SIGHT_READING_MINIMUM_LEVEL)
  const position = (value: number) => `${value + 100}%`
  return <div className="sight-reading-level">
    <div className="sight-reading-level-label"><span>音量 {current <= -100 ? "≤ -100" : Math.round(current)} dBFS</span><span>识别门槛 {Math.round(threshold)} dBFS</span></div>
    <div className="sight-reading-level-bar" role="meter" aria-label="麦克风音量" aria-valuemin={-100} aria-valuemax={0}
      aria-valuenow={Math.round(current)} aria-valuetext={`${Math.round(current)} dBFS，识别门槛 ${Math.round(threshold)} dBFS`}>
      <div className="sight-reading-level-fill" style={{ width: position(current) }} />
      <div className="sight-reading-level-threshold" style={{ left: position(threshold) }} />
    </div>
  </div>
}


function EarPractice({ preferences, audio }: { preferences: SightReadingPreferences; audio: ReturnType<typeof useNotePlayback> }) {
  const settings = preferences.ear!
  const [question, setQuestion] = useState(() => earQuestion(settings))
  const [answers, setAnswers] = useState<number[]>([])
  const [count, setCount] = useState(0)
  const [correct, setCorrect] = useState(0)
  const [sequence, setSequence] = useState<number[]>(() => [question.tonic, ...question.notes.map(note => note.midi)])
  const [recorder] = useState(() => new SightReadingRecorder({
    ...preferences, mode: 'ear', settings: { ...preferences.settings, tempo: 'free' }, microphone: false, continuous: false,
  }, row => { void historyStores.ear.savePracticeRow(row) }))
  const since = useRef(0)
  const elapsed = useRef(0)
  const { play, status } = audio
  const playing = sequence.length > 0
  const finished = answers.length === settings.length
  const matches = question.notes.every((note, i) => answers[i] === note.degree)
  useEffect(() => {
    if (status || !sequence.length) return
    const timers = sequence.map((pitch, i) => window.setTimeout(() => { if (pitch) play(pitch) }, i * 500))
    timers.push(window.setTimeout(() => {
      since.current = performance.now()
      setSequence([])
    }, sequence.length * 500 - 150))
    return () => timers.forEach(timer => window.clearTimeout(timer))
  }, [sequence, play, status])
  const locked = playing || finished || Boolean(status)
  useEffect(() => {
    if (locked) return
    const visibility = () => {
      if (document.hidden) elapsed.current += performance.now() - since.current
      else since.current = performance.now()
    }
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [locked])
  const submit = (degree: number) => {
    if (locked) return
    const response = [...answers, degree]
    setAnswers(response)
    if (response.length < settings.length) return
    const wrong = question.notes.findIndex((note, i) => note.degree !== response[i])
    const compare = question.notes[Math.max(0, wrong)]!
    recorder.answerEar({ ...scoreAnswer(compare.midi, 'C'), degree: compare.degree }, earPitch(compare.base, response[Math.max(0, wrong)]!),
      Math.max(1, elapsed.current + performance.now() - since.current), wrong < 0)
    setCount(count + 1)
    if (wrong < 0) setCorrect(correct + 1)
    else setSequence([...response.map((n, i) => earPitch(question.notes[i]!.base, n)), 0, ...question.notes.map(note => note.midi)])
  }
  const next = () => {
    const value = earQuestion(settings, question)
    setQuestion(value)
    elapsed.current = 0
    setAnswers([])
    setSequence([value.tonic, ...value.notes.map(note => note.midi)])
  }
  const replay = (tonicOnly: boolean) => {
    if (!locked) elapsed.current += performance.now() - since.current
    audio.prepare()
    setSequence(tonicOnly ? [question.tonic] : [question.tonic, ...question.notes.map(note => note.midi)])
  }
  return <div className="sight-reading-settings ear-practice">
    <div className="sight-reading-round"><h2>练耳 · {settings.difficulty}</h2><small>答对 {correct} / {count}</small></div>
    <p role="status">{status === 'error' ? '声音加载失败，请重试' : status === 'loading' ? '正在准备声音…'
      : finished ? (matches ? '答对了' : '答错了') + ' · 正确答案 ' + question.notes.map(note => note.degree).join(' ')
      : playing ? '先听主音，再听题目音' : '请按顺序选择音级'}</p>
    <small className="ear-comparison">{finished && !matches && sequence.includes(0) && '对照播放 · 你的答案 → 正确答案'}</small>
    <div className="ear-answer">{question.notes.map((note, i) => <span key={i}
      data-correct={finished ? note.degree === answers[i] : undefined}>{answers[i] ?? '·'}</span>)}</div>
    <div className="sight-reading-names" role="group" aria-label="音级">
      {[1, 2, 3, 4, 5, 6, 7].map(degree => <button type="button" key={degree} disabled={locked}
        onClick={() => submit(degree)}><span>{degree}</span></button>)}
    </div>
    <div className="sight-reading-settings-actions">
      <button type="button" disabled={playing} onClick={() => replay(true)}>主音</button>
      <button type="button" disabled={playing && status !== 'error'} onClick={() => replay(false)}>{status === 'error' ? '重试' : '重听'}</button>
      <button type="button" className="sight-reading-primary" disabled={!finished} onClick={next}>下一题</button>
    </div>
  </div>
}
