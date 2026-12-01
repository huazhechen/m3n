import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'

type Props = {
  paged: boolean
  onPagedChange: (enabled: boolean) => void
  notationMode: NotationMode
  onNotationModeChange: (mode: NotationMode) => void
  measureNumbers: boolean
  onMeasureNumbersChange: (enabled: boolean) => void
}

/** Reading choices are available directly in the More menu. */
export function ReaderSettings(props: Props) {
  return <>
    <div className="reader-notation-row"><span><ScoreControlIcon name={props.notationMode === 'staff' ? 'staff' : props.notationMode === 'fixed' ? 'fixedDo' : 'movableDo'} />谱式</span><div role="group" aria-label="记谱方式">{NOTATION_MODES.map(mode => <button key={mode.value} type="button" aria-pressed={mode.value === props.notationMode} onClick={() => props.onNotationModeChange(mode.value)}>{mode.label}</button>)}</div></div>
    <button className="reader-menu-switch" type="button" role="switch" aria-label="分页" aria-checked={props.paged} onClick={() => props.onPagedChange(!props.paged)}><ScoreControlIcon name="paged" /><span>分页</span><span className="reader-switch-track" aria-hidden="true" /></button>
    <button className="reader-menu-switch" type="button" role="switch" aria-label="小节号" aria-checked={props.measureNumbers} onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}><ScoreControlIcon name="measureNumbers" /><span>小节号</span><span className="reader-switch-track" aria-hidden="true" /></button>

  </>
}
