import { m3nPitch, parseKeyWithOctave, sectionVisitKey } from '@m3n/notation'

const letters = 'cdefgab'
const naturals = [0, 2, 4, 5, 7, 9, 11]
const alterations: Record<string, number> = { s: 1, ss: 2, x: 2, f: -1, ff: -2, n: 0, '': 0 }
const octaveSuffix = (shift: number) => shift > 0 ? "'".repeat(shift) : ','.repeat(-shift)

export function numberedKeyLabel(key: string) {
  const parsed = parseKeyWithOctave(key)
  const minor = /^([A-G][#b]?)m$/.exec(parsed.key)
  return minor ? `6=${minor[1]}${parsed.octave ?? ''}` : `1=${key}`
}

export function absoluteSemitones(absolute: string) {
  const [letter, octave, accidental = ''] = absolute.split(':')
  return Number(octave) * 12 + naturals[letters.indexOf(letter!)]! + alterations[accidental]!
}

/** C-based digits preserve the diatonic letter and its written octave. */
export function fixedDoPitch(absolute: string, key: string, transpose = 0) {
  const [letter, octave, accidental = ''] = absolute.split(':')
  let degree = letters.indexOf(letter!)
  let register = Number(octave) + transpose / 12
  let alteration = alterations[accidental]!
  if (transpose % 12 !== 0) {
    const source = m3nPitch('1', key)
    const target = m3nPitch('1', transposedKeyName(key, transpose))
    const sourceSemitones = absoluteSemitones(`${source.pname}:${source.oct}:${source.accidGes ?? source.accid}`)
    const targetSemitones = absoluteSemitones(`${target.pname}:${target.oct}:${target.accidGes ?? target.accid}`)
    const octaveDelta = (sourceSemitones + transpose - targetSemitones) / 12
    const steps = letters.indexOf(target.pname) - letters.indexOf(source.pname) + 7 * (target.oct + octaveDelta - source.oct)
    const position = Number(octave) * 7 + degree + steps
    degree = ((position % 7) + 7) % 7
    register = Math.floor(position / 7)
    alteration = absoluteSemitones(absolute) + transpose - (register * 12 + naturals[degree]!)
  }
  const sign = alteration > 0 ? '#'.repeat(alteration) : 'b'.repeat(-alteration)
  return `${sign}${degree + 1}${octaveSuffix(register - 4)}`
}

export function fixedDoGrace(token: string, key: string, shift: number, transpose = 0) {
  const pitch = m3nPitch(token, key)
  return fixedDoPitch(`${pitch.pname}:${pitch.oct + shift}:${pitch.accidGes ?? pitch.accid}`, key, transpose)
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
  const octave = parsed.octave === undefined ? '' : /(-?\d+)$/.exec(transposedKey(key,transpose))![1]!
  return numberedKeyLabel(transposedKeyName(key, transpose) + octave)
}

function transposedKeyName(key: string, transpose: number) {
  return sectionVisitKey(parseKeyWithOctave(key).key, 'C', transposedKey('C', transpose).replace(/-?\d+$/, ''))
}
