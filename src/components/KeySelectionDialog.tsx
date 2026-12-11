import { useId, type RefObject } from 'react'
import { CircleOfFifths } from './CircleOfFifths'

export function KeySelectionDialog({ dialogRef, originalKey, selectedKey, disabled = false, onSelect }: {
  dialogRef: RefObject<HTMLDialogElement | null>
  originalKey?: string
  selectedKey: number
  disabled?: boolean
  onSelect: (target: number) => void
}) {
  const titleId = useId()
  return <dialog ref={dialogRef} className="transpose-dialog key-selection-dialog" aria-labelledby={titleId} onClick={event => {
    if (event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close()
    }
  }}>
    <div className="transpose-dialog-header">
      <h2 id={titleId}>选择调性</h2>
      <button type="button" className="control-button" aria-label="关闭调性选择" onClick={() => dialogRef.current?.close()}>×</button>
    </div>
    <CircleOfFifths originalKey={originalKey} selectedKey={selectedKey} disabled={disabled} onSelect={target => {
      onSelect(target)
      dialogRef.current?.close()
    }} />
  </dialog>
}
