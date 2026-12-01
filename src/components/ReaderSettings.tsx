import type { ReactNode } from 'react'
import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'

type LyricsProps = {
  hasLyrics: boolean
  showLyrics: boolean
  onShowLyricsChange: (enabled: boolean) => void
}

type Props = {
  paged: boolean
  onPagedChange: (enabled: boolean) => void
  wakeLockControl?: ReactNode
  measureNumbers: boolean
  onMeasureNumbersChange: (enabled: boolean) => void
}

/** Keep frequent reading choices directly accessible in the header. */
export function ReaderHeaderControls(props: LyricsProps & { notationMode: NotationMode; onNotationModeChange: (mode: NotationMode) => void }) {
  const notationLabel = NOTATION_MODES.find(mode => mode.value === props.notationMode)!.label
  return <>
    <button className="action-button reader-notation-button" type="button" aria-label={`谱式，当前${notationLabel}`} title={`当前${notationLabel}，点击切换`} onClick={() => props.onNotationModeChange(props.notationMode === 'staff' ? 'movable' : 'staff')}><ScoreControlIcon name={props.notationMode === 'staff' ? 'staff' : 'movableDo'} /><span className="nav-action-label">{notationLabel}</span></button>
    {props.hasLyrics && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="歌词" title="歌词" aria-checked={props.showLyrics} onClick={() => props.onShowLyricsChange(!props.showLyrics)}><ScoreControlIcon name="lyrics" /><span className="nav-action-label">歌词</span></button>}
  </>
}

/** Less frequent reading choices share the More menu. */
export function ReaderSettings(props: Props) {
  return <>
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="分页" title="分页" aria-checked={props.paged} onClick={() => props.onPagedChange(!props.paged)}><ScoreControlIcon name="paged" /><span className="nav-action-label">分页</span></button>
    {props.wakeLockControl}
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="小节号" title="小节号" aria-checked={props.measureNumbers} onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}><ScoreControlIcon name="measureNumbers" /><span className="nav-action-label">小节号</span></button>
  </>
}
