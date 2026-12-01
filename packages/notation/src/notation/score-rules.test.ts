import { describe, expect, it } from 'vitest' 
import { parseM3NDocument } from '../m3n-direct.js'
import { validateScoreDocument } from './score-rules.js'

describe('score document rules', () => {
  it('accepts adjacent incomplete fragments that form one logical measure', () => {
    const source = '{2/4}\nN: 1\n---\nN: 2 | 3 4 |||'
    expect(validateScoreDocument(parseM3NDocument(source), { source })).toEqual([])
  })

  it.each([' | ', ' |\n---\nN: '])('rejects adjacent short measures separated by a barline (%s)', boundary => {
    const source = `{4/4}\nN: 1 2 3 4 | 1 2${boundary}3 4 | 1 2 3 4 |||`
    const diagnostics = validateScoreDocument(parseM3NDocument(source), { source })
    expect(diagnostics.filter(diagnostic => diagnostic.code === 'M3N_METER_INCOMPLETE_MIDDLE')
      .map(diagnostic => diagnostic.messageArgs?.measure)).toEqual([2, 3])
  })

  it('does not let an unrelated navigation mark exempt adjacent short measures', () => {
    const source = '{4/4}\nN: {segno}1 2 3 4 | 1 2 | 3 4 | 1 2 3 4 {ds} |||'
    expect(validateScoreDocument(parseM3NDocument(source), { source })
      .filter(diagnostic => diagnostic.code === 'M3N_METER_INCOMPLETE_MIDDLE')
      .map(diagnostic => diagnostic.messageArgs?.measure)).toEqual([2, 3])
  })

  it.each(['', '||: '])('accepts partial houses that complement every repeat return and the final endpoint (start: %s)', start => {
    const source = [
      '{4/4}',
      `N: ${start}1 | 1 2 3 4 |`,
      '---V1',
      'N: 1 2 3 :||',
      '---V2,V3,V4',
      'N: 4 5 6 :||{x4} |||',
    ].join('\n')

    expect(validateScoreDocument(parseM3NDocument(source), { source })).toEqual([])
  })

  it('does not pair incomplete measures across alternate endings', () => {
    const source = '{4/4}\nN: ||: 1 2 3 4 |\n---V1\nN: 1 2 3 :||\n---V2\nN: 4 :|| |||'
    const diagnostics = validateScoreDocument(parseM3NDocument(source), { source })

    expect(diagnostics).toContainEqual(expect.objectContaining({
      code: 'M3N_METER_INCOMPLETE_MIDDLE',
      messageArgs: expect.objectContaining({ measure: 2, actual: 3 }),
    }))
  })
  it('rejects complementary partial bars at D.S. and house boundaries', () => {
    const source = '{4/4}\nN: ||: 1 2 | 1 2 3 | {segno}1 | 1 2 3 4 |\n---V1\nN: 1 2 :||\n---V2\nN: 1 2 3 {ds} ||\n---V3\nN: 1 2 3 |\n---\nN: 1 | 1 2 3 4 | 1 2 |||'
    expect(validateScoreDocument(parseM3NDocument(source), { source })).toContainEqual(expect.objectContaining({
      code: 'M3N_METER_INCOMPLETE_MIDDLE', messageArgs: expect.objectContaining({ measure: 3, actual: 1 }),
    }))
    const invalid = source.replace('1 2 3 {ds}', '1 2 {ds}')
    expect(validateScoreDocument(parseM3NDocument(invalid), { source: invalid }))
      .toContainEqual(expect.objectContaining({ code: 'M3N_METER_INCOMPLETE_MIDDLE' }))
  })


  it('accepts a repeat moved after its pickup with the next pickup inside the first house', () => {
    const source = '{4/4}\nN: 1 |\n---\nN: ||: 2 3 4 5 |\n---V1\nN: 6 7 1 1 :||\n---V2\nN: 6 7 1 |||'
    expect(validateScoreDocument(parseM3NDocument(source), { source })).toEqual([])
  })

  it.each([
    // Prelude into a pickup repeat, then a full-measure coda.
    '{4/4}\nN: 1 2 3 4 | 1 2 3 ||\n---\nN: ||: 4 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 | 1 2 3 4 |||',
    // A globally complementary pickup survives independently closed repeats.
    '{4/4}\nN: 1 | 1 2 3 4 | 1 2 3 ||\n---\nN: ||: 4 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 | 1 2 3 4 | 1 2 3 |||',
    // Different endings join the return pickup and the outgoing pickup.
    '{4/4}\nN: 1 2 3 4 | 1 2 3 ||\n---\nN: ||: 4 | 1 2 3 4 |\n---V1\nN: 1 2 3 :||\n---V2\nN: 1 2 3 :||\n---\nN: 4 | 1 2 3 4 |||',
    '{4/4}{order=A,A}\n===A\nN: 1 2 3 4 | 1 2 3 ||\n---\nN: ||: 4 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 | 1 2 3 4 |||',
    // Navigation sharing a repeat bar uses the same actual-visit check.
    '{4/4}\nN: 1 2 | 1 2 3 4 | 1 2 {fine} :||\n---\nN: ||: 3 4 | 1 2 3 4 | 1 2 {dc} :|||',
  ])('accepts complementary fragments on actual repeat entrances, returns and exits: %s', source => {
    expect(validateScoreDocument(parseM3NDocument(source), { source })).toEqual([])
  })

  it.each([
    // A valid return cannot excuse an incompatible exit.
    '{4/4}\nN: 1 2 3 4 | 1 2 3 ||\n---\nN: ||: 4 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 5 | 1 2 3 4 |||',
    // Equal total beat lengths do not excuse different time signatures.
    '{4/4}\nN: 1 2 3 4 | 1 2 3 ||\n---\nN: ||: {8/8}4 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 | 1 2 3 4 |||',
    // Two neighboring partials without a repeat boundary remain separate.
    '{4/4}\nN: ||: 1 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 | 1 2 3 | 4 | 1 2 3 4 |||',
    // A free-time interlude cannot be skipped when joining fragments.
    '{4/4}\nN: 1 2 3 4 | 1 2 3 | {interlude} |\n---\nN: ||: 4 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 | 1 2 3 4 |||',
    // Named section boundaries do not join even when the next section repeats.
    '{4/4}{order=A,B}\n===A\nN: 1 2 3 4 | 1 2 3 ||\n===B\nN: ||: 4 | 1 2 3 4 | 1 2 3 :||\n---\nN: 4 | 1 2 3 4 |||',
  ])('rejects unmatched visits, meter changes and unrelated boundaries: %s', source => {
    expect(validateScoreDocument(parseM3NDocument(source), { source }).some(d => d.code.startsWith('M3N_METER_'))).toBe(true)
  })

  it.each([
    '{4/4}\nN: 1 2 3 |\n---\nN: {segno}4 | 1 2 3 4 {ds} |||',
    '{4/4}\nN: 1 2 3 4 | {rest=2} | 1 2 | 1 2 3 4 |||',
    '{4/4}\nN: 1 2 3 4 | {interlude} | 1 2 | 1 2 3 4 |||',
  ])('does not suppress meter errors for navigation, multirests or free-time neighbors: %s', source => {
    expect(validateScoreDocument(parseM3NDocument(source), { source }).some(d => d.code.startsWith('M3N_METER_'))).toBe(true)
  })

  it.each([
    '{2/4}\nN: ||: 1 | 2 3 | 4 :||',
    '{2/4}{order=A,A}\n===A\nN: 1 | 2 3 | 4 |||',
  ])('accepts complementary endpoints of a self-contained repeat or named section: %s', source => {
    expect(validateScoreDocument(parseM3NDocument(source), { source })).toEqual([])
  })

  it.each([
    '{2/4}\nN: ||: (1) | 2 3 | 4 :||',
    '{2/4}\nN: 1 2 | ||: (3) | 4 5 | 6 :|| | 7 1e |||',
    '{2/4}{order=A,B}\n===A\nN: 1 | 2 3 ||\n===B\nN: 4 | 5 6 |||',
    '{2/4}{order=A}\n===A\nN: ||: 1 | 2 3 :|| | 4 |||',
    '{2/4}\nN: ||: 1 | (2) | (3) | 4 :||',
  ])('does not let structural pickup pairs hide mismatches or incomplete interior bars: %s', source => {
    expect(validateScoreDocument(parseM3NDocument(source), { source }).some(d => d.code.startsWith('M3N_METER_'))).toBe(true)
  })

  it('checks each of two independently repeated segments with different pickup lengths', () => {
    const source = '{4/4}\nN: 1 | 2 3 4 5 | 6 7 1 :||\n---\nN: ||: 2 3 | 4 5 6 7 | 1 2 :|||'
    expect(validateScoreDocument(parseM3NDocument(source), { source })).toEqual([])
  })

  it('accepts a complementary prelude followed by a separately complementary repeat', () => {
    const source = '{4/4}\nN: 1 | 2 3 4 5 | 6 7 1 ||\n---\nN: ||: 2 | 3 4 5 6 | 7 1 2 :||{x3} |||'
    expect(validateScoreDocument(parseM3NDocument(source), { source })).toEqual([])
  })

  it.each([
    '{4/4}\nN: 1 | 2 3 4 5 | 6 7 ||\n---\nN: ||: 2 | 3 4 5 6 | 7 1 2 :||{x3} |||',
    '{4/4}\nN: 1 | 2 3 | 6 7 1 ||\n---\nN: ||: 2 | 3 4 5 6 | 7 1 2 :||{x3} |||',
    '{4/4}\nN: 1 | 2 3 4 5 | 6 7 1 ||\n---\nN: ||: 2 | 3 4 5 6 | 7 1 :||{x3} |||',
  ])('still rejects incomplete prelude interiors or mismatched structural endpoints: %s', source => {
    expect(validateScoreDocument(parseM3NDocument(source), { source }).some(d => d.code.startsWith('M3N_METER_'))).toBe(true)
  })

  it('reports mismatched bass measure counts with a source range', () => {
    const source = '{2/4}\nN: 1 2 | 3 4 |||\nB: 1d 2d |||'
    expect(validateScoreDocument(parseM3NDocument(source))).toContainEqual(expect.objectContaining({
      code: 'M3N_BASS_MEASURE_COUNT',
      message: '双谱表小节数量不一致：正文 2 小节，低音 1 小节',
        range: { start: source.indexOf('1d'), end: source.indexOf('|||', source.indexOf('B:')) + 3 },
      messageArgs: { melodyMeasures: 2, bassMeasures: 1 },
    }))
  })

  it('reports the duration of the corresponding bass measure', () => {
    const source = '{2/4}\nN: 1 2 | 3 4 |||\nB: 1d | 3d 4d |||'
    expect(validateScoreDocument(parseM3NDocument(source))).toContainEqual(expect.objectContaining({
      code: 'M3N_BASS_DURATION_MISMATCH',
      message: '双谱表第 1 小节时值不一致：正文 2 拍，低音 1 拍',
    }))
  })

  it('validates ordinary measure durations', () => {
    const source = '{4/4}\n1 2 3 | 1 2 |||'
    expect(validateScoreDocument(parseM3NDocument(source))).toContainEqual(expect.objectContaining({
      code: 'M3N_METER_PICKUP_MISMATCH',
      messageArgs: { first: 3, last: 2, expected: 4 },
    }))
  })

  it('validates ordinary and tuplet tie targets by absolute pitch', () => {
    const ordinarySource = '{key=C} {2/4}\n1 1~ | 2 2 |||'
    const ordinary = validateScoreDocument(parseM3NDocument(ordinarySource), { source: ordinarySource })
    const tuplet = validateScoreDocument(parseM3NDocument('{key=C} {4/4}\n[123~:2] 4 0 |||'))
    expect(ordinary).toContainEqual(expect.objectContaining({
      code: 'M3N_TIE_TARGET_MISMATCH',
      message: '第 2 行，第 1 小节：延音目标的类型或绝对音高不匹配',
      messageArgs: { line: 2, measure: 1 },
    }))
    expect(tuplet.some((item) => item.code === 'M3N_TIE_TARGET_MISMATCH')).toBe(true)
  })

  it('allows an ordinary note to tie into the first tuplet child', () => {
    const source = '{key=C} {4/4}\n1~ ([123:2]) 4 0 |||'
    expect(validateScoreDocument(parseM3NDocument(source), { source }))
      .not.toContainEqual(expect.objectContaining({ code: 'M3N_TIE_TARGET_MISMATCH' }))
  })

  it('inherits an explicit accidental through the rest of its measure when validating ties', () => {
    const source = '{key=C} {1/4}\n(7b) (7~) | 7b |||'

    expect(validateScoreDocument(parseM3NDocument(source), { source }))
      .not.toContainEqual(expect.objectContaining({ code: 'M3N_TIE_TARGET_MISMATCH' }))
  })
})
