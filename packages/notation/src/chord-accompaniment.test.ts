import { describe, expect, it } from 'vitest'
import { tonalChords } from './harmony-vocabulary.js'
import { compileChordAccompaniment, inferHarmony, tonalOptions } from './chord-accompaniment.js'
import { parseM3NDocument } from './m3n-direct.js'

const accompaniment = (source: string) => compileChordAccompaniment(parseM3NDocument(source))

function attack(notes: ReturnType<typeof accompaniment>, start: number) {
  return new Set(notes.filter(n => n.start === start).map(n => n.pitch % 12))
}

describe('chord accompaniment', () => {
  it('produces a restrained low pulse and chordal response for a synthetic melody', () => {
    const notes = accompaniment('{key=C}{4/4}{120qpm}\nN: 1 3 5 1 | 5 4 3 2 |||')
    expect(notes.length).toBeGreaterThan(0)
    expect(notes.every(note => note.pitch >= 36 && note.pitch <= 65)).toBe(true)
    expect(notes.every(note => note.channel === 2 || note.channel === 3)).toBe(true)
    expect(notes.some(note => note.start === 0 && note.channel === 2)).toBe(true)
    const bass = notes.filter(note => note.channel === 2)
    const arpeggio = notes.filter(note => note.channel === 3)
    expect(bass.every(note => note.velocity <= 66)).toBe(true)
    expect(arpeggio.every(note => note.velocity >= 55 && note.velocity <= 80)).toBe(true)
  })

  it('honors explicit chord symbols and N.C.', () => {
    const notes = accompaniment('{key=C}{4/4}{120qpm}\nN: 1 3 5 1 | 1 3 5 1 |||\nC: G | N.C. |||')
    expect(notes.some(note => note.start === 0 && note.pitch % 12 === 7)).toBe(true)
    expect(notes.some(note => note.start >= 4)).toBe(false)
  })

  it('changes explicit chords at their written onset within a measure', () => {
    const notes = accompaniment('{key=C}{4/4}\nN: 1 1 5 5 |||\nC: (I) (IV) |||')
    expect(notes.some(note => note.start === 0 && note.pitch % 12 === 0)).toBe(true)
    expect(notes.some(note => note.start === 2 && note.pitch % 12 === 5)).toBe(true)
  })

  it('keeps thirds on the downbeat and follows clear major and minor triads', () => {
    const notes = accompaniment('{key=C}{4/4}\nN: 1 3 5 3 | 6 1 3 6 | 4 6 1 4 | 5 7 2 5 |||')
    expect([0, 4, 8, 12].map(start => notes.filter(n => n.start === start).map(n => n.pitch % 12)))
      .toEqual([[0, 4, 7], [9, 0, 4], [5, 9, 0], [7, 11, 2]])
    expect(notes.some(n => n.start === .5)).toBe(true)
    expect(notes.find(n => n.channel === 2)!.end).toBeGreaterThan(3)
  })

  it.each(['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'])(
    'recognizes a melody-supported I–vi–IV–V sequence in %s major', key => {
      const roots: Record<string, number> = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 }
      const notes = accompaniment(`{key=${key}}{4/4}\nN: 1 3 5 1 | 6 1 3 6 | 4 6 1 4 | 5 7 2 5 |||`)
      const bass = notes.filter(note => note.channel === 2).slice(0, 4).map(note => note.pitch % 12)
      const tonic = roots[key]!
      expect(bass).toEqual([tonic, (tonic + 9) % 12, (tonic + 5) % 12, (tonic + 7) % 12])
    })

  it('keeps the graph decoder on the Canon progression from bar-level evidence', () => {
    const notes = accompaniment('{key=C}{4/4}\n1 3 5 1 | 5 7 2 5 | 6 1 3 6 | 3 5 7 3 | 4 6 1 4 | 1 3 5 1 | 4 6 1 4 | 5 7 2 5 |||')
    expect(notes.filter(note => note.channel === 2).map(note => note.pitch % 12))
      .toEqual([0, 7, 9, 4, 5, 0, 5, 7])
  })

  it('follows a melody-supported IV–V–vi progression without a fixed phrase template', () => {
    const notes = accompaniment('{key=C}{4/4}\n4 6 1 4 | 5 7 2 5 | 6 1 3 6 |||')
    expect(notes.filter(note => note.channel === 2).map(note => note.pitch % 12)).toEqual([5, 7, 9])
  })

  it('includes a melody-supported dominant seventh in the selected voicing', () => {
    const notes = accompaniment('{key=C}{4/4}\n5 7 2 4 | 5 7 2 5 |||')
    expect(notes.some(note => note.start === 1 && note.channel === 3 && note.pitch % 12 === 5)).toBe(true)
  })

  it('uses an eighth-note arpeggio for sparse 4/4 and thins it under a busy melody', () => {
    const sparse = accompaniment('{key=C}{4/4}\n1 3 5 1 |||')
    const busy = accompaniment('{key=C}{4/4}\n((1 2 3 4 5 6 7 1 2 3 4 5 6 7 1 2)) |||')
    const fast = accompaniment('{key=C}{4/4}{180qpm}\n1 3 5 1 |||')
    expect([...new Set(sparse.filter(note => note.channel === 3).map(note => note.start))])
      .toEqual([0, .5, 1, 1.5, 2, 2.5, 3, 3.5])
    expect([...new Set(busy.filter(note => note.channel === 3).map(note => note.start))])
      .toEqual([0, 1, 2, 3])
    expect([...new Set(fast.filter(note => note.channel === 3).map(note => note.start))])
      .toEqual([0, 1, 2, 3])
  })

  it('recognizes a natural minor i–VI–v–VII progression', () => {
    const notes = accompaniment('{key=Am}{4/4}\nN: 6 1 3 6 | 4 6 1 4 | 3 5 7 3 | 5 7 2 5 |||')
    expect(notes.filter(note => note.channel === 2).slice(0, 4).map(note => note.pitch % 12)).toEqual([9, 5, 4, 7])
  })

  it('detects relative-minor harmony from raised-leading-tone evidence in a major key signature', () => {
    const notes = accompaniment('{key=Eb}{3/4}\nN: 6 1 3 | 3 5# 7e 2e | 6 1 3 |||')
    expect(notes.filter(note => note.channel === 2).map(note => note.pitch % 12)).toEqual([0, 7, 0])
  })

  it.each([
    ['3 5# 7 3 | 6 1 3 6', [4, 8, 11]],
    ['3 5# 7 2 | 6 1 3 6', [4, 8, 11, 2]],
    ['5 7 2 4 | 1 3 5 1', [7, 11, 2, 5]],
  ] as const)('sounds the complete dominant at its onset for %s', (melody, chord) => {
    const notes = accompaniment(`{key=C}{4/4}\nN: ${melody} |||`)
    expect(attack(notes, 0)).toEqual(new Set(chord))
    expect(notes.find(n => n.channel === 2)!.pitch % 12).toBe(chord[0])
  })

  it('restricts automatic mixture but leaves a written minor subdominant intact', () => {
    const source = '{key=C}{4/4}\nN: 4 6b 1 4 | 1 3 5 1 |||'
    const auto = accompaniment(source)
    expect(auto.some(n => n.pitch % 12 === 8)).toBe(false)
    expect(attack(auto, 0).size).toBeGreaterThanOrEqual(3)
    expect(attack(accompaniment(source + '\nC: Fm | C |||'), 0)).toEqual(new Set([5, 8, 0]))
  })

  it('keeps a descending minor leading tone over the tonic without losing the later dominant', () => {
    const notes = accompaniment('{key=Am}{4/4}\n6 1 3 6 | 6 (5# 3) 6 1 | 2 4 6 2 | 3 5# 7 3 | 6 1 3 6 |||')
    expect(notes.filter(n => n.channel === 2).map(n => n.pitch % 12)).toEqual([9, 9, 2, 4, 9])
  })

  it('supports primary triads in a transposed pentatonic compound-meter phrase', () => {
    const notes = accompaniment('{key=F}{6/8}\n(1 2 3 5 6 5) | 5^. | (1 6 1 6 1 6) | 5^. | 2^. | 1^. |||')
    const roots = notes.filter(n => n.channel === 2 && n.start % 3 === 0)
    expect(roots.map(n => n.pitch % 12)).toEqual([5, 5, 10, 5, 0, 5])
  })

  it('transposes inferred roots and preserves their change times across major keys', () => {
    const roots = (key: string, offset: number) =>
      accompaniment(`{key=${key}}{4/4}\n1 (2 3) 5 6 | 3^ 2 1 | 4 3 1 6 | 2 4 5 7 | 1^^ |||`)
        .filter(n => n.channel === 2).map(n => [n.start, (n.pitch + 12 - offset) % 12])
    const reference = roots('C', 0)
    expect(reference.length).toBeGreaterThanOrEqual(5)
    expect(roots('Eb', 3)).toEqual(reference)
    expect(roots('G', 7)).toEqual(reference)
  })

  it('allows a quicker predominant–dominant change before a sustained closing tonic', () => {
    const notes = accompaniment('{key=C}{4/4}\n1 3 5 1 | 4 6 5 7 | 1^^ |||')
    expect(notes.filter(n => n.channel === 2).map(n => [n.start, n.pitch % 12]))
      .toEqual([[0, 0], [4, 5], [6, 7], [8, 0]])
  })

  it('keeps a simple triad under short neighboring and passing notes', () => {
    const notes = accompaniment('{key=C}{4/4}\n1 (3 4) 3 (2 1) | 1^^ |||')
    expect(notes.filter(n => n.channel === 2).map(n => n.pitch % 12)).toEqual([0, 0])
    expect(notes.every(n => [0, 4, 7].includes(n.pitch % 12))).toBe(true)
  })

  it.each([
    ['5 1 7 2', [7, 0, 2], [7, 11, 2]],
    ['1 4 3 5', [0, 5, 7], [0, 4, 7]],
  ] as const)('reattacks the full chord when a suspension resolves on the same bass for %s', (bar, sus, triad) => {
    const notes = accompaniment(`{key=C}{4/4}\n${bar} | 1^^ |||`)
    expect(attack(notes, 0)).toEqual(new Set(sus))
    expect(attack(notes, 2)).toEqual(new Set(triad))
    expect(notes.filter(n => n.start < 2).every(n => n.end <= 2)).toBe(true)
  })

  it('never defers the third of an ordinary dominant to the melody resolution', () => {
    const notes = accompaniment('{key=C}{4/4}\n5 2 1 7 | 1^^ |||')
    expect(attack(notes, 0)).toEqual(new Set([7, 11, 2]))
  })

  it('follows a single broken-triad exception and returns to the pedal', () => {
    const bars = Array.from({ length: 12 }, (_, i) => i === 7 ? '2 4 6 4' : '1 3 5 3')
    const notes = accompaniment(`{key=C}{4/4}\nN: ${bars.join(' | ')} |||`)
    expect(notes.filter(n => n.channel === 2).map(n => n.pitch % 12))
      .toEqual(bars.map((_, i) => i === 7 ? 2 : 0))
  })

  it('preserves explicit harmony inside a recurring phrase', () => {
    const part = '1 3 5 1 | 4 6 1 4 | 2 4 6 2 | 5 7 2 5 |'
    const notes = accompaniment(`{key=C}{4/4}\nN: ${part.repeat(3)}\n---\nN: 1 3 5 1 |\nC: Db |\n---\nN: ${part.repeat(3)}`)
    expect(notes.find(n => n.start === 48 && n.channel === 2)!.pitch % 12).toBe(1)
  })

  it('isolates context across a silent bar', () => {
    const after = (start: string) => accompaniment(`{key=C}{4/4}\nN: ${start} | 0^^ | 3 2 1 3 | 2^ 1^ |||`)
      .filter(n => n.start >= 8)
    expect(after('4 6 1 6')).toEqual(after('6 1 3 5#'))
  })

  it('respects a slash bass, seventh and minor tonic', () => {
    const notes = accompaniment('{key=Am}{4/4}\nN: 6 1 3 6 | 6 1 3 6 |||\nC: E7/G# | i |')
    expect(notes.filter(n => n.channel === 2).map(n => n.pitch % 12)).toEqual([8, 9])
    expect(new Set(notes.filter(n => n.start < 4).map(n => n.pitch % 12))).toEqual(new Set([4, 8, 11, 2]))
    expect(notes.filter(n => n.start === 4).map(n => n.pitch % 12)).toEqual([9, 0, 4])
  })

  it('places a compound-meter change on the fourth eighth without doubling bass attacks', () => {
    const notes = accompaniment('{key=C}{6/8}\nN: (2 4 6 5 7 2) | 1^. |||')
    expect(notes.filter(n => n.channel === 2).map(n => [n.start, n.pitch % 12]))
      .toEqual([[0, 2], [1.5, 7], [3, 0], [4.5, 0]])
    expect(notes.filter(n => n.start < 1.5).every(n => n.end <= 1.5)).toBe(true)
  })

  it('skips pickup and silent bars and groups compound time in threes', () => {
    const notes = accompaniment('{6/8}\nN: (5) | 1 3 5 | {rest=2} | 1 3 5 |||')
    expect(notes.filter(n => n.channel === 2).map(n => n.start)).toEqual([.5, 2, 9.5, 11])
    expect([...new Set(notes.filter(n => n.channel === 3 && n.start < 9).map(n => n.start))]).toEqual([.5, .75, 2, 2.25])
    expect(notes.every(n => n.start >= 9.5 || n.end <= 3.5)).toBe(true)
  })

  it.each([['C', 0], ['Eb', 3], ['F#', 6]] as const)(
    'changes harmony at beat three for two clear arpeggios in %s', (key, tonic) => {
      const notes = accompaniment(`{key=${key}}{4/4}\nN: (2 4 6 4) (5 7 2 7) | 1^^ |||`)
      expect(notes.filter(n => n.channel === 2).map(n => [n.start, (n.pitch - tonic) % 12]))
        .toEqual([[0, 2], [2, 7], [4, 0]])
      expect(notes.filter(n => n.start < 2).every(n => n.end <= 2)).toBe(true)
      expect(notes.filter(n => n.channel === 3 && n.start < 4).map(n => n.start)).toEqual([0, 0, 1, 2, 2, 3])
    })

  it('keeps one bass attack across an empty half and skips a silent measure', () => {
    const notes = accompaniment('{key=C}{4/4}\nN: 1^ 0 0 | 0^^ | 0 0 5^ |||')
    expect(notes.filter(n => n.channel === 2).map(n => n.start)).toEqual([0, 8])
    expect(notes.every(n => n.end <= 4 || n.start >= 8)).toBe(true)
  })

  it('keeps written harmony over conflicting half-bar evidence', () => {
    const notes = accompaniment('{key=C}{4/4}\nN: (2 4 6 4) (5 7 2 7) | 1^^ |||\nC: F/A | N.C. |||')
    expect(notes.filter(n => n.channel === 2).map(n => [n.start, n.pitch % 12])).toEqual([[0, 9]])
    expect(notes.every(n => n.end <= 4)).toBe(true)
  })

  it('returns no accompaniment for an empty score', () => {
    expect(accompaniment('{key=C}{4/4}\nN: |||')).toEqual([])
  })
})

