import type { ScoreMeasure } from '@m3n/notation'
import { formatM3N, normalizeSectionBarlines, parseM3NDocument, resolveScorePitches, validateM3NDiagnostics } from '@m3n/notation'
import { describe, expect, it } from 'vitest'

// Keep integration checks independent of the editable song library.
const cases = [
  { feature: 'explicit breaks', source: '{4/4}\nN: 1 2 3 4 | {br}5 6 7 1e |||' },
  { feature: 'tuplet expressions', source: '{4/4}\nN: {mf}[123:2] 4 5 |||' },
  { feature: 'navigation', source: '{2/4}\nN: {segno}1 2 | 3 4{tocoda} |\n---\nN: 5 6{ds} ||\n---\nN: {coda}7 1e |||' },
  { feature: 'repeated verses and endings', source: '{2/4}\nN: ||: 1 2 |\nL1: 春天\nL2: 秋天\n---V1\nN: 3 4 :||\n---V2\nN: 5 6 |||' },
  { feature: 'ties and lyrics', source: '{2/4}\nN: 1~ 1 | 2 3 |||\nL: 春天好' },
  { feature: 'transposed visits', source: '{key=C}{2/4}{order=A,A@Db5}\n===A\nN: 1 2 |||\nL1: One two\nL2: Three four' },
]

/** Preserve every engraved event, including separate tied notes and rests. */
function musicalMeaning(source: string) {
  const score = parseM3NDocument(source)
  const times = new Map<number, { start: number; end: number }>()
  const staffMeaning = (measures: ScoreMeasure[]) => {
    const pitches = resolveScorePitches(measures)
    let elapsed = 0
    return measures.map((measure) => {
      const spans = []
      for (const event of measure.events) {
        times.set(event.sourceStart, { start: elapsed, end: elapsed + event.beats })
        elapsed += event.beats
        const { sourceStart: _start, sourceEnd: _end, ...engraved } = event
        spans.push({ ...engraved, resolvedPitches: pitches.get(event) ?? [] })
      }
      return { spans, left: measure.left, right: measure.right, ending: measure.ending, repeatCount: measure.repeatCount, breakBefore: measure.breakBefore, breakAfter: measure.breakAfter }
    })
  }
  return {
    title: score.title, key: score.key, meter: [score.meterCount, score.meterUnit], tempo: score.tempo, order: score.order, orderKeys: score.orderKeys, orderKeyOctaves: score.orderKeyOctaves,
    parts: [...score.parts].map(([name, part]) => [name, staffMeaning(part.melody), staffMeaning(part.bass)]),
    intervals: score.intervals.map(({ kind, staff, start, endStart, tempoTarget, display }) =>
      ({ kind, staff, start: times.get(start!)?.start, end: times.get(endStart!)?.end, tempoTarget, display })),
    lyrics: score.lyrics.map((block) => block.syllables.map(({ text, kind, underlined, forceTiedTarget, wordpos }) =>
      ({ text, kind, underlined, forceTiedTarget, wordpos }))),
  }
}

describe('representative score formatting integration', () => {
  it('retains a repeat after preceding music', () => {
    const source = '{2/4}\nN: 1 2 | ||: 3 4 :|||'
    const repeatStarts = (text: string) => [...parseM3NDocument(text).parts.values()]
      .flatMap(part => part.melody).flatMap((bar, index) => bar.left === 'rptstart' ? [index] : [])
    const before = repeatStarts(source)
    expect(before.length).toBeGreaterThan(0)
    expect(repeatStarts(formatM3N(source))).toEqual(before)
  })
  it.each(cases)('preserves music, lyrics, validity and stability: $feature', ({ source }) => {
    const formatted = formatM3N(source)
    expect(validateM3NDiagnostics(formatted).map(({ code, message }) => ({ code, message })))
      .toEqual(validateM3NDiagnostics(source).map(({ code, message }) => ({ code, message })))
    const canonical = normalizeSectionBarlines(source)
    expect(musicalMeaning(formatted)).toEqual(musicalMeaning(canonical))
    expect(formatM3N(formatted)).toBe(formatted)
  })
})
