import type { PlaybackScore } from '@m3n/score-renderer'
import { queryPlaybackElements } from './score-playback-elements'
import { scoreInkBounds } from './score-ink-bounds'

export function drawStartupBeat(paper: HTMLElement | null, score: PlaybackScore | null, beat: 1 | 2 | 3, milliseconds: number) {
  const first = score?.nextElementAtTime(milliseconds) ?? score?.elementsAtTime(milliseconds)[0]
  if (!first) return
  const measures = new Set(queryPlaybackElements(paper, first.xmlId, first.rendition)
    .map(element => element.closest<SVGGElement>('g.measure')).filter(measure => measure !== null))
  for (const measure of measures) {
    addMeasureHighlight(measure, 'startup-beat-highlight')
    const background = measure.querySelector<SVGRectElement>(':scope > .startup-beat-highlight')!
    background.setAttribute('data-beat', String(beat))
    measure.prepend(background)
  }
}

export function addMeasureHighlight(measure: SVGGElement, className: string, placement: 'back' | 'front' = 'front') {
  const existing = measure.querySelector<SVGRectElement>(`:scope > .${className}`)
  if (existing) return existing
  const system = measure.closest<SVGGElement>('g.system')
  const measureBounds = scoreInkBounds(measure) ?? measure.getBBox?.()
  if (!measureBounds) return
  const systemBounds = system ? scoreInkBounds(system) ?? system.getBBox?.() ?? measureBounds : measureBounds
  // Music-font getBBox() includes em-box whitespace well outside the engraved
  // row. Prefer renderer ink bounds, or numbered measured row bounds.
  const numberedSystemTop = Number(system?.dataset.m3nTop)
  const numberedSystemBottom = Number(system?.dataset.m3nBottom)
  const hasNumberedSystemBounds = Number.isFinite(numberedSystemTop)
    && Number.isFinite(numberedSystemBottom) && numberedSystemBottom > numberedSystemTop
  const numberedMeasureStart = Number(measure.dataset.m3nMeasureStart)
  const numberedMeasureEnd = Number(measure.dataset.m3nMeasureEnd)
  // Use the exact engraved boundaries without padding into adjacent measures.
  // Native numbered bounds remain valid when a measure continues on another system.
  const left = Number.isFinite(numberedMeasureStart)
    ? numberedMeasureStart
    : measureBounds.x
  const right = Number.isFinite(numberedMeasureEnd)
    ? numberedMeasureEnd
    : measureBounds.x + measureBounds.width
  const band = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  band.classList.add(className)
  band.setAttribute('aria-hidden', 'true')
  band.setAttribute('x', String(left))
  band.setAttribute('y', String(hasNumberedSystemBounds ? numberedSystemTop : systemBounds.y))
  band.setAttribute('width', String(Math.max(0, right - left)))
  band.setAttribute('height', String(hasNumberedSystemBounds ? numberedSystemBottom - numberedSystemTop : systemBounds.height))
  if (placement === 'back') measure.prepend(band)
  else measure.append(band)
  return band
}

export function addInvalidMeasureHighlights(paper: HTMLElement, invalidMeasureIds: readonly string[]) {
  const invalidIds = new Set(invalidMeasureIds)
  paper.querySelectorAll<SVGGElement>('g.measure[id]').forEach((measure) => {
    if (!invalidIds.has(measure.dataset.m3nMeasureId ?? measure.id)) {
      measure.querySelector(':scope > .measure-error-highlight')?.remove()
      return
    }
    addMeasureHighlight(measure, 'measure-error-highlight')
  })
}
