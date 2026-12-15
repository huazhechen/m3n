import { readingAuditPolicy } from './lib/reading-audit-policy.mjs'
import { scoreLayoutConfig } from '@m3n/numbered-notation/layout-config'
import { analyzeM3N } from '@m3n/notation'
import { prepareStaffScore, prepareStaffMeasurementTask } from '@m3n/score-renderer/staff'
import { measureStaffWidth, prepareStaffWidth } from '@m3n/score-renderer/staff-measurement'
import { selectBestWidth, exactScoreWidthPolicy, describeScoreWidthSearch } from '@m3n/numbered-notation/layout'

function readScore(source) {
  const analysis = analyzeM3N(source)
  if (analysis.diagnostics.some((item) => item.severity === 'error')) throw new Error('Invalid score source')
  return analysis.score
}

export async function search(source, { auditLayout = false, prune = !auditLayout, readerMode = 'generic', neighboringRows = true } = {}) {
  const started = performance.now()
  const score = readScore(source)
  const reading = readingAuditPolicy(readerMode)
  const settings = { systemCjk: false, neighboringRows, ...(reading ? { spacingTiers: reading.spacingTiers.staff } : {}) }
  const task = await prepareStaffMeasurementTask(score, settings)
  const result = await selectBestWidth((width, candidatePolicy) => {
    if (globalThis.__m3nTraceWidths) console.log('width-start '+width)
    return measureStaffWidth(score, width, settings, undefined, { auditLayout, task, candidatePolicy })
  }, { ...reading, prune: prune && !auditLayout, candidatePolicy: exactScoreWidthPolicy,
    prepareCandidate: (width, candidatePolicy) => prepareStaffWidth(score, width, settings, undefined, { task, candidatePolicy }) })
  const searchMs = performance.now() - started
  return { ...result, searchMs, diagnostics: describeScoreWidthSearch(result, reading?.pageCostWeight) }
}

export async function measure(source, width, verify = false, settings = {}) {
  return measureStaffWidth(readScore(source), width, { systemCjk: false, ...settings }, undefined, { auditLayout: verify })
}

export async function preview(source,width,settings = {}) {
 const render=await prepareStaffScore(readScore(source),{systemCjk:false,...settings,width})
 const host=document.createElement('main');document.body.replaceChildren(host)
 const pages=render(true);host.replaceChildren(...pages)
 pages.forEach(svg=>{svg.style.display='block';svg.style.marginBottom=`${scoreLayoutConfig.rendering.previewPageGap}px`})
 return pages.map(svg=>svg.outerHTML)
}

/** Shared all-score benchmark adapter; one browser and font cache per batch. */
export { initialize } from './numbered-spacing-layout.mjs'
export async function searchSpacing(source, auditLayout = false, prune = !auditLayout, readerMode = 'generic', neighboringRows = true) {
  const started = performance.now()
  const result = await search(source, { auditLayout, prune, readerMode, neighboringRows })
  const { best } = result
  return { ...best, pages: best.pageCount, searchMs: result.searchMs,
    totalMs: performance.now() - started, diagnostics: result.diagnostics, candidates: result.candidates, searchStats: result.searchStats }
}
