import { scoreReadingLayout } from '@m3n/numbered-notation/layout'

export function readingAuditPolicy(mode = 'generic') {
  if (!['generic', 'comfortable', 'compact'].includes(mode)) throw new Error(`Invalid reader mode: ${mode}`)
  return mode === 'generic' ? undefined : scoreReadingLayout(mode === 'compact')
}

export function readingAuditScenarios({ staff = false, mode = 'generic', matrix = false } = {}) {
  readingAuditPolicy(mode)
  return matrix
    ? ['numbered', 'staff'].flatMap(notation => ['comfortable', 'compact'].map(readerMode => ({ notation, readerMode })))
    : [{ notation: staff ? 'staff' : 'numbered', readerMode: mode }]
}

/** Compare only paired inputs; mode switches are distinct from before/after runs. */
export function summarizeReadingAudit(entries) {
  const groups = new Map()
  for (const entry of entries) {
    const key = `${entry.notation}/${entry.readerMode}`
    let group = groups.get(key)
    if (!group) { group = { notation: entry.notation, readerMode: entry.readerMode, scores: 0, pages: 0 }; groups.set(key, group) }
    group.scores++; group.pages += entry.pages
  }
  const comparisons = []
  for (const notation of ['numbered', 'staff']) {
    const comfortable = new Map(entries.filter(entry => entry.notation === notation && entry.readerMode === 'comfortable').map(entry => [entry.file, entry]))
    const compact = entries.filter(entry => entry.notation === notation && entry.readerMode === 'compact')
    const comparison = { notation, pairedScores: 0, fewerPages: 0, morePages: 0, samePagesLargerFont: 0, samePagesSmallerFont: 0, samePagesSameFont: 0, savedPages: 0 }
    for (const candidate of compact) {
      const base = comfortable.get(candidate.file)
      if (!base) continue
      comparison.pairedScores++; comparison.savedPages += base.pages - candidate.pages
      if (candidate.pages < base.pages) comparison.fewerPages++
      else if (candidate.pages > base.pages) comparison.morePages++
      else if (candidate.width < base.width) comparison.samePagesLargerFont++
      else if (candidate.width > base.width) comparison.samePagesSmallerFont++
      else comparison.samePagesSameFont++
    }
    if (comparison.pairedScores) comparisons.push(comparison)
  }
  return { groups: [...groups.values()], comparisons }
}

/** Alternate-objective comparisons are distinct from compact/comfortable pairs. */
export function summarizeAggregationAudit(entries) {
  const groups = new Map()
  for (const entry of entries) {
    if (!entry.aggregation) continue
    const key = `${entry.notation}/${entry.readerMode}`, alternate = entry.aggregation.rowWinner, base = entry.aggregation.intervalWinner
    if (!groups.has(key)) groups.set(key, { notation: entry.notation, readerMode: entry.readerMode, scores: 0,
      changedWidth: 0, changedTier: 0, fewerPages: 0, morePages: 0, savedPages: 0, samePagesLargerFont: 0, samePagesSmallerFont: 0 })
    const group = groups.get(key)
    group.scores++; group.changedWidth += Number(entry.aggregation.changedWidth); group.changedTier += Number(entry.aggregation.changedTier)
    group.savedPages += base.pages - alternate.pages
    if (alternate.pages < base.pages) group.fewerPages++
    else if (alternate.pages > base.pages) group.morePages++
    else if (alternate.width < base.width) group.samePagesLargerFont++
    else if (alternate.width > base.width) group.samePagesSmallerFont++
  }
  return [...groups.values()]
}
