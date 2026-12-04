import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PLAYBACK_TONES, type PlaybackTone } from '@m3n/score-renderer/tones'
import { NOTATION_MODES, type NotationMode } from '../lib/renderer-settings'

import { CIRCLE_OF_FIFTHS, TRANSPOSE_KEYS, currentKeyIndex, isMinorKey, keyPitchClass, nearestKeyTranspose } from '../lib/transpose-key'
import { CircleOfFifths } from './CircleOfFifths'
import { ScoreControlIcon } from './ScoreControlIcon'
import { ScoreWidthControl } from './ScoreWidthControl'
import { PlaybackSpeedControl } from './PlaybackSpeedControl'
import { ReaderHeaderControls, ReaderSettings } from './ReaderSettings'
import { useImmersiveTransport } from '../hooks/useImmersiveTransport'
import { PlaybackProgressControl } from './PlaybackProgressControl'

type ScoreControlsProps = {
  playbackOnly?: boolean
  contained?: boolean
  immersive?: boolean
  immersiveReveal?: number
  followDetached?: boolean
  onResumeFollow?: () => void
  hasLyrics?: boolean
  showLyrics?: boolean
  onShowLyricsChange?: (enabled: boolean) => void
  readingControlsTarget?: HTMLElement | null
  readingMenuTarget?: HTMLElement | null
  wakeLockControl?: ReactNode
  editableWidth?: boolean
  isPlaying: boolean
  isLoading: boolean
  progress: number
  bpm: number
  width: number
  originalKey: string
  transpose: number
  metronomeEnabled: boolean
  dynamicsEnabled: boolean
  onDynamicsChange: (enabled: boolean) => void
  paged: boolean
  onPagedChange: (enabled: boolean) => void
  notationMode: NotationMode
  onNotationModeChange: (mode: NotationMode) => void
  measureNumbers: boolean
  tone: PlaybackTone
  toneLoading: boolean
  toneError: string
  onToneChange: (tone: PlaybackTone) => void
  onToneRetry: () => void
  onTogglePlayback: () => void
  onSeekStart: () => void
  onSeek: (progress: number) => void
  onSeekCommit: () => void
  onBpmChange: (bpm: number) => void
  onResetBpm: () => void
  onWidthChange: (width: number) => void
  onResetWidth: () => void
  onTransposeChange: (transpose: number) => void
  onMetronomeChange: (enabled: boolean) => void
  onMeasureNumbersChange: (enabled: boolean) => void
}