describe('tonal vocabulary', () => {
  it('transposes the same eleven sonorities with distinct major and minor degrees', () => {
    for (let base = 0; base < 12; base++) {
      const major = tonalChords(base, false), minor = tonalChords(base, true)
      expect(major.map(c => c.degree)).toEqual([1, 2, 3, 4, 5, 6, 3, 3, 5, 5, 1])
      expect(minor.map(c => c.degree)).toEqual([3, 4, 5, 6, 7, 1, 5, 5, 7, 7, 3])
      for (const table of [major, minor]) {
        expect(table.map(c => [(c.root - base + 12) % 12, c.intervals.join()])).toEqual([
          [0, '0,4,7'], [2, '0,3,7'], [4, '0,3,7'], [5, '0,4,7'], [7, '0,4,7'], [9, '0,3,7'],
          [4, '0,4,7'], [4, '0,4,7,10'], [7, '0,4,7,10'], [7, '0,5,7'], [0, '0,5,7'],
        ])
      }
    }
  })

  it('requires independent evidence for each special chord before path scoring', () => {
    const options = (pcs: number[], minor = false) => tonalOptions({
      key: minor ? 'Am' : 'C', unit: 4, count: 4, tempo: 80, bassTones: [], start: 0, end: 4,
      tones: pcs.map((pitchClass, i) => ({ pitchClass, start: i * 4 / pcs.length, duration: 4 / pcs.length })),
    }, undefined, 0, minor).map(c => c.id)
    expect(options([5])).toEqual([1, 2, 3, 4, 5, 6])
    expect(options([2, 2, 2, 2], true)).toEqual([1, 2, 3, 4, 5, 6])
    expect(options([9, 8, 7, 4], true)).not.toContain(7)
    expect(options([4, 8, 11, 4], true)).toContain(7)
    expect(options([4, 8, 11, 4], true)).not.toContain(8)
    expect(options([4, 8, 11, 2], true)).toContain(8)
    expect(options([7, 11, 2, 5], true)).not.toContain(9)
    expect(options([7, 11, 2, 5])).toContain(9)
    expect(options([0, 5, 7, 0])).toContain(11)
    expect(options([7, 0, 2, 7])).toContain(10)
  })

  it('retains written extensions and slash bass outside the automatic vocabulary', () => {
    const notes = accompaniment('{key=C}{4/4}\nN: 1 1 1 1 |||\nC: Dbmaj9/G |||')
    expect(attack(notes, 0)).toEqual(new Set([7, 1, 5, 8, 0, 3]))
    expect(notes.find(n => n.channel === 2)!.pitch % 12).toBe(7)
  })

  const decode = (key: string, bars: number[][], boundary = false) => inferHarmony(bars.map((pcs, i) => ({
    key, section: boundary ? String(i) : '', unit: 4, count: 4, tempo: 90, bassTones: [],
    start: i * 4, end: i * 4 + 4,
    tones: pcs.map((pitchClass, n) => ({ pitchClass, start: i * 4 + n * 4 / pcs.length, duration: 4 / pcs.length })),
  }))).map(s => s.chord.id)

  it('requires actual tonicization in major and allows a minor cadence without the raised note', () => {
    const bars = [[4, 11, 4, 11], [9, 0, 4, 9]]
    expect(decode('C', bars)).toEqual([3, 6])
    expect(decode('Am', bars)).toEqual([7, 6])
    expect(decode('Am', bars, true)).toEqual([3, 6])
    expect(decode('Am', [[9, 8, 7, 7, 4, 4, 9, 9], bars[1]!]).every(id => id !== 7 && id !== 8)).toBe(true)
  })

  it('only permits VII7 in minor with a real resolution to III', () => {
    const seventh = [7, 11, 2, 5]
    expect(decode('Am', [seventh, [0, 4, 7, 0]])).toEqual([9, 1])
    expect(decode('Am', [seventh, [9, 0, 4, 9]])).not.toContain(9)
    expect(decode('Am', [seventh, [0, 4, 7, 0]], true)).not.toContain(9)
  })

  it('keeps short passing fourths out of the suspension vocabulary', () => {
    expect(decode('C', [[0, 4, 5, 4, 7, 7, 4, 0]]).every(id => id! <= 6)).toBe(true)
  })

  it.each(['{3/4}\n1 3 5', '{6/8}\n(1 3 5 1 3 5)', '{4/4}\n1# 2# 4# 6#'])(
    'sounds at least three distinct voices at every bass attack in %s', source => {
      const notes = accompaniment(source + ' |||')
      const bass = notes.filter(n => n.channel === 2)
      expect(bass.length).toBeGreaterThan(0)
      for (const n of bass) expect(attack(notes, n.start).size).toBeGreaterThanOrEqual(3)
    })
})

