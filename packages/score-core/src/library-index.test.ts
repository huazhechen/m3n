import { describe, expect, it } from 'vitest'
import { libraryIndexLayout, libraryIndexPosition } from './library-index.js'

const groups = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((initial, group) => ({
  initial, title: initial,
  items: [0, 1].map(item => ({ title: `练习 ${initial} ${item}`, titleSortKey: `${initial.toLowerCase()}${group}${item}` })),
}))
const favorites = { initial: '★', title: '收藏', items: [{ title: '收藏练习', titleSortKey: 'a' }] }

describe('shared library index', () => {
  it('retains every alphabetical group and favorites by shrinking compact spacing', () => {
    for (const height of [700, 300, 10]) {
      const layout = libraryIndexLayout([favorites, ...groups], height, true)
      expect(layout.entries.map(entry => entry.label)).toEqual(['★', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'])
      expect(layout.entries.at(-1)?.target).toBe('group-26')
      expect(layout.itemHeight).toBeLessThanOrEqual(18)
      expect(layout.itemHeight * layout.entries.length).toBeLessThanOrEqual(height + 1e-8)
    }
  })
  it('computes compact capacity before uniformly sampling category songs and retaining endpoints', () => {
    const layout = libraryIndexLayout([favorites, ...groups], 180, false)
    expect(layout.capacity).toBe(10)
    expect(layout.itemHeight).toBe(18)
    expect(layout.entries).toHaveLength(10)
    expect(layout.entries[0]).toEqual({ target: 'group-0', label: '★', title: '收藏' })
    const targets = ['group-0', ...groups.flatMap((_, group) => [0, 1].map(item => `score-${group + 1}-${item}`))]
    expect(layout.entries.map(entry => entry.target)).toEqual(Array.from({ length: 10 }, (_, index) => targets[Math.round(index * 52 / 9)]))
    expect(libraryIndexLayout(groups, 1000, false).entries).toHaveLength(52)
  })
  it('uses the same positions for native and web destination adapters', () => {
    for (const alphabetical of [false, true]) {
      const native = libraryIndexLayout([favorites, ...groups], 320, alphabetical)
      const web = libraryIndexLayout([favorites, ...groups], 320, alphabetical, {
        group: (_, index) => `web-group-${index}`, score: (group, item) => `web-score-${group}-${item}`,
      })
      expect(web.entries.map(entry => ({ ...entry, target: entry.target.slice(4) }))).toEqual(native.entries)
      expect(web.itemHeight).toBe(native.itemHeight)
      expect(web.fontSize).toBe(native.fontSize)
    }
  })
  it('hits compact cells and clamps drags beyond either edge', () => {
    expect(libraryIndexPosition(-100, 150, 12, 27)).toBe(0)
    expect(libraryIndexPosition(150 + 13.5 * 12, 150, 12, 27)).toBe(13)
    expect(libraryIndexPosition(2000, 150, 12, 27)).toBe(26)
  })
})
