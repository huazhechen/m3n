import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { usePracticeMetronome } from '../hooks/usePracticeMetronome'
import { useScreenWakeLock } from '../hooks/useScreenWakeLock'
import { readRendererSetting, writeRendererSetting } from '../lib/renderer-settings'
import { MetronomePanel } from './MetronomePanel'
import { ScoreControlIcon } from './ScoreControlIcon'
import { NavActionContent, TopNav } from './TopNav'

export type ScoreReadingControls = {
  readingControlsTarget: HTMLElement | null
  readingMenuTarget: HTMLElement | null
  wakeLockControl: ReactNode
}

/** Reader and editor share navigation; the renderer owns the reading state. */
export function ScoreNavigation({ children, menuActions, immersive = false, showMetronome = true }: {
  children: (controls: ScoreReadingControls) => ReactNode
  menuActions: (closeMenu: () => void) => ReactNode
  immersive?: boolean
  showMetronome?: boolean
}) {
  const [readingControlsTarget, setReadingControlsTarget] = useState<HTMLDivElement | null>(null)
  const [readingMenuTarget, setReadingMenuTarget] = useState<HTMLDivElement | null>(null)
  const moreId = useId()
  const moreRef = useRef<HTMLDivElement>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const metronomeId = useId()
  const metronomeRef = useRef<HTMLDivElement>(null)
  const [metronomeOpen, setMetronomeOpen] = useState(false)
  const practice = usePracticeMetronome()
  const [keepAwake, setKeepAwake] = useState(() => readRendererSetting('m3n:keep-awake', 1, 0, 1) === 1)
  const wakeLock = useScreenWakeLock(keepAwake)
  useEffect(() => {
    moreRef.current?.hidePopover()
    metronomeRef.current?.hidePopover()
  }, [immersive])

  const wakeLockControl = <button type="button" role="switch" aria-label="屏幕常亮" aria-checked={keepAwake && wakeLock.supported}
    title={!wakeLock.supported ? '当前浏览器不支持屏幕常亮' : keepAwake ? wakeLock.active ? '保持屏幕常亮' : '等待系统允许屏幕常亮' : '开启屏幕常亮'}
    disabled={!wakeLock.supported} onClick={() => { const value = !keepAwake; setKeepAwake(value); writeRendererSetting('m3n:keep-awake', value ? 1 : 0) }}>
    <ScoreControlIcon name="sun" /><span>{wakeLock.supported ? '常亮' : '常亮（不支持）'}</span>
  </button>

  return <>
    <TopNav morePopover={{ id: moreId, open: moreOpen }} actions={<div className="score-reader-actions">
      <div ref={setReadingControlsTarget} className="reader-reading-controls" />
      {showMetronome && <button type="button" className="action-button reader-metronome-button" aria-label="节拍器" aria-haspopup="dialog" aria-expanded={metronomeOpen} aria-controls={metronomeId} popoverTarget={metronomeId} title="节拍器"><NavActionContent action="metronome" /></button>}
    </div>} />
    <div ref={moreRef} id={moreId} popover="auto" role="dialog" aria-label="更多选项" className="reader-more-popover" onToggle={event => setMoreOpen(event.newState === 'open')}>
      <div ref={setReadingMenuTarget} className="reader-menu-settings" />
      <hr />
      {menuActions(() => moreRef.current?.hidePopover())}
    </div>
    {showMetronome && <div ref={metronomeRef} id={metronomeId} popover="auto" role="dialog" aria-label="节拍器设置" className="reader-metronome-popover" onToggle={event => setMetronomeOpen(event.newState === 'open')}>
      <MetronomePanel controller={practice} onStarted={() => metronomeRef.current?.hidePopover()} />
    </div>}
    {children({ readingControlsTarget, readingMenuTarget, wakeLockControl })}
  </>
}
