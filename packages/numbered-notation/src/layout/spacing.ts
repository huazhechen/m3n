import { prepareScoreStretch, scoreStretchForce, type ScoreStretch } from './stretch-spacing.js'
import { solveElasticSprings } from './elastic-spacing.js'

/** Geometry consumed by the project-owned horizontal solver. All units are px. */
export type SpacingCell = {
  balanceAdvance?: boolean
  lane: string
  /** Sparse ink lanes constrain only columns that actually carry ink. */
  sparse?: boolean
  left: number
  right: number
  before: number
  after: number
  /** Flexibility and natural extra clearance beyond hard ink reservations. */
  beforeNatural?: number
  afterNatural?: number
  /** Relative share of stretch force; defaults to 1. */
  beforeStretch?: number
  afterStretch?: number
  /** Soft extra clearance beyond this lane's hard ink reservation. */
  preferredAfter?: number
  /** Soft centre-to-centre reading advance, in this notation's own scale. */
  preferredAdvance?: number
  /** Reference music geometry including the selected rhythmic minimum.
   * Any hard reservation beyond this reference earns stretch credit. */
  stretchLeft?: number
  stretchRight?: number
  /** Music reservation before voice-local lyrics and parentheses are added. */
  placeholderLeft?: number
  placeholderRight?: number
}
export type SpacingColumn = { cells: SpacingCell[]; fixedAfter?: number
  /** Consecutive equal durations may share surplus locally around projecting ink. */
  duration?: number; projectingInk?: boolean
  /** Certified local advance when the adapter can shorten facing ink.
   * Only applies inside a fixed-span run, never to row or measure sizing. */
  runMinimumBefore?: number
}
/** One hard clearance between successive visible cells in a sparse lane.
 * Whole-row chains stay flush. Independently composed measure chains may
 * reserve half their lyric floor at each edge to preserve it across joins. */
export function applyScorePairGap(columns: readonly SpacingColumn[], gap: number, accepts: (lane: string) => boolean, boundaryGap = 0) {
  const seen = new Set<string>()
  const last = boundaryGap > 0 ? new Map<string, SpacingCell>() : undefined
  for (const column of columns) for (const cell of column.cells) {
    if (!accepts(cell.lane)) continue
    const first = !seen.has(cell.lane)
    cell.before = first ? 0 : gap
    cell.after = 0
    if (last) {
      if (first) cell.left += boundaryGap
      last.set(cell.lane, cell)
    }
    seen.add(cell.lane)
  }
  if (last) for (const cell of last.values()) cell.right += boundaryGap
}

export type SpacingSolution = { positions: number[]; pressurePositions?: number[]; minimumWidth: number; stretchWeight: number; naturalWidth?: number; compressionPenalty?: number; stretch?: ScoreStretch }
type MinimumPlan={runs: RhythmRun[];positions:number[];minimumWidth:number;stretchWeight:number;occupied:number;shift:number;stretch:ScoreStretch}
  | {groups:SpacingColumn[];members:{group:number;offset:number}[]}
const minimumPlans=new WeakMap<readonly SpacingColumn[],Map<string,MinimumPlan>>()
/** Explicitly opt an immutable task-owned constraint chain into reuse. */
export function cacheScoreMinimumSpacing(columns:readonly SpacingColumn[]){if(!minimumPlans.has(columns))minimumPlans.set(columns,new Map())}

/** Fit a chain around its natural spacing. Hard-solution distances are
 * conservative collision limits, including sparse voices and lyric spans.
 * Both compression and stretch use one force; rigid edges have zero flexibility.
 */
