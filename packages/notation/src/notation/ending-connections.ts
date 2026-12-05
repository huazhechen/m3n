import type { ScoreDocument, ScoreEvent, ScoreInterval, ScoreMeasure } from './score-document.js'
import type { M3NDocumentStructure } from './m3n-document.js'

export type EndingPhrase = { start: number; passes: string }
export function endingPhrases(structure: M3NDocumentStructure, staff: 'melody' | 'bass'): EndingPhrase[] {
  return structure.sections.flatMap(section => section.phrases.flatMap(phrase => {
    const row = phrase[staff]
    return row ? [{ start: row.start, passes: phrase.passes }] : []
  }))
}

/** Fork only open slurs at sibling houses. Each branch must close its own copy. */
export function endingSlurBranches<T extends { name: string }>(phrases: readonly EndingPhrase[],
  copy: (item: T) => T, enter: (item: T, phrase: EndingPhrase) => void,
  unclosed: (item: T) => void = () => {}) {
  let index = 0, passes = ''
  let shared: T[] = []
  return (position: number, stack: T[]) => {
    while (index < phrases.length && phrases[index]!.start <= position) {
      const phrase = phrases[index++]!
      if (phrase.passes === passes) continue
      if (passes) {
        for (const item of stack.filter(item => item.name === 'lg')) unclosed(item)
        const others = stack.filter(item => item.name !== 'lg')
        // Keep nesting order relative to still-open non-slur intervals.
        stack.splice(0, stack.length, ...shared.flatMap(item => item.name === 'lg'
          ? phrase.passes ? [copy(item)] : [] : others.includes(item) ? [item] : []),
        ...others.filter(item => !shared.includes(item)))
      } else if (phrase.passes) {
        shared = stack.map(item => item.name === 'lg' ? copy(item) : item)
      }
      if (phrase.passes) {
        for (const item of stack) if (item.name === 'lg') enter(item, phrase)
      } else shared = []
      passes = phrase.passes
    }
  }
}

/** Written successors, with every house entered from the same common tail. */
export function scoreEventSuccessors(measures: readonly ScoreMeasure[]): Map<ScoreEvent, ScoreEvent[]> {
  const next = new Map<ScoreEvent, ScoreEvent[]>()
  let previous: ScoreEvent | undefined, common: ScoreEvent | undefined, ending: string | undefined
  for (const measure of measures) {
    if (measure.ending && measure.ending !== ending) {
      if (!ending) common = previous
      previous = common
    }
    if (measure.interlude || measure.multiRest) previous = undefined
    for (const event of measure.events) {
      if (previous) {
        const targets = next.get(previous) ?? []
        if (!targets.includes(event)) targets.push(event)
        next.set(previous, targets)
      }
      previous = event
    }
    ending = measure.ending
    if (!ending) common = undefined
  }
  return next
}

export type EngravedInterval = ScoreInterval & { openStart?: boolean; openEnd?: boolean }
export type EngravedTie = { start: ScoreEvent; end: ScoreEvent; openStart?: boolean; openEnd?: boolean }
export function engravedScoreTies(measures: readonly ScoreMeasure[]): EngravedTie[] {
  return [...scoreEventSuccessors(measures)].flatMap(([start, targets]) => {
    if (!start.tie) return []
    if (targets.length < 2) return targets.map(end => ({ start, end }))
    return [{ start, end: targets[0]! }, ...targets.slice(1).map(end => ({ start: end, end, openStart: true }))]
  })
}
/** Keep the first house connected; later houses carry only their incoming tail. */
export function engravedScoreIntervals(document: ScoreDocument): EngravedInterval[] {
  const result: EngravedInterval[] = [], shared = new Set<string>()
  for (const interval of document.intervals) {
    if (!interval.branch) { result.push(interval); continue }
    const events = [...document.parts.values()].flatMap(part => part[interval.staff].flatMap(measure => measure.events))
    const head = events.find(event => event.sourceStart >= interval.branch!.start && event.sourceStart <= (interval.endStart ?? -1))
    if (!head) continue
    const key = `${interval.staff}:${interval.branch.origin}`
    if (!shared.has(key)) {
      shared.add(key)
      result.push(interval)
    } else result.push({ ...interval, start: head.sourceStart, openStart: true })
  }
  return result
}