export function ScoreControls(props: ScoreControlsProps) {
  const widthDialogRef = useRef<HTMLDialogElement>(null)
  const widthTitleId = useId()
  const notationDialogRef = useRef<HTMLDialogElement>(null)
  const notationTitleId = useId()
  const notationLabel = NOTATION_MODES.find(mode => mode.value === props.notationMode)!.label
  const toneDialogRef = useRef<HTMLDialogElement>(null)
  const toneTitleId = useId()
  const selectedTone = PLAYBACK_TONES.find(item => item.value === props.tone)!
  const keyDialogRef = useRef<HTMLDialogElement>(null)
  const keyTitleId = useId()
  const settingsId = useId()
  const settingsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (props.immersive) {
      settingsRef.current?.hidePopover()
    }
  }, [props.immersive])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const transport = useImmersiveTransport(!!props.immersive, props.immersiveReveal ?? 0, settingsOpen)
  const selectedKey = currentKeyIndex(props.originalKey, props.transpose)
  const selectedKeyLabel = isMinorKey(props.originalKey)
    ? CIRCLE_OF_FIFTHS.find(([, minor]) => keyPitchClass(minor) === selectedKey)![1]
    : TRANSPOSE_KEYS[selectedKey]
  const readerControls = props.readingControlsTarget !== undefined
  const settingsLabel = readerControls ? '播放设置' : '乐谱设置'
  const playLabel = props.isPlaying ? '暂停' : '播放'
  const playLoading = props.isLoading && !props.isPlaying
  const readingOptions = <>
      <button type="button" role="switch" aria-label="分页" aria-checked={props.paged} title="分页显示" className="control-button" onClick={() => props.onPagedChange(!props.paged)}>
          <ScoreControlIcon name="paged" /><span>分页</span>
        </button>
      <button type="button" aria-label={`选择记谱方式，当前${notationLabel}`} aria-haspopup="dialog" className="control-button notation-selector" onClick={() => {
        notationDialogRef.current?.showModal()
        notationDialogRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
      }}><ScoreControlIcon name={props.notationMode === 'staff' ? 'staff' : 'movableDo'} /><span>{notationLabel}</span></button>
      <button type="button" role="switch" aria-label="小节号" aria-checked={props.measureNumbers} title="显示小节号" className="control-button" onClick={() => props.onMeasureNumbersChange(!props.measureNumbers)}>
          <ScoreControlIcon name="measureNumbers" /><span>小节号</span>
        </button>
  </>
  const notationDialog = <dialog ref={notationDialogRef} className="transpose-dialog" aria-labelledby={notationTitleId}>
      <div className="transpose-dialog-header"><h2 id={notationTitleId}>选择记谱方式</h2><button type="button" className="control-button" aria-label="关闭记谱方式选择" onClick={() => notationDialogRef.current?.close()}>×</button></div>
      <div className="tone-options notation-options">
        {NOTATION_MODES.map(mode => <button key={mode.value} type="button" className="control-button" aria-pressed={mode.value === props.notationMode} onClick={() => {
          props.onNotationModeChange(mode.value)
          notationDialogRef.current?.close()
        }}>{mode.label}</button>)}
      </div>
    </dialog>
  const toneDialog = <dialog ref={toneDialogRef} className="transpose-dialog tone-dialog" aria-labelledby={toneTitleId} onClick={event => {
      if (event.target === event.currentTarget) {
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close()
      }
    }}>
      <div className="transpose-dialog-header"><h2 id={toneTitleId}>选择音色</h2><button type="button" className="control-button" aria-label="关闭音色选择" onClick={() => toneDialogRef.current?.close()}>×</button></div>
      <div className="tone-options">
        {PLAYBACK_TONES.map(tone => <button key={tone.value} type="button" className="control-button" title={tone.label} aria-pressed={tone.value === props.tone} onClick={() => {
          toneDialogRef.current?.close()
          if (tone.value !== props.tone) props.onToneChange(tone.value)
        }}><ScoreControlIcon name={tone.value} /><span>{tone.label}</span></button>)}
      </div>
    </dialog>
  const keyDialog = <dialog ref={keyDialogRef} className="transpose-dialog" aria-labelledby={keyTitleId} onClick={event => {
      if (event.target === event.currentTarget) {
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close()
      }
    }}>
      <div className="transpose-dialog-header"><h2 id={keyTitleId}>选择调性</h2><button type="button" className="control-button" aria-label="关闭调性选择" onClick={() => keyDialogRef.current?.close()}>×</button></div>
      <CircleOfFifths originalKey={props.originalKey} selectedKey={selectedKey} disabled={props.isLoading} onSelect={target => {
        props.onTransposeChange(nearestKeyTranspose(props.originalKey, target))
        keyDialogRef.current?.close()
      }} />
    </dialog>
  const controls = <div className={props.playbackOnly ? 'audio-controls playback-only' : `audio-controls floating-controls${props.contained ? ' contained-controls' : ''}`} data-immersive={props.immersive || undefined} data-revealed={transport.visible || undefined}
    onPointerDown={transport.hold} onPointerMove={transport.touch} onPointerUp={transport.release} onPointerCancel={transport.release}
    onFocusCapture={event => { if (event.target.matches(':focus-visible')) transport.hold() }}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) transport.release() }} data-reader-controls={!!readerControls || undefined} role="group" aria-label="乐谱控制">
    {props.followDetached && <button type="button" className="control-button playback-resume-follow" onClick={props.onResumeFollow}>回到播放位置</button>}
    <div className="control-transport">
        <button type="button" className="control-button playback-toggle" aria-label={playLabel} title={playLoading ? '加载中' : playLabel} aria-busy={playLoading || undefined} aria-disabled={playLoading || undefined} onClick={() => { if (!playLoading) props.onTogglePlayback() }}>
          <ScoreControlIcon name={props.isPlaying ? 'pause' : 'play'} /><span>{playLoading ? '加载中' : playLabel}</span>
        </button>
        <div className="transport-slider">
          <PlaybackProgressControl progress={props.progress} isPlaying={props.isPlaying}
            onSeekStart={props.onSeekStart} onSeek={props.onSeek} onSeekCommit={props.onSeekCommit} />
        </div>
      {props.playbackOnly ? (<button type="button" role="switch" aria-label="节拍器" aria-checked={props.metronomeEnabled} title="节拍器" className="control-button metronome-toggle" disabled={props.isLoading} onClick={() => props.onMetronomeChange(!props.metronomeEnabled)}>
          <ScoreControlIcon name="metronome" /><span>节拍器</span>
        </button>) : (<button type="button" className="control-button settings-toggle" aria-label={settingsLabel} aria-haspopup="dialog" aria-expanded={settingsOpen} aria-controls={settingsId} popoverTarget={settingsId} title={settingsLabel}>
        <ScoreControlIcon name="settings" />
      </button>)}
    </div>
    {!props.playbackOnly && <>
      <div ref={settingsRef} id={settingsId} popover="auto" role="dialog" aria-label={settingsLabel} className="control-settings-popover" onToggle={event => setSettingsOpen(event.newState === 'open')}>
        {!readerControls && <div className="control-settings-header"><strong>{settingsLabel}</strong><button type="button" className="control-button" aria-label={`关闭${settingsLabel}`} onClick={() => settingsRef.current?.hidePopover()}>×</button></div>}
        <div className="control-sliders">
      <PlaybackSpeedControl bpm={props.bpm} onChange={props.onBpmChange} onReset={props.onResetBpm} />
      {!readerControls && <ScoreWidthControl width={props.width} onChange={props.onWidthChange} onReset={props.onResetWidth} />}

        </div>
        <div className={`control-options${readerControls ? ' playback-options' : ''}`}>
          <button type="button" role="switch" aria-label="节拍器" aria-checked={props.metronomeEnabled} title="节拍器" className="control-button metronome-toggle" disabled={props.isLoading} onClick={() => props.onMetronomeChange(!props.metronomeEnabled)}>
          <ScoreControlIcon name="metronome" /><span>节拍器</span>
        </button>
      <button type="button" aria-label={`选择音色，当前${selectedTone.label}`} aria-haspopup="dialog" aria-busy={props.toneLoading || undefined} title="选择音色" className="control-button tone-selector" onClick={() => {
        toneDialogRef.current?.showModal()
        toneDialogRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
      }}>
        <ScoreControlIcon name={props.tone} /><span>{selectedTone.label}</span>
      </button>
      {!readerControls && readingOptions}
      {!readerControls && <button type="button" role="switch" aria-label="力度模式" aria-checked={props.dynamicsEnabled} title="按乐谱力度标记播放" className="control-button" onClick={() => props.onDynamicsChange(!props.dynamicsEnabled)}><ScoreControlIcon name="dynamics" /><span>力度模式</span></button>}
      <button type="button" className="control-button transpose-key-button" aria-label={`移调，当前${selectedKeyLabel}调`} aria-haspopup="dialog" title="选择调性" disabled={props.isLoading} onClick={() => {
        keyDialogRef.current?.showModal()
        keyDialogRef.current?.querySelector<SVGElement>('[aria-pressed="true"]')?.focus()
      }}><span className="transpose-key-icon" aria-hidden="true">{selectedKeyLabel}</span><span>移调</span></button>
        </div>
    {(props.toneLoading || props.toneError) && <div className="control-tone-status" role="status">{props.toneError || `正在加载${selectedTone.label}音色…`}{props.toneError && <button type="button" className="control-button" onClick={props.onToneRetry}>重试加载音色</button>}</div>}
        {!readerControls && notationDialog}
        {toneDialog}
        {keyDialog}
      </div>

    </>}
  </div>
  return <>
    {props.playbackOnly || props.contained ? controls : createPortal(controls, document.body)}
    {props.readingControlsTarget && createPortal(<ReaderHeaderControls
      notationMode={props.notationMode} onNotationModeChange={props.onNotationModeChange}
    />, props.readingControlsTarget)}
    {props.readingMenuTarget && createPortal(<ReaderSettings
      wakeLockControl={props.wakeLockControl}
      dynamicsEnabled={props.dynamicsEnabled} onDynamicsChange={props.onDynamicsChange}
      hasLyrics={props.hasLyrics ?? false} showLyrics={props.showLyrics ?? true} onShowLyricsChange={props.onShowLyricsChange ?? (() => {})}
      paged={props.paged} onPagedChange={props.onPagedChange}
      measureNumbers={props.measureNumbers} onMeasureNumbersChange={props.onMeasureNumbersChange}
      widthControl={props.editableWidth && <button type="button" className="action-button" aria-label="乐谱宽度" aria-haspopup="dialog" onClick={() => widthDialogRef.current?.showModal()}><ScoreControlIcon name="width" /><span>乐谱宽度</span></button>}
    />, props.readingMenuTarget)}
    {readerControls && props.editableWidth && <dialog ref={widthDialogRef} className="transpose-dialog score-width-dialog" aria-labelledby={widthTitleId}>
      <div className="transpose-dialog-header"><h2 id={widthTitleId}>乐谱宽度</h2><button type="button" className="control-button" aria-label="关闭乐谱宽度" onClick={() => widthDialogRef.current?.close()}>×</button></div>
      <ScoreWidthControl width={props.width} onChange={props.onWidthChange} onReset={props.onResetWidth} />
    </dialog>}
  </>
}