export function fitSpacingSprings(columns: readonly SpacingColumn[], positions: readonly number[], weights: readonly number[], free: number) {
  const natural = weights.map(() => 0)
  // Natural clearances are notation-owned. Shared voices take the strongest
  // requirement, never the sum of simultaneous reservations.
  for (let edge = 0; edge < natural.length; edge++) {
    const left = columns[edge - 1]?.cells ?? [], right = columns[edge]?.cells ?? []
    const lanes = new Set([...left, ...right].map(cell => cell.lane))
    for (const lane of lanes) {
      const a = left.find(cell => cell.lane === lane), b = right.find(cell => cell.lane === lane)
      const clearance = ((a?.afterNatural ?? 0) + (b?.beforeNatural ?? 0)) / 2
      // Lyrics or another voice may already open this interval beyond the
      // music's own natural target. Reuse that space instead of adding the
      // musical allowance on top of the strongest hard constraint.
      const desired = a && b && edge < positions.length
        ? Math.max(0, a.right + a.after + b.left + b.before + clearance - (positions[edge]! - positions[edge - 1]!))
        : clearance
      natural[edge] = Math.max(natural[edge]!, weights[edge]! > 0 ? desired : 0)
    }
  }
  const cumulative = (values: readonly number[]) => {
    let sum = 0
    return values.map(value => sum += value)
  }
  // Sparse lyrics may span several time columns. Distribute their natural
  // demand over that span rather than inventing a hard collision reservation.
  const increments = cumulative(natural)
  const previous = new Map<string, { index: number; cell: SpacingCell }>()
  const demands = weights.map(() => 0)
  columns.forEach((column, index) => column.cells.forEach(cell => {
    const prior = previous.get(cell.lane)
    if (prior) {
      const advance = positions[index]! - positions[prior.index]! + increments[index]! - increments[prior.index]!
      const wanted = Math.max(prior.cell.right + prior.cell.after + cell.left + cell.before + (prior.cell.preferredAfter ?? 0), prior.cell.preferredAdvance ?? 0)
      const deficit = Math.max(0, wanted - advance)
      const span = weights.slice(prior.index + 1, index + 1).reduce((sum, weight) => sum + weight, 0)
      if (span > 0) for (let edge = prior.index + 1; edge <= index; edge++)
        demands[edge] = Math.max(demands[edge]!, deficit * weights[edge]! / span)
    }
    previous.set(cell.lane, { index, cell })
  }))
  const springs = natural.map((value, index) => {
    const minimum = index > 0 && index < positions.length ? positions[index]! - positions[index - 1]! : 0
    return { minimum, natural: minimum + value + demands[index]!, stretch: weights[index]! }
  })
  const minimum = springs.reduce((sum, spring) => sum + spring.minimum, 0)
  const solved = solveElasticSprings(springs, minimum + Math.max(0, free))
  const additions = cumulative(solved.lengths.map((length, index) => length - springs[index]!.minimum))
  return { positions: positions.map((position, index) => position + additions[index]!),
    naturalExtra: solved.natural - minimum, force: solved.force, badness: solved.badness }
}

/**
 * Measure hard collision limits, then fit natural springs to the requested width.
 * Each voice contributes constraints to the same time-column coordinates.
 * This is deliberately independent of source syntax, SVG and music objects.
 * fillEdges gives free bar-adjacent boundaries weight 1 in positive justification.
 */
