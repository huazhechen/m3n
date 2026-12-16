// @vitest-environment jsdom
import { compileScorePerformance, parseM3NDocument } from '@m3n/notation'
import { describe, expect, it } from 'vitest'
import { nativeHeaderGeometry } from './native-header.js'
import { layoutNativeScore } from './native-layout.js'
import { DefaultTextMeasurer } from './native-measure.js'
import { NativeNumberedNotationScore } from './native-score.js'

const options = {width:800,paged:false}

describe('native display options',()=>{
  it('transposes relative keys and visit rows while preserving notes and playback identity',()=>{
    const document = parseM3NDocument('{key=C}{2/4}{order=A,A@Db}\n===A\nN: 1 2 | {key=Am}3 4 ||')
    const before = structuredClone(document), performance = compileScorePerformance(document)
    const plain = layoutNativeScore(document,options), shifted = layoutNativeScore(document,{...options,transpose:2})
    expect(shifted.projection.glyphs.map(glyph=>glyph.pitches)).toEqual(plain.projection.glyphs.map(glyph=>glyph.pitches))
    const keys = shifted.projection.glyphs.flatMap(glyph=>glyph.controls).filter(control=>control.kind==='key')
    expect(keys.map(key=>key.keyRows?.map(row=>row.key))).toEqual([['1=D','1=Eb'],['6=B','6=C']])
    expect(shifted.projection.glyphs.map(glyph=>glyph.xmlId)).toEqual(plain.projection.glyphs.map(glyph=>glyph.xmlId))
    expect(document).toEqual(before)
    expect(compileScorePerformance(document)).toEqual(performance)
  })
  it('prints numbered repeat keys and transposes their labels', () => {
    const source = '{key=Eb}{2/4}\nN: ||: {key=Eb,F}1 2 | 3 4 :|||\nL1: First time Once more\nL2: Next time Once more'
    const document = parseM3NDocument(source)
    const relative = layoutNativeScore(document,options)
    expect(relative.projection.glyphs.flatMap(glyph => glyph.controls).filter(control => control.kind === 'key').map(control => control.keyRows))
      .toEqual([[{key:'1=Eb',label:'1'},{key:'1=F',label:'2'}]])
    const shifted = layoutNativeScore(document,{...options,transpose:2})
    expect(shifted.projection.glyphs.flatMap(glyph => glyph.controls).filter(control => control.kind === 'key').map(control => control.keyRows))
      .toEqual([[{key:'1=F',label:'1'},{key:'1=G',label:'2'}]])
  })
  it('scales header and inline tempos including multirest onset, without changing performance',()=>{
    const document = parseM3NDocument('{key=Am}{4/4}{120qpm}\nN: 1 2 3 4 | {60qpm}{rest=2} | 5 6 7 1e |||')
    const before = compileScorePerformance(document)
    const layout = layoutNativeScore(document,{...options,tempoScale:.5})
    expect(layout.projection.glyphs.flatMap(glyph=>glyph.controls).filter(control=>control.kind==='tempo').map(control=>control.text)).toEqual(['30 BPM'])
    const header = nativeHeaderGeometry(document,800,32,new DefaultTextMeasurer(),24,{tempoScale:.5})
    expect(header.svg).toContain('60 BPM</text>')
    expect(header.svg).toContain('>6=</text>')
    expect(compileScorePerformance(document)).toEqual(before)
  })
  it('engraves the measured header range with the selected pitch spelling and music-font accidentals',()=>{
    const document = parseM3NDocument('{key=Db}{2/4}\nN: [1 3 5:h] 6{ac(7d)} ||')
    const geometry = nativeHeaderGeometry(document,800,32,new DefaultTextMeasurer(),24,{transpose:-1})
    const root = new DOMParser().parseFromString(`<svg>${geometry.svg}</svg>`,'image/svg+xml')
    const range = root.querySelector('[data-m3n-role="pitch-range"]')!
    expect([...range.querySelectorAll('text:not([data-m3n-font])')].map(node=>node.textContent)).toEqual(['音域：','7','~','6'])
    expect([...range.querySelectorAll('text:not([data-m3n-font])')].every(node=>node.getAttribute('font-size')==='16')).toBe(true)
    const altered = nativeHeaderGeometry(parseM3NDocument('{key=Db}{2/4}\nN: 1 2 3 6# |||'),800,32,new DefaultTextMeasurer())
    const shifted = new DOMParser().parseFromString(`<svg>${altered.svg}</svg>`,'image/svg+xml')
    expect(shifted.querySelectorAll('[data-m3n-role="pitch-range"] text[data-m3n-symbol="♯"]')).toHaveLength(1)
  })
  it('paginates measured itinerary rows when the complete header exceeds a narrow page',()=>{
    const document = parseM3NDocument('{title="长演奏顺序"}{origin="乐曲来源"}{composer="作曲者"}{lyricist="作词者"}{key=Bb}{4/4}{60qpm}{order=Intro,A,B,A@C,B@C,Bridge,B@F,Coda,Intro,A,B,A@C,B@C,Bridge,B@F,Coda,Intro,A,B,A@C,B@C,Bridge,B@F,Coda,Intro,A,B,A@C,B@C,Bridge,B@F,Coda}\n===Intro\nN: 1 2 3 4 ||\n===A\nN: 1 2 3 4 ||\n===B\nN: 1 2 3 4 ||\n===Bridge\nN: 1 2 3 4 ||\n===Coda\nN: 1 2 3 4 |||')
    const geometry = nativeHeaderGeometry(document,320,32,new DefaultTextMeasurer())
    expect(geometry.height-24).toBeGreaterThan(Math.floor(320*277/190)-64)
    const paged = NativeNumberedNotationScore.create(document).render({width:320,paged:true})
    const continuous = NativeNumberedNotationScore.create(document).render({width:320,paged:false})
    expect(paged.length).toBeGreaterThan(1)
    const parse = (svg:string[])=>new DOMParser().parseFromString(svg.join(''),'text/html')
    const a = parse(paged), b = parse(continuous)
    expect([...a.querySelectorAll('[data-m3n-role="order"]')].map(node=>node.textContent)).toEqual([...b.querySelectorAll('[data-m3n-role="order"]')].map(node=>node.textContent))
    expect(a.querySelectorAll('g.note')).toHaveLength(b.querySelectorAll('g.note').length)
    for (const node of a.querySelectorAll('[data-m3n-role="order"]')) {
      let translatedY = Number(node.getAttribute('y'))
      for (let parent=node.parentElement;parent && parent.tagName!=='svg';parent=parent.parentElement) {
        translatedY += Number(/translate\(0 ([^)]+)\)/.exec(parent.getAttribute('transform') ?? '')?.[1] ?? 0)
      }
      expect(translatedY).toBeGreaterThanOrEqual(32)
      expect(translatedY).toBeLessThan(Math.floor(320*277/190)-32)
    }
  })
  it.each([{transpose:.5},{transpose:Infinity},{tempoScale:0},{tempoScale:-1},{tempoScale:NaN}])('rejects invalid options %j',extra=>{
    expect(()=>layoutNativeScore(parseM3NDocument('N: 1 2 3 4 |'),{...options,...extra})).toThrow()
  })
})

