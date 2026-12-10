export const SCORE_SETTINGS_SHORTCUTS = {
  notation: { code: 'Digit1', label: 'Ctrl+Shift+1', aria: 'Control+Shift+1' },
  compact: { code: 'Digit2', label: 'Ctrl+Shift+2', aria: 'Control+Shift+2' },
  pagination: { code: 'Digit3', label: 'Ctrl+Shift+3', aria: 'Control+Shift+3' },
  measureNumbers: { code: 'Digit4', label: 'Ctrl+Shift+4', aria: 'Control+Shift+4' },
} as const

type SettingsActions = Partial<Record<keyof typeof SCORE_SETTINGS_SHORTCUTS, () => void>>

/** Only the active reader/editor owns shortcuts; text entry and modal dialogs keep their keys. */
export function attachScoreSettingsKeyboard(root: HTMLElement, actions: SettingsActions) {
  const doc = root.ownerDocument
  const keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || !event.ctrlKey || !event.shiftKey
      || event.altKey || event.metaKey || doc.querySelector('dialog[open], [aria-modal="true"]')) return
    const target = event.target instanceof Element ? event.target : null
    if (target && (!root.contains(target) && target !== doc.body && target !== doc.documentElement
      || target.closest('textarea, select, [role="textbox"], [contenteditable]')
      || target instanceof HTMLInputElement && !['radio', 'checkbox', 'range', 'button', 'submit', 'reset'].includes(target.type))) return
    for (const name of Object.keys(SCORE_SETTINGS_SHORTCUTS) as (keyof SettingsActions)[]) {
      if (event.code !== SCORE_SETTINGS_SHORTCUTS[name].code || !actions[name]) continue
      event.preventDefault()
      actions[name]()
      break
    }
  }
  doc.addEventListener('keydown', keydown)
  return () => doc.removeEventListener('keydown', keydown)
}
