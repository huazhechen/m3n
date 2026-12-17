import { staffMeasureLowerEnvelope } from './staff-measure-bounds.js'
import { minimumScoreTrialBound, minimumScorePlanBound, scoreNumberedFontCost, scoreHorizontalComfort, validateScoreSpacingTiers, type ScoreSpacingTier, solveScoreTrials, planScoreTierCandidates, visitScoreNeighbors, singlePageProof, prepareScoreRowSearch, scoreTierDensityTarget, scoreVerticalSpacing, scoreFixedVerticalSpacing, scoreCorePageLowerBound, scoreTwoPageTurnCanWin, scoreUnpositionedCoreBound, scorePageFloorCanWin, scoreCorePagePlanCanWin, mergeScoreHeightEnvelopes, scoreEnvelopeBlock, scoreLayoutConfig, scoreLineQuality, scoreHeaderGap, scoreSpacingRows, scoreFullWidthSpacing, scoreVoltaSplits, scoreLayoutCosts, scoreLyricGapScale } from '@m3n/numbered-notation/layout'
import { SCORE_TEXT_FONT } from '@m3n/numbered-notation'
import { DEFAULT_PREFERRED_WIDTH, type ScoreDocument } from '@m3n/notation'
import { findAll, hasClass, element, translate, moveInk, xml, SvgGeometry, type XmlNode } from './layout-svg.js'
import { prepareStaffLineGraph, STAFF_SCALE, type StaffLine } from './line-layout.js'
import { paginateStaff, type StaffSystem, type StaffPage } from './system-layout.js'
import { staffHeader } from './staff-header.js'
import { a4SourcePageHeight } from '../score-export.js'
import { prepareStaffMeasurementTask, type StaffMeasurementTask, type StaffMeasurementPlatform } from './staff-measurement-task.js'
export { prepareStaffMeasurementTask, type StaffMeasurementTask, type StaffMeasurementPlatform } from './staff-measurement-task.js'
import { staffMusicCentre, staffHeaderBlock, staffRowBlock, paginateStaffBlocks, staffPagesFromPlacement } from './staff-row-pagination.js'
import { engraveStaffSystems, prepareStaffSystems, type PreparedStaffSystem } from './staff-system.js'
import { createWidthGeometryCache, ScoreBreakPlanCache, ScoreRowGeometryCache } from '@m3n/numbered-notation/layout'
import { staffLyricPageBound } from './staff-lyric-page-bound.js'

type FixedTrial = { lines: StaffLine[]; proxies: StaffSystem[]; quality: ReturnType<typeof staffQuality>; pages: number;
  placement?: ReturnType<typeof paginateStaffBlocks> }

function staffQuality(availableAt: (width: number) => number, candidateWidth: number, lines: StaffLine[], verticalCost = 0, bottomWhitespaceCost = 0, pageTurnCost = 0) {
  const densities = lines.map(line => line.minimum * STAFF_SCALE / availableAt(candidateWidth))
  const spacing = scoreFullWidthSpacing(lines, scoreHorizontalComfort('staff'), index => availableAt(candidateWidth) * (1 - densities[index]!))
  const voltaSplitCost = scoreVoltaSplits(lines, member => member.measure)
  const rendered = scoreSpacingRows(lines.map((line, index) => ({ ending: !lines[index + 1] || Boolean(lines[index + 1]!.measures[0]!.measure.section), gap: line.unitRhythmicGap, gaps: line.rhythmicGaps ?? [], visualDensityCost: line.visualDensityCost,
    width: line.target * STAFF_SCALE, available: availableAt(candidateWidth) })),
    scoreHorizontalComfort('staff'))
  const costs = scoreLayoutCosts(candidateWidth, densities)
  return { ...scoreLineQuality(densities, lines.length ? Math.max(0, 1 - lines.at(-1)!.target * STAFF_SCALE / availableAt(candidateWidth)) : 0),
    ...costs, ...spacing, voltaSplitCost, endingWhitespaceCost: rendered.endingWhitespaceCost, renderedSpacingCost: rendered.spacingCost, verticalCost, bottomWhitespaceCost, pageTurnCost, totalCost: costs.fontSizeCost + costs.overflowCost + (spacing.spacingCost + voltaSplitCost) + verticalCost + bottomWhitespaceCost + pageTurnCost }
}

