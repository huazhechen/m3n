import type { PlaybackScore } from '@m3n/score-renderer'
import type { StartupBeat } from '@m3n/score-renderer/startup-cue'
import { scoreElementIndex } from './score-elements'
import { scoreInkBounds } from './score-ink-bounds'

export function drawStartupBeat(paper: HTMLElement | null, score: PlaybackScore | null, beat: StartupBeat, milliseconds: number) {
  const first = score?.nextElementAtTime(milliseconds) ?? score?.elementsAtTime(milliseconds)[0]
  if (!first || !paper) return
  const index = scoreElementIndex(paper)
  const measures = new Set(index.elements(first.xmlId, first.rendition).map(element => index.measures.get(element)))
  for (const measure of measures) if (measure) markStartupBeat(measure, beat)
}

export function markStartupBeat(measure: SVGGElement, beat: StartupBeat | null) {
  if (beat === null) {
    measure.querySelector(':scope > .startup-beat-highlight')?.remove()
    return
  }
  const background = addMeasureHighlight(measure, 'startup-beat-highlight', 'back')
  if (background) {
    background.setAttribute('data-beat', String(beat))
    measure.prepend(background)
  }
}

export function addMeasureHighlight(measure: SVGGElement, className: string, placement: 'back' | 'front' = 'front') {
  const existing = measure.querySelector<SVGRectElement>(`:scope > .${className}`)
  if (existing) return existing
  const bounds = measureHighlightBounds(measure)
  if (!bounds) return
  const band = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  band.classList.add(className)
  band.setAttribute('aria-hidden', 'true')
  for (const [name, value] of Object.entries(bounds)) band.setAttribute(name, String(value))
  if (placement === 'back') measure.prepend(band)
  else measure.append(band)
  return band
}

export function measureHighlightBounds(measure: SVGGElement) {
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
  return { x: left, y: hasNumberedSystemBounds ? numberedSystemTop : systemBounds.y,
    width: Math.max(0, right - left), height: hasNumberedSystemBounds ? numberedSystemBottom - numberedSystemTop : systemBounds.height }
}

const invalidMeasureOverlays = new WeakMap<HTMLElement, Map<SVGGElement, SVGRectElement>>()

export function addInvalidMeasureHighlights(paper: HTMLElement, invalidMeasureIds: readonly string[]) {
  const previous = invalidMeasureOverlays.get(paper)
  if (!previous && !invalidMeasureIds.length) return
  const next = new Map<SVGGElement, SVGRectElement>()
  if (invalidMeasureIds.length) {
    const { measureFragments } = scoreElementIndex(paper)
    for (const id of new Set(invalidMeasureIds)) {
      for (const measure of measureFragments.get(id) ?? []) {
        const overlay = previous?.get(measure) ?? addMeasureHighlight(measure, 'measure-error-highlight')
        if (overlay) next.set(measure, overlay)
      }
    }
  }
  for (const [measure, overlay] of previous ?? []) if (!next.has(measure)) overlay.remove()
  if (next.size) invalidMeasureOverlays.set(paper, next)
  else invalidMeasureOverlays.delete(paper)
}
