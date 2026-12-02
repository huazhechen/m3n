import { describe, expect, it } from 'vitest'
import { parseM3NDocument } from '../m3n-direct.js'
import { formatM3N } from '../m3n-format.js'
import { validateM3NDiagnostics } from '../m3n-validate.js'
import { compileScorePerformance } from '../performance.js'

const performance = (s: string) => compileScorePerformance(parseM3NDocument(s))
describe('ordinary key octave bases', () => {
  it('matches explicit octaves across repeats, chords, graces, tuplets, inherited bass and a reset', () => {
    const anchored = '{key=G}{4/4}\nN: ||: {key=D5}[1 3 5:h] 2{ac(1#)} [345:2] :||\nB: 1d^ 5d^ |\n---\nN: {key=D}{8va}1{/} 2 3 4 |||\nB: 1d^^ |'
    const explicit = '{key=G}{4/4}\nN: ||: {key=D}[1e 3e 5e:h] 2e{ac(1#e)} [3e4e5e:2] :||\nB: 1^ 5^ |\n---\nN: {key=D}{8va}1{/} 2 3 4 |||\nB: 1d^^ |'
    expect(validateM3NDiagnostics(anchored)).toEqual([])
    expect(validateM3NDiagnostics(explicit)).toEqual([])
    expect(performance(anchored).notes).toEqual(performance(explicit).notes)
    expect(performance(formatM3N(anchored)).notes).toEqual(performance(anchored).notes)
  })
  it('inherits header anchors through multi-rests and clears octave-specific accidentals on a base change', () => {
    const source = '{key=C5}{4/4}\nN: {rest=1} | 1# 1 {key=C}1 1 |||\nB: {rest=1} | 1d^^ |'
    expect(validateM3NDiagnostics(source)).toEqual([])
    const document = parseM3NDocument(source)
    expect(document.key).toBe('C5')
    expect(document.parts.get('score')!.melody[0]!.multiRestState?.key).toBe('C5')
    expect(performance(source).notes.filter(n => n.channel === 0).map(n => n.pitch)).toEqual([73, 73, 60, 60])
    expect(performance(source).notes.filter(n => n.channel === 1).map(n => n.pitch)).toEqual([60])
  })
  it('applies minor and modal anchors without changing their mode', () => {
    for (const key of ['Am', 'Ddor', 'Bb', 'F#']) {
      const anchored = `{key=${key}5}{2/4}\nN: 1 6 |||`
      const explicit = `{key=${key}}{2/4}\nN: 1e 6e |||`
      expect(validateM3NDiagnostics(anchored)).toEqual([])
      expect(performance(anchored).notes).toEqual(performance(explicit).notes)
    }
  })
  it('overrides an anchored source register with explicit order target keys', () => {
    const anchored = '{key=C5}{2/4}{order=A,A@D5}\n===A\nN: 1 2 |||'
    expect(validateM3NDiagnostics(anchored)).toEqual([])
    expect(performance(anchored).notes.map(n => n.pitch)).toEqual([72, 74, 74, 76])
  })
  it.each(['C9', 'D-1', 'Am10', 'F#55'])('rejects invalid octave base %s', key => {
    expect(validateM3NDiagnostics(`{key=${key}}{2/4}\nN: 1 2 |||`).some(d => d.message.includes('调号格式非法'))).toBe(true)
  })
})
