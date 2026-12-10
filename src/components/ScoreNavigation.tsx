import { useEffect, useState, type ReactNode } from 'react'
import { usePracticeMetronome } from '../hooks/usePracticeMetronome'
import { useScorePopover } from '../hooks/useScorePopover'
import { useScreenWakeLock } from '../hooks/useScreenWakeLock'
import { readRendererSetting, writeRendererSetting } from '../lib/renderer-settings'
import { MetronomePanel } from './MetronomePanel'
import { ScoreControlIcon } from './ScoreControlIcon'
import { NavActionContent, TopNav } from './TopNav'

export type ScoreReadingControls = {
  readingMenuTarget: HTMLElement | null
  wakeLockControl: ReactNode
}

/** Reader and editor share navigation; the renderer owns the reading state. */
export function ScoreNavigation({ children, menuActions, trailingActions, immersive = false, showMetronome = true }: {
  children: (controls: ScoreReadingControls) => ReactNode
  menuActions?: (closeMenu: () => void) => ReactNode
  trailingActions?: ReactNode
  immersive?: boolean
  showMetronome?: boolean
}) {
  const [readingMenuTarget, setReadingMenuTarget] = useState<HTMLDivElement | null>(null)
  const reading = useScorePopover()
  const more = useScorePopover()
  const metronome = useScorePopover()
  const { close: closeReading } = reading
  const { close: closeMore } = more
  const { close: closeMetronome } = metronome
  const practice = usePracticeMetronome()
  const [keepAwake, setKeepAwake] = useState(() => readRendererSetting('m3n:keep-awake', 1, 0, 1) === 1)
  const wakeLock = useScreenWakeLock(keepAwake)
  useEffect(() => {
    closeReading()
    closeMore()
    closeMetronome()
  }, [immersive, closeReading, closeMore, closeMetronome])

  const wakeLockControl = <button type="button" role="switch" aria-label="屏幕常亮" aria-checked={keepAwake && wakeLock.supported}
    title={!wakeLock.supported ? '当前浏览器不支持屏幕常亮' : keepAwake ? wakeLock.active ? '保持屏幕常亮' : '等待系统允许屏幕常亮' : '开启屏幕常亮'}
    disabled={!wakeLock.supported} onClick={() => { const value = !keepAwake; setKeepAwake(value); writeRendererSetting('m3n:keep-awake', value ? 1 : 0) }}>
    <ScoreControlIcon name="sun" /><span>{wakeLock.supported ? '常亮' : '常亮（不支持）'}</span>
  </button>

  return <>
    <TopNav showMore={!!menuActions} morePopover={{ id: more.id, open: more.open, ...more.triggerProps }} actions={<div className="score-reader-actions">
      <button type="button" className="action-button reader-reading-button" aria-label="阅读设置" aria-haspopup="dialog" aria-expanded={reading.open} aria-controls={reading.id} {...reading.triggerProps} title="阅读设置"><NavActionContent action="reading" /></button>
      {showMetronome && <button type="button" className="action-button reader-metronome-button" aria-label="节拍器" aria-haspopup="dialog" aria-expanded={metronome.open} aria-controls={metronome.id} {...metronome.triggerProps} title="节拍器"><NavActionContent action="metronome" /></button>}
      {trailingActions}
    </div>} />
    <div {...reading.panelProps} role="dialog" aria-label="阅读设置" className="reader-menu-popover reader-reading-popover">
      <div ref={setReadingMenuTarget} className="reader-menu-settings" />
    </div>
    {menuActions && <div {...more.panelProps} role="dialog" aria-label="更多选项" className="reader-menu-popover reader-more-popover">
      {menuActions(closeMore)}
    </div>}
    {showMetronome && <div {...metronome.panelProps} role="dialog" aria-label="节拍器设置" className="reader-metronome-popover">
      <MetronomePanel controller={practice} onStarted={closeMetronome} />
    </div>}
    {children({ readingMenuTarget, wakeLockControl })}
  </>
}
