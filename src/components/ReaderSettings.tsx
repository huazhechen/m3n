import { useId, type ReactNode } from 'react'
import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'
import { SCORE_SETTINGS_SHORTCUTS } from '../lib/score-settings-keyboard'
import { ScoreControlIcon } from './ScoreControlIcon'

type LyricsProps = {
  hasLyrics: boolean
  showLyrics: boolean
  onShowLyricsChange: (enabled: boolean) => void
}

type Props = LyricsProps & {
  settingsShortcuts?: boolean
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
  degreeColors: boolean
  onDegreeColorsChange: (enabled: boolean) => void
}

/** Reader and editor share the dedicated reading settings panel. */
export function ReaderSettings(props: Props) {
  const notationId = useId()
  const shortcutHint = (name: keyof typeof SCORE_SETTINGS_SHORTCUTS, title: string) => ({
    title: props.settingsShortcuts ? `${title}（${SCORE_SETTINGS_SHORTCUTS[name].label}）` : title,
    'aria-keyshortcuts': props.settingsShortcuts ? SCORE_SETTINGS_SHORTCUTS[name].aria : undefined,
  })
  return <>
    <fieldset className="reader-notation-selector" {...shortcutHint('notation', '循环切换五线谱、首调、固定调')}>
      <legend>谱式</legend>
      <div className="reader-notation-options">
        {NOTATION_MODES.map(mode => <label key={mode.value} className="reader-notation-option">
          <input type="radio" name={notationId} value={mode.value} checked={mode.value === props.notationMode} onChange={() => props.onNotationModeChange(mode.value)} />
          <span className="reader-notation-choice"><ScoreControlIcon name={mode.value === 'staff' ? 'staff' : mode.value === 'fixed' ? 'fixedDo' : 'movableDo'} /><span>{mode.label}</span></span>
        </label>)}
      </div>
    </fieldset>
    {props.paginationEnabled !== false && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="分页" {...shortcutHint('pagination', '分页')} aria-checked={props.paged} onClick={() => props.onPagedChange(!props.paged)}><ScoreControlIcon name="paged" /><span className="nav-action-label">分页</span></button>}
    {props.compactLayout !== undefined && props.onCompactLayoutChange && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="小字号" {...shortcutHint('compact', props.paged ? '允许使用较小字号优化间距和断行，尽量减少翻页' : '使用较小字号连续阅读')} aria-checked={props.compactLayout} onClick={() => props.onCompactLayoutChange?.(!props.compactLayout)}><ScoreControlIcon name="compact" /><span className="nav-action-label">小字号</span></button>}
    {props.wakeLockControl}
    {props.notationMode === 'staff' && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="音级颜色" title="按当前调性为五线谱音符标注首调音级颜色" aria-checked={props.degreeColors} onClick={() => props.onDegreeColorsChange(!props.degreeColors)}><ScoreControlIcon name="staff" /><span className="nav-action-label">音级颜色</span></button>}
    <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="小节号" {...shortcutHint('measureNumbers', '小节号')} aria-checked={props.measureNumbers} onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}><ScoreControlIcon name="measureNumbers" /><span className="nav-action-label">小节号</span></button>
    {props.hasLyrics && <button className="action-button reader-reading-toggle" type="button" role="switch" aria-label="歌词" title="歌词" aria-checked={props.showLyrics} onClick={() => props.onShowLyricsChange(!props.showLyrics)}><ScoreControlIcon name="lyrics" /><span className="nav-action-label">歌词</span></button>}
  </>
}
