import { expect, it } from 'vitest'
import { groupScoreCards } from './library.js'

const cards = [
  { key: 'local:a', titleSortKey: '', isLocal: true },
  { key: 'local:b', titleSortKey: '', isLocal: true },
  ...['alpha', 'bravo', 'charlie'].map((titleSortKey, index) => ({
    key: `preset:${titleSortKey}`, titleSortKey, isLocal: false,
    category: { id: 'practice', title: '合成练习', order: 0, itemOrder: 2 - index },
  })),
]

it.each([false, true])('adds favorites without changing original groups or ordering (categorized=%s)', categorized => {
  const original = groupScoreCards(cards, categorized, new Set())
  const favorites = new Set(['local:b', 'preset:bravo', 'preset:charlie', 'preset:missing'])
  const grouped = groupScoreCards(cards, categorized, favorites)
  expect(grouped[0]!.initial).toBe('★')
  expect(grouped[0]!.items.map(card => card.key)).toEqual(['local:b', 'preset:bravo', 'preset:charlie'])
  expect(grouped.slice(1)).toEqual(original)
  expect(groupScoreCards(cards, categorized, new Set(['preset:missing']))).toEqual(original)
  expect(cards.map(card => card.key)).toEqual(['local:a', 'local:b', 'preset:alpha', 'preset:bravo', 'preset:charlie'])
})
