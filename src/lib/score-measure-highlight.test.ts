// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { NumberedNotationScore } from '@m3n/numbered-notation'
import { NativePlaybackScore } from '@m3n/score-renderer/playback'
import { addInvalidMeasureHighlights, addMeasureHighlight, drawStartupBeat } from './score-measure-highlight'

it.each([false, true])('uses engraved row and bar boundaries for playback and count-in (paged=%s)', async paged => {
  const document = parseM3NDocument('{4/4}\nN: 1 2 3 4 | 5 6 7 1e |{br} ||: 4 3 2 1 :||')
  const paper = window.document.createElement('div')
  paper.innerHTML = NumberedNotationScore.create(document).render({ width: 600, paged }).join('')
  // Native SVG metadata must win over the oversized font em box, in both modes.
  for (const element of paper.querySelectorAll('g.measure, g.system')) {
    Object.assign(element, { getBBox: () => ({ x: -1000, y: -1000, width: 2000, height: 2000 }) })
  }
  const measures = [...paper.querySelectorAll<SVGGElement>('g.measure')]
  expect(measures).toHaveLength(3)
  for (const [index, measure] of measures.entries()) {
    addMeasureHighlight(measure, 'measure-playback-highlight')
    addMeasureHighlight(measure, 'measure-playback-highlight')
    const bands = measure.querySelectorAll(':scope > .measure-playback-highlight')
    expect(bands).toHaveLength(1)
    const band = bands[0]!, system = measure.closest<SVGGElement>('g.system')!
    const value = (name: string) => Number(band.getAttribute(name))
    expect(value('y')).toBeCloseTo(Number(system.dataset.m3nTop), 4)
    expect(value('height')).toBeCloseTo(Number(system.dataset.m3nBottom) - Number(system.dataset.m3nTop), 4)
    const bars = (node: Element) => [...node.querySelectorAll('[data-m3n-role="bar"] rect')]
    const right = (rect: Element) => Number(rect.getAttribute('x')) + Number(rect.getAttribute('width'))
    expect(value('x') + value('width')).toBeCloseTo(Math.max(...bars(measure).map(right)), 4)
    if (index === 1) expect(value('x')).toBeCloseTo(Math.max(...bars(measures[0]!).map(right)), 4)
    if (index === 2) expect(value('x')).toBeCloseTo(Math.min(...bars(measure).map(rect => Number(rect.getAttribute('x')))), 4)
  }
  drawStartupBeat(paper, await NativePlaybackScore.create(document), 1, 0)
  const cue = paper.querySelector('.startup-beat-highlight')!
  expect(cue).not.toBeNull()
  const activeBand = measures[0]!.querySelector('.measure-playback-highlight')!
  for (const attribute of ['x', 'y', 'width', 'height']) expect(cue.getAttribute(attribute)).toBe(activeBand.getAttribute(attribute))
  expect(cue.getAttribute('data-beat')).toBe('1')
})

it('updates only affected diagnostic overlays and rebuilds the index after reflow', () => {
  const paper = document.createElement('div')
  const markup = `<svg><g class="measure" id="bar" data-m3n-ink-bounds="0 0 100 40"/>
    <g class="measure" id="bar-s2" data-m3n-ink-bounds="0 0 80 40"/>
    <g class="measure" id="other" data-m3n-ink-bounds="0 0 100 40"/></svg>`
  paper.innerHTML = markup
  const overlays = () => [...paper.querySelectorAll('.measure-error-highlight')]
  addInvalidMeasureHighlights(paper, ['bar'])
  const fragments = overlays()
  expect(fragments).toHaveLength(2)
  addInvalidMeasureHighlights(paper, ['bar', 'other'])
  expect(overlays().slice(0, 2)).toEqual(fragments)
  addInvalidMeasureHighlights(paper, ['other'])
  expect(overlays()).toHaveLength(1)
  paper.innerHTML = markup
  addInvalidMeasureHighlights(paper, ['bar'])
  expect(overlays()).toHaveLength(2)
  expect(overlays()).not.toContain(fragments[0])
  addInvalidMeasureHighlights(paper, [])
  expect(overlays()).toHaveLength(0)
})
