// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { playbackPositionIsOffscreen, playbackScrollDelta } from './score-playback-follow'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('keeps visible rows still and reveals rows hidden by either toolbar', () => {
  expect(playbackScrollDelta(150, 250, 80, 900)).toBe(0)
  expect(playbackScrollDelta(850, 950, 80, 900)).toBe(50)
  expect(playbackScrollDelta(40, 140, 80, 900)).toBe(-40)
})
it('aligns oversized rows once without oscillating between their edges', () => {
  expect(playbackScrollDelta(200, 1200, 80, 900)).toBe(120)
  expect(playbackScrollDelta(80, 1080, 80, 900)).toBe(0)
})
it('follows backward repeat jumps and uses the larger immersive viewport', () => {
  expect(playbackScrollDelta(-300, -200, 80, 900)).toBe(-380)
  expect(playbackScrollDelta(900, 980, 12, 1021)).toBe(0)
})

function position() {
  vi.stubGlobal('innerHeight', 600); vi.stubGlobal('innerWidth', 400)
  const paper = document.createElement('div')
  paper.innerHTML = '<svg><g class="is-playing-measure"><g class="is-playing"></g></g></svg>'
  document.body.append(paper)
  const note = paper.querySelector('.is-playing')!
  const bounds = vi.spyOn(note, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 100, 40, 30))
  return { paper, note, bounds }
}

it('uses the active event instead of a partially visible measure and accepts partial note visibility', () => {
  const { paper, bounds } = position()
  expect(playbackPositionIsOffscreen(paper)).toBe(false)
  bounds.mockReturnValue(new DOMRect(20, -40, 40, 30))
  expect(playbackPositionIsOffscreen(paper)).toBe(true)
  const sectionLabel = document.createElement('span')
  sectionLabel.className = 'is-playing'
  paper.append(sectionLabel)
  vi.spyOn(sectionLabel, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 100, 40, 30))
  expect(playbackPositionIsOffscreen(paper)).toBe(true)
  bounds.mockReturnValue(new DOMRect(20, 5, 40, 30))
  expect(playbackPositionIsOffscreen(paper)).toBe(false)
  bounds.mockReturnValue(new DOMRect(410, 100, 40, 30))
  expect(playbackPositionIsOffscreen(paper)).toBe(true)
})

it('checks clipped reading panes and only hides return when at least one playing event is visible', () => {
  const { paper, note } = position()
  paper.style.overflowY = 'auto'
  vi.spyOn(paper, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 200, 400, 300))
  expect(playbackPositionIsOffscreen(paper)).toBe(true)
  const other = note.cloneNode() as Element
  note.parentElement!.append(other)
  vi.spyOn(other, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 250, 40, 30))
  expect(playbackPositionIsOffscreen(paper)).toBe(false)
})

it('recognizes a playing event covered by a visible transport and tolerates missing highlights', () => {
  const { paper, bounds } = position()
  const overlay = document.createElement('div')
  overlay.className = 'floating-controls'
  overlay.innerHTML = '<div class="control-transport"></div>'
  document.body.append(overlay)
  const transport = overlay.firstElementChild!
  const rect = new DOMRect(0, 520, 400, 60)
  vi.spyOn(transport, 'getClientRects').mockReturnValue([rect] as unknown as DOMRectList)
  vi.spyOn(transport, 'getBoundingClientRect').mockReturnValue(rect)
  bounds.mockReturnValue(new DOMRect(20, 530, 40, 30))
  expect(playbackPositionIsOffscreen(paper)).toBe(true)
  transport.setAttribute('style', 'visibility: hidden')
  expect(playbackPositionIsOffscreen(paper)).toBe(false)
  paper.replaceChildren()
  expect(playbackPositionIsOffscreen(paper)).toBe(false)
})
