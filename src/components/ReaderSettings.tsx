import { useState } from 'react'
import { NOTATION_MODES, SCORE_WIDTH_MIN, SCORE_WIDTH_MAX, SCORE_WIDTH_STEP, clampScoreWidth, type NotationMode } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'

type Props = {
  width: number
  onWidthChange: (width: number) => void
  paged: boolean
  onPagedChange: (paged: boolean) => void
  notationMode: NotationMode
  onNotationModeChange: (mode: NotationMode) => void
  measureNumbers: boolean
  onMeasureNumbersChange: (enabled: boolean) => void
}

/** Reader options stay in the menu; typed widths retain their exact pixel value. */
export function ReaderSettings(props: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const parsed = draft === null || draft.trim() === '' ? props.width : Number(draft)
  const pendingWidth = Number.isFinite(parsed) ? clampScoreWidth(parsed, false) : props.width
  const commit = () => {
    if (draft !== null && draft.trim() !== '' && Number.isFinite(parsed)) props.onWidthChange(pendingWidth)
    setDraft(null)
  }
  return <>
    <div className="reader-width-row">
      <span>宽度 <small>px</small></span>
      <div className="reader-width-input">
        <button type="button" aria-label="减小乐谱宽度" disabled={pendingWidth <= SCORE_WIDTH_MIN} onClick={() => { props.onWidthChange(clampScoreWidth(pendingWidth - SCORE_WIDTH_STEP, false)); setDraft(null) }}>−</button>
        <input type="number" aria-label="乐谱宽度" inputMode="decimal" min={SCORE_WIDTH_MIN} max={SCORE_WIDTH_MAX} step="any" value={draft ?? props.width} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit() } }} />
        <button type="button" aria-label="增大乐谱宽度" disabled={pendingWidth >= SCORE_WIDTH_MAX} onClick={() => { props.onWidthChange(clampScoreWidth(pendingWidth + SCORE_WIDTH_STEP, false)); setDraft(null) }}>+</button>
      </div>
    </div>
    <button className="reader-menu-switch" type="button" role="switch" aria-label="分页" aria-checked={props.paged} onClick={() => props.onPagedChange(!props.paged)}><ScoreControlIcon name="paged" /><span>分页</span><span className="reader-switch-track" aria-hidden="true" /></button>
    <div className="reader-notation-row"><span>谱式</span><div role="group" aria-label="记谱方式">{NOTATION_MODES.map(mode => <button key={mode.value} type="button" aria-pressed={mode.value === props.notationMode} onClick={() => props.onNotationModeChange(mode.value)}>{mode.label}</button>)}</div></div>
    <button className="reader-menu-switch" type="button" role="switch" aria-label="小节号" aria-checked={props.measureNumbers} onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}><ScoreControlIcon name="measureNumbers" /><span>小节号</span><span className="reader-switch-track" aria-hidden="true" /></button>
  </>
}
