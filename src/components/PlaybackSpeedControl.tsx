import { useRef, useState } from 'react'
import { PLAYBACK_BPM_MAX, PLAYBACK_BPM_MIN } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'

type Props = { bpm: number; onChange: (bpm: number) => void; onReset: () => void }

export function PlaybackSpeedControl({ bpm, onChange, onReset }: Props) {
  const [draft, setDraft] = useState<number | null>(null)
  const dragging = useRef(false)
  const pending = useRef<number | null>(null)

  const finish = () => {
    dragging.current = false
    const next = pending.current
    pending.current = null
    if (next !== null) onChange(next)
    setDraft(null)
  }

  return <div className="control-slider-row">
    <span className="control-row-label">速度<output>{draft ?? bpm} BPM</output></span>
    <input className="tempo-slider" type="range" min={PLAYBACK_BPM_MIN} max={PLAYBACK_BPM_MAX} step="1" value={draft ?? bpm} aria-label="播放速度" aria-valuetext={`${draft ?? bpm} BPM`}
      onPointerDown={event => {
        dragging.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onChange={event => {
        const next = Number(event.currentTarget.value)
        if (!dragging.current) { onChange(next); return }
        setDraft(next)
        pending.current = next
        // Apply the playback tempo once the drag finishes.
      }}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} onBlur={finish} />
    <button type="button" className="control-button speed-reset" aria-label="还原速度" title="还原乐谱原速" onClick={() => { finish(); onReset() }}><ScoreControlIcon name="reset" /></button>
  </div>
}