it('hears a predominant preparing V–I through repeated melody notes', () => {
  const bars = [[0, 4, 7, 0], [9, 0, 9, 0], [7, 11, 2, 7], [0, 4, 7, 0]]
    .map((notes, i) => ({
      key: 'C', unit: 4, count: 4, tempo: 90, bassTones: [], start: 4 * i, end: 4 * i + 4,
      tones: notes.map((pitchClass, j) => ({ pitchClass, start: 4 * i + j, duration: 1 })),
    }))
  expect(inferHarmony(bars, new Set(['functions'])).map(s => s.chord.id)).toEqual([1, 6, 5, 1])
  expect(inferHarmony(bars).map(s => s.chord.id)).toEqual([1, 4, 5, 1])
})

it('uses both turns to resolve an ambiguous bar and keeps phase after a ii exception', () => {
  const turn = [[5, 9, 0, 9], [7, 11, 2, 7], [4, 7, 11, 7], [9, 0, 4, 0]]
  const pattern = [...turn, ...turn]
  pattern[1] = [2, 5, 9, 5]
  pattern[4] = [0, 4, 0, 4]
  const bars = pattern.map((notes, i) => ({
    start: 4 * i, end: 4 * i + 4, key: 'C', unit: 4, count: 4, tempo: 80, bassTones: [],
    tones: notes.map((pitchClass, j) => ({ pitchClass, start: 4 * i + j, duration: 1 })),
  }))
  const roots = (input: typeof bars, joint: boolean) =>
    inferHarmony(input, new Set(joint ? [] : ['joint'] as const)).map(span => span.chord.root)
  expect(roots(bars, false)[4]).toBe(0)
  expect(roots(bars, true)).toEqual([5, 2, 4, 9, 5, 7, 4, 9])
  const divided = bars.map((bar, i) => ({ ...bar, section: i < 4 ? 'A' : 'B' }))
  expect(roots(divided, true)).toEqual(roots(divided, false))
})