export function solveScoreSpacing(columns: readonly SpacingColumn[], width = Infinity, justify = false, fillEdges: { left?: boolean; right?: boolean; natural?: boolean; minimumOnly?: boolean } = {}): SpacingSolution {
  if (!columns.length) return { positions: [], minimumWidth: 0, stretchWeight: 0 }
  if (width !== Infinity && (!Number.isFinite(width) || width <= 0)) throw new Error('音符排版宽度必须为正数。')
  const plans=fillEdges.minimumOnly && !fillEdges.natural && justify && width!==Infinity ? minimumPlans.get(columns) : undefined
  const planKey=`${fillEdges.left ?? false}:${fillEdges.right ?? false}`
  const prepared=plans?.get(planKey)
  if(prepared) {
    if('groups' in prepared) {
      const solved=solveScoreSpacing(prepared.groups,width,justify,fillEdges)
      return expandGroups(solved, prepared.members)
    }
    return fillMinimumPlan(prepared, width)
  }
  const laneSet = new Set<string>(), sparse = new Set<string>()
  for (const column of columns) for (const cell of column.cells) {
    laneSet.add(cell.lane)
    if (cell.sparse) sparse.add(cell.lane)
  }
  const lanes = [...laneSet]
  if (!fillEdges.natural && (!justify || width === Infinity) && !columns.some(column => column.fixedAfter !== undefined)) {
    // Minimum-width probes need only the running voice ends and the preceding
    // spring weights. Avoid materializing a column × voice matrix for every
    // overlapping line candidate; retain the same lane and arithmetic order.
    // One present voice needs no placeholder geometry or per-lane workspace.
    // Keep the general path's addition and maximum operations in the same order.
    if (lanes.length === 1 && !sparse.size && columns.every(column => column.cells.length === 1)) {
      const positions: number[] = []
      let end = 0, after = 0, cumulative = fillEdges.left ? 1 : 0
      for (let index = 0; index < columns.length; index++) {
        const cell = columns[index]!.cells[0]!
        const position = Math.max(-Infinity, end + cell.left + cell.before)
        positions.push(position)
        end = position + cell.right + cell.after
        if (index) cumulative += Math.max(-Infinity, (after + (cell.beforeStretch ?? 1)) / 2)
        after = cell.afterStretch ?? 1
      }
      return { positions, minimumWidth: Math.max(end), stretchWeight: cumulative + (fillEdges.right ? 1 : 0) }
    }
    const ends = lanes.map(() => 0), after = lanes.map(() => 0), positions: number[] = []
    const cells: Array<SpacingCell | undefined> = []
    let cumulative = fillEdges.left ? 1 : 0
    for (let index = 0; index < columns.length; index++) {
      const column = columns[index]!
      let maxLeft = 0, maxRight = 0
      for (const cell of column.cells) if (!cell.sparse) {
        maxLeft = Math.max(maxLeft, cell.placeholderLeft ?? cell.left)
        maxRight = Math.max(maxRight, cell.placeholderRight ?? cell.right)
      }
      let position = -Infinity, weight = -Infinity
      for (let lane = 0; lane < lanes.length; lane++) {
        const cell = cells[lane] = column.cells.find(cell => cell.lane === lanes[lane])
        position = Math.max(position, cell ? ends[lane]! + cell.left + cell.before
          : sparse.has(lanes[lane]!) ? 0 : ends[lane]! + 0 + maxLeft)
        if (index) weight = Math.max(weight, (after[lane]! + (cell ? cell.beforeStretch ?? 1 : 0)) / 2)
        after[lane] = cell ? cell.afterStretch ?? 1 : 0
      }
      positions.push(position)
      for (let lane = 0; lane < lanes.length; lane++) {
        const cell = cells[lane]
        if (cell) ends[lane] = position + cell.right + cell.after
        else if (!sparse.has(lanes[lane]!)) ends[lane] = position + 0 + maxRight
      }
      if (index) cumulative += weight
    }
    return { positions, minimumWidth: Math.max(...ends), stretchWeight: cumulative + (fillEdges.right ? 1 : 0) }
  }
  const rows = columns.map(column => {
    let maxLeft = 0, maxRight = 0
    for (const cell of column.cells) if (!cell.sparse) {
      maxLeft = Math.max(maxLeft, cell.placeholderLeft ?? cell.left)
      maxRight = Math.max(maxRight, cell.placeholderRight ?? cell.right)
    }
    return lanes.map<SpacingCell & { active?: boolean }>(lane => {
      const found = column.cells.find(cell => cell.lane === lane)
      // Solver inputs are read-only. Reuse real cells rather than copying
      // every music and lyric cell for every overlapping line candidate.
      if (found) return found
      if (sparse.has(lane)) return { lane, sparse: true, active: false, left: 0, right: 0, before: 0, after: 0, beforeStretch: 0, afterStretch: 0 }
      return {
        lane, active: true, left: 0, right: 0, before: maxLeft, after: maxRight,
        beforeStretch: 0, afterStretch: 0,
      }
    })
  })
  if (columns.some(column => column.fixedAfter !== undefined)) {
    const groups: SpacingColumn[] = [], members: { group: number; offset: number }[] = []
    for (let start = 0; start < columns.length;) {
      let end = start, offset = 0
      members[start] = { group: groups.length, offset }
      while (end + 1 < columns.length && columns[end]!.fixedAfter !== undefined) {
        offset += columns[end]!.fixedAfter!
        members[++end] = { group: groups.length, offset }
      }
      groups.push({ duration: start === end ? columns[start]!.duration : undefined, projectingInk: columns[start]!.projectingInk, cells: lanes.flatMap((lane, row) => {
        const occupied = rows.slice(start, end + 1).flatMap((cells, i) => cells[row]!.active !== false ? [{ cell: cells[row]!, offset: members[start + i]!.offset }] : [])
        if (!occupied.length) return []
        return [{
          ...occupied[0]!.cell, lane,
          left: Math.max(...occupied.map(({ cell, offset }) => cell.left - offset)),
          right: Math.max(...occupied.map(({ cell, offset }) => offset + cell.right)),
          stretchLeft: Math.max(...occupied.map(({ cell, offset }) => (cell.stretchLeft ?? cell.left) - offset)),
          stretchRight: Math.max(...occupied.map(({ cell, offset }) => offset + (cell.stretchRight ?? cell.right))),
          afterStretch: occupied.at(-1)!.cell.afterStretch,
          afterNatural: occupied.at(-1)!.cell.afterNatural,
          after: occupied.at(-1)!.cell.after,
          preferredAfter: occupied.at(-1)!.cell.preferredAfter,
          preferredAdvance: occupied.at(-1)!.cell.preferredAdvance === undefined ? undefined
            : occupied.at(-1)!.offset + occupied.at(-1)!.cell.preferredAdvance!,
        }]
      }) })
      start = end + 1
    }
    if(plans){cacheScoreMinimumSpacing(groups);plans.set(planKey,{groups,members})}
    const solved = solveScoreSpacing(groups, width, justify, fillEdges)
    return expandGroups(solved, members)
  }
  const positions: number[] = [], ends = lanes.map(() => 0)
  rows.forEach(row => {
    let position = -Infinity
    for (let lane = 0; lane < row.length; lane++) {
      const cell = row[lane]!
      position = Math.max(position, cell.active !== false ? ends[lane]! + cell.left + cell.before : 0)
    }
    positions.push(position)
    row.forEach((cell, lane) => { if (cell.active !== false) ends[lane] = position + cell.right + cell.after })
  })
  const minimumWidth = Math.max(...ends)
  const cumulative = [fillEdges.left ? 1 : 0]
  for (let index = 1; index < positions.length; index++) {
    let weight = -Infinity
    for (let lane = 0; lane < lanes.length; lane++) weight = Math.max(weight,
      ((rows[index - 1]![lane]!.afterStretch ?? 1) + (rows[index]![lane]!.beforeStretch ?? 1)) / 2)
    cumulative.push(cumulative[index - 1]! + weight)
  }
  const stretchWeight = cumulative.at(-1)! + (fillEdges.right ? 1 : 0)
  let naturalWidth: number | undefined, compressionPenalty: number | undefined
  if (fillEdges.natural || justify && width !== Infinity) {
    const left = Math.min(...rows.flatMap((row, i) => row.filter(cell => cell.active !== false).map(cell => positions[i]! - cell.left)))
    const right = Math.max(...rows.flatMap((row, i) => row.filter(cell => cell.active !== false).map(cell => positions[i]! + cell.right)))
    const occupied = right - left
    const shift = -left, free = fillEdges.natural ? 0 : Math.max(0, width - occupied)
    const weights = cumulative.map((value, index) => value - (cumulative[index - 1] ?? 0))
    weights.push(fillEdges.right ? 1 : 0)
    if (fillEdges.minimumOnly) {
      // Credit every source of extra space beyond the reference music minimum.
      // The allocation never classifies the constraint that opened an interval.
      const credits = weights.map(() => 0)
      for (let edge = 1; edge < positions.length; edge++) {
        let music = 0
        for (let lane = 0; lane < lanes.length; lane++) {
          const a = rows[edge - 1]![lane]!, b = rows[edge]![lane]!
          if (!a.sparse && !b.sparse) music = Math.max(music, (a.stretchRight ?? a.right) + a.after + (b.stretchLeft ?? b.left) + b.before)
        }
        credits[edge] = Math.max(0, positions[edge]! - positions[edge - 1]! - music)
      }
      // Blend normalized rhythmic pressure with centre-to-centre advance.
      // Water filling still adds only surplus, with zero-weight edges rigid.
      if (columns.some(column => column.cells.some(cell => cell.balanceAdvance))) {
        for (let i = 1; i < positions.length; i++) if (weights[i]! > 0) {
          weights[i] = (weights[i]! + 1) / 2
          credits[i] = (credits[i]! + positions[i]! - positions[i - 1]!) / 2
        }
      }
      const stretch = prepareScoreStretch(weights, credits)
      const plan = { runs: rhythmRuns(columns, positions, weights), positions: [...positions], minimumWidth, stretchWeight, occupied, shift, stretch }
      plans?.set(planKey, plan)
      return fillMinimumPlan(plan, width)
    }
    const measured = fitSpacingSprings(columns, positions, weights, free)
    naturalWidth = occupied + measured.naturalExtra
    compressionPenalty = measured.force < 0 ? measured.badness : 0
    const filled = fillEdges.natural
      ? fitSpacingSprings(columns, positions, weights, measured.naturalExtra).positions : measured.positions
    positions.forEach((_, index) => { positions[index] = filled[index]! + shift })
  }
  return { positions, minimumWidth, stretchWeight, ...(naturalWidth === undefined ? {} : { naturalWidth, compressionPenalty }) }
}

