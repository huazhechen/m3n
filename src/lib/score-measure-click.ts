import { engravedMeasureId, engravedOnset, scoreElementIndex } from './score-elements'

/** Resolve every click in a measure to its first event, across row/page fragments. */
export function measureClickTarget(paper: HTMLElement, target: Element) {
  const clicked = target.closest('g.measure')
  if (!clicked || !paper.contains(clicked)) return null
  const first = scoreElementIndex(paper).measureFragments.get(engravedMeasureId(clicked))?.[0]
  const event = first?.querySelector('[data-m3n-id^="m3n-e-"], [id^="m3n-e-"]')
  if (!event) return null
  const onset = engravedOnset(event)
  const rawId = onset.getAttribute('data-m3n-id') ?? onset.id
  if (!rawId) return null
  const playbackId = rawId.replace(/-v\d+$/, '').replace(/-n\d+$/, '')
  return { playbackId, xmlId: playbackId.replace(/-rend\d+$/, '') }
}

/** Keep the boundary note-on pending despite MIDI clock accumulation error. */
export function measureSeekProgress(milliseconds: number, duration: number) {
  return Math.max(0, milliseconds - 1) / (duration * 1000)
}
