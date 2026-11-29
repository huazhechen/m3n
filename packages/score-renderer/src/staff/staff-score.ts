import { staffLineInk } from './staff-glyph-primitive.js'
import { scorePageCost } from '@m3n/numbered-notation/layout-quality'
import { orderScoreSpacingTrials, scoreWidthPolicyState, compareScoreSpacingTrials, scoreSpacingTrialPageCeiling, scoreWidthCandidateCanWin, scoreWidthCandidatePageCeiling, planScoreTier, scoreTierDensityTarget, scoreVerticalSpacing, scoreFixedVerticalSpacing, scorePageFeasibility, scoreCorePageLowerBound, scoreUnpositionedCoreBound, scoreCorePageCostCanWin, scoreCorePagePlanCanWin, scoreHeightEnvelope, scoreEnvelopeBlock, scoreLayoutConfig, scoreLineQuality, scoreHeaderGap, scorePhysicalSpacing, scoreLayoutCosts, scoreLyricGapScale } from '@m3n/numbered-notation/layout'
import { SCORE_TEXT_FONT, scoreSvgFontFamilies, type ScoreFontScope } from '@m3n/numbered-notation'
import { DEFAULT_PREFERRED_WIDTH, type ScoreDocument } from '@m3n/notation'
import { findAll, hasClass, element, translate, moveInk, xml, SvgGeometry, type XmlNode } from './layout-svg.js'
import { prepareStaffLineGraph, STAFF_SCALE, type StaffLine } from './line-layout.js'
import { paginateStaff, type StaffSystem, type StaffPage } from './system-layout.js'
import { staffHeader } from './staff-header.js'
import { a4SourcePageHeight } from '../score-export.js'
import { needsStaffExpansion } from './display-score.js'
import { resolveStaffText } from './svg-text.js'
import { prepareStaffMeasurementTask, type StaffMeasurementTask } from './staff-measurement-task.js'
export { prepareStaffMeasurementTask, type StaffMeasurementTask } from './staff-measurement-task.js'
import { staffGlyphMetrics } from './staff-music-font.js'
import { staffMusicCentre, staffHeaderBlock, staffRowBlock, paginateStaffBlocks, staffPagesFromPlacement } from './staff-row-pagination.js'
import { engraveStaffSystems, prepareStaffSystems, type PreparedStaffSystem } from './staff-system.js'
import { proxyScoreWidthInk, proxyScoreWidthPartition, proxyScoreWidthBounds, scoreWidthProxyKey } from '@m3n/numbered-notation/layout'
import { ScoreBreakPlanCache, ScoreRowGeometryCache } from '@m3n/numbered-notation/layout'
import { staffMinimumUnpositionedStem } from './staff-engine.js'
import { staffLyricPageBound } from './staff-lyric-page-bound.js'

const ns = 'http://www.w3.org/2000/svg'
export type StaffSettings = {
  fontScope?: ScoreFontScope
  systemCjk?: boolean
  width?: number; transpose?: number; tempoScale?: number; measureNumbers?: boolean
  includeBass?: boolean; pageMargin?: number; coreGap?: number
  /** Detached exports have no pointer/reading hit targets. */
  interactive?: boolean
}
/** Fonts are prepared per score; there is no separate engine resource. */
export async function prepareStaffResources() {}

