// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { NativePlaybackScore } from '@m3n/score-renderer/playback'
import { createPlaybackCursor } from './score-cursor'

it.each([true, false])('tracks the full duration of a shared notehead, including a seek (final=%s)', async final => {
  const score = await NativePlaybackScore.create(parseM3NDocument(
    final ? '{3/4}{60qpm}\nN: 2~ 2~ 2 |||' : '{4/4}{60qpm}\nN: 2~ 2~ 2 3 |||'))
  const paper = document.createElement('div')
  // A merged staff note retains the written events as nested source aliases.
  paper.innerHTML = `<svg><g class="system"><g class="measure" data-m3n-ink-bounds="0 0 160 60">
    <g class="note" id="m3n-e-2"><title data-score-reading="">延音</title><g class="note" id="m3n-e-3"><g class="note" id="m3n-e-1">
      <g class="notehead"><path data-m3n-glyph="20"/></g>
    </g></g></g>
    ${final ? '' : '<g class="note" id="m3n-e-4"><g class="notehead"><path data-m3n-glyph="110"/></g></g>'}
  </g></g></svg>`
  for (const node of paper.querySelectorAll('g.measure, path'))
    Object.assign(node, { getCTM: () => null, getBBox: () => ({ x: Number(node.getAttribute('data-m3n-glyph')) }) })
  const cursor = createPlaybackCursor()
  const right = final ? 160 : 110
  for (const time of [1500, 0, 999, 1000, 2000, 2999]) {
    cursor.show(paper, score, time)
    expect(Number(paper.querySelector('line')!.getAttribute('x1'))).toBeCloseTo(20 + (right - 20) * time / 3000)
  }
  cursor.show(paper, score, 3000)
  if (final) expect(paper.querySelector('line')).toBeNull()
  else expect(paper.querySelector('line')!.getAttribute('x1')).toBe('110')
})
