import type { PlaybackScore } from '@m3n/score-renderer'
import { scoreElementIndex } from './score-elements'
import { measureHighlightBounds } from './score-measure-highlight'

// Measure the glyph itself, excluding feedback rings and accidentals.
export function onsetLeft(note: SVGGraphicsElement, measure: SVGGElement) {
  const glyph = note.querySelector<SVGGraphicsElement>('.notehead [data-m3n-glyph], .rest-symbol [data-m3n-glyph], text') ?? note
  const local = measure.getCTM()
  const matrix = glyph.getCTM()
  const x = glyph.getBBox().x
  if (!local || !matrix) return x
  const relative = local.inverse().multiply(matrix)
  return relative.a * x + relative.e
}

export function onsetEnd(measure: SVGGElement, left: number, end: number, next?: { measure: SVGGElement; left: number }) {
  if (!next || measure.closest('g.system') !== next.measure.closest('g.system')) return end
  let right = next.left
  if (next.measure !== measure) {
    const local = measure.getCTM()
    const adjacent = next.measure.getCTM()
    if (!local || !adjacent) return end
    const relative = local.inverse().multiply(adjacent)
    right = relative.a * right + relative.e
  }
  return right > left ? right : end
}

export function createPlaybackCursor() {
  type Span = NonNullable<ReturnType<PlaybackScore['melodyAtTime']>>['current']
  let active: Span | undefined
  let line: SVGLineElement | undefined
  let left = 0, right = 0
  function clear() {
    active = undefined
    line?.remove()
  }
  function show(paper: HTMLElement, score: PlaybackScore, time: number) {
    const position = score.melodyAtTime(time)
    if (!position) return clear()
    const { current, next } = position
    if (active !== current || !line?.isConnected) {
      const index = scoreElementIndex(paper)
      const locate = (span: Span) => {
        const event = index.elements(span.xmlId, span.rendition, span.tupletSlot)
          .find(element => element.matches('g.note, g.rest, g.chord'))
        const measure = event && index.measures.get(event)
        if (event && measure) return { measure, left: onsetLeft(event as SVGGElement, measure) }
      }
      const start = locate(current)
      const bounds = start && measureHighlightBounds(start.measure)
      if (!start || !bounds) return clear()
      left = start.left
      right = onsetEnd(start.measure, left, bounds.x + bounds.width, next && locate(next))
      line ??= document.createElementNS('http://www.w3.org/2000/svg', 'line')
      line.classList.add('score-time-cursor')
      line.setAttribute('aria-hidden', 'true')
      line.setAttribute('y1', String(bounds.y))
      line.setAttribute('y2', String(bounds.y + bounds.height))
      start.measure.append(line)
      active = current
    }
    const x = String(left + (right - left) * (time - current.start) / (current.end - current.start))
    line.setAttribute('x1', x)
    line.setAttribute('x2', x)
  }
  return { show, clear }
}
