import type { ScoreDocument } from '@m3n/notation'
import { DEFAULT_PREFERRED_WIDTH } from '@m3n/notation'
import { scoreSvgFontFamilies } from '@m3n/numbered-notation'
import { minimumScoreWidthForRows, scoreLayoutConfig, scoreTierDensityTarget, widthMaximum } from '@m3n/numbered-notation/layout'
import { needsStaffExpansion } from './display-score.js'
import { resolveStaffText } from './svg-text.js'
import { createStaffLayout, prepareStaffLayout, type StaffSettings } from './staff-layout.js'
import { createStaffMeasurementTask, prepareStaffMeasurementTask, type StaffMeasurementTask } from './staff-measurement-task.js'
import { prepareStaffLineGraph } from './line-layout.js'
export { prepareStaffMeasurementTask, type StaffMeasurementTask } from './staff-measurement-task.js'
export type { StaffSettings } from './staff-layout.js'

/** Browser mounting and text shaping for the shared staff layout. */
export async function prepareStaffScore(score: ScoreDocument, settings: StaffSettings, signal?: { throwIfAborted(): void }, task?: StaffMeasurementTask) {
  const layout = await prepareStaffLayout(score, settings, signal, task)
  return mountStaffLayout(score, settings, layout)
}

/** Fit complete measures to a fixed number of rows before continuous engraving. */
export async function prepareStaffScoreForRows(score: ScoreDocument, rows: number,
  settings: Pick<StaffSettings, 'pageMargin' | 'systemCjk' | 'interactive' | 'measurementPlatform'>) {
  const task = await prepareStaffMeasurementTask(score, settings)
  const staff = scoreLayoutConfig.staff
  const gutter = task.document.hasBass ? staff.bassGutter : staff.singleGutter
  const inset = 2 * (settings.pageMargin ?? 0) + gutter + staff.rightGutter
  const spacing = staff.noteGapCandidates[0]!
  const plan = minimumScoreWidthForRows({ minimum: staff.minimumWidth, maximum: 2 * widthMaximum, step: 1 }, rows,
    scoreTierDensityTarget(spacing, staff.noteGapCandidates), width => prepareStaffLineGraph(task.document,
      width - inset, Boolean(score.equalMeasures), task.measure, spacing, task.minimum, task.document.measures, { candidatesOnly: true }).candidates)
  if (!plan) throw new Error('无法将乐谱排入指定行数。')
  return prepareStaffScore(score, { ...settings, width: plan.width, paged: false,
    lineBreakMinimumNoteGap: spacing, fixedLineEnds: plan.ends }, undefined, task)
}

/** Use after font preparation when the browser requires synchronous printing. */
export function createStaffScore(score: ScoreDocument, settings: StaffSettings) {
  const task = createStaffMeasurementTask(score, settings)
  return mountStaffLayout(score, settings, createStaffLayout(score, settings, task))
}

function mountStaffLayout(score: ScoreDocument, settings: StaffSettings, layout: Awaited<ReturnType<typeof prepareStaffLayout>>) {
  const width = settings.width ?? DEFAULT_PREFERRED_WIDTH
  const expanded = needsStaffExpansion(score)
  const render = (paged: boolean, coreGap = settings.coreGap): SVGSVGElement[] => {
    const markup = layout(paged, coreGap)
    return markup.map((text) => {
      const host = document.createElement('div')
      host.innerHTML = scoreSvgFontFamilies(text, settings.systemCjk)
      const svg = host.querySelector('svg')!
      svg.setAttribute('preserveAspectRatio', 'xMinYMin meet')
      resolveStaffText(svg, settings.measureNumbers, settings.interactive === false)
      svg.querySelectorAll('defs').forEach((node) => node.remove())
      svg.dataset.notation = 'staff'
      for (const event of svg.querySelectorAll<SVGGElement>('g.note[id], g.chord[id], g.tuplet[id], g.rest[id]')) {
        if (!/^m3n-e-\d+(?:-rend\d+)?(?:-n\d+)?$/.test(event.id)) continue
        const slot = /-n(\d+)$/.exec(event.id)?.[1]
        if (slot) event.dataset.m3nTupletSlot = String(Number(slot) - 1)
        event.dataset.m3nId = event.id.replace(/-n\d+$/, '').replace(/-rend\d+$/, '')
        if (expanded) event.dataset.m3nPasses = /-rend(\d+)/.exec(event.id)?.[1] ?? '1'
      }

      svg.setAttribute('width', String(width))
      svg.setAttribute('height', String((width * svg.viewBox.baseVal.height) / svg.viewBox.baseVal.width))
      return svg
    })
  }
  return Object.assign(render, layout)
}