/** Numbered notation deliberately bypasses natural/soft spring requirements. */
export function solveScoreMinimumSpacing(columns: readonly SpacingColumn[], width = Infinity, justify = false,
  fillEdges: { left?: boolean; right?: boolean } = {}): SpacingSolution {
  return solveScoreSpacing(columns, width, justify, { ...fillEdges, minimumOnly: true })
}

function expandGroups(solution: SpacingSolution, members: { group: number; offset: number }[]): SpacingSolution {
  const expand = (xs: number[]) => members.map(member => xs[member.group]! + member.offset)
  return { ...solution, positions: expand(solution.positions),
    pressurePositions: solution.pressurePositions && expand(solution.pressurePositions) }
}

type RhythmRun = { start: number; end: number; minimum: number; plan: ScoreStretch }

/** Fit only the interior of a same-duration run. Each hard advance is already
 * paid for. A larger one receives surplus only once its neighbours catch up. */
function rhythmRuns(columns: readonly SpacingColumn[], positions: number[], weights: number[]) {
  const runs: RhythmRun[] = []
  for (let start = 0; start < columns.length; start++) {
    const duration = columns[start]!.duration
    if (!duration) continue
    let end = start, ink = columns[start]!.projectingInk
    while (columns[end + 1]?.duration === duration && weights[end + 1]! > 0) {
      end++
      ink ||= columns[end]!.projectingInk
    }
    if (ink && end - start >= 2) {
      const hard = positions.slice(start + 1, end + 1).map((x, i) => {
        const edge = start + i + 1
        return columns[edge]!.runMinimumBefore ?? x - positions[edge - 1]!
      })
      runs.push({ start, end, minimum: hard.reduce((sum, gap) => sum + gap, 0), plan: prepareScoreStretch(hard.map(() => 1), hard) })
    }
    start = end
  }
  return runs
}

