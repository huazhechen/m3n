import { describe, expect, it } from 'vitest' 
import { parseM3NDocument } from './m3n-direct.js'
import { compileScorePerformance } from './performance.js'
import { scoreMetadataFromSource } from './score-metadata.js'

describe('scoreMetadataFromSource', () => {
  it.each([
    ['N: {expression="Allegretto"}1 2 3 4 |', 112],
    ['{90qpm}\nN: {expression="Allegretto"}1 2 3 4 |', 90],
    ['N: {expression="Allegretto"}1 2 {90qpm}3 4 |', 120],
    ['N: {expression="dolce"}1 2 3 4 |', 120],
    ['N: 1 2 {expression="Andante"}3 4 |', 120],
    ['{order=B,A}\n===A\nN: 1 2 3 4 ||\n===B\nN: {expression="Andante"}4 3 2 1 |||', 76],
  ] as const)('matches the opening playback tempo for %s', (source, expected) => {
    const metadata = scoreMetadataFromSource('sample', source)
    expect(metadata.tempo).toBe(expected)
    expect(metadata.tempo).toBe(compileScorePerformance(parseM3NDocument(source)).tempos[0]!.qpm)
  })

  it('indexes score metadata without treating notation directives as metadata', () => {
    const metadata = scoreMetadataFromSource('test_score_01', [
      '{title="测试"} {transpose=1}',
      '{key=C} {2/4}',
      '===A',
      'N: 1 2 |',
      'B: 1d 5d |',
      'L1: 甲乙',
      'L2: {L1}',
    ].join('\n'))

    expect(metadata.hasLyrics).toBe(true)
    expect(metadata.hasBass).toBe(true)
    expect(metadata.searchText).toBe('测试')
  })

  it('indexes a tune origin independently of its composer', () => {
    const metadata = scoreMetadataFromSource('folk', '{title="民歌"}{origin="爱尔兰传统民歌"}{composer="作曲者"}\nN: 1 2 3 4 |||')
    expect(metadata.origin).toBe('爱尔兰传统民歌')
    expect(metadata.composer).toBe('作曲者')
    expect(metadata.searchText).toContain('爱尔兰传统民歌')
  })
})
