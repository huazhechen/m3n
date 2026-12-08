/** Reader shortcuts leave form controls and overlays alone at every zoom level. */
export function attachScoreKeyboard(root: HTMLElement, navigate: (direction: 'previous' | 'next') => void) {
  const doc = root.ownerDocument
  const keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || !['ArrowLeft', 'ArrowRight'].includes(event.key) || doc.querySelector('dialog[open], [data-popover-fallback]:not([hidden]), :is(:popover-open)')) return
    const target = event.target instanceof Element ? event.target : null
    if (target && (target.closest('a, button, input, select, textarea, [role="slider"], [role="textbox"], [contenteditable]')
      || !root.contains(target) && target !== doc.body && target !== doc.documentElement)) return
    event.preventDefault()
    navigate(event.key === 'ArrowLeft' ? 'previous' : 'next')
  }
  doc.addEventListener('keydown', keydown)
  return () => doc.removeEventListener('keydown', keydown)
}
