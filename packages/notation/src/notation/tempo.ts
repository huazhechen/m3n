/** Use conventional beat units for engraving; playback tempo remains quarter-based. */
export function displayedTempo(qpm: number, count: number, unit: number) {
  if (count >= 6 && count % 3 === 0 && unit >= 8) {
    const dottedUnit = unit / 2
    const bpm = Math.round(qpm * unit / 12 * 100) / 100
    return { unit: dottedUnit, dots: 1, bpm }
  }
  const bpm = Math.round(qpm * unit / 4 * 100) / 100
  return { unit, dots: 0, bpm }
}


/** Approximate playback tempos for common Italian expression markings. */
export function tempoForExpression(expression: string): number | undefined {
  const text = expression.toLocaleLowerCase().replaceAll('–', '-').replaceAll('—', '-')
  const has = (pattern: RegExp) => pattern.test(text)
  if (has(/\bprestissimo\b/)) return 200
  if (has(/\bpresto\b/)) return 176
  if (has(/\bvivacissimo\b|\bmolto vivace\b|\bvivace assai\b/)) return 160
  if (has(/\bvivace\b|\bvivo\b/)) return 144
  if (has(/\ballegro vivace\b|\ballegro assai\b/)) return 144
  if (has(/\ballegro moderato\b|\ballegro ma non troppo\b/)) return 116
  if (has(/\bmolto allegro\b/)) return 138
  if (has(/\ballegro\b/)) return 126
  if (has(/\ballegretto\b/)) return 112
  if (has(/\bmoderato\b/)) return 100
  if (has(/\bandantino\b/)) return 84
  if (has(/\bandante\b/)) return 76
  if (has(/\badagietto\b/)) return 72
  if (has(/\badagio\b/)) return 66
  if (has(/\blarghetto\b/)) return 60
  if (has(/\blargo\b|\blento\b/)) return 50
  if (has(/\bgrave\b|\blarghissimo\b/)) return 40
  return undefined
}