// A graph fixes the projected measures, lyric clearance and music width.
// Keep ending targets in the row keys because they depend on earlier breaks.
function createStaffGraphGeometry() {
  return {
    rowCache: new Map<string, StaffSystem>(),
    stagedRows: new Map<string, PreparedStaffSystem>(),
    sharedRows: new Map<string, { context: string; coordinates: number[] }>(),
    bounds: new Map<number, import('@m3n/numbered-notation/layout').ScorePageBlock>(),
    lyricBounds: new Map<string, ReturnType<typeof staffLyricPageBound>>(),
  }
}

const staffWidthGeometry = createWidthGeometryCache(() => ({
  equivalentRows: new ScoreRowGeometryCache<StaffSystem>(Object.is),
  partitions: new ScoreBreakPlanCache<FixedTrial>(),
  searches: new Map<string, ReturnType<typeof prepareScoreRowSearch>>(),
  canonicalGraphs: new Map<string, ReturnType<typeof prepareStaffLineGraph>>(),
  geometry: new Map<string, ReturnType<typeof createStaffGraphGeometry>>(),
}))

const ns = 'http://www.w3.org/2000/svg'
export type StaffSettings = {
  measurementPlatform?: StaffMeasurementPlatform
  naturalSpacing?: boolean
  systemCjk?: boolean
  semantics?: import('@m3n/notation').ScoreSemantics; width?: number; transpose?: number; tempoScale?: number; measureNumbers?: boolean
  includeBass?: boolean; pageMargin?: number; coreGap?: number
  /** Plan continuous reading without A4 bounds or paper costs. */
  paged?: boolean
  /** Exact audit/control path: false retains only the original tier proposal. */
  neighboringRows?: boolean
  lineBreakMinimumNoteGap?: number
  /** An exact row plan measured with complete measures at this width. */
  fixedLineEnds?: readonly number[]
  spacingTiers?: readonly ScoreSpacingTier[]
  /** Hard clearance between visible lyric units, in logical score px. */
  minimumLyricGap?: number
  /** Detached exports have no pointer/reading hit targets. */
  interactive?: boolean
}
export async function prepareStaffLayout(score: ScoreDocument, settings: StaffSettings, signal?: { throwIfAborted(): void }, task?: StaffMeasurementTask) {
  const measurements = task ?? await prepareStaffMeasurementTask(score, settings, signal)
  return createStaffLayout(score, settings, measurements, signal)
}

