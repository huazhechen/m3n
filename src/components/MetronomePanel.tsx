import { useEffect, useRef } from 'react'
import type { PracticeController } from '../hooks/usePracticeMetronome'
import type { BeatSound } from '../lib/practice-metronome'
import { formatPracticeTime, localDay } from '../lib/practice-time'
import '../styles/tools.css'

const BEAT_LABELS: Record<BeatSound, string> = { strong: '重', weak: '轻', silent: '无' }
const NEXT_BEAT: Record<BeatSound, BeatSound> = { strong: 'weak', weak: 'silent', silent: 'strong' }

function TempoStepButton({ direction, disabled, onStep }: { direction: -1 | 1; disabled: boolean; onStep: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const repeated = useRef(false)
  const step = useRef(onStep)
  step.current = onStep
  const stopRepeat = () => {
    clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => { if (disabled) stopRepeat() }, [disabled])
  useEffect(() => {
    window.addEventListener('blur', stopRepeat)
    window.addEventListener('pagehide', stopRepeat)
    document.addEventListener('visibilitychange', stopRepeat)
    return () => {
      stopRepeat()
      window.removeEventListener('blur', stopRepeat)
      window.removeEventListener('pagehide', stopRepeat)
      document.removeEventListener('visibilitychange', stopRepeat)
    }
  }, [])
  return <button className="metronome-tempo-step" type="button" aria-label={`速度${direction < 0 ? '减少' : '增加'} 1 BPM`} disabled={disabled}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return
      stopRepeat()
      repeated.current = false
      event.currentTarget.setPointerCapture(event.pointerId)
      const repeat = () => {
        repeated.current = true
        step.current()
        timer.current = setTimeout(repeat, 60)
      }
      timer.current = setTimeout(repeat, 400)
    }}
    onPointerMove={event => {
      if (timer.current === undefined) return
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) stopRepeat()
    }}
    onPointerUp={stopRepeat} onPointerCancel={stopRepeat} onLostPointerCapture={stopRepeat} onPointerLeave={stopRepeat} onBlur={stopRepeat}
    onContextMenu={event => event.preventDefault()}
    onClick={event => { if (event.detail === 0 || !repeated.current) onStep() }}
  >{direction < 0 ? '−' : '+'}</button>
}

export function MetronomePanel({ controller, onStarted }: { controller: PracticeController; onStarted?: () => void }) {
  const { bpm, setBpm, accents, setAccents, defaultAccents, running, starting, activeBeat, setActiveBeat, days, error, start, stop } = controller
  const today = localDay(new Date())
  return <div className="metronome-panel">
      <div className="metronome-tempo">
        <TempoStepButton direction={-1} disabled={bpm <= 10} onStep={() => setBpm(current => Math.max(10, current - 1))} />
        <div className="metronome-tempo-value"><output aria-label="当前速度">{bpm}</output><span>BPM</span></div>
        <TempoStepButton direction={1} disabled={bpm >= 360} onStep={() => setBpm(current => Math.min(360, current + 1))} />
      </div>
      <label className="metronome-slider">速度<input aria-label="速度" type="range" min="10" max="360" step="1" value={bpm} onChange={event => setBpm(Number(event.target.value))} /></label>
      <div className="metronome-meters" role="group" aria-label="拍型">{[2, 3, 4, 6].map(beats => <button key={beats} type="button" aria-pressed={accents.length === beats} onClick={() => { setAccents(defaultAccents(beats)); setActiveBeat(-1) }}>{beats} 拍</button>)}</div>
      <div className="metronome-beats" role="group" aria-label="每拍声音设置">{accents.map((accent, index) => <button key={index} type="button" aria-label={`第 ${index + 1} 拍：${BEAT_LABELS[accent]}，点击切换为${BEAT_LABELS[NEXT_BEAT[accent]]}`} data-sound={accent} data-active={running && activeBeat === index} onClick={() => setAccents(current => current.map((value, beat) => beat === index ? NEXT_BEAT[value] : value))}>{index + 1}<span>{BEAT_LABELS[accent]}</span></button>)}</div>
      <button className="metronome-start" type="button" disabled={starting} onClick={() => { if (running) stop(); else void start().then(started => { if (started) onStarted?.() }) }}>{starting ? '启动中…' : running ? '暂停' : '开始'}</button>
      {error && <p role="alert">{error}</p>}
      <div className="practice-totals"><div>今日练习<strong aria-label="今日练习时长">{formatPracticeTime(days[today] ?? 0)}</strong></div><div>累计练习<strong aria-label="累计练习时长">{formatPracticeTime(Object.values(days).reduce((sum, duration) => sum + duration, 0))}</strong></div></div>
      <details className="practice-history"><summary>每日记录</summary>{Object.entries(days).length ? <ol>{Object.entries(days).sort(([a], [b]) => b.localeCompare(a)).map(([day, duration]) => <li key={day}><time>{day}</time><span>{formatPracticeTime(duration)}</span></li>)}</ol> : <p>开始节拍器后自动记录。</p>}</details>
  </div>
}
