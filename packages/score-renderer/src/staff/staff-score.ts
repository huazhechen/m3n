import type { ScoreDocument } from '@m3n/notation'
import { DEFAULT_PREFERRED_WIDTH } from '@m3n/notation'
import { scoreSvgFontFamilies } from '@m3n/numbered-notation'
import { needsStaffExpansion } from './display-score.js'
import { resolveStaffText } from './svg-text.js'
import { createStaffLayout, prepareStaffLayout, type StaffSettings } from './staff-layout.js'
import { createStaffMeasurementTask, type StaffMeasurementTask } from './staff-measurement-task.js'
export { prepareStaffMeasurementTask, type StaffMeasurementTask } from './staff-measurement-task.js'
export type { StaffSettings } from './staff-layout.js'

/** Browser mounting and text shaping for the shared staff layout. */
export async function prepareStaffScore(score: ScoreDocument, settings: StaffSettings, signal?: { throwIfAborted(): void }, task?: StaffMeasurementTask) {
  const layout = await prepareStaffLayout(score, settings, signal, task)
  return mountStaffLayout(score, settings, layout)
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
