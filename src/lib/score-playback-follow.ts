/** Minimum vertical movement needed to reveal a row; tall rows align at the top. */
export function playbackScrollDelta(top: number, bottom: number, visibleTop: number, visibleBottom: number) {
  if (top < visibleTop) return top - visibleTop
  if (bottom > visibleBottom && bottom - top <= visibleBottom - visibleTop) return bottom - visibleBottom
  if (bottom > visibleBottom && top > visibleTop) return top - visibleTop
  return 0
}

function playbackViewport(bounds: DOMRect) {
  let top = 12
  let bottom = window.innerHeight - 12
  for (const overlay of document.querySelectorAll<HTMLElement>('.top-nav, .floating-controls .control-transport, .immersion-toggle')) {
    if (getComputedStyle(overlay).visibility === 'hidden' || !overlay.getClientRects().length) continue
    const rect = overlay.getBoundingClientRect()
    if (rect.right <= bounds.left || rect.left >= bounds.right) continue
    if (overlay.matches('.top-nav')) top = Math.max(top, rect.bottom + 12)
    else bottom = Math.min(bottom, rect.top - 12)
  }
  return { top, bottom, left: 0, right: window.innerWidth }
}

/** Any visible part of an active note/rest is enough to keep the return button hidden. */
export function playbackPositionIsOffscreen(paper: HTMLElement) {
  let targets = [...paper.querySelectorAll('.is-playing')].filter(target => target.closest('g.measure, g.is-playing-measure'))
  if (!targets.length) targets = [...paper.querySelectorAll('g.is-playing-measure')]
  return targets.length > 0 && !targets.some(target => {
    const bounds = target.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return false
    const viewport = playbackViewport(bounds)
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      const clipY = /(auto|scroll|hidden|clip)/.test(style.overflowY)
      const clipX = /(auto|scroll|hidden|clip)/.test(style.overflowX)
      if (!clipY && !clipX) continue
      const rect = parent.getBoundingClientRect()
      if (clipY) { viewport.top = Math.max(viewport.top, rect.top); viewport.bottom = Math.min(viewport.bottom, rect.bottom) }
      if (clipX) { viewport.left = Math.max(viewport.left, rect.left); viewport.right = Math.min(viewport.right, rect.right) }
    }
    return bounds.bottom > viewport.top && bounds.top < viewport.bottom
      && bounds.right > viewport.left && bounds.left < viewport.right
  })
}

/** Reader playback follows engraved row bounds without moving focus or editor selections. */
export function followPlayingMeasure(measure: SVGGElement) {
  const target = measure.querySelector('.measure-playback-highlight') ?? measure
  const bounds = target.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const { top, bottom } = playbackViewport(bounds)
  // Zoomed paper can scroll independently of the page.
  for (let parent = measure.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) {
      const rect = parent.getBoundingClientRect()
      const delta = playbackScrollDelta(bounds.top, bounds.bottom, Math.max(top, rect.top + 12), Math.min(bottom, rect.bottom - 12))
      if (delta) parent.scrollBy({ top: delta, behavior: 'instant' })
      return
    }
  }
  const delta = playbackScrollDelta(bounds.top, bounds.bottom, top, bottom)
  if (delta) window.scrollBy({ top: delta, behavior: 'instant' })
}
