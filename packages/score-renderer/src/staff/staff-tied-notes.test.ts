// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyzeM3N, compileScorePerformance, scoreEventIds } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import { createStaffMeasure, drawStaffMeasure } from './staff-engine.js'
import { SvgGeometry, xml } from './layout-svg.js'

const measureText = () => ({ width: 0, left: 0, right: 0, ascent: 0, descent: 0 })
describe('display-only tied note reduction', () => {
  it.each([
    ['4/4', '1~ 1~ 1~ 1', [4]],
    ['4/4', '1~1~ 1^{tr}', [2, 2]],
    ['4/4', '0 1~ 1 0', [1, 1, 1, 1]],
    ['4/4', '(0 1~) 1 0^', [.5, .5, 1, 2]],
    ['4/4', '(1~ 1) 2 3 4', [1, 1, 1, 1]],
    ['4/4', '1~ (1) 2 (3) 4', [1.5, 1, .5, 1]],
    ['4/4', '1~ ((1~)) (1.) 2^', [2, 2]],
    ['6/8', '(1~ 1~ 1~ 1~ 1~ 1)', [1.5, 1.5]],
    ['3/4', '1~1~1', [3]],
    ['4/4', '[135:h]~ [531:h] 2^', [2, 2]],
    ['4/4', '1 1 2^', [1, 1, 2]],
    ['4/4', '1~ {text=从此}1 2^', [1, 1, 2]],
    ['4/4', '{lg}1~1{/} 2 3', [1, 1, 1, 1]],
  ] as const)('keeps readable beats and event boundaries in %s: %s', (meter, music, durations) => {
    const score = analyzeM3N(`{${meter}}\nN: ${music} |||`).score
    const before = structuredClone(score), performance = compileScorePerformance(score)
    const projected = projectStaffDocument(score)
    expect(projected.measures[0]!.melody.map(event => event.beats)).toEqual(durations)
    expect(score).toEqual(before)
    expect(compileScorePerformance(score)).toEqual(performance)
    expect(projected.measures[0]!.melody.flatMap(event => event.sources ?? [event]).map(event => event.id))
      .toEqual([...scoreEventIds(score).values()])
  })

  it('retains a cross-bar tie and a forced lyric target', () => {
    const score = analyzeM3N('{4/4}\nN: 1^^~ | 1^^ |||').score
    const projected = projectStaffDocument(score)
    expect(projected.measures.map(m => m.melody.length)).toEqual([1, 1])
    expect(projected.measures[0]!.melody[0]!.event.tie).toBe(true)
    const lyrics = analyzeM3N('{4/4}\nN: 1~1 2^ |||\nL: 甲+乙丙').score
    expect(projectStaffDocument(lyrics).measures[0]!.melody).toHaveLength(3)
  })

  it('reduces both lanes and preserves all source IDs in numeric and painted SVG', () => {
    const source = '{4/4}\nN: 1~1~ 1^{tr} |||\nB: [135:h]~ [135:h] [246:h]^ |||'
    const projected = projectStaffDocument(analyzeM3N(source).score)
    const measure = projected.measures[0]!
    expect(measure.melody.map(item => item.beats)).toEqual([2, 2])
    expect(measure.bass.map(item => item.beats)).toEqual([2, 2])
    expect(measure.melody.map(item => item.event.tie)).toEqual([true, false])
    const make = (numeric: boolean) => {
      const model = createStaffMeasure(measure, true, true, measureText, 1)
      const drawing = drawStaffMeasure(model, model.minimum + 70, 0, false, numeric)
      const markup = xml(drawing), host = document.createElement('div')
      host.innerHTML = `<svg>${markup}</svg>`
      for (const id of [...scoreEventIds(projected.score).values()]) {
        const nodes = host.querySelectorAll(`[id="${id}"]`)
        expect(nodes).toHaveLength(1)
        expect(nodes[0]!.querySelector('use,path')).not.toBeNull()
      }
      return new SvgGeometry(drawing, measureText).pieces(drawing)
    }
    expect(make(true)).toEqual(make(false))
  })

  it('combines only the first two beats of the real training measures 19 and 20', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../../../src/scores/ban_yin_jie_kou_qin_ji_ben_gong_01.m3n'), 'utf8')
    const projected = projectStaffDocument(analyzeM3N(source).score)
    for (const index of [18, 19]) {
      const notes = projected.measures[index]!.melody
      expect(notes.map(note => [note.onset, note.beats])).toEqual([[0, 2], [2, 2]])
      expect(notes[0]!.sources).toHaveLength(2)
      expect(notes[0]!.event.tie).toBe(true)
      expect(notes[1]!.event.postfixes).toEqual(['tr'])
    }
  })
})
