import { useEffect, type RefObject } from 'react'

/** Fit printed pages into the reader's remaining viewport without re-engraving. */
export function usePagedReaderLayout(paperRef: RefObject<HTMLDivElement | null>, enabled: boolean, immersive = false) {
  useEffect(() => {
    const paper = paperRef.current
    if (!paper || !enabled) return
    let frame = 0
    const clear = () => {
      delete paper.dataset.viewportPaged
      paper.style.removeProperty('--reader-page-width')
    }
    const update = () => {
      frame = 0
      const pages = [...paper.querySelectorAll<SVGSVGElement>(':scope > .score-page-sheet > svg')]
      if (!pages.length) { clear(); return }
      // Screen content keeps its aspect ratio with 8mm margins at A4-equivalent width.
      const aspect = (194 * 273 / 186 + 16) / 210
      if (!Number.isFinite(aspect) || aspect <= 0) return
      let bottomSpace = 0
      for (let ancestor = paper.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor)
        bottomSpace += parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth)
        if (ancestor.tagName === 'MAIN') break
      }
      const style = getComputedStyle(paper)
      const verticalPadding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
      const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      const top = paper.getBoundingClientRect().top + window.scrollY
      const height = Math.max(1, (window.visualViewport?.height ?? window.innerHeight) - top - bottomSpace - verticalPadding - 1)
      const width = Math.max(1, Math.min(paper.clientWidth - horizontalPadding, height / aspect))
      paper.dataset.viewportPaged = 'true'
      paper.style.setProperty('--reader-page-width', `${Math.floor(width * 100) / 100}px`)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
    const resize = new ResizeObserver(schedule)
    if (paper.parentElement) resize.observe(paper.parentElement)
    const main = paper.closest('main')
    if (main) resize.observe(main)
    const mutation = new MutationObserver(schedule)
    mutation.observe(paper, { childList: true })
    // Safe-area changes can move the controls while leaving observed box sizes unchanged.
    mutation.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-ios-standalone', 'data-android-qq-webview'] })
    window.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('resize', schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      mutation.disconnect()
      window.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('resize', schedule)
      clear()
    }
  }, [paperRef, enabled, immersive])
}