export async function prepareStaffScore(score: ScoreDocument, settings: StaffSettings, signal?: AbortSignal, task?: StaffMeasurementTask) {
  const measurements = task ?? await prepareStaffMeasurementTask(score, settings, signal)
  measurements.assertCompatible(score, settings)
  signal?.throwIfAborted()
  const width = settings.width ?? DEFAULT_PREFERRED_WIDTH
  const vertical = scoreVerticalSpacing('staff')
  const minimumGap = vertical.minimum
  const headerGap = scoreHeaderGap(minimumGap)
  const outputGap = settings.coreGap ?? minimumGap
  const margin = settings.pageMargin ?? 0
  const validate = (w: number) => {
    if (!Number.isFinite(w) || w < scoreLayoutConfig.staff.minimumWidth || !Number.isFinite(minimumGap) || minimumGap < 0 || !Number.isFinite(outputGap) || outputGap < 0 || !Number.isFinite(margin) || margin < 0 || margin * 2 + scoreLayoutConfig.staff.minimumContentWidth > w)
      throw new Error('五线谱版宽、页边距或行距无效。')
  }
  validate(width)
  const projected = measurements.document
  const expanded = needsStaffExpansion(score)
  const tempoScale = settings.tempoScale ?? 1
  const measure = measurements.measure
  const tightTier = scoreLayoutConfig.staff.noteGapCandidates[0]!, looseTier = scoreLayoutConfig.staff.noteGapCandidates.at(-1)!
  const staffSpace = scoreLayoutConfig.staff.music / 4
  const availableAt = (candidateWidth: number) => candidateWidth - 2 * margin
    - (projected.hasBass ? scoreLayoutConfig.staff.bassGutter : scoreLayoutConfig.staff.singleGutter)
    - scoreLayoutConfig.staff.rightGutter - scoreLayoutConfig.staff.contentEdgeInset
  const qualityFor = (candidateWidth: number, lines: StaffLine[], verticalCost = 0) => {
    const densities = lines.map(line => line.minimum * STAFF_SCALE / availableAt(candidateWidth))
    const spacing = scorePhysicalSpacing(lines.flatMap(line => line.rhythmicGaps ?? []), staffSpace * looseTier!, staffSpace * tightTier!,
      lines.flatMap(line => line.unitRhythmicGap === undefined ? [] : [line.unitRhythmicGap]), scoreLayoutConfig.staff.horizontalComfort)
    const costs = scoreLayoutCosts(candidateWidth, densities)
    return { ...scoreLineQuality(densities, lines.length ? Math.max(0, 1 - lines.at(-1)!.target * STAFF_SCALE / availableAt(candidateWidth)) : 0),
      ...costs, ...spacing, verticalCost, totalCost: costs.fontSizeCost + costs.overflowCost + spacing.spacingCost + verticalCost }
  }
  type Layout = {
    systems: StaffSystem[]; pages: StaffPage[]; gutterPublished?: boolean; engraved?: boolean; fittedPages?: StaffPage[]; furniture: XmlNode[]
    header: ReturnType<typeof staffHeader>; lines: StaffLine[]; spacing: number; paginationError?: Error
    quality: ReturnType<typeof qualityFor>
  }
  type FixedTrial = { lines: StaffLine[]; proxies: StaffSystem[]; quality: ReturnType<typeof qualityFor>; pages: number;
    placement?: ReturnType<typeof paginateStaffBlocks> }
  const layouts = new Map<number, Layout>()
  const cache = new Map<boolean, { coreGap?: number; markup: string[] }>()
  const lowerEnvelopes = measurements.lowerEnvelopes
  // Fixed noteheads and unexpanded staves provide page-edge/core lower
  // bounds only; unresolved horizontal ink never becomes a collision obstacle.
  const lowerEnvelopeFor = (item: (typeof projected.measures)[number]) => {
    let saved = lowerEnvelopes.get(item)
    if (saved) return saved
    const rawSize = scoreLayoutConfig.staff.music / STAFF_SCALE, rawSpace = rawSize / 4
    // The painted rules round raw coordinates before adding their stroke.
    // Use that same geometry, including the initial bass origin.
    const half = rawSpace * .1 / 2, bassY = projected.hasBass ? scoreLayoutConfig.staff.engine.initialBassY : 0
    const core = { top: staffLineInk(0, rawSize, 1, rawSize, half).top * STAFF_SCALE,
      bottom: staffLineInk(0, rawSize * 2 + bassY, 1, rawSize * 2 + bassY, half).bottom * STAFF_SCALE }
    let top = core.top, bottom = core.bottom
    let musicTop = core.top, musicBottom = core.bottom
    const directions: { width: number; height: number }[] = []
    const prepared = measurements.preparation.measure(item, true, projected.hasBass, measure)
    prepared.entries.forEach((entries, lane) => {
      // Interstaff avoidance can only move the bass down. Its initial bottom
      // is a lower bound, but its initial top cannot bound the final row top.
      const dy = lane ? scoreLayoutConfig.staff.engine.initialBassY : 0
      for (const entry of entries) for (const note of entry.notes) {
        const glyph = staffGlyphMetrics(note.head, note.size)
        const restShift = note.rest && note.dur === 1 ? -scoreLayoutConfig.staff.music / STAFF_SCALE / 4 : 0
        for (const head of note.heads) {
          if (!lane) top = Math.min(top, (dy + head.y + restShift + glyph.top) * STAFF_SCALE)
          bottom = Math.max(bottom, (dy + head.y + restShift + glyph.bottom) * STAFF_SCALE)
        }
        if (!lane) {
          for (const head of note.heads) {
            musicTop = Math.min(musicTop, (head.y + restShift + glyph.top) * STAFF_SCALE)
            musicBottom = Math.max(musicBottom, (head.y + restShift + glyph.bottom) * STAFF_SCALE)
          }
          if (!note.rest && note.dur > 1) {
            const outer = note.direction === 1 ? Math.min(...note.heads.map(head => head.y)) : Math.max(...note.heads.map(head => head.y))
            const minimum = staffMinimumUnpositionedStem(note.size, note.dur)
            const endpoint = (outer - note.direction * minimum) * STAFF_SCALE
            if (note.direction === 1) musicTop = Math.min(musicTop, endpoint)
            else musicBottom = Math.max(musicBottom, endpoint)
          }
        }
        for (const symbol of note.symbols) {
          if (!symbol.glyph.startsWith('artic') && !lane) {
            const shape = staffGlyphMetrics(symbol.glyph, symbol.size ?? note.size)
            musicTop = Math.min(musicTop, (symbol.y + shape.top) * STAFF_SCALE)
            if (note.rest || note.dur <= 1 || note.direction !== 1 || symbol.glyph.startsWith('accidental') || symbol.glyph === 'augmentationDot')
              musicBottom = Math.max(musicBottom, (symbol.y + shape.bottom) * STAFF_SCALE)
          }
          if (!symbol.glyph.startsWith('accidental') && symbol.glyph !== 'augmentationDot') continue
          const ink = staffGlyphMetrics(symbol.glyph, symbol.size ?? note.size)
          if (!lane) top = Math.min(top, (dy + symbol.y + ink.top) * STAFF_SCALE)
          bottom = Math.max(bottom, (dy + symbol.y + ink.bottom) * STAFF_SCALE)
        }
        // Page-edge envelopes retain the original fixed glyph subset. The
        // separate music extrema also bound every permitted stem and fixed
        // ornament before horizontal placement; an upward-shifted ornament
        // contributes only its top.
      }
    })
    saved = scoreHeightEnvelope({ height: bottom, core, ink: [{ left: 0, right: 1, top, bottom }] }, staffMusicCentre,
      [item.melody, item.bass].some(lane => lane.some(event => [event, ...(event.children ?? [])].some(child => child.lyrics.some(lyric => lyric.text.trim())))))
    if (!projected.hasBass) for (const entry of prepared.entries[0]!) {
      const text = entry.item.event.text
      if (!text || /[\t\r\n]/.test(text) || text !== text.trim()) continue
      const metrics = measure(text.trim(), Math.max(scoreLayoutConfig.staff.annotation, scoreLayoutConfig.staff.text) / STAFF_SCALE)
      const note = entry.notes[0]!
      const headLeft = Math.min(...note.heads.map(head => head.x))
      if (metrics.right > metrics.left && metrics.right > 0 && metrics.left < note.after - headLeft - 1e-7)
        directions.push({ width: Math.max(metrics.width, metrics.right - metrics.left) * STAFF_SCALE,
          height: (metrics.ascent + metrics.descent) * STAFF_SCALE })
    }
    // The centered numeral crosses a real staff rule. Its placement clears
    // that rule before moving farther outward around any other music. Keep
    // just that guaranteed one-sided extent before horizontal positioning.
    const tuplets = !projected.hasBass ? prepared.entries[0]!.flatMap(entry => {
      const tuplet = entry.item.event.tuplet
      if (!entry.item.children || !tuplet) return []
      const ratio = tuplet.numbase !== 2 ** Math.floor(Math.log2(tuplet.num))
      const label = ratio ? `${tuplet.num}:${tuplet.numbase}` : String(tuplet.num)
      const metrics = measure(label, scoreLayoutConfig.staff.tupletFontSize / STAFF_SCALE)
      return [{ below: entry.notes.find(note => !note.rest)?.direction === -1,
        height: (metrics.ascent + metrics.descent) * STAFF_SCALE }]
    }) : []
    measurements.fixedMusicExtents.set(item, { top: musicTop, bottom: musicBottom, directions, tuplets })
    lowerEnvelopes.set(item, saved)
    return saved
  }
  const canFitLower = (candidateWidth: number, ceiling: number) => {
    const gutter = projected.hasBass ? scoreLayoutConfig.staff.bassGutter : scoreLayoutConfig.staff.singleGutter
    const musicWidth = candidateWidth - 2 * margin - gutter - scoreLayoutConfig.staff.rightGutter
    const header = staffHeader(score, candidateWidth - 2 * margin, measure, settings.transpose)
    for (const spacing of scoreLayoutConfig.staff.noteGapCandidates) {
      const graph = prepareStaffLineGraph(projected, musicWidth, Boolean(score.equalMeasures), measure, spacing, measurements.minimum)
      const envelopes = graph.measured.map(({ measure }) => lowerEnvelopeFor(measure))
      let witnessCache=measurements.feasibilityWitnesses.get(spacing)
      if(!witnessCache)measurements.feasibilityWitnesses.set(spacing,witnessCache={})
      const feasible = scorePageFeasibility(graph.candidates, (start, end) => {
        const members = envelopes.slice(start, end)
        const coreAbove = Math.max(...members.map(e => e.coreAbove)), coreBelow = Math.max(...members.map(e => e.coreBelow))
        const envelope = { coreAbove, coreBelow,
          extraAbove: Math.max(...members.map(e => e.coreAbove + e.extraAbove)) - coreAbove,
          extraBelow: Math.max(...members.map(e => e.coreBelow + e.extraBelow)) - coreBelow,
          hasLyrics: members.some(e => e.hasLyrics) }
        return { ...scoreEnvelopeBlock(envelope, 1, staffMusicCentre), resolvedInk: false,
          coreGapScale: envelope.hasLyrics ? scoreLyricGapScale(minimumGap) : 1,
          coreGapBefore: graph.measured[start]!.measure.coreGapBefore }
      }, [staffHeaderBlock(header)], { pageHeight: a4SourcePageHeight(candidateWidth) - 2 * margin,
        margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap, witnessCache })
      if (feasible(graph.candidates, ceiling)) return true
    }
    return false
  }
  let proofLyricCount = 0, proofTextCount = 0
  const denseLyrics = projected.measures.some(member => member.melody.some(entry => {
    if (entry.event.text) proofTextCount++
    for (const child of entry.children ?? [entry]) for (const lyric of child.lyrics)
      if (lyric.kind !== 'placeholder') proofLyricCount++
    return proofLyricCount >= 8
  }))
  // Sparse instructions across a long instrumental score are not a dense verse.
  const denseAttachments = denseLyrics || proofTextCount >= Math.max(8, projected.measures.length / 2)
  const pendingLayouts = new Map<number, ReturnType<typeof prepareLayout>>()
  // Event indices depend on the ordered split measures, not their widths or
  // spacing tier. Keep the last parent occurrence for fragmented tuplets.
  const graphEventMeasures = new Map<string, Map<string, number>>()
  const prepareLayout = (candidateWidth: number, preflight = false) => {
    validate(candidateWidth)
    signal?.throwIfAborted()
    const innerWidth = candidateWidth - 2 * margin
    const gutter = projected.hasBass ? scoreLayoutConfig.staff.bassGutter : scoreLayoutConfig.staff.singleGutter
    const musicWidth = innerWidth - gutter - scoreLayoutConfig.staff.rightGutter
    const header = staffHeader(score, innerWidth, measure, settings.transpose)
    const height = a4SourcePageHeight(candidateWidth) - 2 * margin
    let bestPageCount = Infinity
    let incumbent: { pages: number; cost: number; spacing: number } | undefined
    let horizontalLowerBound = Infinity, rowCount = Infinity
    const lowerCosts: (() => number)[] = []
    const equivalentRows = new ScoreRowGeometryCache<StaffSystem>(Object.is)
    const partitions = new ScoreBreakPlanCache<FixedTrial>()
    const canonicalGraphs = new Map<string, ReturnType<typeof prepareStaffLineGraph>>()
    let lowerBound: number | undefined
    const coarseBlocks = new WeakMap<StaffLine, import('@m3n/numbered-notation/layout').ScorePageBlock>()
    const coarseBlock = (line: StaffLine) => {
      const cached = coarseBlocks.get(line)
      if (cached) return cached
      const members = line.measures.map(member => lowerEnvelopeFor(member.measure))
      const coreAbove = Math.max(...members.map(e => e.coreAbove)), coreBelow = Math.max(...members.map(e => e.coreBelow))
      const envelope = { coreAbove, coreBelow,
        extraAbove: Math.max(...members.map(e => e.coreAbove + e.extraAbove)) - coreAbove,
        extraBelow: Math.max(...members.map(e => e.coreBelow + e.extraBelow)) - coreBelow,
        hasLyrics: members.some(e => e.hasLyrics) }
      // Keep the physical staff origin for composition with positioned bounds.
      const block = { ...scoreEnvelopeBlock(envelope, 1, staffMusicCentre), baseline: 0, resolvedInk: false,
        coreGapScale: envelope.hasLyrics ? scoreLyricGapScale(minimumGap) : 1 }
      // Equal full-width staves share a common horizontal domain. Contained
      // music must meet the adjacent row's full-width staff rules. Shortened
      // endings and inline headings do not certify that common domain.
      if (!projected.hasBass && line.target === availableAt(candidateWidth) / STAFF_SCALE
        && !line.measures.some(member => member.measure.melody.some(entry => entry.event.sectionLabel))) {
        const extents = line.measures.map(member => measurements.fixedMusicExtents.get(member.measure)!)
        let top = Math.min(...extents.map(item => item.top)) + 1e-7
        for (const extent of extents) for (const label of extent.directions)
          if (label.width <= musicWidth - scoreLayoutConfig.staff.attachmentWrapInset)
            top = Math.min(top, block.core!.top - scoreLayoutConfig.staff.annotationGap - label.height + 1e-7)
        let bottom = Math.max(...extents.map(item => item.bottom)) - 1e-7
        for (const extent of extents) for (const label of extent.tuplets) {
          if (label.below) bottom = Math.max(bottom, block.core!.bottom + measurements.preparation.attachmentGap + label.height - 1e-7)
          else top = Math.min(top, block.core!.top - measurements.preparation.attachmentGap - label.height + 1e-7)
        }
        const directional = { ...block, lowerBoundGeometry: scoreUnpositionedCoreBound(block.core!, { top, bottom }, block.ink![0]!) }
        coarseBlocks.set(line, directional)
        return directional
      }
      coarseBlocks.set(line, block)
      return block
    }
    const coarsePageFloor = (lines: StaffLine[], pageCeiling?: number) => {
      const blocks = lines.map(line => () => coarseBlock(line))
      return scoreCorePageLowerBound([staffHeaderBlock(header), ...blocks], {
        pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap, pageCeiling, directional: true,
      })
    }
    const completionCosts: number[] = []
    let reorderedTrials = 1
    const completions = scoreLayoutConfig.staff.noteGapCandidates.map(spacing => {
      const planningGraph = prepareStaffLineGraph(projected, musicWidth, Boolean(score.equalMeasures), measure, spacing, measurements.minimum, undefined, { candidatesOnly: true })
      const chosenEnds = planScoreTier(planningGraph.candidates, scoreTierDensityTarget(spacing, scoreLayoutConfig.staff.noteGapCandidates))
      if (!chosenEnds) throw new Error('换行候选无法覆盖完整内容。')
      const members = planningGraph.measured.map(member => member.measure)
      const graphKey = members.map(member => measurements.proxyIdentityFor(member)).join(':')
      let graph = canonicalGraphs.get(graphKey)
      if (!graph) {
        graph = prepareStaffLineGraph(projected, musicWidth, Boolean(score.equalMeasures), measure, tightTier, measurements.minimum, members, { rowsOnly: true })
        canonicalGraphs.set(graphKey, graph)
      }
      const layoutSpacing = tightTier
      const preparedLines = graph.makeLines(chosenEnds)
      const partition = preparedLines.map(line => line.measures.map(member => measurements.proxyIdentityFor(member.measure)).join(':'))
      const planHorizontal = qualityFor(candidateWidth, preparedLines, 0)
      completionCosts.push(planHorizontal.totalCost)
      rowCount = Math.min(rowCount, preparedLines.length)
      if (preflight) {
      const horizontal = planHorizontal.totalCost
      horizontalLowerBound = Math.min(horizontalLowerBound, horizontal)
      lowerCosts.push(() => {
      const pages = coarsePageFloor(preparedLines)
      return horizontal + scorePageCost(pages)
      })
      }
      return () => {
      const saved = partitions.get(partition)
      if (saved) {
        const candidate = { pages: saved.pages, cost: saved.quality.spacingCost + saved.quality.overflowCost + saved.quality.verticalCost, spacing }
        if (!incumbent || compareScoreSpacingTrials(candidate, incumbent) < 0) incumbent = candidate
        return [{ ...saved, spacing }]
      }
      const widthBound = scoreWidthPolicyState().widthBound
      const rowCache = new Map<string, StaffSystem>()
      const stagedRows = new Map<string, PreparedStaffSystem>()
      const sharedRows = new Map<string, { context: string; coordinates: number[] }>()
      const rowKey = (start: number, end: number, target?: number) => `${start}:${end}:${target ?? availableAt(candidateWidth) / STAFF_SCALE}`
      const rowInputs = (key: string, line: StaffLine) => {
        let inputs = sharedRows.get(key)
        if (!inputs) {
          const inset = line.measures[0]!.inset
          // Measure identity fixes prepared note geometry and both pressure
          // curves. Compare the original allocation inputs exactly: accepting
          // near-equal inputs before solving could amplify their roundoff.
          // Matching inputs need no second spacing solve just to query reuse.
          inputs = { context: line.measures.map(member => measurements.proxyIdentityFor(member.measure)).join(':'),
            coordinates: [line.target, inset, line.minimum, layoutSpacing, Number(Boolean(score.equalMeasures)),
              ...line.measures.flatMap(member => [member.body, member.head, member.weight])] }
          sharedRows.set(key, inputs)
        }
        return inputs
      }
      const endpointFor = (start: number, end: number) => (id: string) => {
        let eventMeasures = graphEventMeasures.get(graphKey)
        if (!eventMeasures) {
          eventMeasures = new Map<string, number>()
          graph.measured.forEach((member, index) => {
            for (const lane of [member.measure.melody, member.measure.bass]) for (const event of lane) {
              eventMeasures!.set(event.id, index)
              for (const child of event.children ?? []) eventMeasures!.set(child.id, index)
            }
          })
          graphEventMeasures.set(graphKey, eventMeasures)
        }
        const index = eventMeasures.get(id)
        return index === undefined ? undefined : index < start ? -1 : index >= end ? 1 : 0
      }
      // Keep the exact planned row, including its ending target and cached
      // merged stretch curve, through proof preparation and final engraving.
      const prepareRow = (start: number, end: number, line: StaffLine) => {
        const key = rowKey(start, end, line.target)
        let staged = stagedRows.get(key)
        if (!staged) {
          const inputs = rowInputs(key, line)
          const saved = equivalentRows.get(inputs.context, inputs.coordinates)
          staged = saved ? { lowerBound: staffRowBlock(saved, 0, minimumGap), complete: () => saved }
            : prepareStaffSystems(projected, [line], musicWidth, measure, layoutSpacing, Boolean(settings.measureNumbers), tempoScale,
              measurements.preparation, endpointFor(start,end))[0]!
          stagedRows.set(key, staged)
        }
        return staged
      }
      const rowFor = (start: number, end: number, line: StaffLine) => {
        const key = rowKey(start,end,line.target)
        let system = rowCache.get(key)
        if (system) return system
        const inputs = rowInputs(key, line)
        system = equivalentRows.get(inputs.context, inputs.coordinates)
        if (system) { rowCache.set(key, system); return system }
        if (!system && stagedRows.has(key)) {
          system = stagedRows.get(key)!.complete()
          rowCache.set(key, system)
          stagedRows.delete(key)
        }
        if (!system) {
          const proxyRows = (scoreWidthPolicyState()).__m3nExperimentalRowReuse ? measurements.proxyRows : undefined
          const proxyKey = proxyRows ? scoreWidthProxyKey(spacing,Boolean(settings.measureNumbers),line.measures.map(({measure}) => measurements.proxyIdentityFor(measure))) : undefined
          const savedProxy = proxyKey === undefined ? undefined : proxyRows?.get(proxyKey)
          if (savedProxy) {
            const warp = <T extends import('./layout-svg.js').Ink>(pieces: readonly T[]) => proxyScoreWidthInk(pieces,0,savedProxy.width,0,line.target*STAFF_SCALE)
            const old = savedProxy.system
            const partition = proxyScoreWidthPartition(old.pieces,old.spacingPieces,0,savedProxy.width,0,line.target*STAFF_SCALE)
            system = {...old, pieces:partition.pieces,spacingPieces:partition.included,boundaryPieces:partition.excluded,edgePieces:warp(old.edgePieces),
              ink:proxyScoreWidthBounds(old.ink,0,savedProxy.width,0,line.target*STAFF_SCALE),
              core:proxyScoreWidthBounds(old.core,0,savedProxy.width,0,line.target*STAFF_SCALE)}
            rowCache.set(key,system)
            return system
          }
          // Every row requested here is immediately consumed by exact
          // pagination. Keep numeric drawing, but collect its pieces now:
          // deferred collection would first traverse the same ink for bounds.
          system = engraveStaffSystems(projected, [line], musicWidth, measure, layoutSpacing,
            Boolean(settings.measureNumbers), tempoScale, measurements.preparation, 0, endpointFor(start, end), true, false)[0]!
          rowCache.set(key, system)
          if (proxyKey !== undefined) proxyRows!.set(proxyKey,{width:line.target*STAFF_SCALE,system})
        }
        equivalentRows.set(inputs.context, inputs.coordinates, system)
        return system
      }
      const linePlans = new Map<string, StaffLine[]>([[chosenEnds.join(':'), preparedLines]])
      const linesFor = (ends: number[]) => {
        const key = ends.join(':')
        let lines = linePlans.get(key)
        if (!lines) { lines = graph.makeLines(ends); linePlans.set(key, lines) }
        return lines
      }
      const evaluate = (ends: number[]) => {
        signal?.throwIfAborted()
        const lines = linesFor(ends)
        const horizontal = lines === preparedLines ? planHorizontal : qualityFor(candidateWidth, lines, 0)
        const localCeiling = scoreSpacingTrialPageCeiling(horizontal.spacingCost + horizontal.overflowCost, spacing, incumbent, ends.length + 1, reorderedTrials)
        const globalCeiling = scoreWidthCandidatePageCeiling(candidateWidth, horizontal.totalCost, ends.length + 1, widthBound)
        const limit = Math.min(localCeiling ?? Infinity, globalCeiling ?? Infinity)
        const ceiling = Number.isFinite(limit) ? limit : undefined
        if (ceiling === 0) return { ends, pages: Infinity, verticalCost: Infinity }
        if (ceiling !== undefined && lines.length >= 8 && !projected.hasBass && denseLyrics) {
          try {
            const pages = scoreCorePageLowerBound([staffHeaderBlock(header), ...lines.map(line => () =>
              staffLyricPageBound(line, musicWidth, measure, layoutSpacing, Boolean(score.equalMeasures), measurements.preparation) ?? coarseBlock(line))], {
              pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
              directional: true, pageCeiling: ceiling,
            })
            if (pages > ceiling) return { ends, pages: Infinity, verticalCost: Infinity }
          } catch { signal?.throwIfAborted() }
        }
        // Sparse long plans benefit from suspended full-model bounds. Dense
        // verses use the lighter subset above; their full-model proofs would
        // duplicate attachment work. Bypassing a proof never omits candidates.
        if (ceiling !== undefined && lines.length >= 8 && !projected.hasBass && !denseAttachments) {
          try {
            // Tier-specific ceilings can be stricter than the width's
            // all-tier bound. Try cached semantic envelopes before drawing.
            const coarseSources = [staffHeaderBlock(header), ...lines.map(line => () => coarseBlock(line))]
            const floor = scoreCorePageLowerBound(coarseSources, {
              pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
              pageCeiling: ceiling, directional: true,
            })
            if (floor > ceiling) return { ends, pages: Infinity, verticalCost: Infinity }
            const costLimit = Math.min(widthBound ? 1 / widthBound.quality - 1 : Infinity,
              incumbent ? incumbent.cost + scorePageCost(incumbent.pages) + horizontal.fontSizeCost : Infinity)
            const maximumCost = costLimit + 256 * Number.EPSILON * reorderedTrials * Math.max(1, Math.abs(costLimit))
            if (!scoreCorePageCostCanWin(coarseSources, {
              pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
              directional: true, minimumPages: floor, maximumPages: ceiling, musicRows: lines.length,
              horizontalCost: horizontal.totalCost, maximumCost,
            })) return { ends, pages: Infinity, verticalCost: Infinity }
            let start = 0
            const lowerBlocks = [staffHeaderBlock(header), ...ends.map((end, index) => {
              const first = start; start = end
              return () => prepareRow(first, end, lines[index]!).lowerBound
            })]
            if (!scoreCorePagePlanCanWin(lowerBlocks, {
              // The staged subset omits fixed ornaments present in the
              // semantic proof. Enforce both without mixing their x domains.
              additionalBounds: coarseSources,
              pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
              directional: true, minimumPages: floor, maximumPages: ceiling, musicRows: lines.length,
              horizontalCost: horizontal.totalCost, maximumCost,
            })) return { ends, pages: Infinity, verticalCost: Infinity }
          } catch {
            // Failure to establish a bound is not a certificate of rejection.
            // Complete exact rows, retaining any successfully prepared prefix.
            signal?.throwIfAborted()
          }
        }
        let start = 0
        const blocks = [staffHeaderBlock(header), ...ends.map((end, index) => {
          const first = start; start = end
          return () => staffRowBlock(rowFor(first, end, lines[index]!), index, minimumGap)
        })]
        try {
          const result = paginateStaffBlocks(blocks, height, minimumGap, true, vertical?.maximum ?? minimumGap, headerGap, vertical, ceiling)
          const cost = horizontal.spacingCost + horizontal.overflowCost + (result.verticalCost ?? 0)
          const candidate = { pages: result.heights.length, cost, spacing }
          if (!incumbent || compareScoreSpacingTrials(candidate, incumbent) < 0) incumbent = candidate
          return { ends, pages: result.heights.length, verticalCost: result.verticalCost ?? 0, value: ends, placement: result }
        }
        catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'M3N_PAGE_BOUND_REJECTED')
            return {ends, pages:Infinity, verticalCost:Infinity}
          if (!(error instanceof Error) || !error.message.includes('单个谱行')) throw error
          return { ends, pages: Infinity, verticalCost: Infinity, value: ends }
        }
      }
      const plan = {...evaluate(chosenEnds), ends: chosenEnds}
      if (!Number.isFinite(plan.pages) && (widthBound || Number.isFinite(bestPageCount))) return []
      bestPageCount = Math.min(bestPageCount, plan.pages)
      const lines = linesFor(plan.ends)
      let rowStart = 0
      const finalSystems = lines.map((line, index) => {
        const end = plan.ends[index]!, system = rowFor(rowStart, end, line)
        rowStart = end; return system
      })
      const result = { lines, proxies: finalSystems, quality: qualityFor(candidateWidth, lines, plan.verticalCost), pages: plan.pages, placement: 'placement' in plan ? plan.placement : undefined }
      partitions.set(partition, result)
      return [{ ...result, spacing }]
      }
    })
    return { get lowerBound() { return lowerBound ??= Math.min(...lowerCosts.map(lower => lower())) }, horizontalLowerBound, rowCount,
      complete: (): Layout => {
      const widthBound = scoreWidthPolicyState().widthBound
      // Finish promising plans first, then restore the original reduction order.
      const ordered = orderScoreSpacingTrials(completions, (_, index) => completionCosts[index]!)
      reorderedTrials = ordered.some((trial, index) => trial.index !== index) ? completions.length : 1
      const trials = ordered.flatMap(({ trial: complete, index }) => complete().map(trial => ({ trial, index })))
        .sort((a, b) => a.index - b.index).map(({ trial }) => trial)
    if (!trials.length && widthBound)
      throw Object.assign(new Error('Exact total-cost bound cannot improve the incumbent'), { code: 'M3N_WIDTH_QUALITY_PRUNED' })
    if (!trials.length) throw new Error('五线谱间距候选为空。')
    const trial = trials.reduce((best, candidate) => compareScoreSpacingTrials(
      { pages: candidate.pages, cost: candidate.quality.spacingCost + candidate.quality.overflowCost + candidate.quality.verticalCost, spacing: candidate.spacing },
      { pages: best.pages, cost: best.quality.spacingCost + best.quality.overflowCost + best.quality.verticalCost, spacing: best.spacing }) < 0 ? candidate : best)
    // Candidate rows are already measured and cached at their actual width.
    // Reuse the chosen row nodes for output as well as numeric pagination.
    if (widthBound && !scoreWidthCandidateCanWin(candidateWidth, trial.quality.totalCost, trial.pages, widthBound))
      throw Object.assign(new Error('Exact total-cost bound cannot improve the incumbent'), { code: 'M3N_WIDTH_QUALITY_PRUNED' })
    const systems = trial.proxies
    let pages: StaffPage[] = [], paginationError: Error | undefined
    try { pages = trial.placement ? staffPagesFromPlacement(systems, trial.placement)
      : paginateStaff(systems, height, header, minimumGap, true, vertical?.maximum ?? minimumGap, headerGap, vertical) }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('单个谱行')) throw error
      paginationError = new Error('单个五线谱谱行无法放入A4页面。')
    }
    const selected: Layout = { systems, pages, paginationError, furniture: [], header, lines: trial.lines, spacing: trial.spacing, quality: trial.quality, engraved: true }
    layouts.set(candidateWidth, selected)
    pendingLayouts.delete(candidateWidth)
    return selected
      },
    }
  }
  const layout = (candidateWidth: number): Layout => layouts.get(candidateWidth)
    ?? (pendingLayouts.get(candidateWidth) ?? prepareLayout(candidateWidth)).complete()
  const publishGutter = (result: Layout) => {
    if (result.gutterPublished) return
    result.gutterPublished = true
    const gutter = projected.hasBass ? scoreLayoutConfig.staff.bassGutter : scoreLayoutConfig.staff.singleGutter
    const systems = result.systems
    for (const system of systems) {
      system.materializeInk?.()
      translate(system.node, gutter / STAFF_SCALE, 0)
      system.pieces = system.pieces.map(piece => moveInk(piece, gutter, 0))
      system.spacingPieces = system.spacingPieces.map(piece => moveInk(piece, gutter, 0))
      system.boundaryPieces = system.boundaryPieces?.map(piece => moveInk(piece, gutter, 0))
      system.edgePieces = system.edgePieces.map(piece => ({ ...moveInk(piece, gutter, 0), gap: piece.gap }))
      system.ink = moveInk(system.ink, gutter, 0); system.core = moveInk(system.core, gutter, 0)
    }
  }
  const outputPages = (result: Layout, paged: boolean, candidateWidth = width, coreGap = settings.coreGap) => {
    const gap = coreGap ?? minimumGap
    if (!Number.isFinite(gap) || gap < 0) throw new Error('五线谱行距无效。')
    if (paged && coreGap === undefined) {
      if (result.paginationError) throw result.paginationError
      return result.fittedPages ??= paginateStaff(result.systems, a4SourcePageHeight(candidateWidth) - 2 * margin, result.header, gap, true, vertical?.maximum ?? gap, headerGap, vertical)
    }
    return paginateStaff(result.systems, a4SourcePageHeight(candidateWidth) - 2 * margin, result.header, gap, paged, coreGap === undefined ? vertical?.maximum ?? gap : gap, headerGap, coreGap === undefined ? vertical : scoreFixedVerticalSpacing(coreGap))
  }
  const engrave = (paged: boolean, coreGap = settings.coreGap) => {
    const saved = cache.get(paged)
    if (saved && saved.coreGap === coreGap) return
    const result = layout(width)
    publishGutter(result)
    const pages = outputPages(result, paged, width, coreGap)
    // Publish local painted bounds for interaction; SVG font line boxes can
    // extend far beyond the actual music glyphs.
    if (settings.interactive !== false) for (const system of result.systems) {
      const geometry = new SvgGeometry(system.node, measure, true)
      const systemBox = geometry.ink(element('g', {}, system.node.children))
      system.node.attributes['data-m3n-ink-bounds'] = [systemBox.left, systemBox.top, systemBox.right - systemBox.left, systemBox.bottom - systemBox.top].join(' ')
      for (const group of findAll(system.node, n => hasClass(n, 'measure'))) {
        const box = geometry.ink(element('g', {}, group.children))
        group.attributes['data-m3n-ink-bounds'] = [box.left, box.top, box.right - box.left, box.bottom - box.top].join(' ')
      }
    }
    cache.set(paged, { coreGap, markup: pages.map((page, index) => {
        const content: XmlNode[] = [...result.furniture]
        if (index === 0)
          content.push(element('g', { transform: `translate(${margin} ${margin})` }, [result.header.atRowGap(page.gap).node]))
        page.systems.forEach((system, i) =>
          content.push(
            element('g', { transform: `translate(${margin} ${margin + page.ys[i]!}) scale(${STAFF_SCALE})` }, [
              system.node,
            ]),
          ),
        )
        return xml(
          element(
            'svg',
            {
              xmlns: ns,
              'xmlns:xlink': 'http://www.w3.org/1999/xlink',
              viewBox: `0 0 ${width} ${page.height + 2 * margin}`,
              width: String(width),
              height: String(page.height + 2 * margin),
              'font-family': SCORE_TEXT_FONT,
              'font-weight': String(scoreLayoutConfig.fonts.textWeight),
              color: '#000',
              'data-notation': 'staff',
              ...(measure.designMetrics ? { 'data-m3n-metrics': 'font-design', 'text-rendering': 'geometricPrecision' } : {}),
              'data-m3n-note-spacing': String(result.spacing),
              'data-m3n-core-gap': String(page.gap),
            },
            content,
          ),
          { resolvedMusicGlyphs: settings.interactive === false },
        )
      }),
    })
  }
  const render = (paged: boolean, coreGap = settings.coreGap): SVGSVGElement[] => {
    engrave(paged, coreGap)
    const markup = cache.get(paged)!.markup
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
  const qualityUpperBound = (candidateWidth: number) => 1 / (1 + scoreLayoutCosts(candidateWidth, []).fontSizeCost)
  return Object.assign(render, {
    qualityUpperBound(candidateWidth = width) { return qualityUpperBound(candidateWidth) },
    canExceedQuality(minimum: number, candidateWidth = width) { return qualityUpperBound(candidateWidth) >= minimum },
    canBeatPageQuality(pageCount: number, quality: number, candidateWidth = width) {
      if (pageCount === 1) return qualityUpperBound(candidateWidth) >= quality
      // Pages rank before quality. Exclude only when every tier is unable to
      // reach the winner's pages, or cannot save a page and loses on font alone.
      const ceiling = qualityUpperBound(candidateWidth) < quality ? pageCount - 1 : pageCount
      return canFitLower(candidateWidth, ceiling)
    },
    /** Continuous geometry without generating or mounting an SVG candidate. */
    continuousHeight(coreGap = settings.coreGap) {
      return outputPages(layout(width), false, width, coreGap)[0]!.height + 2 * margin
    },
    prepareMeasurement(candidateWidth = width) {
      const prepared = prepareLayout(candidateWidth, true)
      pendingLayouts.set(candidateWidth, prepared)
      return { get lowerBound() { return prepared.lowerBound }, horizontalLowerBound: prepared.horizontalLowerBound, rowCount: prepared.rowCount }
    },
    /** Search only needs scalar ranking metadata, without walking SVG trees. */
    measurementInfo(candidateWidth = width) {
      const result = layout(candidateWidth)
      return {
        quality: { ...result.quality },
        rows: result.lines.length,
        pageCount: result.paginationError ? 0 : settings.coreGap === undefined ? result.pages.length : outputPages(result, true, candidateWidth).length,
      }
    },
    /** Detached metadata for geometry audits and width selection. */
    layoutInfo(candidateWidth = width) {
      const result = layout(candidateWidth)
      publishGutter(result)
      return {
        displayedEvents: new Set(projected.measures.flatMap(measure => [measure.melody, measure.bass]
          .flatMap(lane => lane.flatMap(event => event.children ?? event.sources ?? [event])).map(event => event.id))).size,
        hasBass: projected.hasBass,
        spacing: result.spacing,
        quality: { ...result.quality },
        headerHeight: result.header.atRowGap(settings.coreGap ?? result.pages[0]?.gap ?? minimumGap).height,
        pageFit: {
          minimumHeight: paginateStaff(result.systems, a4SourcePageHeight(candidateWidth) - 2 * margin, result.header, minimumGap, false, minimumGap, headerGap)[0]!.height,
          capacity: a4SourcePageHeight(candidateWidth) - 2 * margin - scoreLayoutConfig.staff.pageInset,
          pageRows: result.pages.map(page => page.systems.length),
        },
        availableWidth: candidateWidth - 2 * margin - (projected.hasBass ? scoreLayoutConfig.staff.bassGutter : scoreLayoutConfig.staff.singleGutter) - scoreLayoutConfig.staff.rightGutter - scoreLayoutConfig.staff.contentEdgeInset,
        pageCount: result.paginationError ? 0 : outputPages(result, true, candidateWidth).length,
        lines: result.lines.map((line, index) => ({
          core: { ...result.systems[index]!.core },
          inkHeight: result.systems[index]!.ink.bottom - result.systems[index]!.ink.top,
          minimum: line.minimum * STAFF_SCALE,
          target: line.target * STAFF_SCALE,
          unitRhythmicGap: line.unitRhythmicGap,
          rhythmicGaps: [...(line.rhythmicGaps ?? [])],
          localReadingPenalty: line.localReadingPenalty ?? 0,
          measures: line.measures.map((m) => m.id),
        })),
        pages: (result.paginationError ? [] : outputPages(result, true, candidateWidth)).map((page) => ({
          gap: page.gap,
          height: page.height,
          systems: page.systems.map((system, i) => ({
            ink: { ...system.ink },
            y: page.ys[i]!,
            measures: findAll(system.node, (n) => hasClass(n, 'measure')).map((n) => n.attributes.id!),
          })),
        })),
      }
    },
    pageCount(paged: boolean, candidateWidth = width) {
      if (!paged) return 1
      const result = layout(candidateWidth)
      if (settings.coreGap !== undefined) return outputPages(result, true, candidateWidth).length
      if (result.paginationError) throw result.paginationError
      return result.pages.length
    },
  })
}
