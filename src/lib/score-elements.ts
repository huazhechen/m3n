function selectRendition(grouped: Element[], rendition: number) {
  const hasPasses = grouped.some((element) => element.getAttribute('data-m3n-passes') !== null)
  if (hasPasses) {
    // Numbered notation marks every lyric with the playback passes its
    // measure participates in. Exact pass matches win; when no row belongs
    // to this pass, cycle the visible rows for
    // repeated occurrences such as `L3: {L1}`.
    const matching = grouped.filter((element) => {
      const passes = element.getAttribute('data-m3n-passes')
      if (passes === null) return true
      return passes.split('-').map(Number).filter(Number.isInteger).includes(rendition)
    })
    if (matching.some((element) => element.getAttribute('data-m3n-passes') !== null)) return matching
    const visibleRows = [...new Set(grouped
      .filter((element) => element.hasAttribute('data-m3n-rendition')
        && (element.textContent ?? '').replaceAll('\u200B', '').trim() !== '')
      .map((element) => Number(element.getAttribute('data-m3n-rendition')))
      .filter(Number.isInteger))]
      .sort((left, right) => left - right)
    if (visibleRows.length > 0) {
      const selected = visibleRows[(Math.max(1, rendition) - 1) % visibleRows.length]
      return grouped.filter((element) => {
        const passes = element.getAttribute('data-m3n-passes')
        if (passes === null) return true
        return Number(element.getAttribute('data-m3n-rendition')) === selected
      })
    }
  }
  const lyricRenditions = [...new Set(grouped
    .map((element) => Number(element.getAttribute('data-m3n-rendition')))
    .filter(Number.isInteger))]
    .sort((left, right) => left - right)
  if (lyricRenditions.length === 0) return grouped
  const hasExactLyricRendition = lyricRenditions.includes(rendition)
  return grouped.filter((element) => {
    const lyricRendition = element.getAttribute('data-m3n-rendition')
    // The `rendN` suffix identifies the playback occurrence, not an index into every
    // lyric row visible in the document. Match it directly whenever possible;
    // when a repeated occurrence has no dedicated row, keep its available
    // lyrics visible rather than silently dropping the highlight.
    return lyricRendition === null || !hasExactLyricRendition || Number(lyricRendition) === rendition
  })
}

/** Staff ties can wrap one printed note or chord in the source IDs of its
 * continuations. The innermost group of that same kind owns the attack. */
export function engravedOnset(event: Element) {
  const kind = event.matches('g.note') ? 'g.note' : event.matches('g.chord') ? 'g.chord' : undefined
  if (kind) {
    let child: Element | null
    while ((child = event.querySelector(`:scope > ${kind}`))) event = child
  }
  return event
}

export function engravedMeasureId(measure: Element) {
  return measure.getAttribute('data-m3n-measure-id') ?? measure.id.replace(/(?:-s\d+|-fragment-\d+)$/, '')
}

function buildScoreElementIndex(paper: HTMLElement) {
  const groups = new Map<string, Element[]>()
  const ids = new Map<string, Element>()
  const orders = new Map<number, Element[]>()
  const measures = new Map<Element, SVGGElement | null>()
  const measureFragments = new Map<string, SVGGElement[]>()
  const readingMeasures = new Map<string, SVGGElement>()
  const readingEvents = new Map<string, SVGGElement>()
  const readingSources = new Map<string, SVGGElement>()
  const append = <K,>(map: Map<K, Element[]>, key: K, element: Element) => {
    const group = map.get(key)
    if (group) group.push(element)
    else map.set(key, [element])
  }
  const first = (map: Map<string, SVGGElement>, key: string | undefined, element: SVGGElement) => {
    if (key !== undefined && !map.has(key)) map.set(key, element)
  }
  for (const element of paper.querySelectorAll<SVGGElement>('g.measure, [data-m3n-id], [id], [data-m3n-order-index], [data-reading-event], [data-reading-measure]')) {
    const id = element.getAttribute('data-m3n-id')
    const order = element.getAttribute('data-m3n-order-index')
    if (id !== null) append(groups, id, element)
    if (element.id && !ids.has(element.id)) ids.set(element.id, element)
    if (order !== null) append(orders, Number(order), element)
    if (id !== null || element.id || order !== null) measures.set(element, element.closest<SVGGElement>('g.measure'))
    if (element.matches('g.measure')) append(measureFragments, engravedMeasureId(element), element)
    first(readingMeasures, element.dataset.readingMeasure, element)
    first(readingEvents, element.dataset.readingEvent, element)
    first(readingSources, element.dataset.readingSource, element)
  }
  const selections = new Map<string, Element[]>()
  return {
    measureFragments,
    readingMeasures,
    readingEvents,
    readingSources,
    cursorElement: (id: string) => ids.get(id) ?? groups.get(id)?.[0],
    orders,
    measures,
    elements(xmlId: string, rendition: number, tupletSlot?: number) {
      const key = JSON.stringify([xmlId, rendition, tupletSlot])
      const cached = selections.get(key)
      if (cached) return cached
      const group = groups.get(xmlId) ?? []
      const matching = tupletSlot === undefined ? group
        : group.filter(element => element.getAttribute('data-m3n-tuplet-slot') === String(tupletSlot))
      const fallback = tupletSlot === undefined ? ids.get(xmlId) : undefined
      const selected = matching.length ? selectRendition(matching, rendition) : fallback ? [fallback] : []
      selections.set(key, selected)
      return selected
    },
  }
}


const mountedIndexes = new WeakMap<HTMLElement, {
  root: Element | null
  index: ReturnType<typeof buildScoreElementIndex>
}>()

export function scoreElementIndex(paper: HTMLElement) {
  const root = paper.firstElementChild
  const mounted = mountedIndexes.get(paper)
  if (mounted?.root === root) return mounted.index
  const index = buildScoreElementIndex(paper)
  mountedIndexes.set(paper, { root, index })
  return index
}

export function invalidateScoreElementIndex(paper: HTMLElement) {
  mountedIndexes.delete(paper)
}
