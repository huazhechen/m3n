import { expect, it } from 'vitest'
import { parseM3NDocument } from '@m3n/notation'
import { prepareStaffLayout, type StaffMeasurementPlatform } from './staff-layout.js'

it('lays out and emits staff SVG without DOM or browser font APIs', async () => {
  expect(typeof globalThis.document).toBe('undefined')
  const platform: StaffMeasurementPlatform = {
    prepareFonts: async () => {},
    textMeasurer: () => (text, size) => {
      const width = [...text].length * size * 0.6
      return { width, left: 0, right: width, ascent: size * 0.8, descent: size * 0.2 }
    },
  }
  const score = parseM3NDocument('{title="Exercise"}\n{1=C}\n{4/4}\nN: 1 2 3 4 | 4 3 2 1 |||')
  const layout = await prepareStaffLayout(score, { width: 640, measurementPlatform: platform })
  const pages = layout(true)
  expect(pages).toHaveLength(layout.pageCount(true))
  expect(pages[0]).toContain('<svg')
  expect(pages[0]).toContain('Exercise')
  expect(layout.layoutInfo().displayedEvents).toBe(8)
  expect(layout.layoutInfo().pageCount).toBe(pages.length)
})