function fillMinimumPlan(plan: Exclude<MinimumPlan, { groups: SpacingColumn[] }>, width: number): SpacingSolution {
  const force = scoreStretchForce(plan.stretch, Math.max(0, width - plan.occupied))
  let addition = 0
  const positions = plan.positions.map((position, index) => {
    addition += Math.max(0, force * plan.stretch.weights[index]! - plan.stretch.credits[index]!)
    return position + addition + plan.shift
  })
  // Preserve pressure samples for the row cost. Visual density and engraving
  // consume the adjusted anchors. Endpoints and every bar stay fixed.
  let pressurePositions: number[] | undefined
  for (const run of plan.runs) {
    const { start, end } = run
    const extra = positions[end]! - positions[start]! - run.minimum
    if (extra <= 0) continue
    pressurePositions ??= positions.slice()
    const advance = scoreStretchForce(run.plan, extra)
    for (let i = start + 1; i < end; i++)
      positions[i] = positions[i - 1]! + Math.max(advance, run.plan.credits[i - start - 1]!)
  }
  return { positions, pressurePositions, minimumWidth: plan.minimumWidth, stretchWeight: plan.stretchWeight, stretch: plan.stretch }
}

/** Detached pressure curve, including exact rigid-group and sparse-lane geometry. */
export function scoreSpacingStretch(columns: readonly SpacingColumn[]): ScoreStretch {
  return solveScoreMinimumSpacing(columns, Number.EPSILON, true).stretch ?? prepareScoreStretch([])
}
