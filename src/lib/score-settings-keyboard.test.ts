// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { attachScoreSettingsKeyboard, SCORE_SETTINGS_SHORTCUTS } from './score-settings-keyboard'

let root: HTMLElement, destroy: () => void
const actions = { notation: vi.fn(), compact: vi.fn(), pagination: vi.fn(), measureNumbers: vi.fn() }
beforeEach(() => {
  root = document.createElement('main')
  root.innerHTML = '<button>reading</button><input type="radio"><input><textarea></textarea><select></select><div contenteditable="true"><span>editing</span></div><div role="textbox"></div>'
  document.body.append(root)
  destroy = attachScoreSettingsKeyboard(root, actions)
})
afterEach(() => { destroy(); document.body.replaceChildren(); vi.clearAllMocks() })

function press(code = 'Digit1', target: Element = document.body, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: '!', code, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true, ...options })
  target.dispatchEvent(event)
  return event
}

it('handles all four physical digit shortcuts, including shifted keys, and cleans up', () => {
  for (const name of Object.keys(actions) as (keyof typeof actions)[]) {
    expect(press(SCORE_SETTINGS_SHORTCUTS[name].code).defaultPrevented).toBe(true)
    expect(actions[name]).toHaveBeenCalledOnce()
  }
  destroy()
  expect(press().defaultPrevented).toBe(false)
  expect(actions.notation).toHaveBeenCalledOnce()
})

it('preserves other modifiers, repeats, composition and previously consumed events', () => {
  for (const options of [{ ctrlKey: false }, { shiftKey: false }, { altKey: true }, { metaKey: true }, { repeat: true }, { isComposing: true }]) {
    expect(press('Digit1', document.body, options).defaultPrevented).toBe(false)
  }
  expect(press('Digit5').defaultPrevented).toBe(false)
  document.body.addEventListener('keydown', event => event.preventDefault(), { once: true })
  press()
  expect(actions.notation).not.toHaveBeenCalled()
})

it('leaves text entry and outside controls alone but works on settings buttons and radios', () => {
  for (const target of root.querySelectorAll('input:not([type="radio"]), textarea, select, [contenteditable] span, [role="textbox"]')) {
    expect(press('Digit1', target).defaultPrevented).toBe(false)
  }
  const outside = document.createElement('button')
  document.body.append(outside)
  expect(press('Digit1', outside).defaultPrevented).toBe(false)
  expect(actions.notation).not.toHaveBeenCalled()
  for (const target of root.querySelectorAll('button, input[type="radio"]')) {
    expect(press('Digit1', target).defaultPrevented).toBe(true)
  }
  expect(actions.notation).toHaveBeenCalledTimes(2)
})

it.each(['<dialog open></dialog>', '<div role="dialog" aria-modal="true"></div>'])('respects modal dialogs: %s', markup => {
  document.body.insertAdjacentHTML('beforeend', markup)
  expect(press().defaultPrevented).toBe(false)
  expect(actions.notation).not.toHaveBeenCalled()
})

it('allows nonmodal reading panels and does not consume unavailable settings', () => {
  root.insertAdjacentHTML('beforeend', '<div role="dialog" data-popover-fallback><button>setting</button></div>')
  expect(press('Digit2', root.querySelector('[role="dialog"] button')!).defaultPrevented).toBe(true)
  expect(actions.compact).toHaveBeenCalledOnce()
  destroy()
  destroy = attachScoreSettingsKeyboard(root, { notation: actions.notation, measureNumbers: actions.measureNumbers })
  expect(press('Digit2').defaultPrevented).toBe(false)
  expect(press('Digit3').defaultPrevented).toBe(false)
  expect(press('Digit4').defaultPrevented).toBe(true)
  expect(actions.measureNumbers).toHaveBeenCalledOnce()
})
