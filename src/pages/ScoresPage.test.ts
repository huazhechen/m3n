// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScoresPage } from './ScoresPage'

vi.mock('../lib/samples', () => ({
  presetScores: ['Alpha', 'Bravo', 'Charlie'].map((title, index) => ({
    slug: `synthetic-${index}`, title, titleSortKey: title.toLowerCase(), modifiedAt: index,
    category: { id: 'synthetic', title: '合成谱例', order: 0, itemOrder: index },
    diagnosticSeverity: 'none', keySignature: 'C', timeSignature: '4/4', tempo: 80,
    hasLyrics: false, hasBass: false, searchText: title.toLowerCase(),
  })),
  preparePresetScores: () => Promise.resolve(),
}))
vi.mock('../lib/local-scores', () => ({ listLocalScores: () => [], deleteLocalScore: vi.fn() }))

let host: HTMLDivElement
let root: Root
function Location() { return createElement('output', { id: 'location' }, useLocation().pathname) }
async function mount() {
  root = createRoot(host)
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/scores'] },
    createElement(ScoresPage), createElement(Location))))
}
function favorite(title: string) { return host.querySelector<HTMLButtonElement>(`button[aria-label="收藏《${title}》"]`)! }
function titles() { return [...host.querySelectorAll('.score-card h3')].map(node => node.textContent) }
function groups() { return [...host.querySelectorAll('.library-group-heading')].map(node => node.textContent) }
beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    clear: () => values.clear(),
  })
  localStorage.clear()
  localStorage.setItem('m3n:library-view', 'alphabetical')
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('toggles a separate star without navigation, persists favorites, and regroups without duplicates', async () => {
  await mount()
  expect(groups()).toEqual(['A', 'B', 'C'])
  expect(favorite('Charlie').closest('a')).toBeNull()
  act(() => favorite('Charlie').click())
  expect(favorite('Charlie').getAttribute('aria-pressed')).toBe('true')
  expect(groups()).toEqual(['收藏', 'A', 'B'])
  expect(titles()).toEqual(['Charlie', 'Alpha', 'Bravo'])
  expect(host.querySelector('#location')!.textContent).toBe('/scores')
  act(() => root.unmount())
  await mount()
  expect(titles()).toEqual(['Charlie', 'Alpha', 'Bravo'])
  act(() => favorite('Charlie').click())
  expect(groups()).toEqual(['A', 'B', 'C'])
  expect(favorite('Charlie').getAttribute('aria-pressed')).toBe('false')
  act(() => host.querySelector<HTMLAnchorElement>('.score-card-content')!.click())
  expect(host.querySelector('#location')!.textContent).toBe('/scores/synthetic-0')
})

it('retains category and modified ordering when stars change', async () => {
  localStorage.setItem('m3n:library-view', 'category')
  await mount()
  act(() => favorite('Bravo').click())
  expect(groups()).toEqual(['合成谱例'])
  expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie'])
  act(() => host.querySelector<HTMLButtonElement>('.library-view-toggle')!.click())
  expect(titles()).toEqual(['Charlie', 'Bravo', 'Alpha'])
  act(() => favorite('Alpha').click())
  expect(titles()).toEqual(['Charlie', 'Bravo', 'Alpha'])
  act(() => host.querySelector<HTMLButtonElement>('.library-view-toggle')!.click())
  expect(groups()).toEqual(['收藏', 'C'])
  expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie'])
})

it('keeps toggles usable and reports a persistence failure', async () => {
  await mount()
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('storage full') })
  act(() => favorite('Bravo').click())
  expect(favorite('Bravo').getAttribute('aria-pressed')).toBe('true')
  expect(host.textContent).toContain('浏览器未能保存')
})
