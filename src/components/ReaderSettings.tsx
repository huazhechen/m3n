import { useId, type ReactNode } from 'react'
import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'
import { ScoreControlIcon } from './ScoreControlIcon'

type LyricsProps = {
  hasLyrics: boolean
  showLyrics: boolean
  onShowLyricsChange: (enabled: boolean) => void
}

type Props = LyricsProps & {
  notationMode: NotationMode
  onNotationModeChange: (mode: NotationMode) => void
  paged: boolean
  compactLayout?: boolean
  onCompactLayoutChange?: (enabled: boolean) => void
  onPagedChange: (enabled: boolean) => void
  wakeLockControl?: ReactNode
  paginationEnabled?: boolean
  measureNumbers: boolean
  onMeasureNumbersChange: (enabled: boolean) => void
}

/** Reader and editor share the dedicated reading settings panel. */
export function ReaderSettings(props: Props) {
  const notationId = useId()
  return <>
    <fieldset className="reader-notation-selector">
      <legend>谱式</legend>
      <div className="reader-notation-options">
        {NOTATION_MODES.map(mode => <label key={mode.value} className="reader-notation-option">
          <input type="radio" name={notationId} value={mode.value} checked={mode.value === props.notationMode} onChange={() => props.onNotationModeChange(mode.value)} />
          <span className="reader-notation-choice"><ScoreControlIcon name={mode.value === 'staff' ? 'staff' : mode.value === 'fixed' ? 'fixedDo' : 'movableDo'} /><span>{mode.label}</span></span>
        </label>)}
      </div>
    </fieldset>
    {props.paginationEnabled !== false && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="分页" title="分页" aria-checked={props.paged} onClick={() => props.onPagedChange(!props.paged)}><ScoreControlIcon name="paged" /><span className="nav-action-label">分页</span></button>}
    {props.compactLayout !== undefined && props.onCompactLayoutChange && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="紧凑" title={props.paged ? '允许更密排版，优先减少翻页' : '紧凑显示，关闭后使用更大字号'} aria-checked={props.compactLayout} onClick={() => props.onCompactLayoutChange?.(!props.compactLayout)}><ScoreControlIcon name="compact" /><span className="nav-action-label">紧凑</span></button>}
    {props.wakeLockControl}
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="小节号" title="小节号" aria-checked={props.measureNumbers} onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}><ScoreControlIcon name="measureNumbers" /><span className="nav-action-label">小节号</span></button>
    {props.hasLyrics && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="歌词" title="歌词" aria-checked={props.showLyrics} onClick={() => props.onShowLyricsChange(!props.showLyrics)}><ScoreControlIcon name="lyrics" /><span className="nav-action-label">歌词</span></button>}
  </>
}
