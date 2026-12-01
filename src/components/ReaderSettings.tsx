import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'

type Props = {
  hasLyrics: boolean
  showLyrics: boolean
  onShowLyricsChange: (enabled: boolean) => void
  paged: boolean
  onPagedChange: (enabled: boolean) => void
  notationMode: NotationMode
  onNotationModeChange: (mode: NotationMode) => void
  measureNumbers: boolean
  onMeasureNumbersChange: (enabled: boolean) => void
}

/** Reading choices live beside the reader's other header actions. */
export function ReaderSettings(props: Props) {
  const notationLabel = NOTATION_MODES.find(mode => mode.value === props.notationMode)!.label
  return <>
    <button className="action-button reader-notation-button" type="button" aria-label={`谱式，当前${notationLabel}`} title={`当前${notationLabel}，点击切换`} onClick={() => props.onNotationModeChange(props.notationMode === 'staff' ? 'movable' : 'staff')}><ScoreControlIcon name={props.notationMode === 'staff' ? 'staff' : 'movableDo'} /><span className="nav-action-label">{notationLabel}</span></button>
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="分页" title="分页" aria-checked={props.paged} onClick={() => props.onPagedChange(!props.paged)}><ScoreControlIcon name="paged" /><span className="nav-action-label">分页</span></button>
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="小节号" title="小节号" aria-checked={props.measureNumbers} onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}><ScoreControlIcon name="measureNumbers" /><span className="nav-action-label">小节号</span></button>
    {props.hasLyrics && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="歌词" title="显示歌词" aria-checked={props.showLyrics} onClick={() => props.onShowLyricsChange(!props.showLyrics)}><ScoreControlIcon name="lyrics" /><span className="nav-action-label">歌词</span></button>}
  </>
}