function syntheticBars(pattern: number[][]) {
  return pattern.map((notes, i) => ({
    start: 4 * i, end: 4 * i + 4, key: 'C', unit: 4, count: 4, tempo: 80, bassTones: [],
    tones: notes.map((pitchClass, j) => ({ pitchClass, start: 4 * i + j, duration: 1 })),
  }))
}

it('recovers a three-bar cycle outside the preset library from two clear turns and a variant', () => {
  const turn = [[9, 0, 4, 0], [5, 9, 0, 9], [7, 11, 2, 11]]
  const bars = syntheticBars([...turn, [4, 4, 0, 0], turn[1]!, turn[2]!, ...turn])
  expect(inferHarmony(bars, new Set(['discovery']))[3]!.chord.root).toBe(0)
  expect(inferHarmony(bars).map(s => s.chord.root)).toEqual([9, 5, 7, 9, 5, 7, 9, 5, 7])
})

it('weights neighbouring notes in a near tie and stops at a section boundary', () => {
  const bars = syntheticBars([[7, 0, 4, 2], [2, 2, 2, 4], [11, 2, 2, 9]])
  expect(inferHarmony(bars).map(s => s.chord.root)).toEqual([0, 2, 7, 2])
  expect(inferHarmony(bars, new Set(['pitchContext'])).map(s => s.chord.root)).toEqual([0, 2, 7])
  const divided = bars.map((m, i) => ({ ...m, section: String(i) }))
  expect(inferHarmony(divided).map(s => s.chord.root))
    .toEqual(inferHarmony(divided, new Set(['pitchContext'])).map(s => s.chord.root))
})

it('changes the register of a clashing third without dropping any part of the written attack', () => {
  const notes = accompaniment('{key=C}{4/4}\nN: 4d - - - |||\nC: C |||')
  expect(attack(notes, 0)).toEqual(new Set([0, 4, 7]))
  expect(notes.find(n => n.channel === 2)!.pitch).toBe(36)
  expect(notes.filter(n => n.pitch % 12 === 4).every(n => n.pitch === 64)).toBe(true)
})