it('engraves unpitched attacks as X with lyrics at every pitch display setting', () => {
  const source = '{key=F#}{4/4}\nN: {8va}X. (X){/} ((X X X X)) 1 | X^^ |||\nL: 甲乙丙丁戊己庚 | 辛'
  const document = parseM3NDocument(source)
  for (const extra of [{}, { transpose: 7 }, { fixedDo: true, transpose: 7 }]) {
    const layout = layoutNativeScore(document, { ...options, ...extra })
    const attacks = layout.projection.glyphs.filter(glyph => glyph.event?.unpitched && !glyph.sustain)
    expect(attacks).toHaveLength(7)
    expect(attacks.every(glyph => glyph.pitches[0]?.degree === 'X' && glyph.pitches[0].octave === 0 && !glyph.pitches[0].accidental)).toBe(true)
    expect(attacks.map(glyph => glyph.lyrics.get(0)?.texts.join(''))).toEqual(['甲', '乙', '丙', '丁', '戊', '己', '辛'])
    expect(layout.projection.diagnostics).toEqual([])
    const svg = NativeNumberedNotationScore.create(document).render({ ...options, ...extra }).join('')
    const root = new DOMParser().parseFromString(svg, 'text/html')
    expect([...root.querySelectorAll('g.note')].filter(node => node.textContent?.includes('X'))).toHaveLength(7)
  }
})