/** Synchronous geometry after the measurement platform has prepared its fonts. */
export function createStaffLayout(score: ScoreDocument, settings: StaffSettings, measurements: StaffMeasurementTask, signal?: { throwIfAborted(): void }) {
  measurements.assertCompatible(score, settings)
  signal?.throwIfAborted()
  const width = settings.width ?? DEFAULT_PREFERRED_WIDTH
  const vertical = scoreVerticalSpacing('staff')
  const planningPaged = settings.paged ?? true
  const minimumGap = planningPaged ? vertical.minimum : settings.coreGap ?? vertical.comfortable
  const headerGap = scoreHeaderGap(minimumGap)
  const outputGap = settings.coreGap ?? minimumGap
  const margin = settings.pageMargin ?? 0
  const validate = (w: number) => {
    if (!Number.isFinite(w) || w < scoreLayoutConfig.staff.minimumWidth || !Number.isFinite(minimumGap) || minimumGap < 0 || !Number.isFinite(outputGap) || outputGap < 0 || !Number.isFinite(margin) || margin < 0 || margin * 2 + scoreLayoutConfig.staff.minimumContentWidth > w)
      throw new Error('五线谱版宽、页边距或行距无效。')
  }
  validate(width)
  validateScoreSpacingTiers(settings.spacingTiers, scoreLayoutConfig.staff.noteGapCandidates)
  if (settings.lineBreakMinimumNoteGap !== undefined && !scoreLayoutConfig.staff.noteGapCandidates.includes(settings.lineBreakMinimumNoteGap)) throw new Error('五线谱断行档位无效。')
  const projected = measurements.document
  const tempoScale = settings.tempoScale ?? 1
  const measure = measurements.measure
  const tightTier = scoreLayoutConfig.staff.noteGapCandidates[0]!
  const availableAt = (candidateWidth: number) => candidateWidth - 2 * margin
    - (projected.hasBass ? scoreLayoutConfig.staff.bassGutter : scoreLayoutConfig.staff.singleGutter)
    - scoreLayoutConfig.staff.rightGutter - scoreLayoutConfig.staff.contentEdgeInset
  type Layout = {
    systems: StaffSystem[]; pages: StaffPage[]; gutterPublished?: boolean; engraved?: boolean; fittedPages?: StaffPage[]; furniture: XmlNode[]
    header: ReturnType<typeof staffHeader>; lines: StaffLine[]; spacing: number; spacingTier: ScoreSpacingTier; paginationError?: Error
    quality: ReturnType<typeof staffQuality>
  }
  const layouts = new Map<number, Layout>()
  const cache = new Map<boolean, { coreGap?: number; markup: string[] }>()
  let maxLyricLayers = 0, proofLyricCount = 0, proofTextCount = 0
  for (const member of projected.measures) for (const entry of member.melody) {
    if (entry.event.text) proofTextCount++
    for (const child of entry.children ?? [entry]) {
      maxLyricLayers = Math.max(maxLyricLayers, child.lyrics.length)
      for (const lyric of child.lyrics)
        if (lyric.kind !== 'placeholder') proofLyricCount++
    }
  }
  const denseLyrics = proofLyricCount >= 8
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
    const pageHeader = staffHeader(score, innerWidth, measure, settings.transpose)
    // Trial rows are still relative to the music gutter. Output rows and the
    // drawn header share page coordinates after publishGutter.
    const inMusicCoordinates = ({ height, ink }: Pick<typeof pageHeader, 'height' | 'ink'>) =>
      ({ height, ink: ink.map(piece => moveInk(piece, -gutter, 0)) })
    const header = { ...inMusicCoordinates(pageHeader), geometryAtGap: (gap: number) => inMusicCoordinates(pageHeader.geometryAtGap(gap)) }
    const height = planningPaged ? a4SourcePageHeight(candidateWidth) - 2 * margin : Infinity
    let bestPageCount = Infinity
    let pilotOccupancy: (() => number) | undefined
    let horizontalLowerBound = Infinity, rowCount = Infinity
    const pageFloors: (() => number)[] = []
    const fontSizeCost = scoreNumberedFontCost(candidateWidth)
    const { equivalentRows, partitions, searches, canonicalGraphs, geometry } = staffWidthGeometry()
    const positionedProofs = new Map<string, ReturnType<typeof singlePageProof>>()
    let lowerBound: number | undefined
    const tiers = settings.lineBreakMinimumNoteGap === undefined ? scoreLayoutConfig.staff.noteGapCandidates : [settings.lineBreakMinimumNoteGap]
    const rules = settings.spacingTiers ?? tiers.map(noteGap => ({ noteGap, lyricGap: settings.minimumLyricGap ?? 0 }))
    const rootMeasurements = measurements
    type Proposal = {
      spacing: number; systemCount: number; singlePage: boolean; tierCost: number; totalCost: number
      complete(ceiling: number | undefined, maximumCost: number, bounded: boolean): (FixedTrial & { spacing: number; lyricGap: number }) | undefined
      expand?: (maximum: () => number, offer: (plan: Proposal) => void) => void
    }
    let deferred = false
    const completions = rules.flatMap(({ noteGap: spacing, lyricGap }) => {
      // Without a lyric lane the two tiers have the same canonical geometry.
      // Keep the real tier for final tie-breaking and diagnostics.
      const geometryGap = !maxLyricLayers && !projected.hasBass ? 0 : lyricGap
      const measurements = rootMeasurements.forLyricGap(geometryGap)
      const lowerEnvelopeFor = (item: (typeof projected.measures)[number]) => staffMeasureLowerEnvelope(measurements, item)
      const coarseBlocks = new WeakMap<StaffLine, import('@m3n/numbered-notation/layout').ScorePageBlock>()
      const coarseBlock = (line: StaffLine, mayShorten = false) => {
        const cached = coarseBlocks.get(line)
        if (cached) return cached
        const envelope = mergeScoreHeightEnvelopes(line.measures.map(member => lowerEnvelopeFor(member.measure)))
        // Keep the physical staff origin for composition with positioned bounds.
        const block = { ...scoreEnvelopeBlock(envelope, 1, staffMusicCentre), baseline: 0, resolvedInk: false,
          coreGapScale: envelope.hasLyrics ? scoreLyricGapScale(minimumGap) : 1 }
        // Equal full-width staves share a common horizontal domain. Contained
        // music must meet the adjacent row's full-width staff rules. Shortened
        // endings and inline headings do not certify that common domain.
        if (!mayShorten && !projected.hasBass && line.target === availableAt(candidateWidth) / STAFF_SCALE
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
      const fixed = settings.fixedLineEnds
      const planningGraph = prepareStaffLineGraph(projected, musicWidth, Boolean(score.equalMeasures), measure, spacing, measurements.minimum, fixed ? projected.measures : undefined, { candidatesOnly: true })
      if (fixed && (fixed.at(-1) !== planningGraph.measured.length || !fixed.every((end, index) =>
        planningGraph.candidates[fixed[index - 1] ?? 0]?.some(row => row.end === end && row.density <= 1)))) return []
      const members = planningGraph.measured.map(member => member.measure)
      const graphKey = `${settings.naturalSpacing ? 1 : 0}:${geometryGap}:` + members.map(member => measurements.memberIdentityFor(member)).join(':')
      let graph = canonicalGraphs.get(graphKey)
      if (!graph) {
        graph = prepareStaffLineGraph(projected, musicWidth, Boolean(score.equalMeasures), measure, tightTier, measurements.minimum, members, { rowsOnly: true, pageWidth: candidateWidth, naturalSpacing: settings.naturalSpacing })
        canonicalGraphs.set(graphKey, graph)
      }
      const search = searches.get(graphKey) ?? prepareScoreRowSearch(members.length, scoreHorizontalComfort('staff'), (start, end) => {
        const line = graph.makeLines([end], false, start)[0]!
        let probe: number | undefined
        let measured = false
        return { comfortWidth: line.comfortWidth === undefined ? undefined : line.comfortWidth * STAFF_SCALE, gap: line.unitRhythmicGap, gaps: line.rhythmicGaps ?? [], visualDensityCost: line.visualDensityCost, available: availableAt(candidateWidth), density: line.minimum * STAFF_SCALE / availableAt(candidateWidth),
          endingProbe() {
            if (!measured) { measured = true; probe = graph.endingProbe(line) }
            return probe
          },
        }
      })
      searches.set(graphKey, search)
      const envelope = planningPaged && members.length ? lowerEnvelopeFor(members[0]!) : undefined
      const minimumCore = envelope ? envelope.coreAbove + envelope.coreBelow : 0
      const proposals = fixed ? [[...fixed]] : planScoreTierCandidates(planningGraph.candidates,
        scoreTierDensityTarget(spacing, scoreLayoutConfig.staff.noteGapCandidates), settings.neighboringRows !== false, undefined, search.intervalCost,
        planningPaged ? members : undefined, planningPaged ? search.maximumRows(candidateWidth,
          height - 2 * scoreLayoutConfig.staff.pageInset, minimumGap, minimumCore) : undefined, search.balanceCost)
      if (!proposals.length) throw new Error('换行候选无法覆盖完整内容。')
      const layoutSpacing = tightTier
      const rows = geometry.get(graphKey) ?? createStaffGraphGeometry()
      geometry.set(graphKey, rows)
      const { rowCache, stagedRows, sharedRows, bounds, lyricBounds } = rows
      const rowKey = (start: number, end: number, target?: number) => `${start}:${end}:${target ?? availableAt(candidateWidth) / STAFF_SCALE}`
      const rowInputs = (key: string, line: StaffLine) => {
        let inputs = sharedRows.get(key)
        if (!inputs) {
          const inset = line.measures[0]!.inset
          // Measure identity fixes prepared note geometry and both pressure
          // curves. Compare the original allocation inputs exactly: accepting
          // near-equal inputs before solving could amplify their roundoff.
          // Matching inputs need no second spacing solve just to query reuse.
          inputs = { context: line.measures.map(member => measurements.memberIdentityFor(member.measure)).join(':'),
            coordinates: [geometryGap, line.target, inset, line.minimum, layoutSpacing, Number(Boolean(score.equalMeasures)),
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
          // Every row requested here is immediately consumed by exact
          // pagination. Keep numeric drawing, but collect its pieces now:
          // deferred collection would first traverse the same ink for bounds.
          system = engraveStaffSystems(projected, [line], musicWidth, measure, layoutSpacing,
            Boolean(settings.measureNumbers), tempoScale, measurements.preparation, 0, endpointFor(start, end), true, false)[0]!
          rowCache.set(key, system)
        }
        equivalentRows.set(inputs.context, inputs.coordinates, system)
        return system
      }
      // Cache only width-independent envelopes for possible endings. Their
      // real target depends on all preceding lines in this section.
      const boundAt = (start: number, end: number) => {
        const key = start * (members.length + 1) + end
        let block = bounds.get(key)
        if (!block) {
          const line = graph.makeLines([end], false, start, false)[0]!
          block = coarseBlock(line, end === members.length || Boolean(members[end]?.section))
          bounds.set(key, block)
        }
        return block
      }
      const coarsePageFloor = (ends: number[], pageCeiling?: number) => {
        const blocks = ends.map((end, index) => () => boundAt(ends[index - 1] ?? 0, end))
        return scoreCorePageLowerBound([staffHeaderBlock(header), ...blocks], {
          pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap, pageCeiling, immutableBlocks: true, directional: true,
        })
      }
      // The same full-width interval participates in both the neighborhood
      // bound and the original tier trials. Short tails need their own key.
      const lyricBound = (line: StaffLine, start: number, end: number) => {
        const key = rowKey(start, end, line.target)
        if (!lyricBounds.has(key)) lyricBounds.set(key,
          staffLyricPageBound(line, musicWidth, measure, layoutSpacing, Boolean(score.equalMeasures), measurements.preparation))
        return lyricBounds.get(key)
      }
      let expand: Proposal['expand']
      const available = height - 2 * scoreLayoutConfig.staff.pageInset - header.height - headerGap
      const positionedProof = positionedProofs.get(graphKey) ?? singlePageProof(members.length, {
        available, gap: minimumGap,
        fullEnding: settings.naturalSpacing ? undefined : search.fullEnding,
        fullEndingRow(start, end) {
          const line = graph.makeLines([end], false, start, false)[0]!
          if (!projected.hasBass && denseLyrics) {
            const bound = lyricBound(line, start, end)
            if (bound) return bound
          }
          return prepareRow(start, end, line).lowerBound
        },
        sectionEnd: end => end === members.length || Boolean(members[end]?.section),
        instrumentalSpacing: !projected.hasBass && !maxLyricLayers ? vertical : undefined,
        lyricSpacing: !projected.hasBass && maxLyricLayers ? vertical : undefined,
        headerRows: 1,
        row(start, end) {
          const line = graph.makeLines([end], false, start, false)[0]!
          // A section tail can shorten differently under each partition.
          if (end === members.length || members[end]?.section) return coarseBlock(line, true)
          if (!projected.hasBass && denseLyrics) {
            try {
              const bound = lyricBound(line, start, end)
              if (bound) return bound
            } catch { signal?.throwIfAborted() } // Fall back to the unpositioned envelope.
          }
          if (!projected.hasBass && !denseAttachments) return prepareRow(start, end, line).lowerBound
          return staffRowBlock(rowFor(start, end, line), start, minimumGap)
        },
      })
      positionedProofs.set(graphKey, positionedProof)
      if (planningPaged && !fixed && settings.neighboringRows !== false && planningGraph.candidates.some(edges => edges.length > 1)) {
        if (preflight) pilotOccupancy ??= () => positionedProof.pilotOccupancy(proposals)
        deferred = true
        const page = { instrumentalSpacing: !projected.hasBass && !maxLyricLayers ? vertical : undefined, headerRows: 1,
          available, gap: minimumGap, minimumCore, row: boundAt,
          frontierRow: (start: number, end: number) => staffRowBlock(rowFor(start, end, graph.makeLines([end], false, start, false)[0]!), start, minimumGap) }
        expand = (maximum, offer) => visitScoreNeighbors(planningGraph.candidates, proposals, page, search, positionedProof,
          candidateWidth, fontSizeCost, maximum, (ends, cost) => offer(propose(ends, cost)), singlePageProof(members.length, page))
      }
      const propose = (chosenEnds: number[], cost?: ReturnType<typeof search.horizontal>): Proposal => {
      const singlePage = Boolean(cost)
      const { spacingCost, overflowCost } = cost ?? search.horizontal(chosenEnds)
      const totalCost = fontSizeCost + overflowCost + spacingCost
      rowCount = Math.min(rowCount, chosenEnds.length)
      let floor: number | undefined
      if (preflight && !singlePage) {
        horizontalLowerBound = Math.min(horizontalLowerBound, totalCost)
        pageFloors.push(() => floor ??= coarsePageFloor(chosenEnds))
      }
      return { spacing, systemCount: chosenEnds.length, singlePage, tierCost: spacingCost + overflowCost, totalCost,
        complete(ceiling: number | undefined, maximumCost: number, bounded: boolean) {
      if (!singlePage && ceiling !== undefined) {
        const pages = floor ?? coarsePageFloor(chosenEnds, ceiling)
        if (pages > ceiling) return undefined
        if (pages === 2 && ceiling === 2 && !scoreTwoPageTurnCanWin(
          [staffHeaderBlock(header), ...chosenEnds.map((end, i) => () => boundAt(chosenEnds[i - 1] ?? 0, end))],
          { pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
            immutableBlocks: true, directional: true }, chosenEnds.length,
          i => members[chosenEnds[i - 1] ?? 0]!.pageTurn?.before, totalCost, maximumCost, maxLyricLayers)) return undefined
      }
      if (!singlePage && ceiling === 1 && expand) {
        if (!positionedProof.fits(chosenEnds, totalCost, maximumCost)) return undefined
      }
      const preparedLines = graph.makeLines(chosenEnds)
      const partition = [String(geometryGap), ...preparedLines.map(line => line.measures.map(member => measurements.memberIdentityFor(member.measure)).join(':'))]
      const saved = partitions.get(partition)
      if (saved) {
        if (singlePage && saved.pages > 1) return undefined
        return { ...saved, spacing, lyricGap }
      }
      const evaluate = (ends: number[]) => {
        signal?.throwIfAborted()
        const lines = preparedLines
        const horizontal = { spacingCost, overflowCost, fontSizeCost, totalCost }
        if (!singlePage && ceiling !== undefined && lines.length >= 8 && !projected.hasBass && denseLyrics) {
          try {
            const sources = [staffHeaderBlock(header), ...lines.map((line, i) => () => {
              const start = ends[i - 1] ?? 0, end = ends[i]!
              const system = rowCache.get(rowKey(start, end, line.target))
              return system ? staffRowBlock(system, i, minimumGap) : lyricBound(line, start, end) ?? coarseBlock(line)
            })]
            const context = { pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap,
              vertical, headerGap, immutableBlocks: true, directional: true, pageCeiling: ceiling }
            const pages = scoreCorePageLowerBound(sources, context)
            if (pages > ceiling || pages === 2 && ceiling === 2 && !scoreTwoPageTurnCanWin(
              sources, context, ends.length, i => members[ends[i - 1] ?? 0]!.pageTurn?.before, totalCost, maximumCost, maxLyricLayers))
              return { ends, pages: Infinity, verticalCost: Infinity }
          } catch { signal?.throwIfAborted() }
        }
        // Sparse long plans benefit from suspended full-model bounds. Dense
        // verses use the lighter subset above; their full-model proofs would
        // duplicate attachment work. Bypassing a proof never omits candidates.
        if (!singlePage && ceiling !== undefined && lines.length >= 8 && !projected.hasBass && !denseAttachments) {
          try {
            // Tier-specific ceilings can be stricter than the width's
            // all-tier bound. Try cached semantic envelopes before drawing.
            const coarseSources = [staffHeaderBlock(header), ...lines.map((line, i) => () =>
              i + 1 === lines.length || members[ends[i]!]?.section ? coarseBlock(line) : boundAt(ends[i - 1] ?? 0, ends[i]!))]
            const floor = scoreCorePageLowerBound(coarseSources, {
              pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
              pageCeiling: ceiling, immutableBlocks: true, directional: true,
            })
            if (floor > ceiling) return { ends, pages: Infinity, verticalCost: Infinity }
            if (!scorePageFloorCanWin(floor, ceiling, horizontal.totalCost, maximumCost))
              return { ends, pages: Infinity, verticalCost: Infinity }
            let start = 0
            const lowerBlocks = [staffHeaderBlock(header), ...ends.map((end, index) => {
              const first = start; start = end
              return () => {
                const system = rowCache.get(rowKey(first, end, lines[index]!.target))
                return system ? staffRowBlock(system, index, minimumGap) : prepareRow(first, end, lines[index]!).lowerBound
              }
            })]
            if (ceiling === 2 && floor === 2 && !scoreTwoPageTurnCanWin(lowerBlocks, {
              pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
              immutableBlocks: true, directional: true,
            }, ends.length, i => members[ends[i - 1] ?? 0]!.pageTurn?.before, totalCost, maximumCost, maxLyricLayers))
              return { ends, pages: Infinity, verticalCost: Infinity }
            if (!scoreCorePagePlanCanWin(lowerBlocks, {
              // The staged subset omits fixed ornaments present in the
              // semantic proof. Enforce both without mixing their x domains.
              additionalBounds: coarseSources,
              pageHeight: height, margin: scoreLayoutConfig.staff.pageInset, gap: minimumGap, vertical, headerGap,
              immutableBlocks: true, directional: true, minimumPages: floor, maximumPages: ceiling, musicRows: lines.length,
              horizontalCost: horizontal.totalCost, maximumCost, maxLyricLayers,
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
          return () => {
            const block = staffRowBlock(rowFor(first, end, lines[index]!), index, minimumGap)
            if (planningPaged) positionedProof.resolve(ends, index, block)
            return block
          }
        })]
        try {
          const result = paginateStaffBlocks(blocks, height, minimumGap, planningPaged, vertical?.maximum ?? minimumGap, headerGap, vertical, ceiling, maximumCost - totalCost)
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
      if (!Number.isFinite(plan.pages) && (singlePage || bounded || Number.isFinite(bestPageCount))) return undefined
      bestPageCount = Math.min(bestPageCount, plan.pages)
      const lines = preparedLines
      let rowStart = 0
      const finalSystems = lines.map((line, index) => {
        const end = plan.ends[index]!, system = rowFor(rowStart, end, line)
        rowStart = end; return system
      })
      const result = { lines, proxies: finalSystems, quality: staffQuality(availableAt, candidateWidth, lines, plan.verticalCost, plan.placement?.bottomWhitespaceCost ?? 0, plan.placement?.pageTurnCost ?? 0), pages: plan.pages, placement: 'placement' in plan ? plan.placement : undefined }
      partitions.set(partition, result)
      return { ...result, spacing, lyricGap }
        },
      }
      }
      const seeds = proposals.map(ends => propose(ends))
      seeds[seeds.length - 1]!.expand = expand
      return seeds
    })
    if (deferred) horizontalLowerBound = fontSizeCost
    return { get lowerBound() { return lowerBound ??= minimumScoreTrialBound(completions,
      minimumScorePlanBound(pageFloors, (_, i) => completions[i]!.totalCost, floor => floor()),
      (plan, maximum, offer) => plan.expand?.(maximum, offer)) }, horizontalLowerBound, rowCount, pilotOccupancy,
      complete: (): Layout => {
    const trial = solveScoreTrials(completions, candidateWidth, planningPaged, plan => plan.totalCost,
      (plan, _, ceiling, maximumCost, bounded) => plan.complete(ceiling, maximumCost, bounded), undefined,
      deferred ? (index, maximum, offer) => completions[index]!.expand?.(maximum, offer) : undefined)?.trial
    if (!trial) throw new Error('五线谱间距候选为空。')
    const systems = trial.proxies
    let pages: StaffPage[] = [], paginationError: Error | undefined
    try { pages = trial.placement ? staffPagesFromPlacement(systems, trial.placement)
      : paginateStaff(systems, height, header, minimumGap, planningPaged, vertical?.maximum ?? minimumGap, headerGap, vertical) }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('单个谱行')) throw error
      paginationError = new Error('单个五线谱谱行无法放入A4页面。')
    }
    const selected: Layout = { systems, pages, paginationError, furniture: [], header: pageHeader, lines: trial.lines, spacing: trial.spacing, spacingTier: { noteGap: trial.spacing, lyricGap: trial.lyricGap }, quality: trial.quality, engraved: true }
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
    publishGutter(result)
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
  const render = (paged: boolean, coreGap = settings.coreGap): string[] => {
    engrave(paged, coreGap)
    return [...cache.get(paged)!.markup]
  }
  return Object.assign(render, {
    /** Continuous geometry without generating or mounting an SVG candidate. */
    continuousHeight(coreGap = settings.coreGap) {
      return outputPages(layout(width), false, width, coreGap)[0]!.height + 2 * margin
    },
    prepareMeasurement(candidateWidth = width) {
      const prepared = prepareLayout(candidateWidth, true)
      pendingLayouts.set(candidateWidth, prepared)
      return { get lowerBound() { return prepared.lowerBound }, horizontalLowerBound: prepared.horizontalLowerBound, rowCount: prepared.rowCount, pilotOccupancy: prepared.pilotOccupancy }
    },
    /** Search only needs scalar ranking metadata, without walking SVG trees. */
    measurementInfo(candidateWidth = width) {
      const result = layout(candidateWidth)
      return {
        quality: { ...result.quality },
        spacingTier: { ...result.spacingTier },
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
        spacing: result.spacing, spacingTier: { ...result.spacingTier },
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
          comfortWidth: line.comfortWidth === undefined ? undefined : line.comfortWidth * STAFF_SCALE,
          availableWidth: line.availableWidth === undefined ? undefined : line.availableWidth * STAFF_SCALE,
          unitRhythmicGap: line.unitRhythmicGap,
          visualDensityCost: line.visualDensityCost,
          fullWidthVisualDensityCost: line.fullWidthVisualDensityCost,
          fullWidthRhythmicGap: line.fullWidthRhythmicGap ?? line.unitRhythmicGap,
          fullWidthRhythmicGaps: [...(line.fullWidthRhythmicGaps ?? line.rhythmicGaps ?? [])],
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
