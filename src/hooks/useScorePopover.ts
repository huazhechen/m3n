import { useCallback, useEffect, useId, useRef, useState } from 'react'

export function useScorePopover() {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const native = typeof HTMLElement.prototype.showPopover === 'function'
    && typeof HTMLElement.prototype.hidePopover === 'function'
    && 'popoverTargetElement' in HTMLButtonElement.prototype

  const close = useCallback(() => {
    if (native) ref.current?.hidePopover()
    else setOpen(false)
  }, [native])

  useEffect(() => {
    const panel = ref.current
    if (native || !open || !panel) return
    const doc = panel.ownerDocument
    const trigger = () => doc.querySelector<HTMLButtonElement>(`button[aria-controls="${id}"]`)
    const dismiss = (event: MouseEvent) => {
      const target = event.target as Node
      if (!panel.contains(target) && !trigger()?.contains(target)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || doc.querySelector('dialog[open]')) return
      close()
      trigger()?.focus()
    }
    doc.addEventListener('click', dismiss)
    doc.addEventListener('keydown', escape)
    return () => {
      doc.removeEventListener('click', dismiss)
      doc.removeEventListener('keydown', escape)
    }
  }, [close, id, native, open])

  return {
    id,
    open,
    close,
    triggerProps: {
      popoverTarget: native ? id : undefined,
      onClick: native ? undefined : () => setOpen(value => !value),
    },
    panelProps: {
      ref,
      id,
      popover: native ? 'auto' as const : undefined,
      hidden: !native && !open,
      'data-popover-fallback': native ? undefined : '',
      onToggle: native ? (event: { newState: string }) => setOpen(event.newState === 'open') : undefined,
    },
  }
}
