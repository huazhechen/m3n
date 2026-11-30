import { expect, it } from 'vitest'
import { analyzeM3N } from '@m3n/notation'
import { projectStaffDocument } from './staff-document.js'
import { createStaffPreparation, createStaffMeasure, drawStaffMeasure } from './staff-engine.js'
import { SvgGeometry, textMeasurer } from './layout-svg.js'
import { staffInvariantMusicInk } from './staff-invariant-music.js'

it.each([
  '{3/4}\nN: 1ee ((7 1e 7 1e)) 1d |',
  '{2/4}\nN: 1ee ((3 2e 2e 2e)) |',
  '{2/4}\nN: 1d ((5 2e 5 5)) |',
  '{4/4}\nN: ((6 7 6 7)) ((6 7 6 7)) ((6 7 6 7)) ((6 7 6 7)) |',
  '{4/4}\nN: {text="快速吹吸切换"} ((6 7 6 7)) ((6 7 6 7)) ((6 7 6 7)) ((6 7 6 7)) |',
  '{3/4}\nN: 1ee ((7 1e 7 1e)) 1d |\nL: 啊 啊 啊 啊 啊 啊',
  '{7/4}\nN: 1ee ' + Array(5).fill('((6 7 6 7))').join(' ') + ' 1d |\nL: ' + '啊 '.repeat(22),
])('keeps deferred-painting proof points inside the fixed music geometry: %s', source => {
  const document = projectStaffDocument(analyzeM3N(source).score), measure = textMeasurer(), preparation = createStaffPreparation(document)
  for (const member of document.measures) for (const extra of [0, 37.12345]) {
    const model = createStaffMeasure(member, true, false, measure, .6, 130, preparation)
    const node = drawStaffMeasure(model, model.minimum + extra, -7.12345, false, true)
    const actual = new SvgGeometry(node, measure).pieces(node)
    const ink = new Set(actual.map(piece => JSON.stringify(piece)))
    for (const piece of staffInvariantMusicInk([model])) expect(ink.has(JSON.stringify(piece)), JSON.stringify(piece)).toBe(true)
  }
})
