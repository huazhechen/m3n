import { analyzeM3N } from '@m3n/notation'
import { expect, it } from 'vitest'
import { createStaffPreparation } from './staff-engine.js'
import { projectStaffDocument } from './staff-document.js'
import { createStaffMeasureMinimum, planStaffLines } from './line-layout.js'
import { engraveStaffSystems } from './staff-system.js'
import { element, findAll, hasClass, SvgGeometry, textMeasurer, translate, xml } from './layout-svg.js'

it.each([false, true])('keeps summarized verse ink identical to its children (bass=%s)', bass => {
  const document = projectStaffDocument(analyzeM3N('{4/4}\nN: ||: 1 2 3 4 | {br}5 6 7 1e :|||'
    + (bass ? '\nB: ||: 1d 2d 3d 4d | 5d 6d 7d 1 :|||' : '')
    + '\nL1: (春夏) % 秋冬 风云 天地 星河\nL2: Blue twin-kle sky bright morn-ing sun').score)
  const measure = textMeasurer(), preparation = createStaffPreparation(document)
  const minimum = createStaffMeasureMinimum(bass, measure, preparation)
  const lines = planStaffLines(document, 528, false, measure, .8, minimum)
  const systems = engraveStaffSystems(document, lines, 528, measure, .8, false, 1, preparation, undefined, undefined, true, false)
  const verses = systems.flatMap(system => findAll(system.node, node => hasClass(node, 'verse')))
  const summaries = verses.filter(verse => verse.preparedMusicInk)
  expect(summaries.length).toBeGreaterThan(0)
  const hyphens = verses.filter(verse => findAll(verse, node => hasClass(node, 'lyric-hyphen')).length)
  expect(hyphens.length).toBeGreaterThan(0)
  expect(hyphens.every(verse => !verse.preparedMusicInk)).toBe(true)
  expect(verses.some(verse => verse.children.length === 0 && !verse.preparedMusicInk)).toBe(true)
  for (const system of systems) {
    const root = element('g', { transform: 'translate(17.12345 -11.6789) scale(0.7)' }, [system.node])
    const inspect = () => {
      const geometry = new SvgGeometry(root, measure, true)
      geometry.compileStatic(root, node => hasClass(node, 'verse'), ['verse'])
      return [geometry.pieces(root), geometry.ink(root),
        ...['verse', 'syl', 'lyric-hyphen'].map(name => geometry.withoutClasses(root, [name])),
        geometry.without(root, node => node.attributes.id === summaries[0]!.attributes.id)]
    }
    const saved = summaries.map(verse => verse.preparedMusicInk)
    const before = inspect(), painted = xml(root)
    summaries.forEach(verse => { delete verse.preparedMusicInk })
    expect(inspect()).toEqual(before)
    expect(xml(root)).toBe(painted)
    translate(system.node, 3.4567, 21.3456)
    const moved = inspect()
    summaries.forEach((verse, index) => { verse.preparedMusicInk = saved[index] })
    expect(inspect()).toEqual(moved)
  }
})
