import { useId, type RefObject } from 'react'
import { CircleOfFifths } from './CircleOfFifths'
import { keyPitchClass } from '../lib/transpose-key'
import { harmonicaScale } from '../lib/harmonica-scales'

const scaleScores = Array.from({ length: 12 }, (_, key) => harmonicaScale(key, 'standard').total)

export function KeySelectionDialog({ dialogRef, originalKey, selectedKey, disabled = false, onSelect, recommendations = false }: {
  dialogRef: RefObject<HTMLDialogElement | null>
  originalKey: string
  selectedKey: number
  disabled?: boolean
  recommendations?: boolean
  onSelect: (target: number) => void
}) {
  const titleId = useId()
  return <dialog ref={dialogRef} className={`transpose-dialog key-selection-dialog${recommendations ? ' has-advice' : ''}`} aria-labelledby={titleId} onClick={event => {
    if (event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close()
    }
  }}>
    <div className="transpose-dialog-header">
      <h2 id={titleId}>选择调性</h2>
      <button type="button" className="control-button" aria-label="关闭调性选择" onClick={() => dialogRef.current?.close()}>×</button>
    </div>
    {recommendations && <p className="transpose-advice">颜色综合标准调音顺阶难度和距当前调的半音数，越绿越建议。小调使用关系大调估计，实际曲目及音域可能不同。</p>}
    <CircleOfFifths advice={recommendations ? (major, target) => {
      const difficulty = scaleScores[keyPitchClass(major)]!
      const distance = Math.min((target - selectedKey + 12) % 12, (selectedKey - target + 12) % 12)
      const score = difficulty * .7 + (20 + distance * 130 / 6) * .3
      return { color: `hsl(${145 - 120 * Math.max(0, Math.min(1, (score - 20) / 130))} 65% 78%)`, description: `标准调音顺阶难度${difficulty}分，距当前调${distance}半音` }
    } : undefined} originalKey={originalKey} selectedKey={selectedKey} disabled={disabled} onSelect={target => {
      onSelect(target)
      dialogRef.current?.close()
    }} />
  </dialog>
}
