import { describe, expect, it } from 'vitest' 
import { buildPlaybackSequence, measurePlaybackPasses, parsePassRange, planPlayback, type PlaybackNode } from './repeats.js'

const nodes = (...items: Omit<PlaybackNode, 'id'>[]) => items.map((item, index) => ({ id: `n${index + 1}`, ...item }))

describe('repeat planning', () => {
  it('takes D.S. after the second visit to a shared first and second ending', () => {
    expect(buildPlaybackSequence(nodes(
      { kind: 'section' },
      { kind: 'section', repeatStart: true, navigation: ['segno'] },
      { kind: 'ending', n: '1,2', repeatCount: 2, navigation: ['ds'] },
      { kind: 'ending', n: '3' },
      { kind: 'section' },
    ))).toEqual(['n1', 'n2', 'n3', 'n2', 'n3', 'n2', 'n4', 'n5'])
  })

  it('continues into the ordinary tail after a D.S. return without a later house', () => {
    const plan = planPlayback(nodes(
      { kind: 'section', repeatStart: true, navigation: ['segno'] },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2', navigation: ['ds'] },
      { kind: 'section' },
      { kind: 'section' },
    ))
    expect(plan.sequence).toEqual(['n1', 'n2', 'n1', 'n3', 'n1', 'n4', 'n5'])
    expect(plan.passesByNode.get('n4')).toEqual(new Set([1]))
  })

  it('ignores revisited repeats after D.S. and resumes the independent tail repeat', () => {
    const plan = planPlayback(nodes(
      { kind: 'section' },
      { kind: 'section', navigation: ['segno'] },
      { kind: 'section', repeatCount: 2, navigation: ['ds'] },
      { kind: 'section', repeatStart: true },
      { kind: 'section', repeatCount: 2 },
    ))
    expect(plan.sequence).toEqual(['n1', 'n2', 'n3', 'n1', 'n2', 'n3', 'n2', 'n3', 'n4', 'n5', 'n4', 'n5'])
    expect(plan.passesByNode.get('n2')).toEqual(new Set([1, 2, 3]))
    expect(plan.passesByNode.get('n4')).toEqual(new Set([1, 2]))
  })

  it('stops a D.S. return at Fine before an ordinary tail', () => {
    expect(buildPlaybackSequence(nodes(
      { kind: 'section', repeatStart: true, navigation: ['segno'] },
      { kind: 'section', navigation: ['fine'] },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2', navigation: ['ds'] },
      { kind: 'section' },
    ))).toEqual(['n1', 'n2', 'n3', 'n1', 'n2', 'n4', 'n1', 'n2'])
  })

  it('stops at a completed Fine group with no house for the return pass', () => {
    expect(buildPlaybackSequence(nodes(
      { kind: 'section', repeatStart: true },
      { kind: 'ending', n: '1', repeatCount: 2, navigation: ['fine'] },
      { kind: 'ending', n: '2' },
      { kind: 'section', navigation: ['dc'] },
    ))).toEqual(['n1', 'n2', 'n1', 'n3', 'n4', 'n1'])
  })

  it('reports playback order and node passes from one plan', () => {
    const plan = planPlayback(nodes(
      { kind: 'section', repeatStart: true },
      { kind: 'section', repeatCount: 2 },
    ))
    expect(plan.sequence).toEqual(['n1', 'n2', 'n1', 'n2'])
    expect([...plan.passesByNode.get('n1') ?? []]).toEqual([1, 2])
  })

  it('plays the final return ending before the ordinary tail, and counts the tail once', () => {
    const measures = [
      { events: [], left: 'rptstart' },
      { events: [], navigation: ['segno' as const] },
      { events: [], ending: '1', right: 'rptend' },
      { events: [], ending: '2', navigation: ['ds' as const] },
      { events: [], ending: '3' },
      { events: [] },
    ]
    const sequence = buildPlaybackSequence(measures.map((measure, index) => ({
      id: String(index), kind: measure.ending ? 'ending' : 'section', n: measure.ending,
      repeatStart: measure.left === 'rptstart', repeatCount: measure.right === 'rptend' ? 2 : undefined,
      navigation: measure.navigation,
    })))
    expect(sequence).toEqual(['0', '1', '2', '0', '1', '3', '1', '4', '5'])
    const passes = measurePlaybackPasses(measures)
    expect(passes.get(measures[0]!)).toEqual(new Set([1, 2]))
    expect(passes.get(measures[1]!)).toEqual(new Set([1, 2, 3]))
    expect(passes.get(measures[5]!)).toEqual(new Set([1]))
  })

  it('parses individual and ranged playback passes', () => {
    expect(parsePassRange('1,3~5,7')).toEqual(new Set([1, 3, 4, 5, 7]))
  })

  it('advances local houses on an implicit return to the beginning', () => {
    expect(buildPlaybackSequence(nodes(
      { kind: 'section' },
      { kind: 'ending', n: '1' },
      { kind: 'ending', n: '2' },
      { kind: 'section' },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2' },
    ))).toEqual(['n1', 'n2', 'n4', 'n5', 'n1', 'n3', 'n4', 'n6'])
  })

  it('resets local houses within a completed earlier implicit repeat', () => {
    expect(buildPlaybackSequence(nodes(
      { kind: 'section' },
      { kind: 'ending', n: '1' },
      { kind: 'ending', n: '2' },
      { kind: 'section' },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2' },
      { kind: 'section' },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2' },
    ))).toEqual([
      'n1', 'n2', 'n4', 'n5', 'n1', 'n3', 'n4', 'n6', 'n7', 'n8',
      'n1', 'n2', 'n4', 'n5', 'n1', 'n3', 'n4', 'n6', 'n7', 'n9',
    ])
  })

  it('resets earlier ending groups after a later implicit repeat', () => {
    const sequence = buildPlaybackSequence(nodes(
      { kind: 'section' },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2' },
      { kind: 'section' },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2' },
    ))

    expect(sequence).toEqual(['n1', 'n2', 'n1', 'n3', 'n4', 'n5', 'n1', 'n2', 'n1', 'n3', 'n4', 'n6'])
  })

  it('does not let a closed explicit repeat capture a later implicit repeat', () => {
    const sequence = buildPlaybackSequence(nodes(
      { kind: 'section', repeatStart: true, repeatCount: 3 },
      { kind: 'section', repeatCount: 2 },
    ))

    expect(sequence).toEqual(['n1', 'n1', 'n1', 'n2', 'n2'])
  })

  it('counts earlier music across consecutive implicit repeats', () => {
    const measures = [
      { events: [], right: 'rptend' as const },
      { events: [], right: 'rptend' as const },
    ]
    const passes = measurePlaybackPasses(measures)

    expect(passes.get(measures[0])).toEqual(new Set([1, 2, 3, 4]))
    expect(passes.get(measures[1])).toEqual(new Set([1, 2]))
  })

  it('counts an early first-ending return separately from three later chorus passes', () => {
    const measures = [
      { events: [], left: 'rptstart' },
      { events: [], ending: '1' },
      { events: [], ending: '1', right: 'rptend' },
      { events: [], ending: '2,3,4' },
      { events: [], ending: '2,3,4' },
      { events: [] },
      { events: [], right: 'rptend', repeatCount: 3 },
      { events: [] },
    ]
    const passes = measurePlaybackPasses(measures)

    expect(passes.get(measures[0])).toEqual(new Set([1, 2, 3, 4]))
    for (const index of [1, 2]) expect(passes.get(measures[index])).toEqual(new Set([1]))
    for (const index of [3, 4]) expect(passes.get(measures[index])).toEqual(new Set([2, 3, 4]))
    for (const index of [5, 6]) expect(passes.get(measures[index])).toEqual(new Set([1, 2, 3]))
    expect(passes.get(measures[7])).toEqual(new Set([1]))
  })

  it('counts a D.S. return as another pass', () => {
    const measures = [
      { events: [{ navigation: ['segno' as const] }] },
      { events: [] },
      { events: [{ navigation: ['fine' as const] }] },
      { events: [{ navigation: ['ds' as const] }] },
    ]
    const passes = measurePlaybackPasses(measures)

    expect(passes.get(measures[0])).toEqual(new Set([1, 2]))
    expect(passes.get(measures[1])).toEqual(new Set([1, 2]))
    expect(passes.get(measures[2])).toEqual(new Set([1, 2]))
    expect(passes.get(measures[3])).toEqual(new Set([1]))
  })

  it('counts D.S. return passes for sections with a remaining ending house', () => {
    const measures = [
      { events: [], left: 'rptstart' as const },
      { events: [] },
      { events: [], ending: '1' },
      { events: [], ending: '2' },
      { events: [{ navigation: ['segno' as const] }] },
      { events: [] },
      { events: [], ending: '1' },
      { events: [], ending: '1', right: 'rptend' as const },
      { events: [], ending: '2' },
      { events: [], ending: '2', navigation: ['ds' as const] },
      { events: [], ending: '3' },
      { events: [], ending: '3' },
    ]
    const passes = measurePlaybackPasses(measures)

    expect(passes.get(measures[0])).toEqual(new Set([1, 2]))
    expect(passes.get(measures[1])).toEqual(new Set([1, 2]))
    expect(passes.get(measures[2])).toEqual(new Set([1]))
    expect(passes.get(measures[3])).toEqual(new Set([2]))
    expect(passes.get(measures[4])).toEqual(new Set([1, 2, 3]))
    expect(passes.get(measures[5])).toEqual(new Set([1, 2, 3]))
    expect(passes.get(measures[6])).toEqual(new Set([1]))
    expect(passes.get(measures[8])).toEqual(new Set([2]))
    expect(passes.get(measures[10])).toEqual(new Set([3]))
  })

  it('counts one D.S. return pass per remaining ending house', () => {
    const measures = [
      { events: [], left: 'rptstart' as const },
      { events: [] },
      { events: [{ navigation: ['segno' as const] }] },
      { events: [] },
      { events: [], ending: '1' },
      { events: [], ending: '1', right: 'rptend' as const },
      { events: [], ending: '2', navigation: ['ds' as const] },
      { events: [], ending: '3', navigation: ['ds' as const] },
      { events: [], ending: '4' },
    ]
    const passes = measurePlaybackPasses(measures)

    expect(passes.get(measures[0])).toEqual(new Set([1, 2]))
    expect(passes.get(measures[1])).toEqual(new Set([1, 2]))
    expect(passes.get(measures[2])).toEqual(new Set([1, 2, 3, 4]))
    expect(passes.get(measures[3])).toEqual(new Set([1, 2, 3, 4]))
    expect(passes.get(measures[4])).toEqual(new Set([1]))
    expect(passes.get(measures[6])).toEqual(new Set([2]))
    expect(passes.get(measures[7])).toEqual(new Set([3]))
    expect(passes.get(measures[8])).toEqual(new Set([4]))
  })

  it('plays written endings in sequence when none closes a repeat', () => {
    const sequence = buildPlaybackSequence(nodes(
      { kind: 'section' },
      { kind: 'ending', n: '1' },
      { kind: 'ending', n: '2' },
    ))

    expect(sequence).toEqual(['n1', 'n2', 'n3'])
  })

  it('continues through multiple D.S. endings until Fine', () => {
    const sequence = buildPlaybackSequence(nodes(
      { kind: 'section' },
      { kind: 'section', repeatStart: true, navigation: ['segno'] },
      { kind: 'section' },
      { kind: 'ending', n: '1', repeatCount: 2 },
      { kind: 'ending', n: '2,4', navigation: ['fine', 'ds'] },
      { kind: 'ending', n: '3', navigation: ['ds'] },
    ))

    expect(sequence).toEqual([
      'n1', 'n2', 'n3', 'n4',
      'n2', 'n3', 'n5',
      'n2', 'n3', 'n6',
      'n2', 'n3', 'n5',
    ])
  })

})
