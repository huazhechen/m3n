import { m3nPitch, parseKeyWithOctave, sectionVisitKey } from '@m3n/notation'

export function numberedKeyLabel(key: string) {
  const parsed = parseKeyWithOctave(key)
  const minor = /^([A-G][#b]?)m$/.exec(parsed.key)
  return minor ? `6=${minor[1]}${parsed.octave ?? ''}` : `1=${key}`
}

export function absoluteSemitones(absolute: string) {
  const [letter, octave, accidental = ''] = absolute.split(':')
  const naturals: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
  const alterations: Record<string, number> = { s: 1, ss: 2, x: 2, f: -1, ff: -2, n: 0, '': 0 }
  return Number(octave) * 12 + naturals[letter!]! + alterations[accidental]!
}

/** Transpose numbered 1 (the relative major in minor), preserving its octave. */
export function transposedKey(key: string, transpose = 0) {
  const pitch = m3nPitch('1', key)
  if (!transpose) {
    const accidental = ({ s: '#', ss: '##', f: 'b', ff: 'bb' } as Record<string, string>)[pitch.accidGes ?? pitch.accid] ?? ''
    return `${pitch.pname.toUpperCase()}${accidental}${pitch.oct}`
  }
  const semitones = absoluteSemitones(`${pitch.pname}:${pitch.oct}:${pitch.accidGes ?? pitch.accid}`) + transpose
  const chroma = ((semitones % 12) + 12) % 12
  const tonic = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][chroma]!
  return `${tonic}${Math.floor(semitones / 12)}`
}

/** Transpose the printed tonic while preserving major/minor display convention. */
export function transposedNumberedKeyLabel(key: string, transpose = 0) {
  if (!transpose) return numberedKeyLabel(key)
  const parsed = parseKeyWithOctave(key)
  const target = sectionVisitKey(parsed.key, 'C', transposedKey('C',transpose).replace(/-?\d+$/, ''))
  const octave = parsed.octave === undefined ? '' : /(-?\d+)$/.exec(transposedKey(key,transpose))![1]!
  return numberedKeyLabel(target + octave)
}
