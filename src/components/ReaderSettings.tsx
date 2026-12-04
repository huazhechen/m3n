import type { ReactNode } from 'react'
import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'

type LyricsProps = {
  hasLyrics: boolean
  showLyrics: boolean
  onShowLyricsChange: (enabled: boolean) => void
}

type Props = LyricsProps & {
  paged: boolean
  onPagedChange: (enabled: boolean) => void
  wakeLockControl?: ReactNode
  paginationEnabled?: boolean
  measureNumbers: boolean
  onMeasureNumbersChange: (enabled: boolean) => void
  dynamicsEnabled: boolean
  onDynamicsChange: (enabled: boolean) => void
}

/** Keep notation directly accessible in the header. */
export function ReaderHeaderControls(props: { notationMode: NotationMode; onNotationModeChange: (mode: NotationMode) => void }) {
  const notationLabel = NOTATION_MODES.find(mode => mode.value === props.notationMode)!.label
  return <>
    <button className="action-button reader-notation-button" type="button" aria-label={`谱式，当前${notationLabel}`} title={`当前${notationLabel}，点击切换`} onClick={() => props.onNotationModeChange(props.notationMode === 'staff' ? 'movable' : 'staff')}><ScoreControlIcon name={props.notationMode === 'staff' ? 'staff' : 'movableDo'} /><span className="nav-action-label">{notationLabel}</span></button>
  </>
}

/** Less frequent reading choices share the More menu. */
export function ReaderSettings(props: Props) {
  return <>
    {props.paginationEnabled !== false && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="分页" title="分页" aria-checked={props.paged} onClick={() => props.onPagedChange(!props.paged)}><ScoreControlIcon name="paged" /><span className="nav-action-label">分页</span></button>}
    {props.wakeLockControl}
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="力度模式" title="按乐谱力度标记播放" aria-checked={props.dynamicsEnabled} onClick={() => props.onDynamicsChange(!props.dynamicsEnabled)}><ScoreControlIcon name="dynamics" /><span className="nav-action-label">力度模式</span></button>
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="小节号" title="小节号" aria-checked={props.measureNumbers} onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}><ScoreControlIcon name="measureNumbers" /><span className="nav-action-label">小节号</span></button>
    {props.hasLyrics && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="歌词" title="歌词" aria-checked={props.showLyrics} onClick={() => props.onShowLyricsChange(!props.showLyrics)}><ScoreControlIcon name="lyrics" /><span className="nav-action-label">歌词</span></button>}
  </>
}
